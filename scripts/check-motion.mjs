// Logic checks using a small DOM adapter; not a browser or visual test.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const code=readFileSync(new URL('../dist/js/script.js', import.meta.url),'utf8');
function harness(reduced=false,fine=true){
 class Node {
  constructor(id=''){this.id=id;this.events={};this.attrs={};this.classes=new Set();this.classList={add:(...v)=>v.forEach(x=>this.classes.add(x)),remove:(...v)=>v.forEach(x=>this.classes.delete(x)),contains:v=>this.classes.has(v),toggle:(v,on)=>{if(on)this.classes.add(v);else this.classes.delete(v);}};this.vars={};this.style={setProperty:(k,v)=>this.vars[k]=v,removeProperty:k=>delete this.vars[k]};this.dataset={};this.offsetHeight=200;}
  addEventListener(k,f){(this.events[k]??=[]).push(f);}
  fire(k,e={}){e.preventDefault??=()=>{};(this.events[k]||[]).forEach(f=>f(e));}
  querySelector(s){return this.children?.[s]||null;}
  setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k];}
  getBoundingClientRect(){return {left:0,top:0,right:300,bottom:200,width:300,height:200};}
  focus(){doc.activeElement=this;}
 }
 const root=new Node(),dialog=new Node('loginDialog'),trigger=new Node(),button=new Node(),form=new Node(),motionButton=new Node(),card=new Node(),cover=new Node();
 dialog.children={'[data-close-dialog]':button,form};card.children={'.feature-image':cover};
 dialog.open=false;dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.fire('close');};
 const animations=[];dialog.animate=(frames,options)=>{let resolve,reject;const a={frames,options,finished:new Promise((ok,no)=>{resolve=ok;reject=no;}),cancel(){this.cancelled=true;reject(new Error('cancelled'));},finish(){resolve();}};a.finished.catch(()=>{});animations.push(a);return a;};
 const doc=new Node();doc.documentElement=root;doc.hidden=false;doc.getElementById=id=>id==='loginDialog'?dialog:null;
 doc.querySelector=s=>s==='[data-open-login]'?trigger:s==='[data-motion-toggle]'?motionButton:null;
 doc.querySelectorAll=s=>s==='dialog:not([data-loading-screen]):not([data-content-dialog])'?[dialog]:s==='.feature-card'?[card]:[];
 const motion=new Node();motion.matches=reduced;const pointer=new Node();pointer.matches=fine;
 const win=new Node();win.matchMedia=s=>s.includes('reduced-motion')?motion:s.includes('pointer: fine')?pointer:new Node();
 const rafs=new Map();let rafId=0;
 vm.runInNewContext(code,{document:doc,window:win,getComputedStyle:()=>({transform:'none',opacity:'1'}),requestAnimationFrame:f=>{rafs.set(++rafId,f);return rafId;},cancelAnimationFrame:id=>rafs.delete(id),console});
 return{root,dialog,trigger,button,form,motionButton,card,cover,doc,motion,pointer,animations,rafs,open:()=>trigger.fire('click'),flush:()=>{const jobs=[...rafs.values()];rafs.clear();jobs.forEach(f=>f());}};
}
let h=harness();h.open();assert(h.dialog.open);assert.equal(h.animations[0].options.duration,280);assert(h.root.classes.has('login-popup-open'));h.button.fire('click');assert(h.animations[0].cancelled);assert(h.dialog.classes.has('is-closing'));h.dialog.fire('cancel');assert.equal(h.animations.length,2);h.animations[1].finish();await Promise.resolve();assert(!h.dialog.open);assert(!h.root.classes.has('login-popup-open'));assert.equal(h.doc.activeElement,h.trigger);h.open();assert(h.dialog.open);assert(!h.dialog.classes.has('is-closing'));
console.log('PASS: open, interrupted entrance, repeated close, completion and reopen');
h=harness();h.open();h.motionButton.fire('click');assert(h.animations[0].cancelled);assert(h.dialog.open);h.button.fire('click');assert(!h.dialog.open);assert.equal(h.animations.length,1);
console.log('PASS: manual reduced motion cancels entrance and closes immediately');
h=harness();h.open();h.button.fire('click');h.motion.matches=true;h.motion.fire('change');assert(!h.dialog.open);assert(!h.root.classes.has('login-popup-open'));
console.log('PASS: changing system reduced motion during closing releases popup');
h=harness(true);h.open();assert.equal(h.animations.length,0);h.dialog.fire('cancel');assert(!h.dialog.open);
console.log('PASS: initial reduced motion skips popup animation');
h=harness();h.card.fire('pointermove',{pointerType:'touch',clientX:200,clientY:60});assert.equal(h.rafs.size,0);h.card.fire('pointermove',{pointerType:'mouse',clientX:200,clientY:60});h.flush();assert(h.card.classes.has('card-tracking'));assert(h.cover.vars['--card-ry']);h.card.fire('pointermove',{pointerType:'mouse',clientX:210,clientY:60});h.motionButton.fire('click');assert.equal(h.rafs.size,0);assert(!h.card.classes.has('card-tracking'));assert.equal(Object.keys(h.cover.vars).length,0);
console.log('PASS: touch ignored; mouse tilt works; reduced motion clears queued work');
let prevented=false;h.form.fire('submit',{preventDefault:()=>{prevented=true;}});assert(prevented);
console.log('PASS: demo form submission remains blocked');
