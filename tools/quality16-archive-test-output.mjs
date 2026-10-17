// Preserve this run's generated screenshots/reports without relabeling older
// release evidence. The build's current dependency inventory stays current.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const label = process.argv[2];
if (!label || !/^[a-z0-9-]+$/.test(label)) throw Error('Supply a unique archive label');
const root = path.resolve('.');
const destination = path.resolve('docs/quality/v1.6.0/generated', label);
if (!destination.startsWith(path.join(root, 'docs/quality/v1.6.0/generated') + path.sep) || fs.existsSync(path.join(destination, 'manifest.json'))) throw Error('Unexpected archive path');
const recovering = fs.existsSync(destination);
const changed = execFileSync('git', ['diff', '--name-only', '-z', '--', 'docs'], {maxBuffer: 1024 * 1024}).toString('utf8').split('\0').filter(Boolean);
const files = recovering ? fs.readdirSync(destination).map(file => file.replaceAll('__', '/')) : changed.filter(file => /\.(?:png|json)$/.test(file) && file !== 'docs/quality/third-party-inventory.json' && !file.startsWith('docs/quality/v1.6.0/'));
fs.mkdirSync(destination, {recursive: true});
const sha = data => createHash('sha256').update(data).digest('hex');
const records = [];
for (const file of files) {
  const source = path.resolve(file);
  if (!source.startsWith(path.join(root, 'docs') + path.sep) || !fs.lstatSync(source).isFile()) throw Error(`Unexpected generated file: ${file}`);
  const target = file.replaceAll('/', '__');
  const bytes = fs.readFileSync(recovering ? path.join(destination, target) : source);
  const original = execFileSync('git', ['cat-file', '--filters', `HEAD:${file}`], {maxBuffer: 16 * 1024 * 1024});
  fs.writeFileSync(path.join(destination, target), bytes);
  records.push({source: file, archived: target, generated_sha256: sha(bytes), original_sha256: sha(original)});
}
const manifest = {base_commit: execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim(), archived_at: new Date().toISOString(), original_hash_method: 'git cat-file --filters; includes repository working-tree line-ending rules', records};
fs.writeFileSync(path.join(destination, 'manifest.pending.json'), JSON.stringify(manifest, null, 2) + '\n');
if (files.length) execFileSync('git', ['restore', '--', ...files]);
for (const row of records) if (sha(fs.readFileSync(row.source)) !== row.original_sha256) throw Error(`Restore mismatch: ${row.source}`);
fs.renameSync(path.join(destination, 'manifest.pending.json'), path.join(destination, 'manifest.json'));
console.log(JSON.stringify({archived_files: records.length, all_previous_files_restored_exactly: true}));
