import bpy, json, math, sys, re
from mathutils import Vector
src=open(sys.argv[1]).read().split('\n')
a=next(i for i,l in enumerate(src) if l.startswith('BORE, TUBE')); b=next(i for i,l in enumerate(src) if l.startswith('# Round the wrist of the stock'))
body=re.sub(r"with open.*\n.*\n",'','\n'.join(src[a:b]))
w=json.load(open(sys.argv[2])); ns=dict(math=math,Vector=Vector,ARMS=w['arms']); exec(body,ns)
P={k:[Vector(p) for p in v] for k,v in ns['PATHS_L'].items()}; W=Vector(ns['WRIST_L']); op=w['load']['open']
palm=Vector(ns['CURL'])-W; row=P[2][0]-P[5][0]
print('palm runs',[round(x,3) for x in palm.normalized()],' knuckle row runs',[round(x,3) for x in row.normalized()],' angle between them %.0f (a real hand: about 80)'%math.degrees(palm.angle(row)))
back=Vector(w['arms']['wrist']['left']['back']).normalized()
# straight fingers lie along the palm, at right angles to its back, across the wood
flat=math.degrees(math.atan2(-back.x,back.y)); flat=min((flat,flat+180,flat-180),key=lambda d:abs(d))
print('a flat finger points at %.0f degrees'%flat)
for o in (0,1):
    for k in (2,3,4,5):
        A=[math.degrees(math.atan2((P[k][i+1]-P[k][i]).y,(P[k][i+1]-P[k][i]).x)) for i in range(3)]
        A=[A[0]-op['curl']*o,A[1]-(op['curl']+op['tips'])*o,A[2]-(op['curl']+op['tips'])*o]
        d=lambda x:(x+180)%360-180
        print('open' if o else 'grip','finger',k,'knuckle %.0f middle %.0f end %.0f'%(d(A[0]-flat),d(A[1]-A[0]),d(A[2]-A[1])),'(+ closes, - bends backwards)')
