// 로컬 테스트 서버: 정적 파일 + /api/miri-render (실제 핸들러, Gemini 호출은 MOCK으로 대체)
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT='/home/user/miri_house', MODE=process.env.MOCK||'none';
const sharpish=null;
const realFetch=global.fetch;
let upstreamImg=null; // base64 to return
global.fetch=async(url,opt)=>{
  if(!String(url).includes('generativelanguage')) return realFetch(url,opt);
  const body=JSON.parse(opt.body); global.__lastPrompt=body.contents[0].parts[0].text; global.__nparts=body.contents[0].parts.length;
  if(MODE==='slow') await new Promise(r=>setTimeout(r,12000));
  const inImg=body.contents[0].parts[1].inline_data;
  let out = MODE==='bad' ? fs.readFileSync(ROOT+'/images/concept-japandi-bath.webp').toString('base64') : inImg.data;
  let mime = MODE==='bad' ? 'image/webp' : inImg.mime_type;
  if(MODE==='block') return {ok:true,status:200,json:async()=>({promptFeedback:{blockReason:'SAFETY'}})};
  return {ok:true,status:200,json:async()=>({candidates:[{content:{parts:[{inlineData:{mimeType:mime,data:out}}]}}]})};
};
if(MODE!=='nokey') process.env.GEMINI_API_KEY='test';
const handler=require(ROOT+'/api/miri-render.js');
const types={'.html':'text/html; charset=utf-8','.webp':'image/webp','.js':'text/javascript','.png':'image/png','.jpg':'image/jpeg'};
http.createServer((req,res)=>{
  if(req.url.startsWith('/api/miri-render')){ if(MODE==='static'){res.statusCode=404;return res.end('nf');} return handler(req,res).catch(e=>{console.error(e);res.statusCode=500;res.end('{}');}); }
  if(req.url==='/__prompt'){res.end(JSON.stringify({p:global.__lastPrompt,n:global.__nparts}));return;}
  let p=decodeURIComponent(req.url.split('?')[0]); if(p==='/')p='/index.html';
  const f=path.join(ROOT,p); if(!f.startsWith(ROOT)||!fs.existsSync(f)){res.statusCode=404;return res.end();}
  res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream'); fs.createReadStream(f).pipe(res);
}).listen(+process.env.PORT);
