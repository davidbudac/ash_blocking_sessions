'use strict';
// Stable blocking graph (linked view B, design/wait-chain-views/linked/HANDOFF.md idea 06) through its
// test hooks window.ASH_LINKED.views.graph. The harness has no element tree, so these tests read the
// view's own state (rows, positions, readings, edge states, highlight sets) rather than SVG pixels.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { renderReport, embeddedData } = require('./report-harness.cjs');
const f = require('./fixtures.cjs');
const render = (rows, controls = {}, meta = f.meta) => renderReport({ data: rows, meta, controls });
const ms = s => new Date(f.time(s)).getTime();
const key = (sid, serial = sid * 10, inst = 1) => `${inst}:${sid},${serial}`;
const W = (t, sid, bSid, extra = {}) => f.row(t, Object.assign({ sid, serial: sid * 10, bSid, bSer: bSid * 10 }, extra));
const G = r => r.stable();
const sel = r => r.window.ASH_LINKED.selection;
const model = r => r.window.ASH_LINKED.model();
const plain = x => JSON.parse(JSON.stringify(x));
const byId = (r, id) => G(r).rows().find(x => x.id === id);
const edge = (r, id) => G(r).edges().find(e => e.id === id);
const demo = () => { const d = embeddedData(path.resolve(__dirname, '../reports/ash_blocking_demo.html')); return render(d.data, {}, d.meta); };
// Every waiter → blocker edge at a sample, by stable key (an unknown serial alone is never a change).
const edgeSet = (m, i) => { const s = new Set(); m.atIndex(i).forEach(r => s.add(r.sk + '>' + r.sb)); return s; };
function directDiff(m, a, b) {
  const ea = edgeSet(m, a), eb = edgeSet(m, b);
  return { add: [...eb].filter(e => !ea.has(e)).length, gone: [...ea].filter(e => !eb.has(e)).length, same: [...eb].filter(e => ea.has(e)).length };
}

test('stable graph is the default tree mode and lays out the shared forest in chain order', () => {
  const r = demo(), m = model(r), rows = G(r).rows();
  assert.equal(r.get('treePanel').dataset.mode, 'stable');
  assert.ok(rows.length > 5);
  for (const x of rows) assert.ok(['root', 'hub', 'sess', 'group', 'fold', 'chain', 'other'].includes(x.kind), x.kind);
  const pos = G(r).positions();
  assert.deepEqual(plain(Object.keys(pos).sort()), plain(rows.map(x => x.id).sort()), 'every row has exactly one position');
  // chains in forest order (= the lanes' order); each tree row follows its root, depth-first
  const forest = m.forest({ expanded: sel(r).state.expanded, collapsed: sel(r).state.collapsed, maxChains: 24, group: true });
  assert.deepEqual(plain(rows.filter(x => x.depth === 0).map(x => x.chainId)), plain(forest.items.map(it => it.c.id).concat(forest.other ? [null] : [])));
  const ys = rows.map(x => pos[x.id][1]);
  rows.forEach((x, i) => { if (i && x.depth > 0) assert.ok(ys[i] > ys[i - 1] || rows[i - 1].depth === 0, 'rows run top to bottom: ' + x.id); });
  assert.equal(G(r).reading(), 'instant');
  assert.ok(G(r).edges().every(e => e.state === 'live' || e.state === 'ghost'));
});

test('positions never move: 30 steps, hover, focus, search, a range and a compare only restyle', () => {
  const r = demo(), m = model(r), g = G(r);
  const p0 = JSON.stringify(g.positions()), layouts = g.perf().layouts, states = new Set();
  for (let n = 0; n < 30; n++) {
    r.get(n % 7 === 6 ? 'treePrev' : 'treeNext').dispatch('click');
    states.add(JSON.stringify(g.edges().map(e => e.state)));
  }
  assert.ok(states.size > 1, 'stepping changes which edges are live');
  sel(r).set({ hover: { k: g.rows().find(x => x.kind === 'sess').k, t: sel(r).state.t } }, 'lanes');
  sel(r).set({ focus: g.rows().find(x => x.kind === 'sess').k }, 'lanes');
  r.get('sessSearch').value = 'ORDERS'; r.get('sessSearch').dispatch('input'); r.flushTimers();
  sel(r).set({ range: [m.times[2], m.times[20]] }, 'overview');
  sel(r).set({ compare: m.times[5] }, 'overview');
  assert.equal(g.reading(), 'compare');
  assert.equal(JSON.stringify(g.positions()), p0, 'no node moved');
  assert.equal(g.perf().layouts, layouts, 'no re-layout, restyles only');
  assert.ok(g.perf().restyles > 30);
});

test('instant reading: a live edge is a wait on the drawn parent at t; other blockers are not', () => {
  const rows = [W(0, 20, 10), W(0, 21, 10), W(0, 22, 10), W(10, 20, 10), W(10, 22, 10, { ev: 'enq: TM - contention' }), W(20, 20, 10)];
  const r = render(rows, { laneStack: 'never' });
  sel(r).set({ t: ms(10) }, 'lanes');
  assert.equal(edge(r, key(20)).state, 'live');
  assert.equal(edge(r, key(21)).state, 'ghost', 'not waiting at t');
  assert.equal(edge(r, key(22)).state, 'live');
  assert.match(G(r).badges()[key(10)], /2 waiting/);
  sel(r).set({ t: ms(20) }, 'lanes');
  assert.deepEqual(plain(G(r).edges().filter(e => e.state === 'live').map(e => e.id)), [key(20)]);
});

test('expanding a ×N group or collapsing a chain is shared with the lanes view through SEL', () => {
  const r = render(f.fanIn), g = G(r), s = sel(r);
  const group = g.rows().find(x => x.kind === 'group');
  assert.ok(group, '6 similar waiters are one ×N row');
  assert.equal(group.members.length, 6);
  // the lanes view expands it: the graph re-lays out with six session rows
  s.toggle('expanded', group.id, 'lanes');
  assert.ok(!g.rows().some(x => x.id === group.id));
  assert.deepEqual(plain(g.rows().filter(x => x.kind === 'sess' && x.depth === 1 && group.members.includes(x.k)).map(x => x.k).sort()), plain(group.members.slice().sort()));
  // clicking a member in the graph does not regroup; collapsing it again from the graph writes SEL
  g.toggleGroup(group.id);
  assert.equal(s.state.expanded.has(group.id), false);
  g.click({ id: group.id });
  assert.equal(s.state.expanded.has(group.id), true, 'a graph click on ×N writes the shared expanded set');
  s.toggle('expanded', group.id, 'lanes');
  assert.ok(g.rows().some(x => x.id === group.id));
  // chain collapse: one summary row in both views, never hidden
  const root = g.rows().find(x => x.kind === 'root');
  s.toggle('collapsed', root.chainId, 'lanes');
  const coll = byId(r, 'chain:' + root.chainId);
  assert.ok(coll && coll.kind === 'chain' && coll.members.length >= 7);
  g.click({ id: coll.id, role: 'toggle' });
  assert.equal(s.state.collapsed.has(root.chainId), false);
  assert.ok(byId(r, root.id), 'expanded again');
  // "Show every session" (template control) re-collapses and ungroups the shared forest
  r.change('laneStack', 'never');
  assert.ok(!g.rows().some(x => x.kind === 'group'));
});

test('compare reading: summary counts equal a direct edge-set diff of the earlier and later sample', () => {
  const rows = [W(0, 20, 10), W(0, 21, 10), W(0, 22, 10), W(10, 20, 10), W(10, 22, 10), W(10, 23, 10)];
  const r = render(rows, { laneStack: 'never' }), m = model(r);
  sel(r).set({ t: ms(10) }, 'lanes'); sel(r).set({ compare: ms(0) }, 'lanes');   // later t, earlier compare
  assert.equal(G(r).reading(), 'compare');
  const c = G(r).compare();
  assert.equal(c.a, ms(0)); assert.equal(c.b, ms(10));
  assert.deepEqual({ add: c.add, gone: c.gone, same: c.same }, directDiff(m, 0, 1));
  assert.deepEqual({ add: c.add, gone: c.gone, same: c.same }, { add: 1, gone: 1, same: 2 });
  assert.equal(edge(r, key(23)).state, 'new');
  assert.equal(edge(r, key(21)).state, 'gone');
  assert.equal(edge(r, key(20)).state, 'both');
  const note = G(r).note().replace(/<[^>]*>/g, '');
  assert.match(note, /\+1 new \/ −1 gone/);
  assert.match(note, /gone ≠ proof of release/);
  // same check on the rich demo for several sample pairs
  const d = demo(), dm = model(d);
  for (const [a, b] of [[0, dm.N - 1], [3, 9], [Math.floor(dm.N / 2), 1]]) {
    sel(d).set({ t: dm.times[a], compare: dm.times[b] }, 'lanes');
    const x = G(d).compare(), lo = Math.min(a, b), hi = Math.max(a, b);
    assert.deepEqual({ add: x.add, gone: x.gone, same: x.same }, directDiff(dm, lo, hi), `pair ${a}/${b}`);
  }
});

test('reading follows SEL: auto picks compare > range > instant; the Reading select forces one', () => {
  const r = render(f.fanIn), g = G(r), s = sel(r);
  assert.equal(g.reading(), 'instant');
  s.set({ range: [ms(0), ms(20)] }, 'overview');
  assert.equal(g.reading(), 'range');
  // range: share of range samples on the edge, badges = ≈ session-time in the range
  const grp = g.rows().find(x => x.kind === 'group');
  assert.equal(edge(r, grp.id).share, 1);
  assert.equal(g.badges()[grp.id], '≈3m', '6 waiters × 3 samples × 10 s');
  s.set({ range: [ms(10), ms(20)] }, 'overview');
  assert.equal(g.badges()[grp.id], '≈2m');
  s.set({ compare: ms(0) }, 'lanes');
  assert.equal(g.reading(), 'compare');
  s.set({ compare: null }, 'keys');
  assert.equal(g.reading(), 'range');
  r.change('graphMode', 'instant');
  assert.equal(g.reading(), 'instant', 'forced instant ignores the range');
  r.change('graphMode', 'compare');
  assert.equal(g.reading(), 'instant', 'compare without a second sample falls back');
  assert.match(g.note(), /Compare needs a second sample/);
  r.change('graphMode', 'auto');
  s.set({ range: null }, 'keys');
  assert.equal(g.reading(), 'instant');
});

test('clicks go through SEL: pin + isolate, label isolates, barcode sets t, shift compares, background clears', () => {
  const r = render(f.fanIn), g = G(r), s = sel(r);
  const other = key(80, 800), otherRoot = key(70, 700);
  g.click({ id: other });
  assert.equal(s.state.focus, other);
  assert.equal(s.state.chain, model(r).chainIdOf(other));
  assert.match(r.get('treeChain').innerHTML, /only/, 'the template isolated the chain');
  assert.ok(g.state().dimChains.includes(key(10, 100)), 'other chains dimmed');
  assert.deepEqual(plain(g.state().lit.sort()), [otherRoot, other].sort(), 'pinned session lights its relatives');
  g.click({ id: other });
  assert.equal(s.state.focus, null, 'second click unpins');
  g.click({ id: key(10, 100), role: 'label' });
  assert.equal(s.state.chain, key(10, 100));
  g.click({ id: key(10, 100), role: 'label' });
  assert.equal(s.state.chain, null);
  g.click({ id: other, t: ms(10) });
  assert.equal(s.state.t, ms(10));
  assert.equal(r.get('treeTime').textContent.slice(-8), f.time(10).slice(-8), 'template followed the barcode click');
  g.click({ id: other, t: ms(20), shift: true });
  assert.equal(s.state.compare, ms(20));
  assert.equal(s.state.t, ms(10), 'shift+click only sets compare');
  g.click({ id: other });
  g.click({ t: ms(0) });
  assert.deepEqual([s.state.t, s.state.focus, s.state.chain], [ms(0), null, null], 'background click: t, unpin, all chains');
});

test('hover and focus from the lanes light the same path; search rings matches', () => {
  const r = render(f.fanIn), g = G(r), s = sel(r);
  s.set({ hover: { k: key(80, 800), t: ms(10) } }, 'lanes');
  assert.deepEqual(plain(g.state().lit.sort()), [key(70, 700), key(80, 800)].sort());
  s.set({ hover: null }, 'lanes');
  assert.deepEqual(plain(g.state().lit), []);
  s.set({ hover: { k: key(10, 100), t: ms(0) } }, 'lanes');
  const grp = g.rows().find(x => x.kind === 'group');
  assert.ok(g.state().lit.includes(grp.id), 'the waiters below a hovered holder light up');
  s.set({ hover: null }, 'lanes');
  r.get('sessSearch').value = 'OTHER'; r.get('sessSearch').dispatch('input'); r.flushTimers();
  assert.deepEqual(plain(g.state().matched), [key(80, 800)]);
});

test('the depth cap folds deeper sessions into one node; Depth 5 or a fold click shows them', () => {
  const rows = [0, 10].flatMap(t => [W(t, 2, 1), W(t, 3, 2), W(t, 4, 3), W(t, 5, 4), W(t, 6, 5)]);
  const r = render(rows), g = G(r);
  const fold = g.rows().find(x => x.kind === 'fold');
  assert.ok(fold, 'depth 3 by default');
  assert.equal(fold.depth, 4);
  assert.deepEqual(plain(fold.members.slice().sort()), [key(5), key(6)]);
  g.click({ id: fold.id });
  assert.equal(r.get('graphDepth').value, '5');
  assert.ok(!g.rows().some(x => x.kind === 'fold'));
  assert.equal(byId(r, key(6)).depth, 5);
  r.change('graphDepth', '3');
  assert.ok(g.rows().some(x => x.kind === 'fold'));
});

test('a waiter seen on another drawn blocker at t gets the dashed re-parent link (instant only)', () => {
  const rows = [W(0, 20, 10), W(0, 21, 10), W(10, 20, 10), W(10, 21, 10), W(20, 20, 30), W(20, 21, 10)]
    .concat([0, 10, 20].map(t => W(t, 40, 30, { module: 'B' })));
  const r = render(rows, { laneStack: 'never' }), g = G(r);
  sel(r).set({ t: ms(20) }, 'lanes');
  assert.equal(byId(r, key(20)).depth, 1);
  assert.deepEqual(plain(g.state().secondary), [{ from: key(30), to: key(20), n: 1 }]);
  assert.equal(edge(r, key(20)).state, 'ghost', 'not waiting on its tree parent at t');
  sel(r).set({ t: ms(10) }, 'lanes');
  assert.deepEqual(plain(g.state().secondary), []);
});

test('narrow hosts move root labels to a header line; classic mode does no stable-graph work', () => {
  const r = render(f.fanIn), g = G(r);
  assert.equal(g.geometry().hdr, false);
  const x0 = g.positions()[key(10, 100)][0];
  r.get('graph-view').clientWidth = 900;
  r.get('treeNext').dispatch('click');                   // any render notices the new width
  assert.equal(g.geometry().hdr, true);
  assert.ok(g.positions()[key(10, 100)][0] < x0, 'root moves left, its label goes above the chain');
  r.change('treeMode', 'classic');
  const layouts = g.perf().layouts, grp = g.rows().find(x => x.kind === 'group');
  sel(r).toggle('expanded', grp.id, 'lanes');
  r.get('treeNext').dispatch('click');
  assert.equal(g.perf().layouts, layouts, 'hidden graph stays idle');
  r.change('treeMode', 'stable');
  assert.ok(!g.rows().some(x => x.id === grp.id), 'catches up with the shared state when shown');
});

test('an empty scope clears the graph and a scope reset brings it back', () => {
  const r = render(f.fanIn);
  r.get('filterModule').value = 'NO_SUCH_MODULE'; r.get('filterModule').dispatch('change');
  assert.match(r.get('graph-view').innerHTML, /No matching waiter rows/);
  assert.deepEqual(plain(G(r).rows()), []);
  r.get('scopeReset').dispatch('click');
  assert.ok(G(r).rows().some(x => x.kind === 'group'));
});

const STRESS = path.resolve(__dirname, '../design/wait-chain-views/src/stress.js');
test('stress window: 24 chains then "+more", a convoy hub, nothing hidden, stable under stepping', { skip: !fs.existsSync(STRESS) }, () => {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(STRESS, 'utf8'), box);
  const { meta, rows } = box.window.ASH_STRESS();
  const r = render(rows, {}, meta), g = G(r), m = model(r), out = g.rows();
  assert.ok(m.chains.length > 24);
  const shown = new Set(out.filter(x => x.depth === 0 && x.chainId).map(x => x.chainId));
  assert.equal(shown.size, 24);
  const other = out.find(x => x.kind === 'other');
  assert.ok(other, 'the remaining chains are summed into one row');
  assert.equal(other.members.length, m.chains.slice(24).reduce((n, c) => n + c.members.length, 0));
  assert.ok(out.some(x => x.kind === 'hub'), 'hand-off convoy drawn as one hub');
  assert.ok(out.some(x => x.kind === 'chain'), 'over-budget chains collapse to one row');
  const p0 = JSON.stringify(g.positions()), layouts = g.perf().layouts;
  for (let n = 0; n < 30; n++) r.get('treeNext').dispatch('click');
  sel(r).set({ range: [m.times[10], m.times[40]] }, 'overview');
  sel(r).set({ compare: m.times[60] }, 'lanes');
  assert.equal(JSON.stringify(g.positions()), p0);
  assert.equal(g.perf().layouts, layouts);
  // generous bounds: the harness has no DOM; the browser numbers are in the PR notes
  assert.ok(g.perf().render < 1000, 'layout ' + g.perf().render + ' ms');
  assert.ok(g.perf().restyleMax < 100, 'restyle ' + g.perf().restyleMax + ' ms');
});

test('Highlight switch (on by default): off leaves every node at full strength, rings and edge states stay', () => {
  // two chains; at t=20 only chain 10 waits, so chain 70's rows are not involved there
  const rows = [0, 10, 20].flatMap(t => [W(t, 21, 10), W(t, 22, 10), W(t, 23, 10)]).concat([0, 10].map(t => W(t, 80, 70, { module: 'OTHER' })));
  const r = render(rows, { laneStack: 'never' });   // individual rows, so the pinned ring is on its own node
  const g = G(r);
  assert.equal(r.get('graphHighlight').checked !== false, true, 'on by default');
  sel(r).set({ t: ms(20), chain: model(r).chainIdOf(key(21)), focus: key(21) }, 'test');
  let s = g.state();
  assert.equal(s.highlight, true);
  assert.ok(s.faded.includes(key(80)), 'a session not involved at the sample fades');
  assert.ok(s.dimChains.length, 'other chains dim while one is isolated');
  const live = plain(g.edges().filter(e => e.state === 'live').map(e => e.id).sort());
  r.get('graphHighlight').checked = false; r.get('graphHighlight').dispatch('change');
  s = g.state();
  assert.equal(s.highlight, false);
  assert.deepEqual(plain(s.faded), [], 'nothing fades');
  assert.deepEqual(plain(s.dimChains), [], 'no chain dims');
  assert.deepEqual(plain(s.focus), [key(21)], 'the pinned ring stays');
  assert.deepEqual(plain(g.edges().filter(e => e.state === 'live').map(e => e.id).sort()), live, 'edge states are unchanged');
  r.get('graphHighlight').checked = true; r.get('graphHighlight').dispatch('change');
  assert.ok(g.state().faded.includes(key(80)), 'back on');
});

test('Highlight switch also stops the classic tree fading non-matches while Find is active', () => {
  const r = render(f.fanIn, { treeMode: 'classic' });
  r.get('sessSearch').value = 'OTHER'; r.get('sessSearch').dispatch('input'); r.flushTimers();
  const faded = () => r.graph().data.filter(n => n.itemStyle && n.itemStyle.opacity === 0.25).length;
  assert.ok(faded() > 0);
  r.get('graphHighlight').checked = false; r.get('graphHighlight').dispatch('change');
  assert.equal(faded(), 0);
});
