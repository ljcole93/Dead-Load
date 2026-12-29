// Fit checks on board.html at four phone sizes, pictures into shots/: node shoot.cjs
const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const path=require('path'),out=path.join(__dirname,'../../../shots');require('fs').mkdirSync(out,{recursive:true});
for(const [w,h] of [[640,360],[667,375],[780,360],[844,390]]){
 const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:2,hasTouch:true});
 for(const name of ['Boiler','Controls','Machines','Alarms']){
  await p.goto('file://'+__dirname+'/board.html?page='+name);
  const bad=await p.evaluate(()=>{const found=[];const q=s=>[...document.querySelectorAll(s)];
   const bs=q('#board button'),r=bs.map(e=>e.getBoundingClientRect()),n=e=>e.ariaLabel||e.textContent;
   r.forEach((a,i)=>{if(a.width<44||a.height<44)found.push(n(bs[i])+' is '+a.width.toFixed(1)+'x'+a.height.toFixed(1));
    r.slice(i+1).forEach((c,j)=>{const g=Math.max(a.left-c.right,c.left-a.right,a.top-c.bottom,c.top-a.bottom);if(g<4)found.push(n(bs[i])+' is '+g+' from '+n(bs[i+1+j]))})});
   const boxes=q('#board button,#board .setting,#board .switch,#board .town,#board .gauge,#board .alarm,#board .reading,#board .page,#board .trend');
   for(const e of boxes){if(e.scrollWidth>e.clientWidth+0||e.scrollHeight>e.clientHeight+0)found.push('cut off: '+(e.className+' '+e.textContent).slice(0,60)+` ${e.scrollWidth}/${e.clientWidth} ${e.scrollHeight}/${e.clientHeight}`)}
   for(const e of q('#board button.switch')){if(e.closest('.boiler')){}e.classList.add('asking');e.querySelector('span').textContent='Press again to stop';if(e.scrollWidth>e.clientWidth||e.scrollHeight>e.clientHeight)found.push('asking cut off: '+e.textContent+` ${e.scrollWidth}/${e.clientWidth} ${e.scrollHeight}/${e.clientHeight}`)}
   for(const [a,c] of [['.trends','.side'],['.trends','.gauges'],['.side','.gauges']]){const x=document.querySelector(a).getBoundingClientRect(),y=document.querySelector(c).getBoundingClientRect();if(Math.min(x.right,y.right)>Math.max(x.left,y.left)+.5&&Math.min(x.bottom,y.bottom)>Math.max(x.top,y.top)+.5)found.push(a+' overlaps '+c)}
   return found});
  console.log(w+'x'+h,name,bad.length?bad.join(' | '):'ok');
  if((w===844||w===640)){await p.goto('file://'+__dirname+'/board.html?page='+name);await p.screenshot({path:`${out}/board-${name.toLowerCase()}-${w}x${h}.png`})}
 }
 await p.close()}
await b.close()})();
