/* 미리하우스 — 카카오 1초 로그인
 *
 *   GET /api/auth/login?ret=photo|note|measure  → 카카오 동의 화면으로 보낸다
 *   GET /api/auth/callback                      → 카카오가 돌려보내는 곳. 세션 쿠키를 굽고 앱으로 돌아간다
 *   GET /api/auth/me                            → { user, ready:{ kakao, store } }
 *   GET /api/auth/logout                        → 쿠키 삭제 후 앱으로
 *
 * 환경 변수
 *   KAKAO_REST_KEY        필수. 카카오 디벨로퍼스 → 내 애플리케이션 → 앱 키 → REST API 키
 *   KAKAO_CLIENT_SECRET   선택. 카카오 로그인 → 보안 → Client Secret 을 '사용함'으로 켰을 때만
 *   SESSION_SECRET        필수. 32자 이상 난수
 *   카카오 Redirect URI 등록값: https://<배포 주소>/api/auth/callback
 *
 * 받는 정보는 카카오 회원번호와 닉네임뿐이다. 전화번호·이메일은 요청하지 않는다.
 */
'use strict';
const crypto = require('crypto');
const C = require('../_lib/common');

const RETS = ['photo', 'note', 'measure', 'home'];
function ready() { return !!(process.env.KAKAO_REST_KEY && process.env.SESSION_SECRET); }
function back(req, q) { return C.origin(req) + '/?' + q; }

module.exports = async function handler(req, res) {
  const q = C.query(req);
  const a = String(q.a || (req.url.match(/\/api\/auth\/([a-z]+)/) || [])[1] || '');
  if (req.method !== 'GET') return C.send(res, 405, { error: 'METHOD' });

  if (a === 'me') {
    return C.send(res, 200, { user: C.getUser(req), ready: { kakao: ready(), store: ready() && C.supaReady() } });
  }

  if (a === 'logout') {
    return C.redirect(res, back(req, 'login=out'), [C.clearCookie(req, 'miri_s')]);
  }

  if (a === 'login') {
    if (!ready()) return C.redirect(res, back(req, 'login=off'));
    const ret = RETS.indexOf(q.ret) >= 0 ? q.ret : 'home';
    const nonce = crypto.randomBytes(16).toString('hex');
    const url = 'https://kauth.kakao.com/oauth/authorize?response_type=code' +
      '&client_id=' + encodeURIComponent(process.env.KAKAO_REST_KEY) +
      '&redirect_uri=' + encodeURIComponent(C.origin(req) + '/api/auth/callback') +
      '&state=' + encodeURIComponent(nonce + '.' + ret);
    return C.redirect(res, url, [C.cookieStr(req, 'miri_st', nonce, 600)]);
  }

  if (a === 'callback') {
    if (!ready()) return C.redirect(res, back(req, 'login=off'));
    const [nonce, ret0] = String(q.state || '').split('.');
    const ret = RETS.indexOf(ret0) >= 0 ? ret0 : 'home';
    const clear = C.clearCookie(req, 'miri_st');
    if (q.error) return C.redirect(res, back(req, 'login=cancel&ret=' + ret), [clear]);
    if (!q.code || !nonce || C.cookies(req).miri_st !== nonce) return C.redirect(res, back(req, 'login=fail&ret=' + ret), [clear]);
    try {
      const form = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env.KAKAO_REST_KEY,
        redirect_uri: C.origin(req) + '/api/auth/callback',
        code: String(q.code)
      });
      if (process.env.KAKAO_CLIENT_SECRET) form.set('client_secret', process.env.KAKAO_CLIENT_SECRET);
      const tr = await fetch('https://kauth.kakao.com/oauth/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: form.toString()
      });
      const tok = await tr.json().catch(() => ({}));
      if (!tr.ok || !tok.access_token) throw new Error('token');
      const ur = await fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: 'Bearer ' + tok.access_token } });
      const me = await ur.json().catch(() => ({}));
      if (!ur.ok || !me.id) throw new Error('me');
      const prof = (me.kakao_account && me.kakao_account.profile) || {};
      const nick = String(prof.nickname || (me.properties && me.properties.nickname) || '').slice(0, 20);
      const user = { id: 'k' + me.id, nick };
      return C.redirect(res, back(req, 'login=ok&ret=' + ret), [clear, C.sessionCookie(req, user)]);
    } catch (e) {
      return C.redirect(res, back(req, 'login=fail&ret=' + ret), [clear]);
    }
  }

  return C.send(res, 404, { error: 'NOT_FOUND' });
};
