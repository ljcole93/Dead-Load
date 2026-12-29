// Screenshot of one page: node png.cjs page.html out.png width height
const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:+process.argv[4],height:+process.argv[5]},deviceScaleFactor:2});
await p.goto('file://'+require('path').resolve(process.argv[2]));await p.screenshot({path:process.argv[3]});await b.close();})();
