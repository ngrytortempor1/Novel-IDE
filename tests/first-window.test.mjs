import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {waitForFirstWindow,terminateOwnedLauncher} from './e2e/first-window.ts';

const page = {isClosed:()=>false};
test('existing window is returned without an event wait',async()=>{
  const app={process:()=>undefined,windows:()=>[page]};
  assert.equal(await waitForFirstWindow(app,100),page);
});
test('a delivered event is not required when window state becomes available',async()=>{
  const pages=[];
  const app={process:()=>undefined,windows:()=>pages};
  queueMicrotask(()=>pages.push(page));
  assert.equal(await waitForFirstWindow(app,200),page);
});
test('closed pages do not satisfy readiness',async()=>{
  let closed=false;
  const app={process:()=>undefined,windows:()=>[{isClosed:()=>true}],evaluate:async()=>({ready:true,windows:[]}),close:async()=>{closed=true;}};
  await assert.rejects(waitForFirstWindow(app,10),/First window missing after 10ms/);
  assert.equal(closed,true);
});
test('startup failure preserves diagnostics and closes only its own process',async()=>{
  const stderr=new EventEmitter();let killed=0;
  const child={stderr,exitCode:null,signalCode:null,kill:()=>{killed++;}};
  const app={process:()=>child,windows:()=>[],evaluate:async()=>({ready:true,windows:[]}),close:async()=>{throw Error('fixture close failed');}};
  queueMicrotask(()=>stderr.emit('data',Buffer.from('synthetic startup diagnostic')));
  await assert.rejects(waitForFirstWindow(app,10,child=>child.kill()),/synthetic startup diagnostic/);
  assert.equal(killed,1);
  assert.equal(stderr.listenerCount('data'),0);
});

test('Windows failure cleanup targets only the owned launcher PID and its tree',()=>{
  let command,args,options;
  const child={pid:8123,exitCode:null,signalCode:null,kill:()=>{throw Error('Must not kill only cmd.exe');}};
  terminateOwnedLauncher(child,'win32',(c,a,o)=>{command=c;args=a;options=o;return {status:0};});
  assert.equal(command,'taskkill.exe');
  assert.deepEqual(args,['/PID','8123','/T','/F']);
  assert.equal(options.windowsHide,true);
  assert.equal(options.timeout,5000);
});

test('exited and unidentified launchers never target a Windows process tree',()=>{
  let calls=0;
  const run=()=>{calls++;return {status:0};};
  terminateOwnedLauncher({pid:8123,exitCode:0,signalCode:null},'win32',run);
  assert.throws(()=>terminateOwnedLauncher({pid:undefined,exitCode:null,signalCode:null},'win32',run),/PID unavailable/);
  assert.equal(calls,0);
});
