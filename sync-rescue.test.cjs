const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/app.js','utf8');
function extract(name){
  const start=source.search(new RegExp('(?:async )?function '+name+'\\('));
  assert(start>=0,name);
  return source.slice(start,source.indexOf('\n}',start)+2);
}
function storage(){const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};}
function context(extra={}){
  let buttons,alerts=[],reloaded=0,left=0;
  const c={console,Date,Math,JSON,Set,Map,Promise,URL,Blob,
    setTimeout:(fn,ms)=>{if(ms===1200)fn();return 1},clearTimeout:()=>{},
    currentEventCode:'test-event',currentRole:'referee',cloudWritesPaused:false,
    cloudWriteError:null,cloudWriteErrorAt:null,cloudConnectionError:null,cloudUnsynced:false,
    cloudRetryTimer:null,cloudNameSaveTimer:null,cloudNeedsFullReplace:false,
    dirtyMatchIds:new Set(),editBase:new Map(),cloudMatchBase:new Map(),
    matchSignature:JSON.stringify,state:{tournament:{name:'測試'},players:[],matches:[]},refereePanels:[],
    RESCUE_BACKUP_KEY:'backup',STORAGE_KEY:'state',PANELS_KEY:'panels',
    EVENT_CODE_KEY:'code',EVENT_ROLE_KEY:'role',EVENT_VIEWER_KEY:'viewer',
    localStorage:storage(),sessionStorage:storage(),
    document:{getElementById:()=>({classList:{remove(){}}}),createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}},
    window:{cloudSync:{ready:true,leave:()=>left++},history:{replaceState(){}},location:{href:'https://example.test/?code=ABCD',reload:()=>reloaded++}},
    updateCloudStatusUI(){},showToast(){},showAlert:m=>alerts.push(m),
    showModal:(m,b)=>buttons=b,navigator:{onLine:true},lastCloudRetryAt:0,
    ...extra};
  vm.createContext(c);
  for(const name of ['recordCloudWriteError','pruneUnchangedDirtyMatches','retryCloudConnection','backupAndGoOffline','detachToOffline','restoreRescueBackup','pushToCloudOnce'])vm.runInContext(extract(name),c);
  return {c,confirm:()=>buttons[1].action(),alerts,get reloaded(){return reloaded},get left(){return left}};
}
(async()=>{
  let x=context();
  x.c.recordCloudWriteError({code:'resource-exhausted'});
  assert.equal(x.c.cloudWritesPaused,true);
  assert.equal(x.c.cloudUnsynced,true);
  assert.equal(await x.c.pushToCloudOnce(),false);
  assert.equal(x.c.cloudWriteError.code,'resource-exhausted');
  x.c.recordCloudWriteError({code:'unavailable'});
  assert.equal(x.c.cloudWritesPaused,false);

  x=context();
  const unchanged={id:'a',points:0},changed={id:'b',points:1},conflict={id:'c',points:0};
  x.c.state.matches=[unchanged,changed,conflict];
  for(const m of x.c.state.matches){x.c.dirtyMatchIds.add(m.id);x.c.editBase.set(m.id,JSON.stringify({...m,points:0}));x.c.cloudMatchBase.set(m.id,x.c.editBase.get(m.id));}
  x.c.cloudMatchBase.set('c',JSON.stringify({...conflict,points:2}));
  x.c.pruneUnchangedDirtyMatches();
  assert.deepEqual([...x.c.dirtyMatchIds],['b','c'],'real changes and concurrent edits still require transactions');

  let listens=0,writes=0;
  x=context({cloudConnectionState:'connected',cloudUnsynced:true,pushToCloud:()=>writes++,onCloudConnectionStatus(){}});
  x.c.window.cloudSync.retry=()=>listens++;
  x.c.retryCloudConnection();x.c.retryCloudConnection();
  assert.equal(listens,0);assert.equal(writes,1,'repeat clicks throttled');
  x.c.lastCloudRetryAt=0;x.c.cloudConnectionState='error';x.c.retryCloudConnection();
  assert.equal(listens,1);

  x=context();x.c.state.matches=[{id:'a',pointsA:3,log:[{points:3}]}];
  x.c.dirtyMatchIds.add('a');
  x.c.backupAndGoOffline();x.confirm();
  assert.equal(x.reloaded,1);assert.equal(x.left,1);
  const backup=JSON.parse(x.c.localStorage.getItem('backup'));
  assert.deepEqual(backup.state.matches,x.c.state.matches);
  assert.deepEqual(backup.pendingMatchIds,['a']);
  assert.equal(x.c.sessionStorage.getItem('bx-rescue-offline'),'1');
  assert.equal(x.c.currentEventCode,null);
  x.c.restoreRescueBackup();x.confirm();assert.equal(x.reloaded,2);

  x=context();x.c.localStorage.setItem=()=>{throw Error('full')};
  x.c.backupAndGoOffline();x.confirm();
  assert.equal(x.reloaded,0);assert.equal(x.left,0);assert.equal(x.c.currentEventCode,'test-event');assert.equal(x.alerts.length,1);
  x=context({currentRole:'viewer'});x.c.backupAndGoOffline();assert.equal(x.reloaded,0);assert.equal(x.c.localStorage.getItem('backup'),null);
  console.log('PASS: quota pause, real-change filtering, conflict retention, retry dedup/throttle, complete backup, offline restore, storage failure, viewer guard');
})().catch(e=>{console.error(e);process.exitCode=1});
