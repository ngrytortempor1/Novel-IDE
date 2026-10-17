import fs from "node:fs";
import { execFileSync } from "node:child_process";
const script = `$all = @(Get-CimInstance Win32_Process); $root = $all | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*quality16-real-ai.mjs*' } | Select-Object -First 1; $ids = [System.Collections.Generic.HashSet[uint32]]::new(); if ($root) { [void]$ids.Add([uint32]$root.ProcessId); do { $changed = $false; foreach ($row in $all) { if ($ids.Contains([uint32]$row.ParentProcessId) -and $ids.Add([uint32]$row.ProcessId)) { $changed = $true } } } while ($changed) }; $rows = @($all | Where-Object { $ids.Contains([uint32]$_.ProcessId) -and $_.ProcessId -ne $root.ProcessId } | ForEach-Object { @{ pid = $_.ProcessId; name = $_.Name; created = [string]$_.CreationDate; rss = [long]$_.WorkingSetSize } }); @{ root_found = [bool]$root; processes = $rows; all = @($all | ForEach-Object { @{ pid = $_.ProcessId; created = [string]$_.CreationDate } }) } | ConvertTo-Json -Depth 5 -Compress`;
const report = { started_at: new Date().toISOString(), method: "Native Windows process descendants of the isolated real-model test harness; harness excluded. Summed RSS can double count shared pages. Other test apps excluded.", samples: [], known_processes: [], termination_check: "pending" };
const known = new Map(), destination = process.argv.find(a => a.startsWith("--output="))?.slice(9) || "docs/quality/v1.6.0/real-ai-memory.json";
const runFile = process.argv.find(a => a.startsWith("--run="))?.slice(6) || "docs/quality/v1.6.0/real-ai.json";
const start = Date.now();
while (Date.now() - start < 7200000) {
  const data = JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true }));
  const run = JSON.parse(fs.readFileSync(runFile, "utf8"));
  for (const process of data.processes) known.set(`${process.pid}:${process.created}`, { pid: process.pid, name: process.name, created: process.created });
  report.samples.push({ at: new Date().toISOString(), completed_cases: run.cases.length, root_found: data.root_found, process_count: data.processes.length, resident_bytes: data.processes.reduce((n, p) => n + p.rss, 0), processes: data.processes });
  report.known_processes = [...known.values()];
  if (!data.root_found) {
    if (!(run.finished_at || run.stopped_reason)) throw Error("Evaluation harness not found while report is incomplete");
    const alive = new Set(data.all.map(p => `${p.pid}:${p.created}`));
    report.remaining_known_processes = [...known.entries()].filter(([key]) => alive.has(key)).map(([, p]) => p);
    report.termination_check = report.remaining_known_processes.length ? "failed" : "passed";
    fs.writeFileSync(destination, JSON.stringify(report, null, 2) + "\n");
    if (report.remaining_known_processes.length) throw Error("Evaluation left child processes");
    break;
  }
  fs.writeFileSync(destination, JSON.stringify(report, null, 2) + "\n");
  await new Promise(r => setTimeout(r, 10000));
}
console.log(JSON.stringify({ samples: report.samples.length, termination_check: report.termination_check }));
