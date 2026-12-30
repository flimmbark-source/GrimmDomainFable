"""Grades the CC0 textures and paints the leaf cards for the Dark Wood look test.
Run from the repo root: python3 scripts/paint-dark-wood.py <texture repo clone>"""
import subprocess,io,sys,math,random
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
OUT='public/art/dark-wood/'
import os;os.makedirs(OUT,exist_ok=True)
R=sys.argv[1]  # clone of tenlyra-ai/aiboom-anime-cel-textures-2k-cc0
def src(p):
    b=subprocess.check_output(['git','-C',R,'show','HEAD:docs/previews/'+p+'_albedo.webp']);return Image.open(io.BytesIO(b)).convert('RGB')
def grade(im,sat,val,gam,tint):
    a=np.asarray(im).astype(float)/255
    l=(a*[.3,.59,.11]).sum(2,keepdims=True)
    a=l+(a-l)*sat; a=np.clip(a,0,1)**gam*val*np.array(tint)
    return Image.fromarray((np.clip(a,0,1)*255).astype('uint8'))
T={'moss':('01_Meadow_Grass_Wildflowers/velvet_forest_moss_turf',.62,1.25,.9,(.92,1,1.02)),
'grass':('01_Meadow_Grass_Wildflowers/sunlit_emerald_meadow_grass',.5,.72,1.15,(.9,1,1)),
'leaves':('01_Meadow_Grass_Wildflowers/golden_autumn_hillside_grass',.55,.62,1.25,(1,.95,.95)),
'dirt':('04_Sakura_Dirt_Gravel/warm_country_dirt_trail',.42,.66,1.25,(1,.98,.97)),
'flag':('02_Shrine_Stone_Cobble/mossy_shrine_flagstones',.8,.95,1.2,(.97,1,1.03)),
'bark':('07_Cliff_Bark_Bamboo/ancient_forest_cedar_bark',.55,1.25,.95,(1,.98,1.02)),
'rock':('07_Cliff_Bark_Bamboo/mossy_highland_granite_cliff',.7,.95,1.1,(1,1,1.02)),
'stone':('07_Cliff_Bark_Bamboo/stylized_mountain_cliff_strata',.55,1.15,1.0,(.97,1,1.04)),
'wood':('03_Tatami_Temple_Wood/aged_cedar_shrine_boarding',.75,1.15,1.0,(1,.97,.94))}
for k,(p,*g) in T.items():
    im=src(p); print(k,im.size)
    grade(im,*g).save(OUT+k+'.webp',quality=82)
random.seed(7);np.random.seed(7)
def lerp(a,b,t): return tuple(int(a[i]+(b[i]-a[i])*t) for i in range(3))
def ramp(c,t):
    t=max(0,min(.999,t))*(len(c)-1);i=int(t);return lerp(c[i],c[i+1],t-i)
def leaf(d,x,y,L,W,a,col,hi):
    ca,sa=math.cos(a),math.sin(a)
    P=lambda u,v:(x+u*ca-v*sa,y+u*sa+v*ca)
    n=7;up=[P(L*i/n,-W*math.sin(math.pi*(i/n)**.8)) for i in range(n+1)];dn=[P(L*i/n,W*math.sin(math.pi*(i/n)**.8)) for i in range(n+1)]
    mid=[P(L*i/n,0) for i in range(n+1)]
    d.polygon(up+dn[::-1],fill=lerp(col,(6,12,16),.25)+(255,)); d.polygon(up+mid[::-1],fill=col+(255,))
    d.line(up[1:-1],fill=hi+(255,),width=max(2,int(W*.16)))
def clump(name,pal,n=1500,S=2048):
    im=Image.new('RGBA',(S,S),(0,0,0,0));d=ImageDraw.Draw(im)
    lob=[(random.random()*6.28,random.uniform(.03,.07),k) for k in (3,5,8)]
    for i in range(n):
        t=i/n
        a=random.random()*6.283;edge=.40+sum(m*math.sin(k*a+p) for p,m,k in lob)*.6
        r=edge*(random.random()**.62)*(1-.25*t)
        x=.5+r*math.cos(a)-.02*t;y=.5+r*math.sin(a)*.92-.05*t
        light=(.5-y)*.9+(.5-x)*.35
        v=.06+t*.55+light*.55+random.uniform(-.1,.1)
        c=ramp(pal,v);L=random.uniform(.045,.08)*S
        leaf(d,x*S,y*S,L,L*random.uniform(.24,.34),a+random.uniform(-.7,.7)+.25*math.cos(a),c,ramp(pal,v+.2))
    bleed(im.resize((1024,1024),Image.LANCZOS),name)
def bleed(im,name):
    a=np.asarray(im).astype(float);al=a[...,3:]/255
    rgb=a[...,:3]*al
    acc=rgb.copy();w=al.copy()
    for s in (2,6,18,50):
        b=np.stack([np.asarray(Image.fromarray(rgb[...,i].astype('uint8')).filter(ImageFilter.GaussianBlur(s))) for i in range(3)],2).astype(float)
        bw=np.asarray(Image.fromarray((al[...,0]*255).astype('uint8')).filter(ImageFilter.GaussianBlur(s))).astype(float)[...,None]/255
        m=(w<.02);acc=np.where(m,b,acc);w=np.where(m,bw,w)
    c=np.where(al>.9,a[...,:3],acc/np.maximum(w,.02))
    Image.fromarray(np.concatenate([np.clip(c,0,255),a[...,3:]],2).astype('uint8')).save(OUT+name+'.webp',quality=86,exact=True)
clump('foliage',[(10,24,28),(20,44,46),(38,74,62),(70,108,74),(122,148,92),(176,186,122)])
clump('foliage_rust',[(24,16,24),(48,28,34),(84,44,38),(126,70,44),(164,106,58),(200,150,90)],1300)
def fern():
    S=2048;im=Image.new('RGBA',(S,S),(0,0,0,0));d=ImageDraw.Draw(im);pal=[(12,28,28),(26,56,46),(52,92,62),(96,134,78),(150,174,108)]
    fr=[(-1.25,.9),(1.25,.9),(-.85,1),(.85,1),(-.45,1.05),(.5,1.05),(0,1.12)]
    for k,(b,l) in enumerate(fr):
        N=26;x,y=S/2,S*.97;ang=-math.pi/2+b*.35;pts=[]
        for i in range(N):
            pts.append((x,y,ang));st=S*.034*l;x+=math.cos(ang)*st;y+=math.sin(ang)*st;ang+=b*.045*(i/N+.4)
        d.line([p[:2] for p in pts],fill=(40,50,36,255),width=9)
        for i,(x,y,ang) in enumerate(pts[3:],3):
            t=i/N;L=S*.085*math.sin(math.pi*min(1,t*.86+.12))
            for s in(-1,1): 
                v=.25+k*.06+t*.3+(.12 if s<0 else 0);leaf(d,x,y,L,L*.2,ang+s*1.05,ramp(pal,v),ramp(pal,v+.2))
    bleed(im.resize((512,512),Image.LANCZOS),'fern')
def tuft():
    S=2048;im=Image.new('RGBA',(S,S),(0,0,0,0));d=ImageDraw.Draw(im);pal=[(12,26,26),(28,54,46),(58,92,62),(108,138,82),(166,182,118)]
    for i in range(110):
        t=i/110;x0=S*(.5+random.gauss(0,.13));lean=(x0/S-.5)*1.6+random.uniform(-.35,.35);H=S*random.uniform(.45,.92)*(1-.35*t);w=S*random.uniform(.012,.022)
        c=[(x0+lean*H*.55*(u**1.8),S*.99-H*u*(1-.12*abs(lean)*u)) for u in np.linspace(0,1,14)]
        for j in range(13):
            u=j/13;a,b=c[j],c[j+1];wa=w*(1-u**1.5);wb=w*(1-((j+1)/13)**1.5);col=ramp(pal,u*.6+t*.35)
            d.polygon([(a[0]-wa,a[1]),(b[0]-wb,b[1]),(b[0],b[1]),(a[0],a[1])],fill=ramp(pal,u*.6+t*.35+.14)+(255,));d.polygon([(a[0],a[1]),(b[0],b[1]),(b[0]+wb,b[1]),(a[0]+wa,a[1])],fill=col+(255,))
    bleed(im.resize((512,512),Image.LANCZOS),'tuft')
fern();tuft()
