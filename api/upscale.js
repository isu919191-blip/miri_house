/* 미리하우스 — 샘플 시안 사진 고화질화 (관리용, 임시)
 *
 *   POST /api/upscale  { name: "entry-p10-slide-keep-porcelain.webp", data?: "<base64>" }
 *     data 를 주면 그 사진(페이지에 넣어 둔 1440px 사본)을, 없으면 사이트 images/<name> 파일을 다듬는다
 *   헤더 x-upscale-token: <UPSCALE_TOKEN>
 *   → { image: base64 WebP(1440px, 원본 비율), from:[w,h], to:[w,h] }
 *
 * 우리 사이트 images/ 의 사진만 받는다(외부 사진·업로드 불가). UPSCALE_TOKEN 이 없으면 꺼져 있다(404).
 * 같은 구도 그대로 흐림·압축 뭉개짐만 걷어 낸다 — 구도 검사는 tools/upscale_samples.py 가 원본과 비교해 한다.
 * 작업이 끝나면 Vercel 에서 UPSCALE_TOKEN 을 지우면 다시 꺼진다.
 */
'use strict';
const crypto = require('crypto');
const C = require('./_lib/common');
const IMG = require('./_lib/img');

const MODEL = process.env.UPSCALE_MODEL || 'gemini-3-pro-image';
const TARGET = 1440;
const RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const PROMPT = [
  'Restore this exact photograph at a higher resolution.',
  'It must look like the very same photo, only sharper and cleaner:',
  '- identical composition, framing, camera position, lens and perspective',
  '- identical objects, furniture, doors, windows, fixtures, their positions, sizes and count',
  '- identical colors, materials, textures pattern and lighting / time of day',
  '- only remove blur, noise and compression artifacts, and recover fine natural detail (wood grain, fabric, tile joints, edges)',
  'Do not add, remove, move or restyle anything. No text, logos or watermarks.'
].join('\n');

function ratioOf(w, h) {
  const r = w / h;
  let best = '16:9', d = 9;
  RATIOS.forEach(x => { const [a, b] = x.split(':').map(Number); const e = Math.abs(Math.log(r / (a / b))); if (e < d) { d = e; best = x; } });
  return best;
}
function sameToken(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length >= 16 && crypto.timingSafeEqual(x, y);
}

module.exports = async function handler(req, res) {
  const token = process.env.UPSCALE_TOKEN;
  if (!token || !process.env.GEMINI_API_KEY) return C.send(res, 404, { error: 'OFF' });
  if (req.method !== 'POST') return C.send(res, 405, { error: 'METHOD' });
  if (!sameToken(req.headers['x-upscale-token'], token)) return C.send(res, 403, { error: 'TOKEN' });
  if (!IMG.ready()) return C.send(res, 500, { error: 'NO_SHARP' });

  let body;
  try { body = await C.readBody(req, 3 * 1024 * 1024); } catch (e) { return C.send(res, 400, { error: 'BODY' }); }
  const name = String(body.name || '');
  if (!/^[A-Za-z0-9._-]+\.(webp|png|jpg)$/.test(name)) return C.send(res, 400, { error: 'NAME' });

  try {
    let src;
    if (typeof body.data === 'string' && /^[A-Za-z0-9+/=]+$/.test(body.data.slice(0, 200))) src = Buffer.from(body.data, 'base64');
    else {
      const sr = await fetch(C.origin(req) + '/images/' + encodeURIComponent(name));
      if (!sr.ok) return C.send(res, 404, { error: 'NO_IMAGE' });
      src = Buffer.from(await sr.arrayBuffer());
    }
    const sz = await IMG.sizeOf(src);
    if (!sz) return C.send(res, 400, { error: 'IMAGE' });
    const png = await require('sharp')(src).png().toBuffer();

    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 280000);
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(MODEL) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: PROMPT }, { inline_data: { mime_type: 'image/png', data: png.toString('base64') } }] }],
        generationConfig: { responseModalities: ['IMAGE'], temperature: 0.2, seed: 20261224, imageConfig: { imageSize: '2K', aspectRatio: ratioOf(sz.w, sz.h) } }
      }),
      signal: ctl.signal
    });
    clearTimeout(t);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return C.send(res, 502, { error: 'UPSTREAM', status: r.status, message: ((j.error || {}).message || '').slice(0, 200) });
    const part = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const img = part.map(p => p.inlineData || p.inline_data).find(Boolean);
    if (!img || !img.data) return C.send(res, 502, { error: 'EMPTY', finish: ((j.candidates || [])[0] || {}).finishReason || '' });

    const tw = sz.w >= sz.h ? TARGET : Math.round(TARGET * sz.w / sz.h);
    const th = Math.round(tw * sz.h / sz.w);
    const out = await IMG.toWebpExact(img.data, tw, th, 84);
    if (!out) return C.send(res, 500, { error: 'CONVERT' });
    return C.send(res, 200, { image: out, from: [sz.w, sz.h], to: [tw, th], model: MODEL });
  } catch (e) {
    return C.send(res, 502, { error: 'FAIL', message: String(e && e.message || e).slice(0, 200) });
  }
};

module.exports.config = { maxDuration: 300 };
