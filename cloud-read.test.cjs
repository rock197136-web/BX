const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
function method(name,next){
  const start=html.indexOf('async '+name+'('),end=html.indexOf(next,start);
  assert(start>=0 && end>start);
  return html.slice(start,end).trim().replace(/,$/,'');
}
(async()=>{
  let sets=0,deletes=0,commits=0;
  const original={id:'a',points:0};
  const ctx={currentRole:'referee',currentCode:null,listenerGeneration:0,db:{},matchSignature:JSON.stringify,Map,
    doc:(...args)=>args.join('/'),collection:()=>'',serverTimestamp:()=>0,
    setDoc:async()=>sets++,getDocs:async()=>({docs:[{id:'a',ref:'a',data:()=>original},{id:'removed',ref:'removed',data:()=>({})}]}),
    writeBatch:()=>({set(){sets++},delete(){deletes++},async commit(){commits++}})};
  vm.createContext(ctx);
  vm.runInContext('api={'+method('pushMeta','async pushMatches')+'}',ctx);
  await assert.rejects(ctx.api.pushMeta({}),e=>e.code==='unavailable');assert.equal(sets,0);
  vm.runInContext('api={'+method('replaceMatches','async clearMatches')+'}',ctx);
  ctx.currentCode='event';
  await ctx.api.replaceMatches([original,{id:'new',points:0}],'event');
  assert.equal(sets,1,'unchanged documents are not broadcast again');assert.equal(deletes,1);assert.equal(commits,1);
  console.log('PASS: disconnected metadata writes fail; replacement skips unchanged documents and preserves adds/deletes');
})().catch(e=>{console.error(e);process.exitCode=1});
