import cv2, numpy as np, base64, re, os, json, time
# 사용법: 원본 사진 폴더(REPO), 소스 HTML(SRC_HTML), 결과 HTML(OUT_HTML), 외부 이미지 폴더(IMG_IN/IMG_OUT)를 맞춘 뒤 실행
# 규칙: CLAUDE.md — 이미지 1440px WebP q84 이하
REPO='originals/images'; TARGET=1440; Q=84
import json as _j
BAD=set(n.split('/')[-1] for d,n in _j.load(open('tools/aspect_mismatch.json')) if d>6)
repo={}
for f in os.listdir(REPO):
    stem=f.rsplit('.',1)[0]; repo.setdefault(stem,[]).append(f)
def load_repo(name):
    if os.path.basename(name) in BAD: return None
    stem=os.path.basename(name).rsplit('.',1)[0]
    best=None
    for f in repo.get(stem,[]):
        im=cv2.imread(os.path.join(REPO,f),cv2.IMREAD_UNCHANGED)
        if im is not None and (best is None or im.shape[1]>best.shape[1]): best=im
    return best
def enhance(im):
    h,w=im.shape[:2]
    alpha=None
    if im.ndim==3 and im.shape[2]==4: alpha=im[:,:,3]; im=im[:,:,:3]
    if w>=1200: den=cv2.fastNlMeansDenoisingColored(im,None,2,2,7,21)
    else: den=cv2.fastNlMeansDenoisingColored(im,None,3,3,7,21)
    s=TARGET/w; W,H=TARGET,int(round(h*s))
    up=cv2.resize(den,(W,H),interpolation=cv2.INTER_LANCZOS4 if s>1 else cv2.INTER_AREA)
    sig=1.0 if s<1.3 else 1.2; amt=0.4 if s<1.3 else 0.55
    bl=cv2.GaussianBlur(up,(0,0),sig); sh=cv2.addWeighted(up,1+amt,bl,-amt,0)
    if alpha is not None: sh=np.dstack([sh,cv2.resize(alpha,(W,H))])
    return cv2.imencode('.webp',sh,[cv2.IMWRITE_WEBP_QUALITY,Q])[1].tobytes()
src=open('index.html',encoding='utf-8').read()
stats={'repo':0,'embed':0,'skip':0}
# 1) MIRI_EMBED entries by key
m=re.search(r'window\.MIRI_EMBED=(\{.*?\});?</script>',src,re.S)
emb=json.loads(m.group(1))
for k,v in emb.items():
    raw=base64.b64decode(v.split(',',1)[1]); im=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_UNCHANGED)
    if im is None or im.shape[1]<900: stats['skip']+=1; continue
    r=load_repo(k)
    if r is not None and r.shape[1]>im.shape[1]: im=r; stats['repo']+=1
    else: stats['embed']+=1
    emb[k]='data:image/webp;base64,'+base64.b64encode(enhance(im)).decode()
src=src[:m.start(1)]+json.dumps(emb,ensure_ascii=False,separators=(',',':'))+src[m.end(1):]
# 2) other inline data URIs (not in embed map): enhance from embedded
done=set(v[-40:] for v in emb.values())
def rep(mm):
    s=mm.group(0)
    if s[-40:] in done: return s
    raw=base64.b64decode(mm.group(2)); im=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_UNCHANGED)
    if im is None or im.shape[1]<900: return s
    stats['embed']+=1
    return 'data:image/webp;base64,'+base64.b64encode(enhance(im)).decode()
src=re.sub(r'data:image/(webp|jpeg|png);base64,([A-Za-z0-9+/=]{3000,})',rep,src)
open('index.html','w',encoding='utf-8').write(src)
# 3) external images folder
for f in sorted(os.listdir('images')):
    im=cv2.imread('images/'+f,cv2.IMREAD_UNCHANGED)
    r=load_repo(f)
    if r is not None and r.shape[1]>im.shape[1]: im=r; stats['repo']+=1
    open('images/'+f,'wb').write(enhance(im))
print(stats, 'html MB', round(len(src)/1e6,1))
