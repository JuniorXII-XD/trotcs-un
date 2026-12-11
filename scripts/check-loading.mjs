// Deterministic lifecycle checks; browser layout is tested separately.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const code=readFileSync(new URL('../dist/js/loading.js',import.meta.url),'utf8');
function setup({reduced=false,seen=false,hash='',storageBlocked=false}={}) {
  class Element {
    events={}; classes=new Set(); isConnected=true;
    classList={add:(v)=>this.classes.add(v),remove:(v)=>this.classes.delete(v),contains:(v)=>this.classes.has(v)};
    addEventListener(k,f){(this.events[k]??=[]).push(f);}
    fire(k,e={preventDefault(){}}){for(const f of this.events[k]||[])f(e);}
    focus(){doc.activeElement=this;}
  }
  const root=new Element(),screen=new Element(),skip=new Element(),status=new Element(),replay=new Element(),main=new Element(),motion=new Element(),win=new Element();
  screen.open=false;screen.showModal=()=>{screen.open=true;skip.focus();};screen.close=()=>{screen.open=false;screen.fire('close');};screen.querySelector=()=>skip;
  motion.matches=reduced;let now=0,id=0;const jobs=new Map(),images=[];
  const doc={documentElement:root,readyState:'complete',fonts:{ready:Promise.resolve()},getElementById:s=>({loadingScreen:screen,loadingStatus:status,main}[s]),querySelector:s=>s==='dialog[open]'?(screen.open?screen:null):replay};
  const storage={getItem:()=>{if(storageBlocked)throw Error();return seen?'1':null;},setItem:()=>{if(storageBlocked)throw Error();seen=true;}};
  vm.runInNewContext(code,{document:doc,scrollTo:()=>{},matchMedia:()=>motion,sessionStorage:storage,location:{hash},performance:{now:()=>now},Image:class{constructor(){images.push(this);}},setTimeout:(f,ms)=>{jobs.set(++id,{f,t:now+ms});return id;},clearTimeout:i=>jobs.delete(i),addEventListener:win.addEventListener.bind(win)});
  const tick=ms=>{const end=now+ms;while(true){const next=[...jobs].sort((a,b)=>a[1].t-b[1].t)[0];if(!next||next[1].t>end)break;now=next[1].t;jobs.delete(next[0]);next[1].f();}now=end;};
  return {screen,skip,replay,root,doc,main,motion,win,images,tick,jobs};
}
let h=setup();assert(h.screen.open);h.tick(3499);assert(h.screen.open);assert(!h.root.classes.has('loading-revealing'));h.tick(1);assert(h.root.classes.has('loading-revealing'));assert(h.screen.classes.has('loading-leaving'));h.tick(899);assert(h.screen.open);h.tick(1);assert(!h.screen.open);assert(!h.root.classes.has('loading-active'));
console.log('PASS: stalled assets cannot keep the loading screen open beyond 4400 ms');
h=setup();h.skip.fire('click');assert(!h.screen.open);assert.equal(h.doc.activeElement,h.main);assert.equal(h.jobs.size,0);h.replay.fire('click');h.screen.fire('cancel');assert(!h.screen.open);assert.equal(h.doc.activeElement,h.replay);
console.log('PASS: skip, Escape, replay and focus return');
for(const options of [{reduced:true},{seen:true},{hash:'#main'}]){h=setup(options);assert(!h.screen.open);assert.equal(h.jobs.size,0);}
console.log('PASS: reduced motion, repeat visit and anchor link bypass');
h=setup({storageBlocked:true});assert(h.screen.open);h.motion.matches=true;h.motion.fire('change');assert(!h.screen.open);
console.log('PASS: blocked storage is safe; live reduced-motion change dismisses');
h=setup();h.images[0].onerror();await new Promise(r=>setImmediate(r));h.tick(1999);assert(h.screen.open);h.tick(901);assert(!h.screen.open);h.replay.fire('click');h.win.fire('pagehide');assert(!h.screen.open);assert.equal(h.jobs.size,0);
console.log('PASS: image failure still completes; page exit clears timers');
