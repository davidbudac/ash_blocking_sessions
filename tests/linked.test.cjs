'use strict';
// Linked model + selection bus (design/wait-chain-views/linked/HANDOFF.md, step 1).
// The model is reached through the report's read-only hook window.ASH_LINKED; nothing here
// re-derives its results independently — fixtures are small enough to state expectations.
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderReport } = require('./report-harness.cjs');
const f = require('./fixtures.cjs');
const render = (rows, controls = {}) => renderReport({ data: rows, meta: f.meta, controls });
const linked = r => r.window.ASH_LINKED;
const model = r => linked(r).model();
const key = (sid, serial, inst = 1) => `${inst}:${sid},${serial}`;
const ms = s => new Date(f.time(s)).getTime();
const plain = x => JSON.parse(JSON.stringify(x));   // VM-realm arrays → this realm, for deepEqual
const W = (t, sid, bSid, extra = {}) => f.row(t, Object.assign({ sid, serial: sid * 10, bSid, bSer: bSid * 10 }, extra));

test('a FIFO hand-off convoy is one chain unit whose waiters re-parent (hops), not four roots', () => {
  const rows = [];
  [11, 12, 13, 14].forEach((h, n) => [21, 22, 23, 24, 25].forEach(w => rows.push(W(n * 10, w, h, { module: 'QUEUE' }))));
  const m = model(render(rows));
  assert.equal(m.chains.length, 1);
  const c = m.chains[0];
  assert.equal(c.handoff, true);
  assert.deepEqual(plain(c.holders.slice().sort()), [key(11, 110), key(12, 120), key(13, 130), key(14, 140)]);
  assert.equal(c.u.handoffs, 3);
  assert.match(c.label, /⇄ APP\.ORDERS · 4 holders/);
  const runs = m.waitRuns(key(21, 210));
  assert.equal(runs.length, 1, 'one wait across all hand-offs');
  assert.equal(runs[0].hops.length, 3);
  assert.equal(runs[0].end, 'window-end');
  const tree = m.chainTree(c);
  assert.equal(tree.kind, 'hub');
  assert.equal(tree.children.length, 1, 'five similar waiters form one ×N group under the hub');
  assert.equal(tree.children[0].kind, 'group');
  assert.equal(tree.children[0].members.length, 5);
});

test('a holder with an unknown serial stays one holder: no convoy, no hops between samples', () => {
  const rows = [0, 10, 20, 30].map(t => { const r = W(t, 20, 10); delete r.bSer; return r; });
  const m = model(render(rows));
  assert.equal(m.chains.length, 1);
  assert.equal(m.chains[0].handoff, false);
  assert.deepEqual(plain(m.chains[0].holders), ['1:10,?']);
  const runs = m.waitRuns(key(20, 200));
  assert.equal(runs.length, 1);
  assert.equal(runs[0].hops.length, 0);
});

test('×N groups share the tree namespace, expand to exactly their members, and chains collapse rather than vanish', () => {
  const r = render(f.fanIn);
  const m = model(r);
  assert.equal(m.chains.length, 2);
  const c = m.chains[0], tree = m.chainTree(c);
  const group = tree.children.find(n => n.kind === 'group');
  assert.ok(group, 'six similar pure waiters are grouped');
  assert.equal(group.id, `${key(10, 100)}|FANIN/UPDATE|enq: TX - row lock contention`);
  assert.equal(group.members.length, 6);
  const open = m.chainTree(c, new Set([group.id]));
  assert.equal(open.children.filter(n => n.kind === 'sess').length, 6);
  assert.equal(open.children.filter(n => n.kind === 'group').length, 0, 'never folded back into "other waiters"');
  const collapsed = m.defaultCollapsed(1);
  assert.ok(!collapsed.has(c.id), 'the biggest chain always stays expanded');
  assert.ok(collapsed.has(m.chains[1].id));
  const fo = m.forest({ maxChains: 1, collapsed });
  assert.equal(fo.items.length, 1);
  assert.equal(fo.other.chains.length, 1, 'chains beyond the cap are summed, not dropped');
  assert.equal(fo.nodeOf.get(key(80, 800)).kind, 'other');
  const sel = linked(r).selection;
  sel.toggle('expanded', group.id, 'test');
  assert.ok(sel.state.expanded.has(group.id), 'the bus expanded set is the report expandedGroups set');
});

test('wait end reasons: released, left while the holder still blocked, acquired the lock, window end', () => {
  const rows = [
    W(0, 20, 10), W(0, 21, 10), W(0, 22, 10),
    W(10, 20, 10), W(10, 22, 10),                     // 21 gone while 10 still blocks 20 and 22
    W(20, 20, 10), W(20, 23, 22),                     // 22 now holds the same row and blocks 23
    W(30, 24, 90, { obj: 'APP.OTHER', curRow: 99 })   // 10 and 22 block nobody any more
  ];
  const m = model(render(rows));
  const end = sid => m.waitEpisodes(key(sid, sid * 10)).map(e => e.end).join(',');
  assert.equal(end(20), 'released');
  assert.equal(end(21), 'left');
  assert.equal(end(22), 'acquired');
  assert.equal(end(23), 'released');
  assert.equal(end(24), 'window-end');
  const ep = m.waitEpisodes(key(20, 200))[0];
  assert.equal(m.ageAt(ep, ms(20)).lo, 20000, 'observed age is a lower bound from the first observation');
});

test('release and abandon evidence use the shared thresholds', () => {
  const holder = (n, keepAt10, extraAt20) => {
    const rows = [];
    for (let w = 0; w < n; w++) rows.push(W(0, 20 + w, 10));
    for (let w = 0; w < keepAt10; w++) rows.push(W(10, 20 + w, 10));
    if (extraAt20) rows.push(W(20, 95, 96, { obj: 'APP.OTHER', curRow: 99 }));
    return rows;
  };
  const rel = rows => { const m = model(render(rows)); return m.releases(m.chains[0]).map(x => x.kind + ':' + x.sessions.length).join(','); };
  assert.equal(rel(holder(5, 5, true)), 'release:5');
  assert.equal(rel(holder(4, 4, true)), '', 'four gone is below the release threshold');
  assert.equal(rel(holder(6, 3, false)), 'abandon:3');
  assert.equal(rel(holder(6, 4, false)), '', 'two gone is below the abandon threshold');
});

test('cycles get a deterministic root and every walk terminates; RAC instances stay distinct', () => {
  const m = model(render([W(0, 20, 30), W(0, 30, 20)]));
  assert.equal(m.rootAt(ms(0), key(30, 300)), key(20, 200), 'smallest key in the loop');
  assert.equal(m.chains.length, 1);
  assert.equal(m.pathUp(ms(0), key(20, 200)).length, 2);
  assert.ok(m.relatives(key(20, 200)).up.has(key(30, 300)));
  const rac = model(render([W(0, 20, 10), W(0, 20, 10, { inst: 2, bInst: 2 })]));
  assert.deepEqual(plain(rac.chains.map(c => c.holders[0]).sort()), [key(10, 100), key(10, 100, 2)]);
});

test('holder activity follows blockerActivity() precedence and the idle-suspect rule', () => {
  const kinds = [{ bState: 'ON CPU' }, { bState: 'WAITING', bEv: 'db file sequential read', bWc: 'User I/O' },
    { bEv: 'enq: TX - row lock contention' }, { bObserved: 1 }, {}];
  const m = model(render(kinds.map((x, n) => W(n * 10, 20, 10, x))));
  assert.deepEqual(plain([0, 10, 20, 30, 40].map(s => m.holderActivityAt(ms(s), key(10, 100)).kind)), ['cpu', 'io', 'wait', 'observed', 'unseen']);
  const unseen = n => model(render(Array.from({ length: n }, (_, i) => W(i * 10, 20, 10)))).chains[0].idleSuspect;
  assert.equal(unseen(6), true, '6 involved samples, all not seen in ASH');
  assert.equal(unseen(5), false, 'too few samples to suspect');
});

test('the selection bus mirrors report selection, dedupes by value and resets with the scope', () => {
  const r = render([f.row(0), f.row(10, { sid: 21, serial: 210, module: 'OTHER', svc: 'b' }), f.row(10, { sid: 22, serial: 220 })]);
  const sel = linked(r).selection;
  assert.equal(sel.state.t, ms(10), 'peak sample after load');
  r.background(ms(0));
  assert.equal(sel.state.t, ms(0));
  assert.equal(sel.state.chain, null);
  r.get('sessSearch').value = 'OTHER'; r.get('sessSearch').dispatch('input'); r.flushTimers();
  assert.equal(sel.state.search, 'other');
  assert.ok(sel.state.matches && sel.state.matches.has(key(21, 210)));
  let emits = 0; sel.on(() => { emits++; });
  sel.set({ hover: { k: key(20, 200), t: ms(0) } }, 'test');
  sel.set({ hover: { k: key(20, 200), t: ms(0) } }, 'test');
  sel.set({ range: [ms(0), ms(10)] }, 'test'); sel.set({ range: [ms(0), ms(10)] }, 'test');
  assert.equal(emits, 2, 'equal hover/range values do not re-emit');
  sel.set({ compare: ms(10), focus: key(20, 200), chain: 'x' }, 'test');
  assert.deepEqual([sel.clearOne(), sel.clearOne(), sel.clearOne(), sel.clearOne(), sel.clearOne()], ['compare', 'focus', 'chain', 'range', null]);
  const before = linked(r).model();
  sel.state.collapsed.add('x'); sel.set({ focus: key(20, 200) }, 'test');
  r.window.ASH_LINKED.views.scope.keep('svc', 'b');
  assert.notEqual(linked(r).model(), before, 'model rebuilt for the new scope');
  assert.equal(linked(r).model().chains[0].rows, 1);
  assert.equal(sel.state.focus, null);
  assert.equal(sel.state.collapsed.size, 0);
  assert.equal(sel.state.t, ms(10), 'reset, then re-selected at the new scope peak');
});

test('empty data exposes an empty model instead of failing', () => {
  const r = render([]);
  const m = model(r);
  assert.equal(m.chains.length, 0);
  assert.equal(m.forest().items.length, 0);
  assert.equal(linked(r).selection.state.t, null);
});

test('selection cards: pinned session with wait episodes, isolated chain with holder and release evidence', () => {
  const rows = [];
  for (let w = 0; w < 5; w++) { rows.push(W(0, 20 + w, 10)); rows.push(W(10, 20 + w, 10)); }
  rows.push(W(20, 95, 96, { obj: 'APP.OTHER', curRow: 99 }));
  const r = render(rows);
  const sel = linked(r).selection, m = model(r);
  assert.equal(r.get('selCards').innerHTML, '', 'no card before anything is pinned or isolated');
  sel.set({ focus: key(20, 200) }, 'test');
  const session = r.get('selCards').innerHTML;
  assert.match(session, /Pinned session 1:20,200/);
  assert.match(session, /1 wait episode/);
  assert.match(session, /released: the holder blocked nobody at the next sample/);
  assert.match(session, /≥ 20s/, 'two observed samples: a lower bound, not elapsed time');
  assert.doesNotMatch(session, /idle\b(?!-in)/i);
  sel.set({ chain: m.chainIdOf(key(20, 200)) }, 'test');
  assert.equal(r.window.ASH_LINKED.selection.state.chain, m.chainIdOf(key(20, 200)));
  const chain = r.get('selCards').innerHTML;
  assert.match(chain, /Chain 1:10,100/);
  assert.match(chain, /5 waiter\(s\) of .*gone by this sample and the holder no longer blocking \(COMMIT \/ ROLLBACK \/ kill\?\)/);
  assert.match(chain, /not seen in ASH 100%/);
  assert.match(r.get('treeChain').innerHTML, /1:10,100/, 'tree header names the isolated chain');
  r.get('briefRedact').checked = false; r.get('briefDownload').dispatch('click');
  const brief = r.get('briefText').value;
  assert.match(brief, /Chain holders: 1:10,100/);
  assert.match(brief, /Pinned session: 1:20,200/);
  assert.match(brief, /observed, not proof of COMMIT/);
  r.get('briefRedact').checked = true; r.get('briefDownload').dispatch('click');
  assert.doesNotMatch(r.get('briefText').value, /Chain holders|Pinned session|1:10,100/);
  sel.set({ focus: null }, 'test'); sel.set({ chain: null }, 'test');
  assert.equal(r.get('selCards').innerHTML, '');
});

test('a re-executed statement is one episode of several runs; a gap in observations splits waits by elapsed time', () => {
  const m = model(render([W(0, 20, 10, { sqlExec: f.time(0) }), W(10, 20, 10, { sqlExec: f.time(10) }), W(20, 20, 10, { sqlExec: f.time(10) })]));
  const runs = m.waitRuns(key(20, 200));
  assert.deepEqual(plain(runs.map(x => x.end)), ['rewait', 'window-end'], 'a new execution while still queued is not "left"');
  const eps = m.waitEpisodes(key(20, 200));
  assert.equal(eps.length, 1);
  assert.equal(eps[0].execs, 2);
  const sparse = model(render([f.row(0), f.row(600)]));
  assert.deepEqual(plain(sparse.waitEpisodes(key(20, 200)).map(e => e.end)), ['released', 'window-end'], 'nothing blocked in between');
});
