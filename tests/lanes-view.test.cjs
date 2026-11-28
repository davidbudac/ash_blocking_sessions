'use strict';
// Linked lanes view (design/wait-chain-views/linked/HANDOFF.md, idea 04) through its test hooks
// window.ASH_LINKED.views.lanes: rows in forest order, wait/hold bars, pointer semantics, the shared
// selection (hover / pin / chain / range / groups / collapse) and the view's own controls.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { renderReport } = require('./report-harness.cjs');
const f = require('./fixtures.cjs');
const render = (rows, controls = {}, meta = f.meta) => renderReport({ data: rows, meta, controls });
const lanes = r => r.window.ASH_LINKED.views.lanes;
const sel = r => r.window.ASH_LINKED.selection;
const model = r => r.window.ASH_LINKED.model();
const key = (sid, serial, inst = 1) => `${inst}:${sid},${serial}`;
const ms = s => new Date(f.time(s)).getTime();
const plain = x => JSON.parse(JSON.stringify(x));
const W = (t, sid, bSid, extra = {}) => f.row(t, Object.assign({ sid, serial: sid * 10, bSid, bSer: bSid * 10 }, extra));
const kinds = r => lanes(r).rows().map(x => x.kind).join(',');
// n independent chains (own table row each, so roots never join); chain c has (c % 3) + 1 waiters
function manyChains(n) {
  const rows = [];
  for (let c = 0; c < n; c++) {
    for (let w = 0; w <= c % 3; w++) for (const t of [0, 10]) {
      rows.push(f.row(t, { sid: 1000 + c * 10 + w + 1, serial: 7, bSid: 1000 + c * 10, bSer: 7, obj: 'APP.T' + c, curRow: c, module: 'M' + c, action: 'A' + w }));
    }
  }
  return rows;
}

test('rows follow the shared forest: chain header, then the chain tree depth first', () => {
  const r = render(f.fanIn);
  assert.equal(kinds(r), 'header,root,group,header,root,sess');
  const rows = lanes(r).rows();
  assert.equal(rows[0].id, 'head:' + key(10, 100));
  assert.equal(rows[0].chainId, key(10, 100));
  assert.match(rows[0].label, /1:10,100/);
  assert.equal(rows[1].k, key(10, 100));
  assert.equal(rows[1].depth, 0);
  assert.match(rows[1].label, /^◆ 1:10,100 · APP · ROOT/, 'root label = SID key + identity toggles');
  assert.equal(rows[2].depth, 1);
  assert.equal(rows[2].members.length, 6);
  assert.match(rows[2].label, /×6 FANIN\/UPDATE/);
  assert.deepEqual(plain([...lanes(r).sessions()].sort()), [key(10, 100), key(70, 700), key(80, 800)]);
  assert.equal(r.get('laneNote').textContent, '2 of 2 chains · 4 lanes · 6 waiters in 1 ×N lane');
  const html = r.get('lanes-view').innerHTML;
  assert.match(html, /<svg class="lnv-main"/);
  assert.match(html, /<svg class="lnv-axis"/);
});

test('×N lanes expand into member lanes from either view and share the report expandedGroups set', () => {
  const r = render(f.fanIn);
  const group = lanes(r).rows().find(x => x.kind === 'group');
  lanes(r).click({ id: group.id, t: ms(10) });
  assert.equal(sel(r).state.t, ms(10), 'a ×N cell click also selects its sample');
  assert.ok(sel(r).state.expanded.has(group.id));
  assert.equal(kinds(r), 'header,root,sess,sess,sess,sess,sess,sess,header,root,sess');
  assert.equal(lanes(r).sessions().size, 9);
  sel(r).toggle('expanded', group.id, 'graph');                 // the graph folds it back
  assert.equal(kinds(r), 'header,root,group,header,root,sess');
  const before = sel(r).state.expanded;
  lanes(r).toggleGroup(group.id);
  assert.equal(sel(r).state.expanded, before, 'toggling never replaces the shared Set');
  assert.ok(lanes(r).rows().every(x => x.kind !== 'group'));
  r.get('laneCollapseAll').dispatch('click');
  assert.equal(sel(r).state.expanded, before, 'Collapse all clears expanded groups in place');
  assert.equal(before.size, 0);
  // the classic tree adds to expandedGroups directly (no bus event): the lanes still follow
  const c = render(f.fanIn, { treeMode: 'classic' });
  const node = c.graph().data.find(n => /×6/.test(n.name));
  c.charts['chart-tree'].emit('click', { dataType: 'node', data: node });
  assert.ok(lanes(c).rows().every(x => x.kind !== 'group'));
  assert.equal(lanes(c).sessions().size, 9);
});

test('chains are collapsed to a summary lane, never hidden; the rest is one "other" lane', () => {
  const r = render(manyChains(30));
  const m = model(r), rows = lanes(r).rows();
  assert.equal(m.chains.length, 30);
  assert.equal(rows.filter(x => x.kind === 'header').length, 24);
  const other = rows.find(x => x.kind === 'other');
  assert.ok(other, 'chains beyond the cap are summed into one lane');
  const covered = new Set();
  rows.forEach(x => { x.members.forEach(k => covered.add(k)); if (x.k) covered.add(x.k); });
  m.chains.forEach(c => c.members.forEach(k => assert.ok(covered.has(k), 'every session is reachable: ' + k)));
  const summaries = rows.filter(x => x.kind === 'summary');
  assert.ok(summaries.length > 0, 'the default lane budget collapses the smaller chains');
  assert.match(r.get('laneNote').textContent, /^24 of 30 chains · \d+ lanes · \d+ collapsed · \+6 in “other”$/);
  const id = summaries[0].chainId;
  lanes(r).click({ id: summaries[0].id, t: ms(0) });
  assert.ok(!sel(r).state.collapsed.has(id), 'a summary lane click expands the chain');
  assert.ok(lanes(r).rows().some(x => x.kind === 'root' && x.chainId === id));
  lanes(r).toggleChain(id);
  assert.ok(lanes(r).rows().some(x => x.kind === 'summary' && x.chainId === id));
  r.get('laneExpandAll').dispatch('click');
  assert.equal(sel(r).state.collapsed.size, 0);
  assert.ok(lanes(r).rows().every(x => x.kind !== 'summary'));
  r.get('laneCollapseAll').dispatch('click');
  assert.equal(lanes(r).rows().filter(x => x.kind === 'summary').length, 24);
  r.change('topN', '5');                                          // the report's lane budget re-collapses
  const after = lanes(r).rows();
  assert.equal(after.filter(x => x.kind === 'header').length, 24);
  assert.ok(after.filter(x => x.kind === 'summary').length >= 22);
});

test('wait bars are episodes with end reasons, hold bars are blocking runs, gaps split bars', () => {
  const r = render([
    W(0, 20, 10), W(0, 21, 10), W(0, 22, 10),
    W(10, 20, 10), W(10, 22, 10),
    W(20, 20, 10), W(20, 23, 22),
    W(30, 24, 90, { obj: 'APP.OTHER', curRow: 99 })
  ], { laneStack: 'never' });
  const ends = sid => lanes(r).bars(key(sid, sid * 10)).filter(b => b.kind === 'wait').map(b => b.end).join(',');
  assert.equal(ends(20), 'released');
  assert.equal(ends(21), 'left');
  assert.equal(ends(22), 'acquired');
  assert.equal(ends(23), 'released');
  assert.equal(ends(24), 'window-end');
  assert.deepEqual(plain(lanes(r).bars(key(20, 200))), [{ kind: 'wait', t0: ms(0), t1: ms(20), samples: 3, end: 'released' }]);
  assert.deepEqual(plain(lanes(r).bars(key(10, 100))), [{ kind: 'hold', t0: ms(0), t1: ms(20), samples: 3 }]);
  assert.deepEqual(plain(lanes(r).bars(key(22, 220)).map(b => b.kind)), ['wait', 'hold'], 'waits, then holds the row');
  const sparse = render([f.row(0), f.row(600)], { laneStack: 'never' });
  assert.deepEqual(plain(lanes(sparse).bars(key(20, 200))), [
    { kind: 'wait', t0: ms(0), t1: ms(0), samples: 1, end: 'released' },
    { kind: 'wait', t0: ms(600), t1: ms(600), samples: 1, end: 'window-end' }], 'no blocking was observed in between, so the first wait counts as released');
  const convoy = [];
  [11, 12, 13, 14].forEach((h, n) => [21, 22, 23, 24, 25].forEach(w => convoy.push(W(n * 10, w, h, { module: 'QUEUE' }))));
  const cv = render(convoy, { laneStack: 'never' });
  assert.deepEqual(plain(lanes(cv).bars(key(21, 210))), [{ kind: 'wait', t0: ms(0), t1: ms(30), samples: 4, end: 'window-end' }], 'hand-offs are hops, not new bars');
});

test('pointer semantics: a cell pins and isolates, background clears, shift compares, a header isolates', () => {
  const r = render(f.fanIn), s = sel(r).state;
  lanes(r).click({ k: key(80, 800), t: ms(10) + 3000 });
  assert.equal(s.focus, key(80, 800));
  assert.equal(s.chain, key(70, 700));
  assert.equal(s.t, ms(10), 'clicks snap to the nearest sample');
  assert.match(r.get('treeChain').innerHTML, /only/, 'the report isolates the chain');
  lanes(r).click({ t: ms(0), shift: true });
  assert.equal(s.compare, ms(0));
  assert.equal(s.t, ms(10), 'shift+click only sets compare');
  assert.equal(s.focus, key(80, 800));
  lanes(r).click({ t: ms(0), shift: true });
  assert.equal(s.compare, null, 'shift+click on the compare sample clears it');
  lanes(r).click({ t: ms(20) });
  assert.deepEqual([s.focus, s.chain, s.t], [null, null, ms(20)]);
  lanes(r).click({ id: 'head:' + key(70, 700) });
  assert.equal(s.chain, key(70, 700));
  lanes(r).click({ id: 'head:' + key(70, 700) });
  assert.equal(s.chain, null, 'clicking the chain label again releases the isolation');
  lanes(r).click({ id: key(80, 800), t: ms(0) });
  assert.deepEqual([s.focus, s.t], [key(80, 800), ms(0)], 'a lane row id behaves like its cell');
});

test('hover and pin from either view light the same path; chain isolation dims the other chains; no re-layout', () => {
  const r = render([W(0, 30, 20, { module: 'A' }), W(0, 20, 10, { module: 'B' }), W(0, 40, 20, { module: 'C' })], { laneStack: 'never' });
  const layouts = lanes(r).perf().layouts;
  sel(r).set({ hover: { k: key(30, 300), t: ms(0) } }, 'graph');
  assert.deepEqual(plain(lanes(r).state().lit), [key(10, 100), key(20, 200), key(30, 300)], 'path to the root');
  sel(r).set({ hover: { k: key(20, 200), t: ms(0) } }, 'graph');
  assert.deepEqual(plain(lanes(r).state().lit), [key(10, 100), key(20, 200), key(30, 300), key(40, 400)], 'path plus subtree');
  sel(r).set({ hover: null, focus: key(40, 400) }, 'graph');
  assert.deepEqual(plain(lanes(r).state().lit), [key(10, 100), key(20, 200), key(40, 400)], 'pinned: window-level relatives');
  sel(r).set({ focus: null, t: ms(0) }, 'graph');
  assert.deepEqual(plain(lanes(r).state().lit), []);
  assert.equal(lanes(r).perf().layouts, layouts, 'hover / focus / t are restyles');
  const fan = render(f.fanIn);
  sel(fan).set({ chain: key(10, 100) }, 'graph');
  assert.deepEqual(plain(lanes(fan).state().dimChains), [key(70, 700)]);
  sel(fan).set({ chain: null }, 'graph');
  assert.deepEqual(plain(lanes(fan).state().dimChains), []);
});

test('the shared range zooms the x-domain; clearing it restores the whole window', () => {
  const r = render([0, 10, 20, 30, 40].map(t => f.row(t)));
  assert.deepEqual(plain(lanes(r).xDomain()), [ms(0), ms(40)]);
  sel(r).set({ range: [ms(10), ms(30)] }, 'overview');
  assert.deepEqual(plain(lanes(r).xDomain()), [ms(10), ms(30)]);
  sel(r).set({ range: [ms(9), ms(21)] }, 'overview');
  assert.deepEqual(plain(lanes(r).xDomain()), [ms(10), ms(20)], 'the domain snaps inward to samples');
  assert.match(r.get('lanes-view').innerHTML, /zoomed/);
  while (sel(r).clearOne('keys')) { /* Esc order: compare, focus, chain, range */ }
  assert.equal(sel(r).state.range, null);
  assert.deepEqual(plain(lanes(r).xDomain()), [ms(0), ms(40)]);
  assert.doesNotMatch(r.get('lanes-view').innerHTML, /zoomed/);
});

test('sibling order: chain tree, arrival (FIFO) and longest wait reorder lanes without changing membership', () => {
  const rows = [W(0, 21, 10, { module: 'X1' }), W(10, 22, 10, { module: 'X2' }), W(20, 22, 10, { module: 'X2' }),
    W(20, 20, 10, { module: 'X0' }), W(30, 20, 10, { module: 'X0' }), W(40, 20, 10, { module: 'X0' })];
  const r = render(rows, { laneStack: 'never' });
  const order = () => lanes(r).rows().filter(x => x.kind === 'sess').map(x => x.k);
  assert.deepEqual(plain(order()), [key(21, 210), key(22, 220), key(20, 200)]);
  r.change('laneOrder', 'longest');
  assert.deepEqual(plain(order()), [key(20, 200), key(22, 220), key(21, 210)]);
  r.change('laneOrder', 'arrival');
  assert.deepEqual(plain(order()), [key(21, 210), key(22, 220), key(20, 200)]);
});

test('a small hand-off chain lists each holder under its hub; a long convoy stays one hub lane', () => {
  const unknown = f.row(0); delete unknown.bSer;
  const r = render([unknown, f.row(10), f.row(20, { bSer: 101 })]);
  assert.equal(kinds(r), 'header,hub,root,root,root,sess');
  assert.deepEqual(plain(lanes(r).rows().filter(x => x.kind === 'root').map(x => x.k)), ['1:10,?', key(10, 100), key(10, 101)], 'in hand-over order');
  assert.match(lanes(r).rows()[1].label, /^⇄ /);
  const convoy = [];
  for (let h = 0; h < 8; h++) [21, 22, 23, 24, 25].forEach(w => convoy.push(W(h * 10, w, 11 + h, { module: 'QUEUE' })));
  const c = render(convoy);
  assert.equal(kinds(c), 'header,hub,group');
  assert.equal(lanes(c).rows()[1].members.length, 8);
  lanes(c).click({ id: lanes(c).rows()[1].id, t: ms(30) });
  assert.equal(sel(c).state.focus, key(14, 140), 'a hub cell pins the holder at that sample');
});

test('scope filters rebuild the lanes; an empty scope shows a message and recovers', () => {
  const r = render([f.row(0, { svc: 'a' }), f.row(10, { svc: 'b', sid: 21, serial: 210, module: 'OTHER' })]);
  r.window.ASH_LINKED.views.scope.keep('svc', 'b');
  assert.ok(lanes(r).sessions().has(key(21, 210)));
  assert.ok(!lanes(r).sessions().has(key(20, 200)));
  r.window.ASH_LINKED.views.scope.keep('module', 'ORDERS');
  assert.match(r.get('lanes-view').innerHTML, /No matching waiter rows/);
  assert.deepEqual(plain(lanes(r).rows()), []);
  assert.equal(r.get('laneNote').textContent, '');
  r.get('scopeReset').dispatch('click');
  assert.equal(lanes(r).sessions().size, 3);
});

test('view controls: arrows modes, colour-by and grouping re-render; ←/→ on the lanes step the sample', () => {
  const r = render(f.changing, { laneStack: 'never' });
  assert.equal(kinds(r), 'header,hub,root,root,sess,sess', 'a holder that also waits keeps one lane');
  assert.match(r.get('lanes-view').innerHTML, /<g class="cx"/, 'first-sample arrows by default');
  r.change('laneArrows', 'off');
  assert.doesNotMatch(r.get('lanes-view').innerHTML, /<g class="cx[" ]/);
  r.change('laneArrows', 'changes');
  assert.match(r.get('lanes-view').innerHTML, /class="cx hop"/, 'a blocker change inside a wait gets its own arrow');
  const layouts = lanes(r).perf().layouts;
  r.change('colorBy', 'module');
  assert.ok(lanes(r).perf().layouts > layouts, 'colour-by re-lays out');
  const fan = render(f.fanIn);
  assert.ok(lanes(fan).rows().some(x => x.kind === 'group'));
  fan.change('laneStack', 'never');
  assert.ok(lanes(fan).rows().every(x => x.kind !== 'group'), '"Show every session" turns ×N lanes off');
  const t0 = sel(fan).state.t, T = model(fan).times;
  fan.get('lanes-view').dispatch('keydown', { key: 'ArrowRight', target: { tagName: 'DIV' } });
  assert.equal(sel(fan).state.t, T[Math.min(T.length - 1, T.indexOf(t0) + 1)]);
  fan.get('lanes-view').dispatch('keydown', { key: 'ArrowLeft', target: { tagName: 'INPUT' } });
  assert.equal(sel(fan).state.t, T[Math.min(T.length - 1, T.indexOf(t0) + 1)], 'typing elsewhere never steps');
});

test('labels and tooltips are escaped SVG text', () => {
  const r = render([f.row(0, { module: '<img src=x onerror=alert(1)>', bMod: 'R&D "x"' })], { laneStack: 'never' });
  const html = r.get('lanes-view').innerHTML;
  assert.ok(!html.includes('<img'), 'no markup injection through identity fields');
  assert.match(html, /&lt;img/);
  assert.match(html, /R&amp;D &quot;x&quot;/);
});

test('stress window: 60 chains → 24 rows + other, the 40-holder convoy is one hub lane, nothing dropped', () => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../design/wait-chain-views/src/stress.js'), 'utf8'), ctx);
  const s = ctx.window.ASH_STRESS();
  const r = render(s.rows, {}, s.meta), m = model(r), rows = lanes(r).rows();
  assert.equal(rows.filter(x => x.kind === 'header').length, Math.min(24, m.chains.length));
  const convoy = m.chains.find(c => c.handoff && c.holders.length >= 40);
  assert.ok(convoy, 'the stress window has a 40-holder hand-off convoy');
  const convoyRows = rows.filter(x => x.chainId === convoy.id);
  assert.equal(convoyRows.filter(x => x.kind === 'hub').length, 1);
  assert.equal(convoyRows.filter(x => x.kind === 'root').length, 0, 'no per-holder lanes for a long convoy');
  const covered = new Set();
  rows.forEach(x => { x.members.forEach(k => covered.add(k)); if (x.k) covered.add(x.k); });
  m.chains.forEach(c => c.members.forEach(k => assert.ok(covered.has(k), k)));
  assert.ok(rows.length <= 24 * 2 + 60, 'the lane budget keeps the default view compact');
  assert.ok(lanes(r).perf().render < 2000, 'headless layout stays well bounded: ' + lanes(r).perf().render);
});
