// Quest 3 を模した環境（IWER）。xr-check.mjs と xr-check-controller.mjs が使う。
// playwright が / から読める環境（Claude Code のクラウド環境など）で動かす。
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire('/')('playwright');
export const S = process.argv[2] ?? '.';
const iwer = new URL('../node_modules/iwer/build/iwer.js', import.meta.url);
export const b = await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
export const p = await b.newPage({viewport:{width:900,height:480}});
p.on('console',m=>['error','warning'].includes(m.type())&&!m.text().includes('Driver')&&console.log('['+m.type()+']',m.text().slice(0,500)));
p.on('pageerror',e=>console.log('PAGEERR',e.message));
await p.addInitScript({content: fs.readFileSync(iwer,'utf8') + `
;window.xrd = new IWER.XRDevice(IWER.metaQuest3); xrd.installRuntime({forceInstall:true}); xrd.stereoEnabled=false; xrd.ipd=0.063;`});
await p.goto('http://localhost:5173/?debug');
await p.waitForFunction(()=>!document.getElementById('vr').disabled,null,{timeout:20000});
let failed = 0;
export const ev=(f,...a)=>p.evaluate(f,...a);
export const wait=(ms)=>p.waitForTimeout(ms);
export const ok=(n,c,d='')=>{ if(!c) failed++; console.log((c?'OK   ':'FAIL ')+n,d); };
export const done=async()=>{ await b.close(); process.exit(failed?1:0); };
