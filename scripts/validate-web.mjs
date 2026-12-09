import { readFile, access, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

const rootFiles = ['index.html', 'ai-worker.js', 'sw.js', 'manifest.json'];
const engineFiles = ['engines/berserk/berserk.js','engines/berserk/worker.js','engines/berserk/LICENSE'];
for (const file of rootFiles) await access(new URL('../' + file, import.meta.url), constants.R_OK);

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter(match => !/\bsrc\s*=/.test(match[1]) && match[2].trim());
if (inlineScripts.length === 0) throw new Error('No inline application script found.');

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicateIds.length) throw new Error('Duplicate HTML ids: ' + [...new Set(duplicateIds)].join(', '));
const idSet = new Set(ids);
const missingLabelTargets = [...html.matchAll(/<label\b[^>]*\bfor=["']([^"']+)["']/g)]
  .map(match => match[1]).filter(id => !idSet.has(id));
if (missingLabelTargets.length) throw new Error('Labels reference missing ids: ' + [...new Set(missingLabelTargets)].join(', '));
const missingScriptTargets = [...html.matchAll(/getElementById\(["']([^"']+)["']\)/g)]
  .map(match => match[1]).filter(id => !idSet.has(id));
if (missingScriptTargets.length) throw new Error('JavaScript references missing ids: ' + [...new Set(missingScriptTargets)].join(', '));
if (!html.includes('id="aiDeviceMode"') || !html.includes('id="explainMove"') || !html.includes('id="stopAiModel"') || !html.includes('id="kashaffOtaCheck"') || !html.includes('id="kashaffOtaStatus"') || !html.includes('id="settingsToggle"') || !html.includes('id="settingsMenu"') || !html.includes('id="engineDeviceMode"') || !html.includes('id="stopGameAnalysis"') || !html.includes('id="engineCompareBox"') || !html.includes('id="engineThreads"') || !html.includes('id="engineHash"') || !html.includes('id="engineBaseDepth"') || !html.includes('id="engineRefineDepth"') || !html.includes('id="coachStart"') || !html.includes('id="coachHint"') || !html.includes('id="strategyAnalysis"') || !html.includes('id="strategyResult"')) {
  throw new Error('Required AI, engine-device, background-analysis, or settings controls are missing from the page.');
}

const nativePatch = await readFile(new URL('./patch-native-stockfish.mjs', import.meta.url), 'utf8');
for (const token of ['setoption name Threads value', 'setoption name Hash value', 'threads', 'hashMb']) {
  if (!nativePatch.includes(token)) throw new Error('Native engine resource setting is not wired: ' + token);
}
for (const token of ['function getEngineSettings()', 'engineCfg.baseDepth', 'engineCfg.refineDepth', 'cfg.threads', 'cfg.hashMb', 'function updateEngineSettingsNote()']) {
  if (!html.includes(token)) throw new Error('Advanced engine setting is not connected: ' + token);
}

for (let i = 0; i < inlineScripts.length; i++) {
  new vm.Script(inlineScripts[i][2], { filename: 'index.html:inline-script-' + (i + 1) });
}

const worker = await readFile(new URL('../ai-worker.js', import.meta.url), 'utf8');
for (const token of ["task === 'strategy'", 'السيطرة على المركز وبنية البيادق', 'نشاط القطع', 'سلامة الملك والضغط', 'فرص التضحية أو التكتيك', 'coach_attempt_count', 'المحاولة الأولى', 'لا تكشف الحل في المحاولة الأولى']) {
  if (!worker.includes(token)) throw new Error('Strategic AI coaching requirement is missing: ' + token);
}
for (const token of ['id="evalScore"', 'id="bestArrowLine1"', 'id="bestArrowLine2"', 'id="bestArrowLine3"', 'function calculateTopThree', 'go movetime', 'إخفاء الأسهم الثلاثة']) {
  if (!html.includes(token)) throw new Error('Evaluation bar or top-three arrow requirement is missing: ' + token);
}
const workerCheck = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: worker, encoding: 'utf8' });
if (workerCheck.status !== 0) throw new Error(workerCheck.stderr || 'ai-worker.js syntax check failed.');


for (const file of engineFiles) await access(new URL('../' + file, import.meta.url), constants.R_OK);
const berserkWorker = await readFile(new URL('../engines/berserk/worker.js', import.meta.url), 'utf8');
const berserkCheck = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: berserkWorker, encoding: 'utf8' });
if (berserkCheck.status !== 0) throw new Error(berserkCheck.stderr || 'Berserk worker syntax check failed.');
const berserkLoader = await readFile(new URL('../engines/berserk/berserk.js', import.meta.url), 'utf8');
const berserkLoaderCheck = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: berserkLoader, encoding: 'utf8' });
if (berserkLoaderCheck.status !== 0) throw new Error(berserkLoaderCheck.stderr || 'Berserk loader syntax check failed.');
const sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
new vm.Script(sw, { filename: 'sw.js' });
const otaGenerator = await readFile(new URL('./generate-ota-manifest.mjs', import.meta.url), 'utf8');
const otaCheck = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: otaGenerator, encoding: 'utf8' });
if (otaCheck.status !== 0) throw new Error(otaCheck.stderr || 'OTA manifest generator syntax check failed.');
JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
JSON.parse(await readFile(new URL('../capacitor.config.json', import.meta.url), 'utf8'));

for (const file of rootFiles) await access(new URL('../www/' + file, import.meta.url), constants.R_OK);
await access(new URL('../www/engines/berserk/worker.js', import.meta.url), constants.R_OK);
const pieces = await readdir(new URL('../www/pieces', import.meta.url));
if (pieces.length === 0) throw new Error('www/pieces is empty.');

console.log('Web validation passed: inline JS, AI and Stockfish controls, service worker, DOM references, JSON config, and packaged assets.');
