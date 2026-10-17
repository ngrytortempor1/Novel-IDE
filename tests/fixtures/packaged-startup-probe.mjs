import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import { _electron as electron } from '@playwright/test';
import {extractFile} from '@electron/asar';
const require = createRequire(import.meta.url);
const [executableArg,outputArg,countArg='20']=process.argv.slice(2);
const executable=path.resolve(executableArg), output=path.resolve(outputArg), count=Number(countArg);
if (!Number.isSafeInteger(count)||count<1||count>40) throw Error('Invalid diagnostic count');
const directory=path.dirname(fileURLToPath(import.meta.url));
const preload=path.join(directory,'packaged-startup-preload.cjs');
const loader=path.join(path.dirname(require.resolve('playwright-core')),'lib/server/electron/loader.js');
const asar=path.join(path.dirname(executable),'resources/app.asar');
const main=extractFile(asar,'dist/main.cjs');
const report={started_at:new Date().toISOString(),diagnostic_only:true,probe_asar_modified_with_bootstrap:true,main_sha256:createHash('sha256').update(main).digest('hex'),protocol:'Alternating ABBA order, fresh synthetic profiles, same 30-second first-window deadline. Both variants contain diagnostic compilation markers; barrier additionally uses the standard Playwright source-launch ready barrier and Chromium switches. This is not a timing-only causal comparison.',runs:[]};
fs.mkdirSync(path.dirname(output),{recursive:true});
const save=()=>fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
const bounded=async promise=>Promise.race([promise,new Promise(resolve=>setTimeout(()=>resolve({unavailable:'diagnostic-timeout'}),1000))]);
for(let i=0;i<count;i++)for(const mode of i%2?['barrier','baseline']:['baseline','barrier']){
  const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'novel-startup-probe-'));
  const profile=path.join(fixture,'user');
  const started=Date.now();let app;const row={index:i+1,mode,started_at:new Date().toISOString(),snapshots:[]};
  let stderr='';
  try{
    app=await electron.launch({executablePath:executable,args:['--disable-gpu'],env:{...process.env,NOVEL_WORKSPACE:path.join(fixture,'workspace'),NOVEL_USER_DATA:profile,NOVEL_PROBE_PRELOAD:preload,NOVEL_PROBE_BARRIER:mode==='barrier'?'1':'0',NOVEL_PROBE_PLAYWRIGHT_LOADER:loader}});
    app.process()?.stderr?.on('data',b=>{stderr=(stderr+b.toString()).slice(-2000);});
    const snapshot=()=>bounded(app.evaluate(({app,BrowserWindow},profile)=>({ready:app.isReady(),has_instance_lock:app.hasSingleInstanceLock(),profile_matches:app.getPath('userData')===profile,main_pid:process.pid,preloaded:globalThis.__novelProbePreloadLoaded,probe:globalThis.__novelStartupProbe,windows:BrowserWindow.getAllWindows().map(w=>({visible:w.isVisible(),loading:w.webContents.isLoading()})),requests:process._getActiveRequests().map(r=>r.constructor.name)}),profile).catch(e=>({unavailable:String(e)})));
    const deadline=Date.now()+30000;let early=false,page;
    while(Date.now()<deadline){
      page=app.windows().find(p=>!p.isClosed());if(page)break;
      if(!early&&Date.now()>deadline-25000){row.snapshots.push(await snapshot());early=true;}
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    row.snapshots.push(await snapshot());
    if(!row.snapshots.at(-1)?.preloaded||!row.snapshots.at(-1)?.probe)throw Error('Diagnostic bootstrap did not execute');
    row.first_window_observed=!!page;
    if(page){await page.getByRole('button',{name:'新しい作品をはじめる'}).waitFor({timeout:5000});row.welcome_visible=true;}
    row.elapsed_ms=Date.now()-started;
  }catch(error){row.error=String(error);}
  finally{
    if(app){
      const child=app.process();
      try{await Promise.race([app.close(),new Promise((_,reject)=>setTimeout(()=>reject(Error('close-timeout')),3000))]);row.close='completed';}catch(e){row.close=String(e);}
      if(child?.exitCode===null&&child.signalCode===null){
        try{
          if(process.platform==='win32')execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:5000,stdio:'pipe'});
          else child.kill();
          row.owned_launcher_tree_killed=true;
        }catch(e){row.cleanup_error=String(e);}
      }
    }
    row.stderr=stderr;
    // Keep owned fresh profiles for diagnostics; never retry broad deletion.
    row.fixture_retained=true;
    report.runs.push(row);save();
    console.log(JSON.stringify({index:row.index,mode,window:row.first_window_observed,elapsed_ms:row.elapsed_ms,phase:row.snapshots.at(-1)?.probe?.phase,instance_lock:row.snapshots.at(-1)?.has_instance_lock,error:row.error}));
  }
}
report.finished_at=new Date().toISOString();save();
