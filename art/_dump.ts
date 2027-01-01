import { CLIPS, sample } from './just_read.ts';
import { Vector3, Quaternion, Matrix4, Euler } from 'three';
const R = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0,1,0), new Vector3(-1,0,0), new Vector3(0,0,1)));
const f=(v:Vector3)=>v.toArray().map(x=>(x*100).toFixed(1)).join(',');
const names = process.argv.slice(2);
for (const n of names) { console.log('---',n); for (let t=0;t<=CLIPS[n]!+0.001;t+=1/24){ const p=sample(n,t);
 const g=p.base.turn.clone().multiply(R); const inv=g.clone().invert(); const loc=(v:Vector3)=>v.clone().sub(p.base.at).applyQuaternion(inv);
 const e=new Euler().setFromQuaternion(g,'YXZ');
 console.log(t.toFixed(3),'gun',f(p.base.at),[e.x,e.y,e.z].map(a=>(a*180/Math.PI).toFixed(1)).join(','),'| pump',f(loc(p.pump)),'| L',f(loc(p.left.wrist)),'| R',f(loc(p.right.wrist)),'| sh',f(loc(p.shell.at)), p.shell.size.toFixed(1)); } }
