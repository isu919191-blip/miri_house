/* 미리하우스 — 내 견적·현장 노트 저장 (카카오 로그인 사용자만)
 *
 *   GET  /api/store           → { data: {키: 값}, updatedAt } — 이 계정에 저장된 화면 상태
 *   POST /api/store {data}    → 저장(덮어쓰기)
 *
 * 저장 대상은 앱이 이 기기에 저장하던 값(평형·자재·옵션 선택, 현장 노트 확인·메모, A/S 접수, 결제 전 확인)이다.
 * 금액은 저장하지 않는다 — 금액은 언제나 prices 기준으로 다시 계산한다.
 * 테이블은 docs/supabase.sql 로 만든다. RLS를 켜고 정책을 두지 않아 service_role(이 서버)만 읽고 쓴다.
 */
'use strict';
const C = require('./_lib/common');

const MAX_BYTES = 900 * 1024;
const KEY_OK = /^(cfg2_|mn_|heel_spec$)/;

function clean(data) {
  const out = {};
  if (!data || typeof data !== 'object') return out;
  Object.keys(data).slice(0, 2000).forEach(k => {
    if (KEY_OK.test(k) && typeof data[k] === 'string') out[k] = data[k];
  });
  return out;
}

module.exports = async function handler(req, res) {
  if (!C.supaReady()) return C.send(res, 200, { error: 'NO_STORE', message: '저장소 연결 전입니다.' });
  const user = C.getUser(req);
  if (!user) return C.send(res, 200, { error: 'LOGIN', message: '카카오 로그인 후 저장할 수 있어요.' });

  try {
    if (req.method === 'GET') {
      const rows = await C.supa('miri_user_data?select=data,updated_at&user_id=eq.' + encodeURIComponent(user.id));
      const row = (rows || [])[0];
      return C.send(res, 200, { data: row ? row.data : null, updatedAt: row ? row.updated_at : null });
    }
    if (req.method === 'POST') {
      let body;
      try { body = await C.readBody(req, MAX_BYTES + 4096); } catch (e) { return C.send(res, 200, { error: 'BODY', message: '저장할 내용이 너무 커요.' }); }
      const data = clean(body.data);
      if (Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) return C.send(res, 200, { error: 'BODY', message: '저장할 내용이 너무 커요.' });
      const now = new Date().toISOString();
      await C.supa('miri_user_data?on_conflict=user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: [{ user_id: user.id, nick: user.nick, data, updated_at: now }]
      });
      return C.send(res, 200, { ok: true, updatedAt: now });
    }
    return C.send(res, 405, { error: 'METHOD' });
  } catch (e) {
    return C.send(res, 200, { error: 'STORE', message: '저장소에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }
};
