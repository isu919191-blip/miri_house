/* 이미지 줄이기 — 2K AI 결과(PNG 수 MB)를 WebP로 줄여 Vercel 응답 한도(4.5MB) 안에 넣는다.
 * sharp 가 없으면(로컬 정적 테스트 등) 원본을 그대로 돌려준다. */
'use strict';
let sharp = null;
try { sharp = require('sharp'); } catch (e) { sharp = null; }

/* b64 이미지를 긴 변 maxSide 이하 WebP 로. 실패하면 null */
async function toWebp(b64, maxSide, quality) {
  if (!sharp) return null;
  try {
    const out = await sharp(Buffer.from(b64, 'base64'))
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: quality || 86 })
      .toBuffer();
    return out.toString('base64');
  } catch (e) { return null; }
}

/* 정확히 w×h 로 (원본 비율 맞춤) */
async function toWebpExact(b64, w, h, quality) {
  if (!sharp) return null;
  try {
    const out = await sharp(Buffer.from(b64, 'base64')).resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).webp({ quality: quality || 84 }).toBuffer();
    return out.toString('base64');
  } catch (e) { return null; }
}

async function sizeOf(buf) {
  if (!sharp) return null;
  try { const m = await sharp(buf).metadata(); return { w: m.width, h: m.height }; } catch (e) { return null; }
}

module.exports = { toWebp, toWebpExact, sizeOf, ready: () => !!sharp };
