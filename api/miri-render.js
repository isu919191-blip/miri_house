/* 미리하우스 — 사진 한 장 → 인테리어 시안 (STEP 01)
 *
 * Vercel 서버리스 함수. 고객 집 사진 1장 + 컨셉 레퍼런스 컷(선택)을 받아
 * Gemini 이미지 모델(나노바나나)로 "구조는 그대로, 마감 질감·조명만" 바꾼 시안을 돌려준다.
 *
 * 환경 변수 (Vercel 프로젝트 설정 → Environment Variables, 저장소에 커밋 금지)
 *   GEMINI_API_KEY      필수. Google AI Studio 키
 *   GEMINI_IMAGE_MODEL  선택. 기본 gemini-3-pro-image(나노바나나 프로) — 싸게 쓰려면 gemini-2.5-flash-image
 *   GEMINI_IMAGE_SIZE   선택. 1K | 2K | 4K (gemini-3 계열만). 기본 2K
 *
 *   (선택) SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY 가 있으면 하루 사용 횟수를 서버에서도 센다 —
 *   비로그인 3회(IP는 해시로만), 카카오 로그인 5회 (상위 모델 2K 1장 약 190원). 남용으로 비용이 새지 않게.
 *
 * 개인정보: 사진은 메모리에서만 처리하고 저장·로그하지 않는다.
 */
'use strict';
const C = require('./_lib/common');
const IMG = require('./_lib/img');
const LIMIT_ANON = 3;
const LIMIT_USER = 5;

const MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-3-pro-image';
const SIZE = /^(1K|2K|4K)$/.test(process.env.GEMINI_IMAGE_SIZE || '') ? process.env.GEMINI_IMAGE_SIZE : '2K';
const SIZED = /^gemini-3/.test(MODEL);   // 해상도·비율 지정은 gemini-3 계열만 받는다
const RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
function ratioOf(w, h) {
  if (!(w > 0 && h > 0)) return null;
  const r = w / h;
  let best = null, d = 9;
  RATIOS.forEach(x => { const [a, b] = x.split(':').map(Number); const e = Math.abs(Math.log(r / (a / b))); if (e < d) { d = e; best = x; } });
  return best;
}
const MAX_B64 = 6 * 1024 * 1024; // base64 글자 수 기준 (약 4.5MB 이미지)
const TIMEOUT_MS = 110000;   // 상위 모델 2K는 30~60초 걸릴 수 있다

const STRUCTURE_RULES = [
  'This is an interior renovation preview. Edit the FIRST image (the customer\'s real room photo).',
  'STRICT RULES:',
  '- Keep the exact camera viewpoint, perspective, lens and framing of the first image.',
  '- Keep the room structure identical: walls, windows, doors, door frames, ceiling shape, kitchen layout, built-ins and furniture stay in the same position and count.',
  '- Only change surface materials and colors (wallpaper, flooring, door/frame film, cabinet fronts, countertop, tiles) and the color temperature of the lighting.',
  '- Do not add new furniture, decor, plants or people. Do not remove or move existing objects.',
  '- No text, logos or watermarks in the image.',
  '- Photorealistic result, same resolution and aspect ratio as the first image.',
  'Avoid: moved walls, changed window, extra furniture, different room layout, text, watermark.'
].join('\n');

const CONCEPTS = {
  rental: 'Budget rental refresh: clean white silk wallpaper and light oak-pattern vinyl sheet flooring only. Doors, ceiling, kitchen cabinets and tiles keep their current look. In a bathroom only refresh toilet, basin and faucet to clean white ceramic and chrome.',
  japandi: 'Japandi / zen mood: ivory plaster-texture wallpaper, warm light oak wood flooring ("warm breeze" tone), honey oak wood-grain film on doors and frames, soft warm 3000K indirect light tone.',
  hotel: 'Boutique hotel mood: warm greige wallpaper, large-format greige stone-look flooring, dark walnut wood-grain film on doors and frames, existing feature wall finished with a vertical wood louver texture, warm wall-wash light tone.',
  white: 'White minimal mood: pure white silk wallpaper, very light blanc white oak flooring, white matte film on doors and frames, white countertop, bright neutral 4000K light.',
  value: 'Practical value renovation: light warm-gray matte wallpaper, light beige stone-pattern tile-look laminate flooring, white doors and frames, flat neutral downlight tone.'
};

const SPACES = {
  living: 'living room',
  kitchen: 'kitchen — also restyle cabinet fronts and countertop surfaces only, keep the cabinet layout',
  bath: 'bathroom — restyle wall/floor tile texture and fixture surfaces only, keep every fixture in place',
  master: 'master bedroom',
  room: 'bedroom',
  entry: 'entrance hallway — keep shoe cabinet and door positions'
};

function buildPrompt(mode, concept, space, hasRef) {
  if (mode === 'night') {
    return [
      STRUCTURE_RULES,
      'TASK: Turn this interior photo into an evening scene with all interior lights on (warm 3000K glow, soft indirect light).',
      'Windows show dusk or night outside. Materials and colors of every surface stay exactly as they are.'
    ].join('\n');
  }
  return [
    STRUCTURE_RULES,
    'SPACE: ' + (SPACES[space] || SPACES.living) + '.',
    'TARGET FINISH: ' + (CONCEPTS[concept] || CONCEPTS.value),
    hasRef ? 'The SECOND image is a material/mood reference only. Copy its materials, colors and light tone — never copy its layout, furniture or camera angle.' : ''
  ].filter(Boolean).join('\n');
}

/* 앱이 예상한 실패(키 없음·차단·지연 등)는 200 + error 코드로 돌려 브라우저 콘솔에 빨간 에러가 찍히지 않게 한다.
   형식이 틀린 요청(405)만 HTTP 상태로 거절한다. */
function bad(res, code, error, message) {
  res.statusCode = code === 405 ? 405 : 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error, message }));
}

function okImage(x) {
  return x && typeof x.data === 'string' && /^image\/(jpeg|png|webp)$/.test(x.mime || '') &&
    x.data.length > 100 && x.data.length < MAX_B64 && /^[A-Za-z0-9+/=]+$/.test(x.data.slice(0, 200));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_B64 * 2 + 65536) throw new Error('too big'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') return bad(res, 200, null, 'ready:' + (process.env.GEMINI_API_KEY ? 'key' : 'no-key'));
  if (req.method !== 'POST') return bad(res, 405, 'METHOD', 'POST만 받습니다.');
  const key = process.env.GEMINI_API_KEY;
  if (!key) return bad(res, 503, 'NO_KEY', 'AI 변환 연결 전입니다 (서버 키 미설정).');

  let body;
  try { body = await readBody(req); } catch (e) { return bad(res, 413, 'BODY', '사진 용량이 너무 큽니다.'); }
  const mode = body.mode === 'night' ? 'night' : 'swap';
  if (!okImage(body.image)) return bad(res, 400, 'IMAGE', '사진 형식을 읽지 못했습니다.');
  const ref = mode === 'swap' && okImage(body.ref) ? body.ref : null;

  /* 하루 횟수 — 저장소가 없거나 잠깐 안 되면 막지 않는다(클라이언트 횟수 제한은 그대로) */
  const user = C.getUser(req);
  try {
    const n = await C.bump(user ? 'u:' + user.id : C.ipKey(req));
    if (n !== null && n > (user ? LIMIT_USER : LIMIT_ANON)) {
      return bad(res, 429, 'LIMIT', user ? '오늘 만들 수 있는 시안을 모두 썼어요. 내일 다시 만들어 주세요.' : '오늘 무료 시안을 모두 썼어요. 카카오 로그인 후 더 만들 수 있어요.');
    }
  } catch (e) { /* 저장소 오류는 통과 */ }

  const parts = [{ text: buildPrompt(mode, String(body.concept || ''), String(body.space || ''), !!ref) },
    { inline_data: { mime_type: body.image.mime, data: body.image.data } }];
  if (ref) parts.push({ inline_data: { mime_type: ref.mime, data: ref.data } });

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let r, j;
  try {
    r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(MODEL) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: Object.assign({ responseModalities: ['IMAGE'], temperature: 0.4, seed: 20261218 },
          SIZED ? { imageConfig: Object.assign({ imageSize: SIZE }, ratioOf(+body.w, +body.h) ? { aspectRatio: ratioOf(+body.w, +body.h) } : {}) } : {})
      }),
      signal: ctl.signal
    });
    j = await r.json().catch(() => ({}));
  } catch (e) {
    clearTimeout(timer);
    return bad(res, 504, 'TIMEOUT', 'AI 응답이 늦어지고 있습니다.');
  }
  clearTimeout(timer);

  if (!r.ok) {
    /* 결제 미연결·무료 한도 0 → '요청이 많다'가 아니라 'AI 연결 전'으로 정직하게 (화면은 표준 실사 비교로) */
    const em = String((j.error && j.error.message) || '');
    if (r.status === 429 && /quota|billing|limit: 0/i.test(em)) return bad(res, 503, 'NO_KEY', 'AI 변환 연결 전입니다 (구글 결제·한도 미설정).');
    const st = r.status === 429 ? 429 : 502;
    return bad(res, st, r.status === 429 ? 'BUSY' : 'UPSTREAM', r.status === 429 ? '지금 요청이 많습니다. 잠시 후 다시 시도해 주세요.' : 'AI 변환에 실패했습니다.');
  }
  if (j.promptFeedback && j.promptFeedback.blockReason) return bad(res, 422, 'BLOCKED', '이 사진은 변환할 수 없습니다. 다른 사진으로 시도해 주세요.');
  const cand = (j.candidates || [])[0] || {};
  const img = ((cand.content || {}).parts || []).map(p => p.inlineData || p.inline_data).find(Boolean);
  if (!img || !img.data) {
    const blocked = /SAFETY|PROHIBITED|BLOCK/i.test(cand.finishReason || '');
    return bad(res, blocked ? 422 : 502, blocked ? 'BLOCKED' : 'EMPTY', blocked ? '이 사진은 변환할 수 없습니다. 다른 사진으로 시도해 주세요.' : 'AI가 이미지를 만들지 못했습니다. 다시 시도해 주세요.');
  }
  /* 2K 결과는 PNG 수 MB — WebP(긴 변 2048, q86)로 줄여 응답 한도 안에 넣는다 */
  const small = await IMG.toWebp(img.data, 2048, 86);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ image: small ? 'data:image/webp;base64,' + small : 'data:' + (img.mimeType || img.mime_type || 'image/png') + ';base64,' + img.data, model: MODEL }));
};

module.exports.config = { maxDuration: 120 };
module.exports.buildPrompt = buildPrompt;
