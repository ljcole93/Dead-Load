# Draws layout.png from src/data/map.json. python3 this, then: node png.cjs ../../../shots/layout.html ../../../shots/layout.png 1323 1428
import json, math, heapq
import os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
M = json.load(open(ROOT+'/src/data/map.json'))
OUT = ROOT+'/shots/'
os.makedirs(OUT, exist_ok=True)
NEW = {  # x, z, w, d
  'Secondary air fan': (11.6, 0.0, 2.4, 2.0),
  'Secondary air fan drive': (10.2, 0.0, 0.9, 0.4),
  'FGR fan': (6.4, 28.0, 2.4, 2.0),
  'FGR fan drive': (9.4, 29.6, 0.9, 0.4),
  'Burner A': (5.0, 11.0, 1.0, 0.5),
  'Burner B': (5.0, 17.5, 1.0, 0.5),
  'Burner oil pump': (13.2, 29.2, 1.2, 0.8),
}
RENAME = {'Exhaust fan':'ID fan','Air fan':'Primary air fan','Exhaust fan controller':'ID fan drive','Air fan controller':'Primary air fan drive'}
# ---- walking room on the ground floor
def rects(extra):
    r=[]
    for e in M['equipment']:
        if e.get('high') or e['bottom']>=1.8 or e['x']>=16 or e['x']<-2: continue
        r.append((e['x'],e['z'],e['x']+e['w'],e['z']+e['d']))
    for w in M['walls']:
        if w.get('bottom',0)<1.8 and w['x']<16: r.append((w['x'],w['z'],w['x']+w['w'],w['z']+w['d']))
    r.append((7,14,13,16))  # the stair up from the firing aisle
    if extra: r+= [(x,z,x+w,z+d) for x,z,w,d in NEW.values()]
    return r
STEP=0.1
def clear(rs):
    g={}
    for i in range(int(17/STEP)+1):
        x=-2+i*STEP
        for j in range(int(30/STEP)+1):
            z=j*STEP
            g[i,j]=min(math.hypot(max(a-x,0,x-c),max(b-z,0,z-d)) for a,b,c,d in rs)
    return g
def widest(g,a,b):
    cell=lambda p:(round((p[0]+2)/STEP),round(p[1]/STEP))
    s,t=cell(a),cell(b)
    best={s:g[s]}; q=[(-g[s],s)]
    while q:
        v,c=heapq.heappop(q); v=-v
        if c==t: return 2*v
        for di,dj in ((1,0),(-1,0),(0,1),(0,-1)):
            n=(c[0]+di,c[1]+dj)
            if n in g:
                m=min(v,g[n])
                if m>best.get(n,0): best[n]=m; heapq.heappush(q,(-m,n))
    return 0
DOOR=(-1.0,15.0)
PLACES={'pump room door':(14.6,3.0),'south-east corner':(12,27),'south-west corner':(1,29),'north-west corner':(1,3.5),'north end':(9,1.5),'ID fan':(4.9,2),'Primary air fan':(4.6,28)}
before,after=clear(rects(False)),clear(rects(True))
for n,p in PLACES.items():
    print(f'{n:20s} fuel yard door -> {widest(before,DOOR,p):.1f} m now, {widest(after,DOOR,p):.1f} m after')
# ---- drawing
S=42; X0,Z0,X1,Z1=-2.0,-2.4,29.5,31.6
W,H=int((X1-X0)*S),int((Z1-Z0)*S)
px=lambda x:(x-X0)*S
pz=lambda z:(z-Z0)*S
o=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="system-ui,sans-serif">',f'<rect width="{W}" height="{H}" fill="#f4f4f1"/>']
def box(x,z,w,d,fill,stroke='#444',dash='',op=1,sw=1.2):
    o.append(f'<rect x="{px(x):.1f}" y="{pz(z):.1f}" width="{w*S:.1f}" height="{d*S:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-dasharray="{dash}" fill-opacity="{op}"/>')
def text(x,z,t,size=12,anchor='middle',fill='#111',bold=False,halo=True):
    h=' paint-order="stroke" stroke="#f4f4f1" stroke-width="3"' if halo else ''
    o.append(f'<text x="{px(x):.1f}" y="{pz(z):.1f}" font-size="{size}" text-anchor="{anchor}" fill="{fill}" font-weight="{700 if bold else 400}"{h}>{t}</text>')
for gx in range(-1,30):
    o.append(f'<line x1="{px(gx)}" y1="{pz(-1)}" x2="{px(gx)}" y2="{pz(31)}" stroke="#ddd"/>')
    if gx%2==0: text(gx,-1.15,gx,10,fill='#777')
for gz in range(-1,32):
    o.append(f'<line x1="{px(-1)}" y1="{pz(gz)}" x2="{px(29)}" y2="{pz(gz)}" stroke="#ddd"/>')
    if gz%2==0 and gz>=0: text(-1.45,gz+0.1,gz,10,fill='#777')
for w in M['walls']:
    if w['x']<=28 and w.get('bottom',0)<1.8: box(w['x'],w['z'],w['w'],w['d'],'#555','#555')
for d in M['doors']:
    if d['bottom']==0 and d['x']<=28:
        w,h=(1,d['length']) if d['along']=='z' else (d['length'],1)
        box(d['x'],d['z'],w,h,'#fff','#888','4 3')
# upper floors, outline only
for d in M['decks']:
    if d['x']<15 and d['height']==4: box(d['x'],d['z'],d['w'],d['d'],'none','#aaa','6 4')
box(7,14,6,2,'#d9d9d4','#777')
for i in range(1,12): o.append(f'<line x1="{px(7+i*.5)}" y1="{pz(14)}" x2="{px(7+i*.5)}" y2="{pz(16)}" stroke="#999"/>')
text(11.3,15.15,'stairs up',11)
for e in M['equipment']:
    if e['x']>=28 or e['x']<-2 or e['z']>=30.5 or e.get('high'): continue
    if e['bottom']>=4: continue
    fan=e['name'] in ('Exhaust fan','Air fan')
    box(e['x'],e['z'],e['w'],e['d'],'#b9c2c6' if not fan else '#8fa9b8')
text(5,7.6,'Boiler',15,bold=True); text(5,21.8,'Boiler',15,bold=True); text(5,13.2,'(bridge overhead)',11,fill='#666')
box(2,11,6,7,'none','#888','3 3')
box(8.2,11,2.8,8,'none','#aaa','2 3'); text(12,12.4,'fuel bin over',10,fill='#666')
# new
for n,(x,z,w,d) in NEW.items():
    box(x,z,w,d,'#e8a33d','#7a4d00',sw=2)
for b in ('breakers',):
    for e in M[b]: box(e['x'],e['z'],e['w'],e['d'],'none','#333','3 2')
def line(pts,color,width,dash=''):
    p=' '.join(f'{px(a):.1f},{pz(b):.1f}' for a,b in pts)
    o.append(f'<polyline points="{p}" fill="none" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}" stroke-linejoin="round" opacity="0.85"/>')
# ducts: there now (gray), new (blue secondary, green FGR)
line([(2.5,28.26),(2.5,24.95)],'#6d7f8a',14)
line([(6.5,4.1),(6.5,2.45)],'#9a8d80',18); line([(5.25,1.7),(3.32,1.7),(3.32,2.9)],'#9a8d80',16); line([(2.8,2.26),(-1.6,2.26)],'#9a8d80',16)
line([(12.6,1.0),(7.6,1.0),(7.6,4.05)],'#2f6fb5',11)
line([(1.2,2.26),(1.2,29.0),(6.4,29.0)],'#3d8b4f',11)
line([(7.2,28.4),(7.2,26.5),(2.5,26.5)],'#3d8b4f',11,'12 4')
# oil
line([(26.35,29.6),(26.05,29.72),(14.3,29.72),(14.3,29.5)],'#8a2f8f',4)
line([(13.2,29.5),(12.6,29.5),(12.6,29.72),(9.0,29.72),(8.15,29.2),(8.15,11.25),(5.5,11.25)],'#8a2f8f',4)
line([(8.15,17.75),(5.5,17.75)],'#8a2f8f',4)
# labels
def label(x,z,t,anchor='middle',new=False,size=12):
    for k,s in enumerate(t.split('|')): text(x,z+k*0.34,s,size,anchor,'#7a4d00' if new else '#111',new)
label(3.2,0.55,'ID fan'); label(2.8,30.55,'Primary air fan')
label(8.05,-0.2,'ID drive',size=10); label(5.45,30.45,'Pri. drive',size=10)
label(13.1,-0.3,'SECONDARY AIR FAN',new=True); label(10.7,0.85,'its drive',new=True,size=11)
label(7.6,30.55,'FGR FAN',new=True); label(10.2,29.3,'FGR drive',new=True,size=11)
label(5.5,12.0,'BURNER A',new=True); label(5.5,17.15,'BURNER B',new=True)
label(13.8,28.6,'BURNER|OIL PUMP',new=True,size=11)
label(8.45,4.9,'secondary air duct,|2.8 m up; tertiary riser|up the boiler face','start',size=11)
label(1.6,8.4,'FGR duct,|4.6 m up,|over the|west way','start',size=11)
label(3.0,24.2,'FGR into the|primary duct,|2.6 m up','start',size=11)
label(8.4,22.3,'oil pipe,|3 m up','start',size=11)
label(20,29.2,'oil pipe from the day tank, along the south wall',size=11)
label(27.1,28.6,'Fuel day|tank',size=11); label(-0.35,13.8,'door',size=11); label(14.9,2.9,'door',size=11)
label(20.0,17.0,'ELECTRICAL ROOM',size=13); label(8,14.6,'',size=11)
# electrical picks
box(16,18,1,1,'#e8a33d','#7a4d00',sw=2)
label(17.3,18.25,'switchgear, 2nd metre from north:|5 spare drawers become two|breaker doors (F-3, F-4)','start',True,11)
box(24.4,18,0.5,1,'#e8a33d','#7a4d00',sw=2)
label(23.9,19.6,'MCC spare door:|oil pump','end',True,11)
label(16.9,21.3,'Pri. fan|breaker is|at z 19;|ID at z 26','start',size=10) if False else None
# walking room
def dim(x1,z1,x2,z2,t):
    line([(x1,z1),(x2,z2)],'#c0392b',1.5)
    text((x1+x2)/2+0.15,(z1+z2)/2+0.1,t,11,'start','#c0392b',True)
dim(4.3,11.5,4.3,17.5,'6 m (7 now)')
dim(10.0,11.0,10.0,14.0,'3 m')
dim(10.0,16.0,10.0,18.0,'2 m')



text(-1.5,-1.75,'Boiler house, proposed. Orange and thick colored runs are new; nothing now there moves. Gray is there today. 1 square = 1 m.',17,'start',bold=True)
o.append('</svg>')
open(OUT+'layout.svg','w').write(''.join(o))
open(OUT+'layout.html','w').write('<body style="margin:0">'+''.join(o))
print(W,H)
