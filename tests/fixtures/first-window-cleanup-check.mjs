import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {terminateOwnedLauncher} from '../e2e/first-window.ts';
assert.equal(process.platform,'win32');
const script=path.resolve('.tool-cache','owned-tree-'+randomUUID()+'.cjs');
fs.writeFileSync(script,'const {spawn}=require("node:child_process");const leaf=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{windowsHide:true,stdio:"ignore"});console.log(JSON.stringify({root:process.pid,descendant:leaf.pid}));setInterval(()=>{},1000);\n');
const root=spawn(process.execPath,[script],{windowsHide:true,stdio:['ignore','pipe','pipe']});
let descendant;
const alive=pid=>{try{process.kill(pid,0);return true;}catch(e){if(e.code==='ESRCH')return false;throw e;}};
try{
 const row=await new Promise((resolve,reject)=>{let data='';const timer=setTimeout(()=>reject(Error('Fixture startup timeout')),5000);root.stdout.on('data',b=>{data+=b.toString();if(data.includes('\n')){clearTimeout(timer);try{resolve(JSON.parse(data.split('\n')[0]));}catch(e){reject(e);}}});root.once('error',reject);});
 assert.equal(row.root,root.pid);descendant=row.descendant;assert.ok(Number.isSafeInteger(descendant)&&descendant>0);assert.ok(alive(descendant));
 terminateOwnedLauncher(root);
 const deadline=Date.now()+5000;
 while(Date.now()<deadline&&(alive(row.root)||alive(descendant)))await new Promise(resolve=>setTimeout(resolve,25));
 assert.equal(alive(row.root),false);assert.equal(alive(descendant),false);
 const report={checked_at:new Date().toISOString(),platform:'win32',owned_root_pid:row.root,owned_descendant_pid:descendant,root_identity_verified:true,root_terminated:true,descendant_terminated:true,scope:'Real Windows taskkill through the startup cleanup helper, targeting a freshly spawned synthetic Node process tree only. No application or unrelated process was targeted.'};
 const output='docs/quality/v1.6.0/native-startup-cleanup.json';fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{
 if(root.pid&&alive(root.pid))terminateOwnedLauncher(root);
 if(descendant&&alive(descendant))process.kill(descendant);
}
