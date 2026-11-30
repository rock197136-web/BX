const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/app.js','utf8'),noop=()=>{};
function storage(){const m=new Map;return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}
function context(){
  let buttons=[],left=0,reloaded=0,writes=0;
  const c={console,URL,URLSearchParams,Blob,setTimeout:()=>1,clearTimeout:noop,setInterval:()=>1,clearInterval:noop,queueMicrotask:noop,requestAnimationFrame:noop,
    sessionStorage:storage(),localStorage:storage(),navigator:{onLine:true},location:{href:'https://example.test/?code=ABCD',search:'',reload:()=>reloaded++},history:{replaceState:noop},
    document:{addEventListener:noop,querySelector:()=>null,querySelectorAll:()=>[],getElementById:()=>null,documentElement:{style:{setProperty:noop}},body:{classList:{toggle:noop}}},
    matchMedia:()=>({matches:false,addEventListener:noop}),addEventListener:noop};
  c.window=c;vm.createContext(c);vm.runInContext(source,c);const run=s=>vm.runInContext(s,c);
  for(const n of ['renderAll','renderReferee','refreshAfterScoreChange','applyRoleUI','updateCloudStatusUI','clearDrawMeter','announceAppStatus','mobileHapticFeedback','flashSaved','showToast','showAlert'])c[n]=noop;
  c.showConfirm=(m,fn)=>fn();c.showModal=(m,b)=>buttons=b;
  c.cloudSync={ready:true,leave:()=>left++,pushMeta:async()=>writes++,pushMatches:async()=>writes++};
  run(`currentEventCode='ABCD';currentRole='referee';cloudHasLoadedMatches=true;
    state={tournament:{name:'Test',format:'knockout',pointsToWin:4,status:'running'},players:[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'},{id:'d',name:'D'}],teams:[],matches:[],currentRound:1};state.matches=generateKnockoutBracket(state.players);`);
  return {c,run,get buttons(){return buttons},get left(){return left},get reloaded(){return reloaded},get writes(){return writes}};
}
(async()=>{
  for(const format of ['knockout','double_elimination','single','team3v3']){
    const x=context();x.c.format=format;
    x.run(`state.tournament.format=format;
      if(format==='double_elimination')state.matches=generateDoubleElimination(state.players);
      if(format==='single')state.matches=generateRoundRobin(state.players,'single');
      if(format==='team3v3'){state.teams=state.players.map(p=>({id:p.id,name:p.name,members:[1,2,3].map(i=>({id:p.id+i,name:p.name+i}))}));state.matches=generateKnockoutBracket(state.players);}
      onCloudConnectionStatus({phase:'error',error:{code:'resource-exhausted'}});`);
    assert.equal(x.run('localRescueActive'),true);assert.equal(x.left,1);assert.equal(x.reloaded,0);
    x.run(`mid=state.matches.find(m=>m.playerA&&m.playerB&&!m.isBye&&!m.inactive).id`);
    const score=format==='team3v3'?'recordTeamFinish':'recordFinish';
    x.run(`${score}(mid,'A','SPIN');undoLastPoint(mid)`);
    assert.equal(x.run('state.matches.find(m=>m.id===mid).log.length'),0);
    for(let i=0;i<400;i++){
      const id=x.run(`state.matches.find(m=>m.status!=='completed' && m.playerA && m.playerB && !m.inactive && !m.isBye)?.id`);
      if(!id)break;x.c.mid=id;x.run(`scoreInputLockedUntil.clear();${score}(mid,'A','SPIN')`);
    }
    assert.equal(x.run(`state.matches.filter(m=>!m.inactive && !m.isBye).every(m=>m.status==='completed')`),true,format+' completes');
    const before=x.run('JSON.stringify(state)');
    assert.deepEqual(JSON.parse(x.c.localStorage.getItem('beyblade-x-rescue-backup-v1')).state,JSON.parse(before));
    x.run(`onCloudMeta({name:'STALE',players:[]});onCloudMatches([]);retryCloudConnection()`);
    assert.equal(x.run('JSON.stringify(state)'),before);assert.equal(await x.run('pushToCloud()'),false);assert.equal(x.writes,0);
    x.run(`refereePanels=[{id:'p1',matchId:mid,label:'Court 1'}];savePanels()`);
    assert.equal(JSON.parse(x.c.localStorage.getItem('beyblade-x-rescue-backup-v1')).refereePanels[0].label,'Court 1');
    await x.c.loadLocalCache();assert.equal(x.run('localRescueActive'),true);
    x.c.restoreRescueBackup();x.buttons[1].action();assert.equal(x.reloaded,0);assert.equal(x.run('JSON.stringify(state)'),before);
    console.log('PASS: '+format+' quota -> scoring/undo/complete, persistent backup, no new writes, reload/restore');
  }
  let x=context();x.run(`currentRole='viewer';recordCloudWriteError({code:'permission-denied'})`);assert.equal(x.run('localRescueActive'),false);
  x=context();x.run(`cloudHasLoadedMatches=false;onCloudConnectionStatus({phase:'error',error:{code:'resource-exhausted'}})`);assert.equal(x.run('localRescueActive'),false);
  x=context();x.run(`recordCloudWriteError({code:'unavailable'})`);assert.equal(x.run('localRescueActive'),false);
  x=context();x.c.localStorage.setItem=()=>{throw Error('full')};x.run(`recordCloudWriteError({code:'permission-denied'})`);
  assert.equal(x.run('localRescueActive && rescueBackupFailed'),true);assert(x.c.sessionStorage.getItem('beyblade-x-tournament-v1'));
  console.log('PASS: viewer/partial-join guards, transient failure, storage-full survival');
  x=context();let release;x.c.cloudSync.pushMeta=()=>new Promise(r=>release=r);
  const saving=x.run('pushToCloud()');await Promise.resolve();await Promise.resolve();await Promise.resolve();
  assert.equal(typeof release,'function');x.run(`recordCloudWriteError({code:'resource-exhausted'})`);release();await saving;
  assert.equal(x.writes,0);assert.equal(x.run('cloudSaveQueued'),0);
  console.log('PASS: late metadata acknowledgement cannot send match updates after rescue');
})().catch(e=>{console.error(e);process.exitCode=1});
