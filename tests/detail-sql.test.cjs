'use strict';
// Session label presets, the linked summary, event-aware holder wording, the sample-detail
// tree table and the "SQL involved in blocking" section (meta.sqlInfo).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderReport } = require('./report-harness.cjs');
const f = require('./fixtures.cjs');
const render = (rows, controls = {}, meta = f.meta) => renderReport({ data: rows, meta, controls });
const key = (sid, serial, inst = 1) => `${inst}:${sid},${serial}`;
const W = (t, sid, bSid, extra = {}) => f.row(t, Object.assign({ sid, serial: sid * 10, bSid, bSer: bSid * 10 }, extra));
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// lane labels carry the tree glyphs (◆ root, ↳ depth) in front of the session label
const laneLabel = (r, k) => String((r.lanes().rows().find(x => x.k === k) || {}).label).replace(/^[^0-9A-Za-z]+/, '');
const plain = x => JSON.parse(JSON.stringify(x));   // VM-realm arrays → this realm, for deepEqual
const graphLabel = (r, k) => (r.stable().rows().find(x => x.k === k) || {}).label;
const sel = r => r.window.ASH_LINKED.selection;
const sql = r => r.window.ASH_LINKED.views.sql;

test('session label presets rename sessions in the timeline and the graph; empty fields fall back to the SID', () => {
  const rows = [0, 10, 20].flatMap(t => [
    W(t, 21, 10, { prog: 'JDBC Thin Client', bProg: 'oracle@db1.example (LGWR)', bUser: 'SYS', bMod: undefined }),
    W(t, 22, 10, { prog: 'sqlplus@app2.example (TNS V1-V3)', module: 'BATCH', bProg: 'oracle@db1.example (LGWR)', bUser: 'SYS', bMod: undefined }),
    W(t, 31, 30, { user: undefined, module: undefined, action: undefined, sqlId: undefined, bUser: undefined, bMod: undefined })
  ]);
  const r = render(rows, { laneStack: 'never' });
  assert.equal(laneLabel(r, key(21, 210)), '1:21,210 · APP · ORDERS', 'default: SID · user · module');
  r.change('labelPreset', 'user,prog');
  assert.equal(laneLabel(r, key(21, 210)), 'APP · JDBC Thin Client');
  assert.equal(laneLabel(r, key(22, 220)), 'APP · sqlplus', 'program without the host part');
  assert.match(laneLabel(r, key(10, 100)), /SYS · LGWR/, 'background programs show their process name');
  assert.equal(laneLabel(r, key(31, 310)), '1:31,310', 'no identity at all: the SID');
  assert.equal(graphLabel(r, key(21, 210)), 'APP · JDBC Thin Client', 'the graph uses the same labels');
  r.change('labelPreset', 'id,module,action');
  assert.equal(laneLabel(r, key(22, 220)), '1:22,220 · BATCH/UPDATE', 'module then action read as module/action');
  r.change('labelPreset', 'id,sqlId');
  assert.equal(laneLabel(r, key(21, 210)), '1:21,210 · waitsql', 'the most frequent SQL id of the session');
  assert.match(text(r.get('sampleTableWrap').innerHTML), /1:21,210 · waitsql/, 'the sample detail follows the preset');
});

test('the sticky investigation toolbar holds scope, display, find and export; option selects become buttons', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../assets/template.html'), 'utf8');
  const start = html.indexOf('<div id="investigation" class="tbar"'), bar = html.slice(start, html.indexOf('<div class="qs" id="shortcuts"', start));
  for (const id of ['scopeBtn', 'displayBtn', 'exportBtn', 'scopePop', 'displayPop', 'exportPop', 'scopeChips', 'scopeCount', 'scopeFacets', 'scopeReset',
    'colorBy', 'labelPreset', 'labelToks', 'laneStack', 'topN', 'sessSearch', 'sessMatch', 'briefDownload', 'briefRedact', 'briefText', 'windowSqlBox'])
    assert.match(bar, new RegExp('id="' + id + '"'), id);
  for (const id of ['colorBy', 'laneStack', 'topN', 'laneArrows', 'laneOrder', 'treeMode', 'graphMode', 'graphDepth', 'sqlSort'])
    assert.match(html, new RegExp('<select id="' + id + '"[^>]*data-seg='), id + ' is drawn as segmented buttons');
  assert.match(html, /id="episodeStrip"/);
  assert.doesNotMatch(html, /id="kpis"|id="findings"|class="controls"|Key findings|id="filterModule"/);
  const r = render([W(0, 21, 10), W(10, 21, 10)]);
  assert.match(r.get('scopeCount').textContent, /^2 matching waiter rows of 2 · 1 contention episode$/);
  assert.match(r.get('windowSqlBox').innerHTML, /dba_hist_active_sess_history/);
  r.window.ASH_LINKED.views.scope.keep('module', 'NOPE');
  assert.match(r.get('scopeCount').textContent, /^0 matching .*Reset scope/);
  assert.match(r.get('scopeChips').innerHTML, /module = <b>NOPE<\/b>/);
});

test('scope facets: several values per field, exclusion, counts under the other filters, chips and shortcuts', () => {
  const rows = [0, 10].flatMap(t => [W(t, 21, 10, { module: 'A', ev: 'enq: TX - row lock contention' }), W(t, 22, 10, { module: 'B', ev: 'enq: TX - row lock contention' }),
    W(t, 23, 30, { module: 'C', ev: 'buffer busy waits', wc: 'Concurrency' })]);
  const r = render(rows), sc = r.window.ASH_LINKED.views.scope;
  const mod = () => sc.facets().find(x => x.field === 'module').values;
  assert.deepEqual(JSON.parse(JSON.stringify(mod().map(v => [v.v, v.n, v.sessions]))), [['A', 2, 1], ['B', 2, 1], ['C', 2, 1]]);
  sc.keep('module', 'A'); sc.keep('module', 'B');
  assert.match(r.get('scopeCount').textContent, /^4 matching/, 'any of the kept values');
  assert.equal(mod().length, 3, "a facet's own filter does not hide its other values");
  sc.exclude('ev', 'enq: TX - row lock contention');
  assert.match(r.get('scopeCount').textContent, /^0 matching/);
  assert.match(r.get('scopeChips').innerHTML, /wait event ≠/);
  sc.clear();
  const s = JSON.parse(JSON.stringify(sc.shortcuts()));
  assert.deepEqual(s.map(x => x.id), ['root', 'peak', 'sql', 'locks', 'other', 'long']);
  assert.match(s.find(x => x.id === 'locks').a, /4 of 6 rows/);
  sc.run('locks');
  assert.deepEqual(JSON.parse(JSON.stringify(sc.state())), { ev: { inc: ['enq: TX - row lock contention'], exc: [] } });
  assert.match(r.get('scopeCount').textContent, /^4 matching/);
  sc.run('locks');
  assert.deepEqual(JSON.parse(JSON.stringify(sc.state())), {}, 'running it again clears it');
  sc.run('root');
  assert.ok(r.window.ASH_LINKED.selection.state.chain, 'the root-blocker shortcut isolates a chain');
});

test('values in the sample detail and the cards open the value menu', () => {
  const r = render([W(0, 21, 10)]);
  const html = r.get('sampleTableWrap').innerHTML;
  for (const f of ['ev', 'obj', 'sqlId', 'user', 'module']) assert.match(html, new RegExp('class="fval"[^>]*data-fvf="' + f + '"'), f);
});

test('the header and the footer link to the project on GitHub', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../assets/template.html'), 'utf8');
  const repo = 'https://github.com/davidbudac/ash_blocking_sessions';
  const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
  const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  for (const part of [header, footer]) assert.match(part, new RegExp('<a [^>]*href="' + repo.replace(/[.\/]/g, '\\$&') + '"[^>]*rel="noopener noreferrer"'));
});

test('dark mode: tokens for both themes, a header toggle, the stored choice applied before first paint', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../assets/template.html'), 'utf8');
  const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
  assert.match(header, /<button[^>]*id="themeToggle"/);
  assert.match(html, /:root\[data-theme="dark"\] \{/);
  assert.match(html, /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\)/);
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(head, /localStorage\.getItem\('ash-report-theme'\)/, 'early script in <head>');
  const r = render([W(0, 21, 10)]);
  r.get('themeToggle').dispatch('click');   // no DOM root in the harness: must not throw
});

test('idle-holder and COMMIT / ROLLBACK wording only for lock waits', () => {
  const chainOf = rows => { const r = render(rows); const m = r.window.ASH_LINKED.model(); sel(r).set({ chain: m.chains[0].id }, 'test'); return { r, c: m.chains[0] }; };
  const span = ev => { const rows = []; for (let t = 0; t <= 100; t += 10) [21, 22, 23, 24, 25].forEach(w => rows.push(W(t, w, 10, { ev, wc: 'Configuration', bUser: undefined, bMod: undefined, obj: undefined }))); return rows; };
  const logSwitch = chainOf(span('log file switch (archiving needed)'));
  assert.equal(logSwitch.c.idleSuspect, false, 'an unseen LGWR-like holder is not an idle suspect');
  const card = text(logSwitch.r.get('selCards').innerHTML);
  assert.doesNotMatch(card, /idle-in-transaction|COMMIT/);
  assert.doesNotMatch(logSwitch.c.label, / · \]/, 'no empty object in the chain label');
  const tx = chainOf(span('enq: TX - row lock contention'));
  assert.equal(tx.c.idleSuspect, true);
  assert.match(text(tx.r.get('selCards').innerHTML), /idle-in-transaction suspect/);
});

test('session card: resource in words, sub-second TIME_WAITED', () => {
  const rows = [0, 10, 20].map(t => W(t, 21, 10, { ev: 'log file switch completion', obj: undefined, tw: t === 20 ? 23000 : undefined }));
  const r = render(rows);
  sel(r).set({ focus: key(21, 210) }, 'test');
  const card = text(r.get('selCards').innerHTML);
  assert.match(card, /TIME_WAITED 23ms/);
  assert.doesNotMatch(card, /\|/, 'no raw resource keys');
});

test('sample detail is a tree table: holders first, similar waiters fold into ×N, full facts in detail rows', () => {
  const r = render(f.fanIn.filter(d => d.t === f.time(0)));
  const html = r.get('sampleTableWrap').innerHTML;
  assert.match(html, /class="st-table"/);
  assert.match(text(html), /×6 FANIN\/UPDATE/);
  const groupMembers = html.match(/data-st-grp="\d+" hidden/g) || [];
  assert.equal(groupMembers.length, 6, 'the six members are rows hidden under the group');
  assert.ok(html.indexOf('root blocker') < html.indexOf('×6'), 'the holder row comes before its waiters');
  assert.match(html, /class="st-detail" data-st-for="\d+" hidden/);
  assert.match(html, /data-sql="waitsql"/, 'SQL ids link to the SQL section');
  assert.match(text(html), /file 4 block 5 row 6/);
  assert.match(text(html), /TX enqueue/);
});

test('SQL section: waiter and holder statements with ASH roles; sqlInfo adds full text, AWR statistics and the plan', () => {
  const meta = Object.assign({}, f.meta, {
    dbId: 42,
    awrSnaps: { from: 7, to: 8, begin: f.time(-600), end: f.time(3000) },
    sqlInfo: { waitsql: { text: 'update orders\n   set status = :1\n where id = :2', textLen: 44, cmd: 'UPDATE', plans: [
      { phv: 123, ash: 9, stat: { execs: 10, elaUs: 5e6, apwUs: 4e6, gets: 100, rows: 10, schema: 'APP' }, linesTotal: 3, lines: [
        { id: 0, d: 0, op: 'UPDATE STATEMENT', cost: 2 }, { id: 1, pid: 0, d: 1, op: 'UPDATE', own: 'APP', obj: 'ORDERS' },
        { id: 2, pid: 1, d: 2, op: 'INDEX', opt: 'UNIQUE SCAN', own: 'APP', obj: 'ORDERS_PK', card: 1, ap: '"ID"=:2' }] }] } }
  });
  const rows = [0, 10, 20].flatMap(t => [W(t, 21, 10, { bSqlId: 'rootsql', bState: 'ON CPU' }), W(t, 22, 10, { bSqlId: 'rootsql', bState: 'ON CPU' })]);
  const r = render(rows, {}, meta);
  const items = sql(r).items();
  assert.deepEqual(plain(items.map(o => o.id)), ['waitsql', 'rootsql']);
  assert.equal(items[0].wait, 6);
  assert.equal(items[1].hold, 3, 'one holder sample per sample time, not per waiter row');
  const body = text(sql(r).body('waitsql'));
  for (const re of [/Full statement text/, /where id = :2/, /UNIQUE SCAN/, /APP\.ORDERS_PK/, /access\("ID"=:2\)/, /Application wait \(locks\) 4\.0s 400ms/, /Elapsed 5\.0s 500ms/, /AWR snapshots 7–8/])
    assert.match(body, re);
  assert.match(text(sql(r).body('rootsql')), /select \* from accounts.*No AWR statistics or plans/);
  const own = sql(r).sqlFor('waitsql');
  assert.match(own, /DBMS_XPLAN\.DISPLAY_AWR\(sql_id => 'waitsql', db_id => 42, con_id => 3/);
  r.change('sqlSort', 'hold');
  assert.equal(sql(r).items()[0].id, 'rootsql');
  r.get('sqlFind').value = 'accounts'; r.get('sqlFind').dispatch('input'); r.flushTimers();
  assert.deepEqual(plain(sql(r).items().map(o => o.id)), ['rootsql']);
});

test('SQL section degrades to snippets for reports without sqlInfo', () => {
  const r = render([W(0, 21, 10)]);
  assert.match(text(sql(r).body('waitsql')), /First 200 characters .*current version/);
  assert.match(r.get('sqlNote').textContent, /need a report from the current version/);
});

test('emitter: retained-row weights are not scaled again; SQL details are read-only selects', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../sql/20_emit_html.sql'), 'utf8');
  assert.match(src, /'sampleWeightMs' VALUE CASE WHEN w\.usecs_per_row > 0 THEN w\.usecs_per_row \/ 1000 END/);
  assert.match(src, /'sampleWeightFactor' VALUE 1,/);
  for (const v of ['dba_hist_sqltext', 'dba_hist_sqlstat', 'dba_hist_sql_plan', 'v\\$sqlcommand']) assert.match(src, new RegExp(v));
  assert.doesNotMatch(src.replace(/--[^\n]*/g, ''), /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER TABLE|TRUNCATE)\b/i, 'no DML/DDL in the emitter');
});
