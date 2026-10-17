import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {extractAll,extractFile,listPackage,statFile,createPackageWithOptions} from '@electron/asar';
const [sourceArg,targetArg]=process.argv.slice(2);
const source=path.resolve(sourceArg),target=path.resolve(targetArg),cache=path.resolve('.tool-cache');
assert.ok(target.startsWith(cache+path.sep));assert.ok(!fs.existsSync(target));
const stockAsar=path.join(source,'resources/app.asar');
const hash=async file=>{const h=createHash('sha256');for await(const b of fs.createReadStream(file))h.update(b);return h.digest('hex');};
const originalHash=await hash(stockAsar);
const work=fs.mkdtempSync(path.join(cache,'startup-probe-extract-'));
const copy=(from,to)=>{
 fs.mkdirSync(to,{recursive:true});
 for(const e of fs.readdirSync(from,{withFileTypes:true})){
  const input=path.join(from,e.name),output=path.join(to,e.name),rel=path.relative(source,input).replaceAll('\\','/');
  if(rel==='resources/app.asar'||rel==='resources/app.asar.unpacked')continue;
  assert.ok(!e.isSymbolicLink(),'Unexpected package symlink');
  if(e.isDirectory())copy(input,output);else fs.linkSync(input,output);
 }
};
copy(source,target);
extractAll(stockAsar,work);
const manifest=path.join(work,'package.json'),pkg=JSON.parse(fs.readFileSync(manifest));
assert.equal(pkg.main,'dist/main.cjs');
pkg.main='dist/startup-probe-bootstrap.cjs';fs.writeFileSync(manifest,JSON.stringify(pkg,null,2)+'\n');
fs.writeFileSync(path.join(work,pkg.main),'require(process.env.NOVEL_PROBE_PRELOAD);\nrequire("./main.cjs");\n');
const unpacked=listPackage(stockAsar).map(p=>p.replace(/^[/\\]/,'')).filter(p=>statFile(stockAsar,p).unpacked);
const options=unpacked.length?{unpack:unpacked.length===1?unpacked[0]:'{'+unpacked.join(',')+'}'}:{};
const probeAsar=path.join(target,'resources/app.asar');
await createPackageWithOptions(work,probeAsar,options);
assert.equal(await hash(stockAsar),originalHash,'Shipped ASAR changed');
assert.ok(extractFile(probeAsar,'dist/main.cjs').equals(extractFile(stockAsar,'dist/main.cjs')));
const report={diagnostic_only:true,stock_asar_sha256:originalHash,probe_asar_sha256:await hash(probeAsar),stock_asar_unchanged:true,stock_main_bytes_preserved:true,changes:'Diagnostic bootstrap entrypoint only. CJS compilation markers and optional standard Playwright ready barrier are enabled by the diagnostic driver. This ASAR is never a release asset.',unpacked_entries:unpacked.length};
fs.writeFileSync(target+'-preparation.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
