// 미리하우스 전수 QA — 3뷰포트 × 컨셉5 × 평형5 × 전 공간 × 낮/밤 + 34평 전 자재 카드 + 주요 버튼
const {chromium}=require('playwright');const crypto=require('crypto');const fs=require('fs');
const OUT=process.env.QA_OUT||'/home/user/miri_house/qa/2026-12-18-full';
const VPS0=[['small-320',320,700],['mobile-402',402,874],['desktop-1280',1280,860]];
const VPS=(process.env.SWONLY?VPS0.filter(v=>v[1]<900):VPS0).filter(v=>!process.env.VP||v[0]===process.env.VP);
const CONCEPTS=['rental','japandi','hotel','white','value'];const TYPES=['p10','p20','p30','p40','p50'];
const BANNED=['VAT 별도','부가세 별도','싸구려','50평+','+세금'];
const num=s=>{if(!s)return NaN;s=s.replace(/[^0-9,\-]/g,'').replace(/,/g,'');return s===''?NaN:+s;};
(async()=>{
const R={blocked:[],clicks:0,console:[],pageerror:[],reqfail:[],broken:[],overflow:[],unresponsive:[],price:[],banned:[],missing:[],night:[],imgchange:[],big:[],rentalTabs:[],cards:{},totals:{}};
const b=await chromium.launch();
for(const [vn,w,h] of VPS){
 const p=await b.newPage({viewport:{width:w,height:h}});
 p.on('console',m=>{if(m.type()==='error')R.console.push(vn+' '+m.text())});
 p.on('pageerror',e=>R.pageerror.push(vn+' '+e.message));
 p.on('requestfailed',r=>R.reqfail.push(vn+' '+r.url().slice(0,80)));
 p.on('response',r=>{if(r.status()>=400)R.reqfail.push(vn+' '+r.status()+' '+r.url().slice(0,80))});
 await p.goto('http://localhost:8102/',{waitUntil:'load'});await p.waitForTimeout(900);

 const safeClick=async(sel,label)=>{
   const blk=await p.evaluate(sel=>{const e=document.querySelector(sel);if(!e)return 'none';e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();const t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return (t&&(t===e||e.contains(t)))?'':(t?(t.id||t.className||t.tagName):'?');},sel);
   if(blk&&blk!=='none'){ if(!R.blocked.find(x=>x.startsWith(vn+' '+sel)))R.blocked.push(vn+' '+sel+' 가림:'+String(blk).slice(0,40)+' @'+label); await p.evaluate(sel=>document.querySelector(sel).click(),sel); } else await p.click(sel);
 };
 const hashFrame=async()=>{const e=await p.$('#frame');const buf=await e.screenshot({animations:'disabled'});return crypto.createHash('md5').update(buf).digest('hex');};
 const check=async(label)=>{const r=await p.evaluate(()=>({broken:[...document.images].filter(i=>i.complete&&i.getAttribute('src')&&i.naturalWidth===0&&i.offsetParent).map(i=>i.src.slice(-50)),ow:document.documentElement.scrollWidth-innerWidth,big:[...document.images].filter(i=>i.naturalWidth>1440&&i.offsetParent).map(i=>i.src.slice(-40)+':'+i.naturalWidth)}));
   r.broken.forEach(x=>R.broken.push(label+' '+x)); if(r.ow>0)R.overflow.push(label+' '+r.ow+'px'); r.big.forEach(x=>R.big.push(label+' '+x));};
 // 첫 화면
 await check(vn+'/intro'); await p.screenshot({path:`${OUT}/${vn}-intro.png`});
 if(vn==='mobile-402'){ R.cards=await p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#cptRow > *')].map((e,i)=>[['rental','japandi','hotel','white','value'][i],e.innerText.split('\n').pop()]))); }
 if(!process.env.SWONLY) for(const c of CONCEPTS)for(const t of TYPES){
  await p.evaluate(([c,t])=>window.miriApplyConcept(c,t),[c,t]); await p.waitForTimeout(350); R.clicks++;
  const q=await p.evaluate(()=>({tot:document.getElementById('qTotal').textContent,sub:document.getElementById('bkSubtotal').textContent,grand:document.getElementById('bkGrand').textContent,rows:[...document.querySelectorAll('#bkRows .bkr .v')].map(e=>e.textContent)}));
  const tot=num(q.tot),grand=num(q.grand),sub=num(q.sub),rs=q.rows.map(num).filter(x=>!isNaN(x)).reduce((a,b)=>a+b,0);
  if(!(tot>0)||isNaN(tot)||tot!==grand) R.price.push(`${vn} ${c} ${t} 총액 ${q.tot} vs 합계 ${q.grand}`);
  if(Math.abs(rs-sub)>q.rows.length) R.price.push(`${vn} ${c} ${t} 라인합 ${rs} vs 소계 ${sub}`);
  if(vn==='mobile-402') R.totals[c+t]={tot:q.tot,sub:q.sub,rowsum:rs};
  const tabs=await p.$$eval('.tab[data-tab]',a=>a.filter(x=>x.offsetParent&&!x.hidden).map(x=>x.dataset.tab));
  if(c==='rental') R.rentalTabs.push(t+':'+tabs.join(','));
  for(const tb of tabs){
   const h0=await hashFrame(); await safeClick('.tab[data-tab="'+tb+'"]',c+'/'+t); R.clicks++; await p.waitForTimeout(500);
   const h1=await hashFrame();
   // 낮 → 밤 → 낮
   await safeClick('#nightBtn',c+'/'+t+'/'+tb); R.clicks++; await p.waitForTimeout(700); const hn=await hashFrame();
   const nl=await p.evaluate(()=>document.getElementById('nightLabel').textContent);
   if(hn===h1) R.night.push(`${vn} ${c} ${t} ${tb} 밤 전환 무변화`);
   await safeClick('#nightBtn',c+'/'+t+'/'+tb); R.clicks++; await p.waitForTimeout(500);
   await check(`${vn}/${c}/${t}/${tb}`);
   if(t==='p30'&&c==='japandi') await p.screenshot({path:`${OUT}/${vn}-34-${c}-${tb}.png`});
  }
 }
 await p.keyboard.press('Escape'); await p.waitForTimeout(300);
 // 34평 · 전 자재 카드 클릭 (컨셉 실속형 기준)
 await p.evaluate(()=>window.miriApplyConcept('value','p30')); await p.waitForTimeout(400);
 const tabs=await p.$$eval('.tab[data-tab]',a=>a.filter(x=>x.offsetParent&&!x.hidden).map(x=>x.dataset.tab));
 for(const tb of tabs){
  await safeClick('.tab[data-tab="'+tb+'"]','swatch-phase'); await p.waitForTimeout(400);
  // 접힌 자재 묶음을 모두 연다
  await p.evaluate(()=>document.querySelectorAll('.acc').forEach(a=>{if(!a.classList.contains('open')&&a.offsetParent){const btn=a.querySelector('button');btn&&btn.click();}})); await p.waitForTimeout(400);
  const ids=await p.$$eval('.sw[data-set]',a=>a.filter(x=>x.offsetParent).map(x=>x.dataset.set+'|'+x.dataset.val));
  for(const id of ids){
   const [k,v]=id.split('|'); const sel='.sw[data-set="'+k+'"][data-val="'+v+'"]';
   await p.evaluate(sel=>{const e=document.querySelector(sel);const a=e&&e.closest('.acc');if(a&&!a.classList.contains('open')){const h=a.querySelector('.acc-head');h&&h.click();}},sel); await p.waitForTimeout(120);
   const s=await p.$(sel); if(!s||!(await s.isVisible())){R.blocked.push(vn+' '+id+' 안 보임'); continue;}
   const isOn=e=>e.classList.contains('on')||e.getAttribute('aria-pressed')==='true'||e.getAttribute('aria-checked')==='true'||e.getAttribute('aria-selected')==='true';
   const already=await s.evaluate(isOn);
   const before=await p.evaluate(()=>document.getElementById('qTotal').textContent);
   const hb=await hashFrame();
   await s.evaluate(e=>{e.scrollIntoView({block:'start'});const v=document.getElementById('viewer').getBoundingClientRect();const ph=document.querySelector('.panel-head');const top=Math.max(v.bottom,ph?ph.getBoundingClientRect().bottom:0)+8;window.scrollBy(0,e.getBoundingClientRect().top-top);}); await p.waitForTimeout(120); const nm=await s.$('.nm'); await (nm||s).click({timeout:3000}).catch(e=>R.blocked.push(vn+' '+id+' 클릭불가'));
   R.clicks++; await p.waitForTimeout(400);
   if(await p.isVisible('#infoSheet')){R.blocked.push(vn+' '+id+' 카드 클릭이 상세시트 열림'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);}
   const after=await p.evaluate(()=>document.getElementById('qTotal').textContent);
   const s2=await p.$(sel); const sel2=s2?await s2.evaluate(isOn):false;
   const ha=await hashFrame();
   if(!already && !sel2 && before===after && hb===ha) R.unresponsive.push(`${vn} ${tb} ${id}`);
   if(!already && hb===ha) R.imgchange.push(`${vn} ${tb} ${id}`);
  }
  await check(`${vn}/34/value/${tb}/swatches`);
 }
 // 주요 버튼
 const btns=['#nightBtn','#nightBtn','#wideBtn','#wideBtn'];
 for(const s of btns){ if(await p.$(s)&&await p.isVisible(s)){const hb=await hashFrame();await safeClick(s,'btn');R.clicks++;await p.waitForTimeout(700);const ha=await hashFrame();if(hb===ha)R.unresponsive.push(vn+' '+s);} }
 // 견적서 확인 탭 — 문구 검사
 if(await p.isVisible('#ctaCard')){ await p.click('#ctaCard'); R.clicks++; await p.waitForTimeout(1200);
   const qt=await p.$('[data-card-tab="spec"]'); if(qt){await qt.click();R.clicks++;await p.waitForTimeout(800);}
   await check(vn+'/quote'); await p.screenshot({path:`${OUT}/${vn}-quote.png`});
   const body=await p.evaluate(()=>document.body.innerText);
   BANNED.forEach(x=>{if(body.includes(x))R.banned.push(vn+' '+x)});
   const all=await p.evaluate(()=>document.body.textContent);['추가금 0원','실영수증','차액 100% 환불','무이자 할부','VAT 10% 포함','분위기 참고용'].forEach(x=>{if(!body.includes(x))R.missing.push(vn+' '+x+(all.includes(x)?' (페이지엔 있음·견적 화면에 안 보임)':' (페이지 전체에 없음)'))});
 }
 await p.close();
}
await b.close();
fs.writeFileSync(OUT+(process.env.SWONLY?'/report-swatch-mobile.json':'/report'+(process.env.VP?'-'+process.env.VP:'')+'.json'),JSON.stringify(R,null,1));
const S=k=>Array.isArray(R[k])?R[k].length:'';
console.log('clicks',R.clicks,'console',S('console'),'pageerror',S('pageerror'),'reqfail',S('reqfail'),'broken',S('broken'),'overflow',S('overflow'),'unresp',S('unresponsive'),'price',S('price'),'banned',S('banned'),'missing',S('missing'),'night',S('night'),'blocked',S('blocked'),'imgNoChange',S('imgchange'),'big',S('big'));
})();
