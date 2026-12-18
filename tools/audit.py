import asyncio, json, sys, io
from playwright.async_api import async_playwright
from PIL import Image, ImageChops
import os, pathlib
# 사용법: python3 tools/audit.py <단지번호 1~5>  → qa/audit_r<번호>.json
URL=pathlib.Path('index.html').resolve().as_uri()
CHROME=os.environ.get('CHROME_PATH')
def diff(a,b):
    import numpy as np
    A=np.asarray(Image.open(io.BytesIO(a)).convert('RGB').resize((466,418)),dtype=np.int16); B=np.asarray(Image.open(io.BytesIO(b)).convert('RGB').resize((466,418)),dtype=np.int16)
    d=np.abs(A-B).max(axis=2)
    return [round(float((d>6).mean()),4), round(float((d>20).mean()),4), round(float(d.mean()),2)]
async def run(idx):
    out=[]
    async with async_playwright() as p:
        b=await p.chromium.launch(**({'executable_path':CHROME} if CHROME else {}),args=['--allow-file-access-from-files'])
        pg=await b.new_page(viewport={'width':1400,'height':900})
        errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.getElementById('introCta').click()"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.getElementById('addrBtn').click()"); await pg.wait_for_timeout(400)
        await pg.evaluate(f"document.querySelector('[data-addr-idx=\"{idx}\"]').click()"); await pg.wait_for_timeout(400)
        await pg.evaluate("document.getElementById('planYes').click()"); await pg.wait_for_timeout(1200)
        await pg.add_style_tag(content='#livePlan,#gapNote,.loupe,.loupe-pin,.loupe-link,#sweep,#applyToast,#nightTag{visibility:hidden!important} *{transition:none!important;animation:none!important}')
        await pg.evaluate("window.scrollTo(0,0)")
        house=await pg.evaluate("(document.querySelector('.plate')||document.body).innerText.slice(0,60)")
        tabs=await pg.evaluate("[...document.querySelectorAll('.tab[data-tab]')].filter(t=>!t.hidden&&t.offsetParent).map(t=>t.dataset.tab)")
        clip=await pg.evaluate("(r=>({x:r.x,y:r.y,width:r.width,height:r.height}))(document.getElementById('frame').getBoundingClientRect())")
        shot=lambda: pg.screenshot(clip=clip, animations='disabled', timeout=8000)
        tot=lambda: pg.evaluate("(document.querySelector('.lp-foot strong')||{}).textContent||''")
        for tab in tabs:
            await pg.evaluate(f"document.querySelector('.tab[data-tab=\"{tab}\"]').click()"); await pg.wait_for_timeout(700)
            sws=await pg.evaluate("""[...document.querySelectorAll('.sw[data-set]')].filter(e=>e.closest('[hidden]')==null && getComputedStyle(e).display!='none').map(e=>[e.dataset.set,e.dataset.val,(e.querySelector('.nm')||{}).textContent||''])""")
            seen=set()
            for cat,val,nm in sws:
                if (cat,val) in seen: continue
                seen.add((cat,val))
                sel=f'.sw[data-set="{cat}"][data-val="{val}"]'
                on=await pg.evaluate(f"(e=>e&&(e.classList.contains('on')||e.getAttribute('aria-pressed')==='true'))(document.querySelector('{sel}'))")
                if on: continue
                try:
                  a=await shot(); t0=await tot()
                  await pg.evaluate(f"document.querySelector('{sel}').click()"); await pg.wait_for_timeout(380)
                  bb=await shot(); t1=await tot()
                except Exception as ex:
                  out.append(dict(tab=tab,cat=cat,val=val,name=nm,err=str(ex)[:80])); continue
                out.append(dict(house=house,tab=tab,cat=cat,val=val,name=nm,vis=diff(a,bb),price=(t0!=t1),t0=t0,t1=t1))
        out.append(dict(errors=errs))
        await b.close()
    return out
idx=int(sys.argv[1])
r=asyncio.run(run(idx)); json.dump(r,open(f'qa/audit_r{idx}.json','w'),ensure_ascii=False)
print(idx,len(r))
