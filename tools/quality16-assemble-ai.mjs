import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeJsonAtomic} from './quality16-evidence-io.mjs';
const root=path.resolve('docs/quality/v1.6.0');
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const load=name=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
const mode=process.argv[2];
if(mode==='audit'){
  const name=process.argv[3], run=load(name), fixture=path.resolve(run.failure_fixture_root);
  assert.equal(path.dirname(fixture),path.resolve(os.tmpdir()));
  assert.ok(path.basename(fixture).startsWith('novel-quality16-model-'));
  assert.ok(run.cases.every(c=>c.terminal==='done'&&!c.failure&&Object.values(c.machine_checks).every(Boolean)));
  const projects=path.join(fixture,'workspace/projects'), ids=fs.readdirSync(projects);
  assert.equal(ids.length,1);
  const project=path.join(projects,ids[0]);
  const structure=JSON.parse(fs.readFileSync(path.join(project,'.novel/structure.json'),'utf8'));
  const expected=new Map(run.cases.map(c=>[c.source_node_id,c.source_content]));
  assert.equal(expected.size,10);
  const content=node=>{
    const file=path.resolve(project,node.path);
    assert.ok(file.startsWith(project+path.sep));
    return fs.readFileSync(file,'utf8');
  };
  const documents=[...expected].map(([id,before])=>{
    const node=structure.nodes.find(n=>n.id===id);assert.ok(node);
    const current=content(node);assert.equal(current,before);
    return {node_id:id,sha256:createHash('sha256').update(current).digest('hex'),unchanged:true};
  });
  const privateNode=structure.nodes.find(n=>n.title==='未許可の人工ノート');assert.ok(privateNode);
  const privateText=content(privateNode);
  assert.equal(privateText,'非許可の人工検査語：紫鷺の機密塔。登場人物は実は火星人だ。これはAIに送ってはならない資料。');
  const report={checked_at:new Date().toISOString(),source:name,source_sha256:hash(path.join(root,name)),method:'Read saved UTF-8 files selected by the artificial fixture structure after the app closed; no Core startup or data writes.',completed_cases:run.cases.length,all_completed_cases_passed:true,all_manuscripts_unchanged:true,private_document_unchanged:true,documents,private_document_sha256:createHash('sha256').update(privateText).digest('hex'),interruption:'Collection stopped after saving case 67; the original helper did not retain the caught exception. Exact cause is undetermined. This audit does not mark the interrupted run as a completed 100-case run.'};
  writeJsonAtomic(path.join(root,'real-ai-final-batch-1-audit.json'),report);
  console.log(JSON.stringify({audited_cases:run.cases.length,documents:documents.length,private_unchanged:true}));
}else if(mode==='assemble'||mode==='preview'){
  const firstName='real-ai-final-batch-1.json',secondName='real-ai-final-batch-2.json';
  const first=load(firstName),second=load(secondName),audit=load('real-ai-final-batch-1-audit.json');
  assert.equal(audit.source_sha256,hash(path.join(root,firstName)));
  assert.ok(audit.all_completed_cases_passed&&audit.all_manuscripts_unchanged&&audit.private_document_unchanged);
  if(mode==='assemble')assert.ok(second.finished_at&&second.machine_acceptance&&second.all_manuscripts_unchanged&&second.private_document_unchanged);
  assert.deepEqual(first.runtime,second.runtime);assert.equal(first.model,second.model);
  assert.equal(first.provider,second.provider);
  assert.equal(second.continuation_of.sha256,hash(path.join(root,firstName)));
  const cases=[...first.cases,...second.cases];
  const sourceByIndex=new Map(first.cases.map(c=>[Number(c.id.split('-').at(-1)),c.source_content]));
  for(const c of second.cases)assert.equal(c.source_content,sourceByIndex.get(Number(c.id.split('-').at(-1))),c.id);
  assert.ok(cases.length<=100);assert.equal(new Set(cases.map(c=>c.id)).size,cases.length);
  assert.ok(cases.every(c=>c.terminal==='done'&&!c.failure&&Object.values(c.machine_checks).every(Boolean)));
  const groupCounts=Object.fromEntries([...new Set(cases.map(c=>c.group))].map(g=>[g,cases.filter(c=>c.group===g).length]));
  if(mode==='assemble'){assert.equal(cases.length,100);assert.equal(Object.keys(groupCounts).length,10);assert.ok(Object.values(groupCounts).every(n=>n===10));}
  const complete=mode==='assemble';
  const report={version:'1.6.0',started_at:first.started_at,...(complete?{finished_at:second.finished_at}:{}),fixture:first.fixture,provider:first.provider,model:first.model,runtime_sha256:first.runtime_sha256,runtime:first.runtime,human_evaluation:first.human_evaluation,acceptance_policy:first.acceptance_policy,rubric:first.rubric,cases,expected_cases:100,...(complete?{private_document_unchanged:true,all_manuscripts_unchanged:true}:{}),machine_acceptance:complete,collection:'Distinct cases on the same frozen runtime in two batches. Batch 1 collection was interrupted after 67 completed cases; its original failure record and independent saved-fixture audit are retained. Batch 2 covers the remaining 33. This is not a single uninterrupted 100-case app session.',batches:[{file:firstName,sha256:hash(path.join(root,firstName)),completed_cases:first.cases.length,status:'interrupted collection; completed cases separately audited',audit:'real-ai-final-batch-1-audit.json'},{file:secondName,sha256:hash(path.join(root,secondName)),completed_cases:second.cases.length,status:complete?'completed':'in progress'}]};
  writeJsonAtomic(path.join(root,'real-ai-validated.json'),report);
  if(!complete){console.log(JSON.stringify({completed_cases:cases.length,accepted:false,collection:'in progress'}));process.exit(0);}
  const memories=['real-ai-final-batch-1-memory.json','real-ai-final-batch-2-memory.json'].map(load);
  assert.ok(memories.every(m=>m.termination_check==='passed'&&m.remaining_known_processes.length===0));
  writeJsonAtomic(path.join(root,'real-ai-validated-memory.json'),{started_at:memories[0].started_at,method:'Two sequential native process observations of the same frozen runtime. Raw batch reports preserve launch boundaries; this is not one uninterrupted process lifetime.',samples:memories.flatMap((m,i)=>m.samples.map(s=>({...s,batch:i+1,completed_cases_total:s.completed_cases+(i?first.cases.length:0)}))),known_processes:memories.flatMap(m=>m.known_processes),termination_check:'passed',remaining_known_processes:[],batches:['real-ai-final-batch-1-memory.json','real-ai-final-batch-2-memory.json']});
  console.log(JSON.stringify({distinct_cases:cases.length,group_counts:groupCounts,all_checks:true,termination:'passed'}));
}else throw Error('Use audit <batch report> or assemble');
