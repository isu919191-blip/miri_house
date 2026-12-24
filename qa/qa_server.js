// 로컬 테스트 서버: 정적 파일 + api/* (실제 핸들러). 바깥 API(Gemini·카카오·도로명주소·건축HUB·Supabase)는 전부 MOCK.
//   MOCK=none|slow|bad|block|nokey|static  — 사진 AI 응답 흉내
//   KEYS=all|none                           — all: 카카오·주소·건축HUB·Supabase 키가 있는 것처럼 / none: 키 없음(정적과 같은 동작)
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..'), MODE=process.env.MOCK||'none', KEYS=process.env.KEYS||'none';
const realFetch=global.fetch;
const DB={user:{},usage:{}}; // Supabase 흉내
const J=(o,st)=>({ok:(st||200)<400,status:st||200,json:async()=>o,text:async()=>JSON.stringify(o)});
global.fetch=async(url,opt)=>{
  url=String(url); opt=opt||{};
  if(url.includes('generativelanguage')){
    const body=JSON.parse(opt.body); global.__lastPrompt=body.contents[0].parts[0].text; global.__nparts=body.contents[0].parts.length;
    if(MODE==='slow') await new Promise(r=>setTimeout(r,12000));
    const inImg=body.contents[0].parts[1].inline_data;
    let out = MODE==='bad' ? fs.readFileSync(ROOT+'/images/concept-japandi-bath.webp').toString('base64') : inImg.data;
    let mime = MODE==='bad' ? 'image/webp' : inImg.mime_type;
    if(MODE==='block') return J({promptFeedback:{blockReason:'SAFETY'}});
    return J({candidates:[{content:{parts:[{inlineData:{mimeType:mime,data:out}}]}}]});
  }
  if(url.startsWith('https://kauth.kakao.com/oauth/token')) return J(String(opt.body).includes('code=GOOD')?{access_token:'AT'}:{error:'invalid_grant'},String(opt.body).includes('code=GOOD')?200:400);
  if(url.startsWith('https://kapi.kakao.com/v2/user/me')) return J({id:4242,kakao_account:{profile:{nickname:'테스트'}}});
  if(url.startsWith('https://business.juso.go.kr/')){
    const kw=decodeURIComponent((url.match(/keyword=([^&]*)/)||[])[1]||'');
    const juso=/광교|포레나/.test(kw)?[
      {roadAddr:'경기도 수원시 영통구 광교호수공원로 300 (하동, 포레나 광교)',roadAddrPart1:'경기도 수원시 영통구 광교호수공원로 300',jibunAddr:'경기도 수원시 영통구 하동 1020',admCd:'4111710700',lnbrMnnm:'1020',lnbrSlno:'0',mtYn:'0',bdNm:'포레나 광교',bdKdcd:'1',siNm:'경기도',sggNm:'수원시 영통구',emdNm:'하동',bdMgtSn:'A1'},
      {roadAddr:'경기도 수원시 영통구 광교중앙로 1',roadAddrPart1:'경기도 수원시 영통구 광교중앙로 1',jibunAddr:'경기도 수원시 영통구 하동 1',admCd:'4111710700',lnbrMnnm:'1',lnbrSlno:'0',mtYn:'0',bdNm:'',bdKdcd:'0',bdMgtSn:'A2'},
      {roadAddr:'경기도 수원시 영통구 광교로 99 (광교 테스트빌)',roadAddrPart1:'경기도 수원시 영통구 광교로 99',jibunAddr:'경기도 수원시 영통구 이의동 99',admCd:'4111710300',lnbrMnnm:'99',lnbrSlno:'0',mtYn:'0',bdNm:'광교 테스트빌',bdKdcd:'1',bdMgtSn:'A3'}
    ]:[];
    return J({results:{common:{errorCode:'0'},juso}});
  }
  if(url.startsWith('https://apis.data.go.kr/')){
    if(url.includes('getBrTitleInfo')) return J({response:{body:{items:{item:[{useAprDay:'20210630'},{useAprDay:'20210715'}]}}}});
    if(url.includes('bun=0099')) return J({response:{body:{items:'',totalCount:0}}}); // 평형 정보 없는 단지
    const item=[];
    for(let i=0;i<40;i++){item.push({exposPubuseGbCd:'1',area:i%3?'84.58':'59.97',dongNm:'101',hoNm:(100+i)+'',mainPurpsCdNm:'공동주택'});item.push({exposPubuseGbCd:'2',area:'30.1',dongNm:'101',hoNm:(100+i)+''});}
    item.push({exposPubuseGbCd:'1',area:'25.3',dongNm:'상가',hoNm:'1',mainPurpsCdNm:'제2종근린생활시설'});
    return J({response:{body:{items:{item},totalCount:item.length}}});
  }
  if(url.includes('.supabase.co/rest/v1/')){
    const p=url.split('/rest/v1/')[1];
    if(p.startsWith('rpc/miri_bump')){const b=JSON.parse(opt.body),k=b.p_key+'|'+b.p_day;DB.usage[k]=(DB.usage[k]||0)+1;return J(DB.usage[k]);}
    if(p.startsWith('miri_user_data')){
      if((opt.method||'GET')==='GET'){const id=decodeURIComponent((p.match(/user_id=eq\.([^&]*)/)||[])[1]||'');return J(DB.user[id]?[DB.user[id]]:[]);}
      const rows=JSON.parse(opt.body);rows.forEach(r=>DB.user[r.user_id]=r);return {ok:true,status:201,json:async()=>null,text:async()=>''};
    }
  }
  return realFetch(url,opt);
};
if(MODE!=='nokey') process.env.GEMINI_API_KEY='test';
if(KEYS==='all'){
  Object.assign(process.env,{UPSCALE_TOKEN:'qa-upscale-token-123456',KAKAO_REST_KEY:'test-rest',SESSION_SECRET:'qa-secret-qa-secret-qa-secret-1234',JUSO_API_KEY:'test',BLD_API_KEY:'test',SUPABASE_URL:'https://qa.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test'});
}
const H={render:require(ROOT+'/api/miri-render.js'),auth:require(ROOT+'/api/auth/[a].js'),address:require(ROOT+'/api/address.js'),store:require(ROOT+'/api/store.js'),upscale:require(ROOT+'/api/upscale.js')};
const types={'.html':'text/html; charset=utf-8','.webp':'image/webp','.js':'text/javascript','.png':'image/png','.jpg':'image/jpeg'};
http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x'), q={}; u.searchParams.forEach((v,k)=>q[k]=v);
  // 카카오 동의 화면 주소를 로컬 흉내(/__kakao)로 바꿔 바깥으로 나가지 않게 한다
  const sh=res.setHeader.bind(res); res.setHeader=(k,v)=>sh(k,(String(k).toLowerCase()==='location'&&typeof v==='string')?v.replace('https://kauth.kakao.com/oauth/authorize','/__kakao'):v);
  const run=(h)=>{req.query=q;return Promise.resolve(h(req,res)).catch(e=>{console.error(e);res.statusCode=500;res.end('{}');});};
  if(u.pathname.startsWith('/api/miri-render')){ if(MODE==='static'){res.statusCode=404;return res.end('nf');} return run(H.render); }
  if(MODE==='static'&&u.pathname.startsWith('/api/')){res.statusCode=404;return res.end('nf');}
  if(u.pathname.startsWith('/api/auth/')){q.a=u.pathname.split('/')[3];return run(H.auth);}
  if(u.pathname==='/api/address') return run(H.address);
  if(u.pathname==='/api/store') return run(H.store);
  if(u.pathname==='/api/upscale') return run(H.upscale);
  if(u.pathname==='/__prompt'){res.end(JSON.stringify({p:global.__lastPrompt,n:global.__nparts}));return;}
  if(u.pathname==='/__db'){res.end(JSON.stringify(DB));return;}
  // 카카오 동의 화면 흉내: 바로 callback 으로 돌려보낸다
  if(u.pathname==='/__kakao'){const st=q.state;res.statusCode=302;res.setHeader('Location','/api/auth/callback?code=GOOD&state='+encodeURIComponent(st));return res.end();}
  let p=decodeURIComponent(u.pathname); if(p==='/')p='/index.html';
  const f=path.join(ROOT,p); if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.statusCode=404;return res.end();}
  res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream'); fs.createReadStream(f).pipe(res);
}).listen(+process.env.PORT);
