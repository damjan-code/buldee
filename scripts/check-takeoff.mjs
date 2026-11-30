// Focused regression reproduction: node scripts/check-takeoff.mjs [workbook.xlsx ...]
// Uses Node 24+'s TypeScript stripping; no uploaded job files belong in the repo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { zipSync, strToU8 } from 'fflate';
import { checkTakeoff } from '../lib/takeoff-quality.ts';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const script = html.slice(html.indexOf('async function run(){'), html.indexOf('\nconst bb='));
// Real uploads must never reach the simulation below the readiness guard.
async function attempt({ tool = 'takeoff', ready = false, unreachable = false, retained = true } = {}) {
  const log = { innerHTML: '', children: [], appendChild(n) { this.children.push(n); } };
  const button = { disabled: false };
  let liveCalls = 0;
  const context = vm.createContext({
    $: id => ({ '#jobName': { value: 'Test project' }, '#log': log, '#run': button })[id],
    document: { createElement: () => ({ setAttribute() {} }) },
    picked: new Set([tool === 'takeoff' ? 'daskal-takeoff' : tool]),
    askMarkup: async () => 15,
    isSample: false, files: [{ name: 'plans.pdf' }], FILEMAP: new Map(retained ? [['plans.pdf', {}]] : []),
    liveReady: async () => ({ takeoff: ready, estimate: ready, unreachable, missing: { takeoff: ['BULDEE_TAKEOFF_AGENT_ID'] } }),
    runLive: () => { liveCalls++; },
  });
  await vm.runInContext(script + '\nrun()', context);
  return { liveCalls, message: log.children[0]?.textContent, disabled: button.disabled };
}
assert.match((await attempt()).message, /not configured/);
assert.equal((await attempt()).liveCalls, 0);
assert.equal((await attempt()).disabled, false);
assert.match((await attempt({ unreachable: true })).message, /Could not check/);
assert.match((await attempt({ retained: false, ready: true })).message, /reselect all project files/);
assert.match((await attempt({ tool: 'schedule' })).message, /not connected/);
assert.equal((await attempt({ ready: true })).liveCalls, 1);
assert.equal((await attempt({ ready: true, tool: 'estimate' })).liveCalls, 1);

// Readiness is rechecked on each attempt (a temporary outage must not be cached).
let checks = 0;
const readiness = vm.createContext({ fetch: async () => {
  if (++checks === 1) throw new Error('offline');
  return { ok: true, json: async () => ({ ready: true, estimate: true }) };
} });
const readinessScript = html.slice(html.indexOf('async function liveReady(){'), html.indexOf('\nfunction codeHeader'));
vm.runInContext(readinessScript, readiness);
assert.equal((await vm.runInContext('liveReady()', readiness)).unreachable, true);
assert.equal((await vm.runInContext('liveReady()', readiness)).takeoff, true);

const downloadScript = html.slice(html.indexOf('function downloadProject('), html.indexOf('\n$("#pvTplBlank")'));
let saved = false, warning = '';
const downloads = vm.createContext({ dlSay: (_, message) => { warning = message; }, saveXlsx: () => { saved = true; }, buildWorkbook() {} });
vm.runInContext(downloadScript + '\ndownloadProject({sample:false}, {})', downloads);
assert.equal(saved, false);
assert.match(warning, /Old demo result/);
vm.runInContext('downloadProject({sample:true}, {})', downloads);
assert.equal(saved, true);

// A synthetic prototype is rejected regardless of its .xlsx extension.
const zip = {
  'xl/workbook.xml': '<workbook><sheets><sheet name="Summary" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="A90" t="inlineStr"><is><t>Prototype: these lines are sample quantities, not read from your drawings.</t></is></c></row></sheetData></worksheet>',
};
const result = checkTakeoff(zipSync(Object.fromEntries(Object.entries(zip).map(([k, v]) => [k, strToU8(v)]))));
assert(result.issues.some(s => /prototype\/sample/.test(s)));
assert(result.issues.some(s => /project name/.test(s)));
assert.throws(() => checkTakeoff(strToU8('not an Excel file')));
console.log('PASS: real upload routing, service recovery, legacy demo guard, and workbook checks');
for (const file of process.argv.slice(2)) console.log(file, JSON.stringify(checkTakeoff(readFileSync(file)), null, 2));
