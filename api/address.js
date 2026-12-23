/* 미리하우스 — 우리집 주소·단지 검색 (STEP 02)
 *
 *   GET /api/address?q=포레나광교                       → 도로명주소 API로 단지·주소 검색 (공동주택 위주)
 *   GET /api/address?units=1&admCd=..&bun=..&ji=..       → 국토부 건축HUB 건축물대장으로 그 단지의 전용면적(평형) 목록 + 사용승인 연도
 *
 * 환경 변수
 *   JUSO_API_KEY   필수(검색). business.juso.go.kr → 도로명주소 검색 API 승인키 (운영용)
 *   BLD_API_KEY    선택(평형). data.go.kr → '국토교통부_건축HUB_건축물대장정보 서비스' 활용신청 → 일반 인증키(Decoding)
 *   BLD_API_BASE   선택. 기본 https://apis.data.go.kr/1613000/BldRgstHubService
 *
 * 규칙(mirihouse-ai-flow 3-1): 비주거 제외 · 결과 7일 캐시 · 결과가 없으면 지어내지 않고 평면도 업로드로 보낸다.
 * 국토부 API는 세대 평면도 그림을 주지 않는다 — 면적·연도까지만 쓴다.
 */
'use strict';
const C = require('./_lib/common');

const WEEK = 'public, max-age=600, s-maxage=604800, stale-while-revalidate=86400';
const BLD_BASE = () => (process.env.BLD_API_BASE || 'https://apis.data.go.kr/1613000/BldRgstHubService').replace(/\/+$/, '');

function typeOfArea(a) {
  if (a < 52) return 'p10';
  if (a < 72) return 'p20';
  if (a < 100) return 'p30';
  if (a < 125) return 'p40';
  return 'p50';
}
function keyParam(k) { return /%/.test(k) ? k : encodeURIComponent(k); }
function asList(x) { return !x ? [] : Array.isArray(x) ? x : [x]; }

async function getJson(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms || 8000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    const text = await r.text();
    clearTimeout(t);
    if (!r.ok) throw new Error('http ' + r.status);
    try { return JSON.parse(text); } catch (e) { throw new Error('not json'); }
  } catch (e) { clearTimeout(t); throw e; }
}

async function search(q) {
  const url = 'https://business.juso.go.kr/addrlink/addrLinkApi.do?resultType=json&currentPage=1&countPerPage=20' +
    '&confmKey=' + encodeURIComponent(process.env.JUSO_API_KEY) + '&keyword=' + encodeURIComponent(q);
  const j = await getJson(url);
  const common = (j.results && j.results.common) || {};
  if (common.errorCode && common.errorCode !== '0') {
    const e = new Error('juso ' + common.errorCode); e.code = common.errorCode; e.msg = common.errorMessage; throw e;
  }
  const seen = {};
  return asList(j.results && j.results.juso)
    .filter(x => x.bdKdcd === '1' || (x.bdNm && x.bdNm.trim()))   // 공동주택 또는 건물명이 있는 곳만
    .map(x => ({
      id: x.bdMgtSn,
      name: (x.bdNm || '').trim() || x.roadAddrPart1,
      road: x.roadAddrPart1 || x.roadAddr,
      jibun: x.jibunAddr,
      sido: x.siNm, sgg: x.sggNm, emd: x.emdNm,
      admCd: x.admCd, bun: x.lnbrMnnm, ji: x.lnbrSlno, mt: x.mtYn === '1' ? 1 : 0,
      apt: x.bdKdcd === '1'
    }))
    .filter(x => { const k = x.admCd + '-' + x.bun + '-' + x.ji; if (seen[k]) return false; seen[k] = 1; return true; })
    .slice(0, 10);
}

async function units(admCd, bun, ji, mt) {
  const key = keyParam(process.env.BLD_API_KEY);
  const base = BLD_BASE() + '/{op}?_type=json&serviceKey=' + key +
    '&sigunguCd=' + admCd.slice(0, 5) + '&bjdongCd=' + admCd.slice(5, 10) +
    '&platGbCd=' + (mt ? '1' : '0') + '&bun=' + String(bun).padStart(4, '0') + '&ji=' + String(ji || 0).padStart(4, '0');
  const counts = {};
  for (let page = 1; page <= 6; page++) {
    const j = await getJson(base.replace('{op}', 'getBrExposPubuseAreaInfo') + '&numOfRows=1000&pageNo=' + page, 9000);
    const body = (j.response && j.response.body) || {};
    const items = asList(body.items && body.items.item);
    items.forEach(it => {
      if (String(it.exposPubuseGbCd) !== '1') return;                       // 전유 부분만
      if (it.mainPurpsCdNm && !/주택|아파트|오피스텔/.test(it.mainPurpsCdNm)) return; // 비주거 제외
      const a = Math.round(parseFloat(it.area) * 100) / 100;
      if (!(a >= 20 && a <= 330)) return;
      const k = a.toFixed(2);
      counts[k] = counts[k] || {};
      counts[k][(it.dongNm || '') + '|' + (it.hoNm || '')] = 1;               // 같은 호의 전유 여러 줄은 한 번만
    });
    const total = parseInt(body.totalCount, 10) || 0;
    if (!items.length || page * 1000 >= total) break;
  }
  const list = Object.keys(counts).map(k => ({ area: +k, count: Object.keys(counts[k]).length, type: typeOfArea(+k) }))
    .filter(u => u.count >= 2 || Object.keys(counts).length <= 3)              // 상가·관리실 같은 한두 개짜리 제외
    .sort((a, b) => a.area - b.area)
    .slice(0, 12);

  let useYear = null;
  try {
    const t = await getJson(base.replace('{op}', 'getBrTitleInfo') + '&numOfRows=100&pageNo=1', 8000);
    const days = asList(t.response && t.response.body && t.response.body.items && t.response.body.items.item)
      .map(x => String(x.useAprDay || '')).filter(d => /^\d{8}$/.test(d)).sort();
    if (days.length) useYear = parseInt(days[0].slice(0, 4), 10);
  } catch (e) { /* 연도는 없어도 된다 */ }
  return { units: list, useYear };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return C.send(res, 405, { error: 'METHOD' });
  const q = C.query(req);

  if (q.units) {
    if (!process.env.BLD_API_KEY) return C.send(res, 200, { error: 'NO_KEY', units: [] });
    const admCd = String(q.admCd || ''), bun = String(q.bun || ''), ji = String(q.ji || '0');
    if (!/^\d{10}$/.test(admCd) || !/^\d{1,4}$/.test(bun) || !/^\d{1,4}$/.test(ji)) return C.send(res, 200, { error: 'PARAM', units: [] });
    try {
      const r = await units(admCd, bun, ji, q.mt === '1');
      return C.send(res, 200, r, { 'Cache-Control': WEEK });
    } catch (e) {
      return C.send(res, 200, { error: 'UPSTREAM', units: [], message: '건축물대장 조회가 잠시 안 돼요.' });
    }
  }

  const kw = String(q.q || '').trim().replace(/[%=><\[\]]/g, '').slice(0, 60);
  if (!process.env.JUSO_API_KEY) return C.send(res, 200, { error: 'NO_KEY', items: [] });
  if (kw.replace(/\s/g, '').length < 2) return C.send(res, 200, { items: [] });
  try {
    const items = await search(kw);
    return C.send(res, 200, { items }, { 'Cache-Control': WEEK });
  } catch (e) {
    return C.send(res, 200, { error: 'UPSTREAM', items: [], message: '주소 검색이 잠시 안 돼요.' });
  }
};

module.exports.typeOfArea = typeOfArea;
