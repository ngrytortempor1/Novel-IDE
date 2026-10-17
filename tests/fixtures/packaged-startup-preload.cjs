// Diagnostic only: record startup boundaries without changing the shipped ASAR.
const fs = require('node:fs');
const Module = require('node:module');
globalThis.__novelProbePreloadLoaded = true;
if (process.env.NOVEL_PROBE_BARRIER === '1') {
  require(process.env.NOVEL_PROBE_PLAYWRIGHT_LOADER);
}
const original = Module.prototype._compile;
Module.prototype._compile = function(input, filename, ...rest) {
  const normalized = filename.replaceAll('\\', '/');
  if (!normalized.endsWith('/app.asar/dist/main.cjs')) return original.call(this, input, filename, ...rest);
  let source = input;
  const mark = phase => `globalThis.__novelStartupProbe.phase=${JSON.stringify(phase)};globalThis.__novelStartupProbe.events.push({phase:${JSON.stringify(phase)},at:Date.now()});`;
  const replaceOnce = (needle, replacement) => {
    if (source.split(needle).length !== 2) throw Error('Diagnostic marker is ambiguous: ' + needle);
    source = source.replace(needle, replacement);
  };
  replaceOnce('import_electron2.app.whenReady().then(async () => {', 'import_electron2.app.whenReady().then(async () => {' + mark('ready'));
  replaceOnce('if (!import_electron2.app.requestSingleInstanceLock()) {', mark('requesting-instance-lock') + 'if (!import_electron2.app.requestSingleInstanceLock()) {' + mark('instance-lock-denied'));
  replaceOnce('import_electron2.app.on("second-instance",', mark('instance-lock-acquired') + 'import_electron2.app.on("second-instance",');
  replaceOnce('await chatgptAuth.restore().catch(() => {', mark('restoring-auth') + 'await chatgptAuth.restore().catch(() => {');
  const section = source.indexOf('import_electron2.app.whenReady().then(async () => {');
  const previous = source.indexOf('let previous = "";', section);
  if (previous < 0) throw Error('Post-auth diagnostic marker missing');
  source = source.slice(0, previous) + mark('auth-restored') + source.slice(previous);
  replaceOnce('win = new import_electron2.BrowserWindow({', mark('creating-window') + 'win = new import_electron2.BrowserWindow({');
  replaceOnce('win.webContents.session.webRequest.onBeforeRequest(', mark('window-created') + 'win.webContents.session.webRequest.onBeforeRequest(');
  globalThis.__novelStartupProbe = { phase: 'module-start', events: [{phase:'module-start',at:Date.now()}] };
  return original.call(this, source, filename, ...rest);
};
