import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {waitForFirstWindow} from './e2e/first-window.ts';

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
  await assert.rejects(waitForFirstWindow(app,10),/synthetic startup diagnostic/);
  assert.equal(killed,1);
  assert.equal(stderr.listenerCount('data'),0);
});
