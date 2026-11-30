const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const vars=html.slice(html.indexOf('        let currentCode = null;'),html.indexOf('        window.cloudSync = {'));
const methods=html.slice(html.indexOf('          join(code, onMeta'),html.indexOf('          async pushMeta'));
const listeners=[];let reads=0,matchEvents=0,status;
const c={window:{},navigator:{onLine:true},db:{},Date,matchSignature:JSON.stringify,doc:()=> 'meta',collection:()=> 'matches',onSnapshot:(kind,opts,success,error)=>{
  const l={kind,success,error,active:true};listeners.push(l);reads+=kind==='meta'?1:32;return ()=>l.active=false;}};
vm.createContext(c);vm.runInContext(vars+'window.cloudSync={'+methods+'};',c);const api=c.window.cloudSync;
const callbacks=[()=>{},()=>{matchEvents++;return true},s=>status=s],latest=kind=>listeners.filter(l=>l.kind===kind).at(-1);
const snap=kind=>kind==='meta'?{metadata:{fromCache:false,hasPendingWrites:false},exists:()=>true,data:()=>({name:'test'})}:
 {metadata:{fromCache:false,hasPendingWrites:false},empty:false,docs:Array.from({length:32},(_,i)=>({data:()=>({id:String(i)})})),docChanges:()=>[{type:'modified',doc:{id:'0',data:()=>({id:'0',pointsA:1})}}]};
api.join('event',...callbacks);assert.equal(reads,33);latest('meta').success(snap('meta'));latest('matches').success(snap('matches'));assert.equal(status.phase,'connected');
const healthy=latest('matches'),failed=latest('meta');failed.error({code:'unavailable'});assert.equal(healthy.active,true);
healthy.success(snap('matches'));assert.equal(status.phase,'error');
let before=reads;api.retry();assert.equal(reads-before,1);assert.equal(latest('matches'),healthy);
latest('meta').success(snap('meta'));failed.success(snap('meta'));failed.error({code:'unavailable'});assert.equal(status.phase,'connected');
api.retry();api.join('event',...callbacks);assert.equal(reads,before+1);
before=reads;latest('matches').error({code:'unavailable'});api.retry();assert.equal(reads-before,32);latest('matches').success(snap('matches'));assert.equal(status.phase,'connected');
const old=latest('matches');api.leave();before=matchEvents;old.success(snap('matches'));api.retry();assert.equal(matchEvents,before);assert(listeners.every(l=>!l.active));
console.log('PASS: 32-match initial=33; metadata retry=1 (was 33); match retry=32 (was 33); healthy retry=0; stale callbacks ignored; leave stops listeners');
