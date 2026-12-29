// How long a start takes, with a delay standing in for the bed warm-up: node times.ts
import * as P from '../../../src/sim/plant.ts';
const R=20;
function run(start: P.Plant, delay: number, label: string) {
  let p = start, t = 0, lit = -1, fed=-1; const seen: Record<string,number> = {};
  const mark=(k:string,c:boolean)=>{ if(c && seen[k]===undefined) seen[k]=t/R; };
  p = P.setAir(p, 0.6);
  for (; t < 600*R; t++) {
    let n = P.readPlant(p);
    for (const m of ['backupGenerator','airFan','exhaustFan','conveyor','feedPumpA'] as const) if(!n.running[m]) p=P.startMachine(p,m);
    if (n.boilerTripped) p=P.resetBoiler(p);
    if (!n.fireLit) { if (n.purgeProgress<1) p=P.startPurge(p); else { p=P.lightFire(p); if(P.readPlant(p).fireLit && lit<0) lit=t; } }
    n=P.readPlant(p);
    if (n.fireLit && t-lit>=delay*R) { p=P.startMachine(P.startMachine(p,'feederA'),'feederB'); if(!n.breakerClosed){ p=P.setFuel(p,0.5); if(n.steamPressure>0.7) p=P.setLoad(p,0.2);} }
    p=P.setFeedwater(p, P.readPlant(p).steamFlow);
    n=P.readPlant(p);
    if(!n.breakerClosed && Math.abs(n.turbineSpeed-1)<0.03 && Math.abs(n.outOfStep)<0.05) p=P.closeBreaker(p);
    p=P.stepPlant(p); n=P.readPlant(p);
    mark('fire',n.fireLit); mark('town',n.townPower>0); mark('pressure70',n.steamPressure>0.7);
    if(seen.town!==undefined) break;
  }
  console.log(label, delay, JSON.stringify(seen));
}
for (const d of [0,45,60]) run(P.coldPlant(), d, 'cold');
const trip = P.tripBoiler(P.runningPlant(0.6));
run(trip, 0, 'hot: lit');
