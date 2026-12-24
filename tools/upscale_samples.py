"""샘플 시안 사진 고화질화 — 같은 구도 그대로, 흐림·압축 뭉개짐만 걷어 낸다.

규칙 (CLAUDE.md)
  · 벽·창·문·가구 위치·원근을 바꾸지 않는다 → 결과 윤곽선을 원본과 비교해 어긋나면 버리고 원본 유지
  · 결과는 1440px WebP q84 이하, 파일명 그대로
  · 키는 코드에 넣지 않는다 — 세션 네트워크 비밀(또는 GEMINI_API_KEY 환경변수)로만

사용
  UPSCALE_TOKEN=... python3 tools/upscale_samples.py --embed --remote https://mirihouse.vercel.app --pilot p10 --limit 5   # ★ 화면에 보이는 사본 시범
  UPSCALE_TOKEN=... python3 tools/upscale_samples.py --embed --remote https://mirihouse.vercel.app --apply                  # ★ 전체 적용 (index.html 갱신)
  python3 tools/upscale_samples.py --pilot p10            # 18평(p10) 이름이 든 파일만, 원본은 그대로 두고 qa/<날짜>/upscale-pilot 에 전/후 저장
  python3 tools/upscale_samples.py --apply                # 1440px 미만 전부, images/ 에 덮어쓰기 (원본은 git 기록에 남는다)
  python3 tools/upscale_samples.py --apply --only a.webp b.webp
  # 키를 이 기기에 두지 않고 배포 사이트(Vercel에 키 있음)로 돌릴 때 — UPSCALE_TOKEN 은 Vercel 에 넣은 값과 같게
  UPSCALE_TOKEN=... python3 tools/upscale_samples.py --remote https://mirihouse.vercel.app --pilot p10 --limit 5
"""
import argparse, base64, io, json, math, os, sys, time, datetime
import numpy as np
import requests
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, 'images')
MODEL = os.environ.get('UPSCALE_MODEL', 'gemini-3-pro-image')
TARGET, Q = 1440, 84
STRUCT_MIN = 0.80      # 윤곽선 상관 — 이보다 낮으면 구도가 바뀐 것으로 보고 버린다
COLOR_MAX = 14.0       # 평균 색 차이(0~255) — 이보다 크면 톤이 바뀐 것으로 보고 버린다
RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']
CA = '/root/.ccr/ca-bundle.crt'

PROMPT = '\n'.join([
    'Restore this exact photograph at a higher resolution.',
    'It must look like the very same photo, only sharper and cleaner:',
    '- identical composition, framing, camera position, lens and perspective',
    '- identical objects, furniture, doors, windows, fixtures, their positions, sizes and count',
    '- identical colors, materials, textures pattern and lighting / time of day',
    '- only remove blur, noise and compression artifacts, and recover fine natural detail (wood grain, fabric, tile joints, edges)',
    'Do not add, remove, move or restyle anything. No text, logos or watermarks.',
])


def ratio_of(w, h):
    r = w / h
    return min(RATIOS, key=lambda x: abs(math.log(r / (int(x.split(':')[0]) / int(x.split(':')[1])))))


def edges(im, W=160):
    H = max(48, round(W * im.height / im.width))
    a = np.asarray(im.convert('L').resize((W, H), Image.BILINEAR), dtype=np.float32)
    gx = np.zeros_like(a); gy = np.zeros_like(a)
    gx[:, 1:-1] = a[:, 2:] - a[:, :-2]; gy[1:-1, :] = a[2:, :] - a[:-2, :]
    return np.sqrt(gx * gx + gy * gy)


def struct_score(a, b):
    A, B = edges(a), edges(b.resize(a.size))
    A -= A.mean(); B -= B.mean()
    d = math.sqrt(float((A * A).sum() * (B * B).sum()))
    return float((A * B).sum() / d) if d else 0.0


def color_diff(a, b):
    x = np.asarray(a.convert('RGB').resize((64, 36)), dtype=np.float32)
    y = np.asarray(b.convert('RGB').resize((64, 36)), dtype=np.float32)
    return float(np.abs(x - y).mean())


def call(im):
    buf = io.BytesIO(); im.convert('RGB').save(buf, 'PNG')
    body = {
        'contents': [{'role': 'user', 'parts': [{'text': PROMPT}, {'inline_data': {'mime_type': 'image/png', 'data': base64.b64encode(buf.getvalue()).decode()}}]}],
        'generationConfig': {'responseModalities': ['IMAGE'], 'temperature': 0.2, 'seed': 20261224,
                             'imageConfig': {'imageSize': '2K', 'aspectRatio': ratio_of(im.width, im.height)}},
    }
    key = os.environ.get('GEMINI_API_KEY', 'proxy-injected')   # 네트워크 비밀이면 프록시가 실제 키로 바꿔 넣는다
    for attempt in range(3):
        r = requests.post('https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent' % MODEL,
                          headers={'x-goog-api-key': key, 'Content-Type': 'application/json'},
                          data=json.dumps(body), timeout=180, verify=CA if os.path.exists(CA) else True)
        if r.status_code in (429, 500, 503):
            time.sleep(8 * (attempt + 1)); continue
        r.raise_for_status()
        j = r.json()
        for c in j.get('candidates', []):
            for p in (c.get('content') or {}).get('parts', []):
                d = p.get('inlineData') or p.get('inline_data')
                if d and d.get('data'):
                    return Image.open(io.BytesIO(base64.b64decode(d['data']))).convert('RGB')
        raise RuntimeError('no image: ' + json.dumps(j)[:300])
    raise RuntimeError('busy')


REMOTE = None


def call_remote(name, data=None):
    for attempt in range(3):
        r = requests.post(REMOTE.rstrip('/') + '/api/upscale', json=dict({'name': name}, **({'data': data} if data else {})),
                          headers={'x-upscale-token': os.environ.get('UPSCALE_TOKEN', '')}, timeout=320,
                          verify=CA if os.path.exists(CA) else True)
        j = r.json() if r.headers.get('content-type', '').startswith('application/json') else {}
        if r.status_code in (429, 502, 503, 504) and attempt < 2 and j.get('error') != 'EMPTY':
            time.sleep(10 * (attempt + 1)); continue
        if r.status_code != 200 or not j.get('image'):
            raise RuntimeError('%s %s' % (r.status_code, json.dumps(j, ensure_ascii=False)[:200]))
        return Image.open(io.BytesIO(base64.b64decode(j['image']))).convert('RGB')
    raise RuntimeError('busy')


def process(name, out_dir, apply):
    path = os.path.join(IMG, name)
    src = Image.open(path)
    has_alpha = src.mode in ('RGBA', 'LA')
    w, h = src.size
    gen = call_remote(name) if REMOTE else call(src)
    tw = min(TARGET, max(gen.width, w)) if w >= h else round(min(TARGET, max(gen.height, h)) * w / h)
    th = round(tw * h / w)
    res = gen.resize((tw, th), Image.LANCZOS)          # 원본 비율에 정확히 맞춘다
    s, c = struct_score(src.convert('RGB'), res), color_diff(src, res)
    ok = s >= STRUCT_MIN and c <= COLOR_MAX
    info = {'file': name, 'from': [w, h], 'to': [tw, th], 'struct': round(s, 3), 'color': round(c, 1), 'ok': ok}
    if out_dir:
        base = os.path.splitext(name)[0]
        src.convert('RGB').resize((tw, th), Image.LANCZOS).save(os.path.join(out_dir, base + '__before.webp'), 'WEBP', quality=Q)
        res.save(os.path.join(out_dir, base + '__after.webp'), 'WEBP', quality=Q)
    if apply and ok:
        if has_alpha:
            res = res.convert('RGBA'); res.putalpha(src.getchannel('A').resize((tw, th), Image.LANCZOS))
        ext = os.path.splitext(name)[1].lower()
        if ext == '.webp': res.save(path, 'WEBP', quality=Q, method=6)
        elif ext == '.png': res.save(path, 'PNG', optimize=True)
        else: res.convert('RGB').save(path, 'JPEG', quality=90)
    return info


# ── 페이지에 넣어 둔 1440px 사본(window.MIRI_EMBED) 다듬기 — 화면에 실제로 보이는 건 이 사본이다 ──
HTML = os.path.join(ROOT, 'index.html')
EMBED_RE = r'"(images/[A-Za-z0-9_.-]+)":"data:image/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)"'


def embed_items(html):
    import re
    i = html.find('window.MIRI_EMBED=')
    j = html.find('};</script>', i)
    return [(m.group(1), m.group(2), m.group(3)) for m in re.finditer(EMBED_RE, html[i:j])]


def process_embed(key, b64, out_dir):
    src = Image.open(io.BytesIO(base64.b64decode(b64))).convert('RGB')
    w, h = src.size
    gen = call_remote(os.path.basename(key), b64) if REMOTE else call(src)
    res = gen.resize((w, h), Image.LANCZOS)              # 크기는 그대로(1440), 선명도만
    s, c = struct_score(src, res), color_diff(src, res)
    ok = s >= STRUCT_MIN and c <= COLOR_MAX
    info = {'file': key, 'size': [w, h], 'struct': round(s, 3), 'color': round(c, 1), 'ok': ok}
    if out_dir:
        base = os.path.splitext(os.path.basename(key))[0]
        src.save(os.path.join(out_dir, base + '__before.webp'), 'WEBP', quality=Q)
        res.save(os.path.join(out_dir, base + '__after.webp'), 'WEBP', quality=Q)
    buf = io.BytesIO(); res.save(buf, 'WEBP', quality=Q, method=6)
    return info, base64.b64encode(buf.getvalue()).decode()


def run_embed(a):
    html = open(HTML, encoding='utf-8').read()
    items = embed_items(html)
    if a.only: items = [x for x in items if os.path.basename(x[0]) in a.only or x[0] in a.only]
    if a.pilot: items = [x for x in items if a.pilot in x[0]]
    if a.limit: items = items[:a.limit]
    out = os.path.join(ROOT, 'qa', datetime.date.today().isoformat(), 'upscale-embed' + ('-pilot' if not a.apply else ''))
    os.makedirs(out, exist_ok=True)
    report, changed = [], 0
    for i, (key, kind, b64) in enumerate(items, 1):
        try:
            info, nb64 = process_embed(key, b64, out)
            if a.apply and info['ok']:
                html = html.replace('"%s":"data:image/%s;base64,%s"' % (key, kind, b64), '"%s":"data:image/webp;base64,%s"' % (key, nb64), 1)
                changed += 1
        except Exception as e:
            info = {'file': key, 'error': str(e)[:200], 'ok': False}
        report.append(info)
        print('%d/%d %s' % (i, len(items), json.dumps(info, ensure_ascii=False)), flush=True)
        if a.apply and changed and changed % 10 == 0:
            open(HTML, 'w', encoding='utf-8').write(html)     # 중간 저장 — 끊겨도 한 일은 남는다
    if a.apply and changed: open(HTML, 'w', encoding='utf-8').write(html)
    json.dump(report, open(os.path.join(out, 'report.json'), 'w'), ensure_ascii=False, indent=1)
    print('ok', sum(1 for r in report if r.get('ok')), '/', len(report), 'changed', changed)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pilot', help='파일 이름에 이 글자가 든 것만 시범 (원본 유지)')
    ap.add_argument('--apply', action='store_true')
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--embed', action='store_true', help='페이지 안 1440px 사본(화면에 보이는 것)을 다듬는다')
    ap.add_argument('--remote', help='배포 사이트 주소 — 그 서버의 /api/upscale 로 돌린다')
    a = ap.parse_args()
    global REMOTE
    REMOTE = a.remote
    if a.embed: return run_embed(a)
    names = a.only or sorted(f for f in os.listdir(IMG) if f.lower().endswith(('.webp', '.png', '.jpg')))
    names = [n for n in names if max(Image.open(os.path.join(IMG, n)).size) < 1400]
    if a.pilot: names = [n for n in names if a.pilot in n]
    if a.limit: names = names[:a.limit]
    out = None
    if a.pilot:
        out = os.path.join(ROOT, 'qa', datetime.date.today().isoformat(), 'upscale-pilot'); os.makedirs(out, exist_ok=True)
    report = []
    for i, n in enumerate(names, 1):
        try:
            info = process(n, out, a.apply and not a.pilot)
        except Exception as e:
            info = {'file': n, 'error': str(e)[:200], 'ok': False}
        report.append(info)
        print('%d/%d %s' % (i, len(names), json.dumps(info, ensure_ascii=False)), flush=True)
    dst = os.path.join(out or os.path.join(ROOT, 'qa', datetime.date.today().isoformat()), 'upscale-report.json')
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    json.dump(report, open(dst, 'w'), ensure_ascii=False, indent=1)
    print('ok', sum(1 for r in report if r.get('ok')), '/', len(report))


if __name__ == '__main__':
    main()
