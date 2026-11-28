'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { renderReport, embeddedData, TEMPLATE, merge } = require('./report-harness.cjs');
const f = require('./fixtures.cjs');
const file = process.env.ASH_TEST_REPORT ? path.resolve(process.env.ASH_TEST_REPORT) : TEMPLATE;
const render = (data, controls = {}, meta = f.meta) => renderReport({ file, data, meta, controls });
const names = r => r.graph().data.map(n => n.name).join('\n');
const laneSessions = r => r.lanes().sessions();
const ms = s => new Date(f.time(s)).getTime();
const classic = (data, controls = {}, meta) => render(data, Object.assign({ treeMode: 'classic' }, controls), meta);
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
// Sample-weight blocked session-time of the current scope, as the incident brief states it.
function blockedSeconds(r) {
  r.get('briefRedact').checked = false; r.get('briefDownload').dispatch('click');
  const m = /Sample-weight blocked session-time \(seconds\): ([\d.]+)/.exec(r.get('briefText').value);
  assert.ok(m, 'brief should state the blocked session-time');
  return Number(m[1]);
}

test('capture merges partial series like ECharts without losing render callbacks', () => {
  const fn = () => {};
  const result = merge({ series: [{ type: 'custom', renderItem: fn, data: [1] }] }, { series: [{ data: [2] }] });
  assert.equal(result.series[0].type, 'custom');
  assert.equal(result.series[0].renderItem, fn);
  assert.deepEqual(result.series[0].data, [2]);
});

test('empty data renders a useful empty state without initializing charts', () => {
  const r = render([]);
  assert.match(r.get('lanes-view').innerHTML, /No blocking samples/i);
  assert.match(r.get('scopeCount').textContent, /no blocking/i);
  assert.equal(Object.keys(r.charts).length, 0);
});

test('reused instance/SID retains distinct serial identities and labels', () => {
  const r = classic([f.row(0, { module: 'OLD_SESSION' }), f.row(10, { serial: 201, module: 'NEW_SESSION' })], { laneStack: 'never' });
  assert.equal(laneSessions(r).size, 3, 'two incarnations plus one root');
  assert.ok(laneSessions(r).has('1:20,200') && laneSessions(r).has('1:20,201'));
  r.get('treeNext').dispatch('click');
  assert.match(names(r), /NEW_SESSION/);
  assert.doesNotMatch(names(r), /OLD_SESSION/);
});

test('unknown blocker serial is explicit and never merged with known incarnations', () => {
  const unknown = f.row(0); delete unknown.bSer;
  const r = render([unknown, f.row(10), f.row(20, { bSer: 101 })], { laneStack: 'never' });
  assert.equal(laneSessions(r).size, 4, 'one waiter and three distinct blocker identities');
  assert.match(text(r.get('sampleTableWrap').innerHTML), /unknown|serial[^.]{0,35}\?/i);
});

test('ON CPU enrichment is positive activity evidence, never an idle verdict', () => {
  const r = render([f.row(0, { bState: 'ON CPU', bSqlId: 'rootsql' })]);
  const detail = text(r.get('sampleTableWrap').innerHTML);
  assert.match(detail, /ON CPU/i);
  assert.doesNotMatch(detail, /was idle|likely an uncommitted transaction/i);
});

test('missing blocker evidence is uncertainty rather than proof of idleness', () => {
  const r = render([f.row(0)]);
  const detail = text(r.get('sampleTableWrap').innerHTML);
  assert.match(detail, /not observed \/ unknown/i);
  assert.match(detail, /absence from ASH does not prove idleness|Blocker activity is unknown/i);
  assert.doesNotMatch(detail, /was idle|likely an uncommitted transaction/i);
});

test('sparse blocking observations do not turn a long gap into blocked duration', () => {
  const r = render([f.row(0), f.row(600)], { laneStack: 'never' });
  // Historical ASH coverage is nominally 10 seconds per observation, not the
  // distance between the only two blocking timestamps in the entire window.
  assert.equal(blockedSeconds(r), 20);
  const waiting = r.lanes().bars('1:20,200').filter(b => b.kind === 'wait');
  assert.equal(waiting.length, 2, 'two separate observations, not one long bar');
  assert.ok(waiting.every(b => b.samples === 1 && b.t0 === b.t1), 'each sparse bar must represent exactly one sample');
});

test('explicit row weights determine blocked time independently of cell cadence', () => {
  const r = render([f.row(0, { sampleWeightMs: 15000 }), f.row(10, { sampleWeightMs: 5000 })]);
  assert.equal(blockedSeconds(r), 20);
  const fallback = render([f.row(0, { usecsPerRow: 1200000 })], {}, Object.assign({}, f.meta, { sampleWeightFactor: 10 }));
  assert.equal(blockedSeconds(fallback), 12);
});

test('ON CPU overrides a stale event name in blocker evidence', () => {
  const r = render([f.row(0, { bState: 'ON CPU', bEv: 'db file sequential read' })]);
  assert.match(text(r.get('sampleTableWrap').innerHTML), /Doing ON CPU|activity ON CPU/);
  assert.doesNotMatch(text(r.get('sampleTableWrap').innerHTML), /waiting: db file sequential read|activity waiting/);
});

test('selected-sample topology follows changing parents and survives cycles', () => {
  const r = classic(f.changing, { treeGroup: 'off' });
  assert.equal(r.graph().data.length, 3);
  assert.ok(r.graph().data.some(n => n.itemStyle.color === '#e67e22'), 'middle session both waits and blocks');
  const first = r.get('treeTime').textContent;
  r.get('treeNext').dispatch('click');
  assert.notEqual(r.get('treeTime').textContent, first);
  assert.equal(r.graph().data.length, 2);
  assert.match(names(r), /1:30/);
  assert.doesNotMatch(names(r), /1:5\b/);
  r.get('treeNext').dispatch('click');
  assert.equal(r.graph().data.length, 2, 'cycle contains each session once');
  assert.equal(r.graph().links.length, 2, 'both sampled cycle edges remain visible');
  r.get('treePrev').dispatch('click');
  assert.match(names(r), /1:30/);
});

test('fan-in grouping expands, search rings matches, selection isolates and resets', () => {
  const r = classic(f.fanIn);
  const grouped = r.graph().data.find(n => /×6/.test(n.name));
  assert.ok(grouped, 'six sibling waiters should form one visible group');
  assert.equal(r.graph().data.length, 4);
  r.charts['chart-tree'].emit('click', { dataType: 'node', data: grouped });
  assert.equal(r.graph().data.length, 9, 'group click expands all six waiters');
  assert.match(text(r.get('sampleTableWrap').innerHTML), /FANIN/);
  r.get('sessSearch').value = 'OTHER';
  r.get('sessSearch').dispatch('input'); r.flushTimers();
  assert.match(r.get('sessMatch').textContent, /1 session/);
  assert.ok(r.graph().data.some(n => n.itemStyle.borderColor === '#f1c40f'), 'matching node receives search ring');
  r.get('sessSearch').dispatch('keydown', { key: 'Enter' });
  assert.equal(r.graph().data.length, 2, 'search Enter isolates the matching chain');
  assert.match(text(r.get('treeChain').innerHTML), /only/i);
  const scope = r.get('scopeCount').textContent;
  r.background(ms(0));
  assert.equal(r.graph().data.length, 9);
  assert.equal(r.get('scopeCount').textContent, scope, 'selection never changes the scope');
  r.get('sessSearch').value = ''; r.get('sessSearch').dispatch('input'); r.flushTimers();
  assert.equal(r.get('sessMatch').textContent, '');
  assert.ok(r.graph().data.every(n => n.itemStyle.borderColor !== '#f1c40f'));
});

test('timeline click isolates a chain; background restores all; keyboard steps preserve isolation', () => {
  const r = classic(f.fanIn);
  assert.ok(r.lanes().sessions().has('1:80,800'));
  r.lanes().click({ k: '1:80,800', t: ms(0) });
  assert.equal(r.graph().data.length, 2);
  assert.equal(r.window.ASH_LINKED.selection.state.focus, '1:80,800', 'clicking a lane cell pins that session');
  const before = r.get('treeTime').textContent;
  r.get('treePanel').dispatch('keydown', { key: 'ArrowRight', target: { tagName: 'SECTION' } });
  assert.notEqual(r.get('treeTime').textContent, before);
  assert.equal(r.graph().data.length, 2);
  const after = r.get('treeTime').textContent;
  r.get('treePanel').dispatch('keydown', { key: 'ArrowRight', target: { tagName: 'INPUT' } });
  assert.equal(r.get('treeTime').textContent, after, 'typing in search must not step the sample');
  r.background(ms(10));
  assert.equal(r.graph().data.length, 4);
  assert.equal(r.window.ASH_LINKED.selection.state.focus, null, 'background click unpins');
});

test('stacking conserves fan-in membership and node drill-down includes downstream SQL evidence', () => {
  const r = classic(f.fanIn, { laneStack: 'always' });
  const stack = r.lanes().rows().find(x => x.kind === 'group');
  assert.ok(stack);
  assert.equal(stack.members.length, 6);
  const root = r.graph().data.find(n => n._node && n._node.isBlocker && !n._node.isWaiter && /ROOT/.test(n.name));
  r.charts['chart-tree'].emit('click', { dataType: 'node', data: root });
  const details = r.get('sampleTableWrap').innerHTML;
  for (const required of [/CONNECT BY NOCYCLE/i, /HEXTORAW\(/, /DBMS_ROWID\.ROWID_CREATE/, /dba_hist_sqltext/i, /ct-hint/, /APP.ORDERS/, /waitsql/]) assert.match(details, required);
});

test('rich checked-in demo data renders through the current template', () => {
  const demo = embeddedData(path.resolve(__dirname, '../reports/ash_blocking_demo.html'));
  assert.ok(demo.data.length > 100, 'fixture should remain representative');
  const r = render(demo.data, {}, demo.meta);
  assert.ok(r.lanes().rows().length > 5);
  assert.ok(r.stable().rows().length > 5);
  const bars = [...r.lanes().sessions()].flatMap(k => r.lanes().bars(k));
  assert.ok(bars.some(b => b.kind === 'wait'));
  assert.ok(bars.some(b => b.kind === 'hold'));
  const c = classic(demo.data, {}, demo.meta);
  assert.ok(c.graph().data.length > 5);
  assert.match(r.get('windowSqlBox').innerHTML, /windowSql/);
  assert.ok(!/NaN|Invalid Date/.test(r.get('scopeCount').textContent + r.get('treeTime').textContent));
});

// Enable after regenerating the checked-in demo. Template behavior remains the
// default test target while generated assets are being updated concurrently.
test('regenerated demo and injected template expose identical render output', { skip: !process.env.ASH_TEST_DEMO_PARITY }, () => {
  const demoFile = path.resolve(__dirname, '../reports/ash_blocking_demo.html');
  const fixture = embeddedData(demoFile);
  const a = renderReport({ file: TEMPLATE, ...fixture });
  const b = renderReport({ file: demoFile, ...fixture });
  for (const id of ['scopeCount', 'windowSqlBox', 'treeTime', 'treeStat', 'treeChain', 'sampleSel', 'sampleTableWrap', 'laneNote']) {
    assert.equal(a.get(id).innerHTML, b.get(id).innerHTML, id + ' HTML');
    assert.equal(a.get(id).textContent, b.get(id).textContent, id + ' text');
  }
  // JSON compares public chart payloads across VM realms and omits callbacks.
  for (const id of Object.keys(a.charts)) assert.equal(JSON.stringify(a.charts[id]._last), JSON.stringify(b.charts[id]._last), id);
});
