import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {writeJsonAtomic} from './quality16-evidence-io.mjs';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'quality16-evidence-'));
  const target = path.join(root,'record.json');
  fs.writeFileSync(target,JSON.stringify({previous:true}));
  t.after(()=>{for(const name of fs.readdirSync(root))fs.unlinkSync(path.join(root,name));fs.rmdirSync(root);});
  return target;
}
test('transient sharing errors retain old JSON until complete atomic replacement', t=>{
  const target=fixture(t);let calls=0;
  writeJsonAtomic(target,{complete:true},(pending,destination)=>{
    if(++calls<=3){assert.deepEqual(JSON.parse(fs.readFileSync(destination)),{previous:true});throw Object.assign(Error('sharing'),{code:'EPERM'});}
    fs.renameSync(pending,destination);
  },()=>{});
  assert.equal(calls,4);assert.deepEqual(JSON.parse(fs.readFileSync(target)),{complete:true});
});
test('fatal or persistent errors preserve the prior complete record and report failure',t=>{
  const target=fixture(t);
  for(const code of ['ENOSPC','EACCES']){
    let calls=0;
    assert.throws(()=>writeJsonAtomic(target,{complete:true},()=>{calls++;throw Object.assign(Error(code),{code});},()=>{}),new RegExp(code));
    assert.equal(calls,code==='ENOSPC'?1:10);
    assert.deepEqual(JSON.parse(fs.readFileSync(target)),{previous:true});
    assert.equal(fs.readdirSync(path.dirname(target)).length,1);
  }
});
