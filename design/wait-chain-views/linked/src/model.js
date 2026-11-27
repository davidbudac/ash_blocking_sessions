// Shared model for the linked lanes (04) + stable graph (06) prototype — built once per dataset
// from the mockup model M (../../src/common.js). Both views consume ONLY this + BUS, so they
// always agree on chains, ×N groups, convoy hubs, wait runs and release evidence.
// In the real report this is the "shared building blocks" layer of HANDOFF.md (forestAt,
// rootGroups/chain units, waitRuns, resourceKey, thresholds), computed from the scoped data.
window.LX = (function (M) {
  'use strict';
  const N = M.T.length, STEP = M.STEP;
  // shared thresholds (HANDOFF shared block 7)
  const RELEASE_MIN = 5, ABANDON_MIN = 3, IDLE_MIN = 6, IDLE_SHARE = 0.8, GROUP_MIN = 3, RUN_GAP = 2;

  // ---- chain units: copied verbatim from m04/m06 ----
  function chainUnits(M) {
    const N = M.T.length, at = M.at, rows = M.rows;
    const canon = M.T.map(() => new Map());
    function croot(i, k) {
      const m = canon[i]; if (m.has(k)) return m.get(k);
      let r = M.rootAt(i, k);
      if (at[i].has(r)) {                               // r is itself waiting → a cycle; pick its smallest key
        const cyc = [r]; let s = at[i].get(r).bk, g = 0;
        while (s !== r && at[i].has(s) && g++ < 60) { cyc.push(s); s = at[i].get(s).bk; }
        r = cyc.sort()[0];
      }
      m.set(k, r); return r;
    }
    function resKey(r) {                                // the contended resource of a direct waiter
      const ev = r.ev || '';
      if (/^enq: TX - row lock/.test(ev)) return r.curBlock != null && r.curRow != null ? `TX|${r.obj}|${r.curFile}/${r.curBlock}/${r.curRow}` : null;
      if (/^enq: TX - allocate ITL/.test(ev)) return r.curBlock != null ? `ITL|${r.obj}|${r.curFile}/${r.curBlock}` : null;
      if (/^enq: TM/.test(ev)) return `TM|${r.p2 != null ? r.p2 : r.obj}`;
      if (/^enq: UL/.test(ev)) return r.p2 != null ? `UL|${r.p2}` : null;
      if (/buffer busy|read by other/.test(ev)) return r.p1 != null ? `BB|${r.obj}|${r.p1}/${r.p2}` : null;
      if (/^library cache/.test(ev)) return `LC|${r.bObj || r.obj}`;
      return null;
    }
    const par = new Map();
    const find = x => { let y = x; while (par.get(y) !== y) y = par.get(y); par.set(x, y); return y; };
    const add = x => { if (!par.has(x)) par.set(x, x); };
    const uni = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) par.set(ra, rb); };
    const cr = rows.map(r => croot(r.i, r.k));
    const hold = M.T.map(() => new Map());              // i -> Map(rootKey -> waiters behind it)
    rows.forEach((r, n) => {
      const k = cr[n]; add('S:' + k); hold[r.i].set(k, (hold[r.i].get(k) || 0) + 1);
      if (r.bk === k) { const x = resKey(r); if (x) uni('S:' + k, 'X:' + x); }
    });
    const comp = new Map();
    par.forEach((_, x) => { if (x[0] === 'S') { const c = find(x); if (!comp.has(c)) comp.set(c, []); comp.get(c).push(x.slice(2)); } });
    const unitOfRoot = new Map(), units = [];
    const mk = (ks, handoff) => { const u = { id: (handoff ? 'H:' : '') + ks.slice().sort()[0], handoff, roots: ks, per: new Array(N).fill(0), holderAt: new Array(N).fill(null), rows: 0, evs: new Map(), objs: new Map() }; ks.forEach(k => unitOfRoot.set(k, u)); units.push(u); };
    comp.forEach(ks => {
      let handoff = false;
      if (ks.length >= 3) {
        const set = new Set(ks); let act = 0, conc = 0;
        hold.forEach(m => { let c = 0; m.forEach((_, k) => { if (set.has(k)) c++; }); if (c) { act++; conc += c; } });
        handoff = conc / act <= 3;
      }
      if (handoff) mk(ks, true); else ks.forEach(k => mk([k], false));
    });
    const unitOf = rows.map((r, n) => unitOfRoot.get(cr[n]));
    rows.forEach((r, n) => {
      const u = unitOf[n]; u.per[r.i]++; u.rows++;
      u.evs.set(r.ev, (u.evs.get(r.ev) || 0) + 1);
      if (r.bk === cr[n]) u.objs.set(r.obj, (u.objs.get(r.obj) || 0) + 1);
    });
    const topOf = m => m.size ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : '';
    units.forEach(u => {
      const set = new Set(u.roots);
      hold.forEach((m, i) => { let best = null, bn = 0; m.forEach((c, k) => { if (set.has(k) && c > bn) { bn = c; best = k; } }); u.holderAt[i] = best; });
      const nz = u.per.map((v, i) => v ? i : -1).filter(i => i >= 0);
      u.first = nz[0]; u.last = nz[nz.length - 1]; u.peak = Math.max(...u.per); u.sessionMs = u.rows * M.STEP;
      u.ev = topOf(u.evs); u.obj = topOf(u.objs) || topOf(u.evs);
      const Rs = u.roots.map(k => M.rootByKey.get(k)).filter(Boolean).sort((a, b) => a.rank - b.rank);
      if (u.handoff) {
        let h = 0, prev = null; u.holderAt.forEach(k => { if (k && prev && k !== prev) h++; if (k) prev = k; });
        u.handoffs = h; u.color = Rs[0] && !Rs[0].minor ? Rs[0].color : M.MINOR_GREY; u.minor = !(Rs[0] && !Rs[0].minor);
        u.sid = '⇄'; u.ma = `handoff · ${u.obj}`; u.label = `⇄ ${u.obj} · ${u.roots.length} holders`;
      } else {
        const k = u.roots[0], s = M.sessions.get(k), R0 = M.rootByKey.get(k);
        u.R = R0; u.color = R0 ? R0.color : M.MINOR_GREY; u.minor = R0 ? R0.minor : true;
        u.sid = s.sid; u.ma = R0 ? R0.ma : s.ma; u.label = (s.inst > 1 ? s.inst + ':' : '') + s.sid + ' · ' + u.ma;
      }
    });
    units.sort((a, b) => b.rows - a.rows || (a.id < b.id ? -1 : 1));
    units.forEach((u, n) => { u.rank = n; });
    return { units, unitOfRoot, croot, unitOf, rootOfRow: cr, resKey };
  }
  const U = chainUnits(M);
  const sidTxt = k => { const s = M.sessions.get(k); return s ? (s.inst > 1 ? s.inst + ':' : '') + s.sid : k; };

  // ---- per-session window facts ----
  const info = new Map();
  M.rows.forEach(r => {
    let o = info.get(r.k);
    if (!o) info.set(r.k, o = { k: r.k, f: r.i, l: r.i, n: 0, par: new Map(), evs: new Map(), sql: new Set() });
    o.f = Math.min(o.f, r.i); o.l = Math.max(o.l, r.i); o.n++;
    o.par.set(r.bk, (o.par.get(r.bk) || 0) + 1); o.evs.set(r.ev, (o.evs.get(r.ev) || 0) + 1);
    if (r.sqlId) o.sql.add(r.sqlId);
  });
  const dom = m => { let b = null, bn = -1; m.forEach((v, k) => { if (v > bn) { bn = v; b = k; } }); return b; };
  info.forEach(o => { o.p = dom(o.par); o.ev = dom(o.evs); });
  const isBlocker = k => (M.sessions.get(k) || {}).blocks > 0;

  // ---- chain membership: the unit a session spent most samples in (roots count once per sample) ----
  const score = new Map(), rootSeen = new Set();
  const bump = (k, u) => { let m = score.get(k); if (!m) score.set(k, m = new Map()); m.set(u, (m.get(u) || 0) + 1); };
  M.rows.forEach((r, n) => {
    const u = U.unitOf[n]; bump(r.k, u);
    const key = r.i + '|' + U.rootOfRow[n]; if (!rootSeen.has(key)) { rootSeen.add(key); bump(U.rootOfRow[n], u); }
  });
  const chainOfK = new Map();
  score.forEach((m, k) => { let b = null, bn = -1; m.forEach((v, u) => { if (v > bn || (v === bn && u.rank < b.rank)) { bn = v; b = u; } }); chainOfK.set(k, b); });
  const chainByUnit = new Map();
  chainOfK.forEach((u, k) => { if (!chainByUnit.has(u)) chainByUnit.set(u, { u, id: u.id, members: [], rows: 0, f: Infinity, l: -1, per: new Array(N).fill(0) }); chainByUnit.get(u).members.push(k); });
  M.rows.forEach(r => { const c = chainByUnit.get(chainOfK.get(r.k)); c.rows++; c.per[r.i]++; c.f = Math.min(c.f, r.i); c.l = Math.max(c.l, r.i); });
  const chains = [...chainByUnit.values()].filter(c => c.rows > 0).sort((a, b) => b.rows - a.rows || a.u.rank - b.u.rank);
  const chainById = new Map(chains.map(c => [c.id, c]));
  chains.forEach((c, n) => {
    c.rank = n; c.sessionMs = c.rows * STEP; c.peak = Math.max(...c.per);
    c.handoff = c.u.handoff; c.color = c.u.color; c.label = c.u.label; c.ev = c.u.ev; c.obj = c.u.obj;
    c.holders = c.u.handoff ? c.u.roots.slice() : [c.u.roots[0]];
    // holder evidence over the chain's life: share of involved samples per activity class
    const act = { cpu: 0, io: 0, wait: 0, unknown: 0 }; let inv = 0;
    for (let i = c.f; i <= c.l; i++) {
      const hk = c.u.handoff ? c.u.holderAt[i] : c.u.roots[0]; if (!hk) continue;
      const a = M.activityAt(i, hk); if (!a) continue; inv++; act[a.kind]++;
    }
    c.act = act; c.involved = inv;
    c.idleSuspect = inv >= IDLE_MIN && act.unknown / inv > IDLE_SHARE;
  });
  const chainOf = k => chainById.get((chainOfK.get(k) || {}).id) || null;

  // ---- one chain as a tree: dominant-parent DFS; ≥3 similar pure-waiter leaves → ×N group ----
  // Node: { id, kind: 'root'|'hub'|'sess'|'group', k?, members[], depth, children[], parent, chain, ma, ev }
  // Group ids are stable (`unit|parent|module/action|event`) so BUS.expanded works across views.
  function chainTree(c, expanded) {
    expanded = expanded || new Set();
    const u = c.u, mem = new Set(c.members), byFirst = (a, b) => info.get(a).f - info.get(b).f || (M.sessions.get(a).sid - M.sessions.get(b).sid);
    const node = (kind, o) => Object.assign({ kind, children: [], members: [], chain: c }, o);
    function attach(parent, ks, depth, parentKey) {
      const byG = new Map(); parent._open = parent._open || [];
      ks.forEach(k => { const g = (M.sessions.get(k) || {}).ma + '|' + (info.get(k) || {}).ev; if (!byG.has(g)) byG.set(g, []); byG.get(g).push(k); });
      const singles = [];
      [...byG.entries()].sort((a, b) => b[1].length - a[1].length).forEach(([g, ks2]) => {
        if (ks2.length < GROUP_MIN) { singles.push(...ks2); return; }
        const id = `${u.id}|${parentKey}|${g}`;
        if (expanded.has(id)) { parent._open.push(...ks2); return; }      // user expanded it: always individual nodes
        const s0 = M.sessions.get(ks2[0]);
        parent.children.push(node('group', { id, members: ks2.slice().sort(byFirst), depth, parent, ma: s0.ma, ev: info.get(ks2[0]).ev }));
      });
      return singles;
    }
    if (u.handoff) {
      const hub = node('hub', { id: 'hub:' + u.id, members: u.roots.slice(), depth: 0, parent: null, ma: c.label, ev: u.ev });
      const waiters = c.members.filter(k => info.has(k)).sort(byFirst);
      const hs = attach(hub, waiters, 1, 'hub').concat(hub._open || []).sort(byFirst);
      hs.forEach(k => hub.children.push(node('sess', { id: k, k, members: [k], depth: 1, parent: hub, ma: M.sessions.get(k).ma, ev: info.get(k).ev })));
      return hub;
    }
    const rk = u.roots[0];
    const kids = new Map();
    c.members.forEach(k => {
      if (k === rk || !info.has(k)) return;
      let p = info.get(k).p; if (!mem.has(p) && p !== rk) p = rk;
      if (!kids.has(p)) kids.set(p, []); kids.get(p).push(k);
    });
    const seen = new Set();
    const root = node('root', { id: rk, k: rk, members: [rk], depth: 0, parent: null, ma: c.u.ma, ev: u.ev });
    seen.add(rk);
    (function walk(n) {
      const k = n.k, depth = n.depth;
      const cs = (kids.get(k) || []).filter(x => !seen.has(x)).sort(byFirst);
      cs.forEach(x => seen.add(x));
      const leafs = cs.filter(x => !kids.has(x) && !isBlocker(x)), inner = cs.filter(x => kids.has(x) || isBlocker(x));
      const singles = attach(n, leafs, depth + 1, k);
      // many leftover singles next to groups → one "others" group (expandable like any group);
      // members of groups the user expanded are never folded back into it
      const othersId = `${u.id}|${k}|*others`;
      const sessNode = x => { const ch = node('sess', { id: x, k: x, members: [x], depth: depth + 1, parent: n, ma: M.sessions.get(x).ma, ev: info.get(x).ev }); n.children.push(ch); walk(ch); };
      if (n.children.some(ch => ch.kind === 'group') && singles.length > 2 && !expanded.has(othersId)) {
        n.children.push(node('group', { id: othersId, members: singles, depth: depth + 1, parent: n, ma: 'other waiters', ev: null, others: true }));
      } else singles.forEach(sessNode);
      (n._open || []).sort(byFirst).forEach(sessNode);
      inner.forEach(x => { const ch = node('sess', { id: x, k: x, members: [x], depth: depth + 1, parent: n, ma: M.sessions.get(x).ma, ev: info.get(x).ev }); n.children.push(ch); walk(ch); });
      if (depth === 0) c.members.filter(x => !seen.has(x) && info.has(x)).sort(byFirst).forEach(x => {     // cycles / orphans
        seen.add(x); const ch = node('sess', { id: x, k: x, members: [x], depth: 1, parent: n, ma: M.sessions.get(x).ma, ev: info.get(x).ev }); n.children.push(ch); walk(ch);
      });
    })(root);
    return root;
  }
  const countNodes = n => 1 + n.children.reduce((a, ch) => a + countNodes(ch), 0);
  const flatten = (n, out) => { out = out || []; out.push(n); n.children.forEach(ch => flatten(ch, out)); return out; };

  // ---- forest: what both views draw. Chains beyond maxChains are summed into `other`;
  // collapsed chains are one summary row/node; expanded chains are trees. ----
  function forest(opts) {
    const st = Object.assign({ expanded: new Set(), collapsed: new Set(), maxChains: 24 }, opts);
    const shown = chains.slice(0, st.maxChains), rest = chains.slice(st.maxChains);
    const items = shown.map(c => ({ c, collapsed: st.collapsed.has(c.id), tree: st.collapsed.has(c.id) ? null : chainTree(c, st.expanded) }));
    const nodeOf = new Map();                         // session key -> node that represents it on screen
    items.forEach(it => {
      if (!it.tree) { it.c.members.forEach(k => nodeOf.set(k, { kind: 'chain', chain: it.c, id: 'chain:' + it.c.id })); return; }
      flatten(it.tree).forEach(n => n.members.forEach(k => { if (!nodeOf.has(k) || n.kind !== 'hub') nodeOf.set(k, n); }));
    });
    let other = null;
    if (rest.length) {
      const per = new Array(N).fill(0); rest.forEach(c => c.per.forEach((v, i) => { per[i] += v; }));
      other = { chains: rest, per, rows: rest.reduce((a, c) => a + c.rows, 0), id: 'other' };
      rest.forEach(c => c.members.forEach(k => nodeOf.set(k, { kind: 'other', id: 'other' })));
    }
    return { items, other, nodeOf };
  }
  // Default collapse: expand the biggest chains while their trees fit `budget` rows; the rest collapse.
  function defaultCollapsed(budget, maxChains) {
    budget = budget || 34; maxChains = maxChains || 24;
    const out = new Set(); let used = 0;
    chains.slice(0, maxChains).forEach((c, n) => {
      const size = countNodes(chainTree(c));
      if (n === 0 || used + size <= budget) used += size; else { out.add(c.id); used += 1; }
    });
    return out;
  }

  // ---- wait runs: consecutive observations of one wait (same SQL exec, same resource) ----
  // A blocker change inside a run is a hop (hand-off / re-parent), not a new wait. A row with
  // TIME_WAITED closes the run (ASH only fills it on the last sample of a wait).
  const resOf = r => U.resKey(r) || (r.ev + '|' + r.obj);
  const runCache = new Map();
  function waitRuns(k) {
    if (runCache.has(k)) return runCache.get(k);
    const rs = []; for (let i = 0; i < N; i++) { const r = M.at[i].get(k); if (r) rs.push(r); }
    const out = []; let cur = null;
    rs.forEach(r => {
      const same = cur && r.i - cur.l <= RUN_GAP && !cur.closed && (r.sqlId || '') === (cur.sql || '') &&
        (r.sqlExec || '') === (cur.exec || '') && resOf(r) === cur.res;
      if (same) {
        if (r.bk !== cur.rows[cur.rows.length - 1].bk) cur.hops.push({ i: r.i, from: cur.rows[cur.rows.length - 1].bk, to: r.bk });
        cur.l = r.i; cur.rows.push(r);
      } else {
        if (cur) out.push(cur);
        cur = { k, f: r.i, l: r.i, rows: [r], hops: [], sql: r.sqlId, exec: r.sqlExec, res: resOf(r), ev: r.ev, wc: r.wc };
      }
      if (r.tw) { cur.closed = true; cur.tw = r.tw; }
    });
    if (cur) out.push(cur);
    out.forEach(run => {
      const lastB = run.rows[run.rows.length - 1].bk, nx = run.l + 1;
      run.execMs = run.exec ? Date.parse(run.exec + 'Z') : null;
      if (run.l === N - 1) run.end = 'window-end';
      else if (M.childrenAt(nx, k).some(w => { const r = M.at[nx].get(w); return r && resOf(r) === run.res; })) run.end = 'acquired';
      else if (M.childrenAt(nx, lastB).length > 0 || M.at[nx].has(lastB)) run.end = 'left';          // holder still blocking: timeout/cancel?
      else run.end = 'released';
      run.startOpen = run.f === 0;
    });
    runCache.set(k, out);
    return out;
  }
  // Episodes: consecutive wait runs of one session on the SAME resource with no gap > RUN_GAP —
  // a retry loop or re-executed statement that keeps queueing for the same lock. Views draw one
  // bar per episode (execs = number of runs inside, shown as ticks); the detail table lists
  // episodes. Real ASH only sets TIME_WAITED on a wait's last sample; the demo fixture sets it
  // (and a new SQL exec start) on every row, which without this would read as 1-sample waits.
  const epiCache = new Map();
  function waitEpisodes(k) {
    if (epiCache.has(k)) return epiCache.get(k);
    const out = []; let cur = null;
    waitRuns(k).forEach(run => {
      if (cur && run.f - cur.l <= RUN_GAP && run.res === cur.res) {
        cur.l = run.l; cur.runs.push(run); cur.hops = cur.hops.concat(run.hops); cur.end = run.end; cur.rows = cur.rows.concat(run.rows);
        if (run.rows[0].bk !== cur.rows[cur.rows.length - run.rows.length - 1].bk) cur.hops.push({ i: run.f, from: cur.rows[cur.rows.length - run.rows.length - 1].bk, to: run.rows[0].bk });
      } else {
        if (cur) out.push(cur);
        cur = { k, f: run.f, l: run.l, runs: [run], hops: run.hops.slice(), end: run.end, res: run.res, ev: run.ev, wc: run.wc, rows: run.rows.slice(), startOpen: run.startOpen };
      }
    });
    if (cur) out.push(cur);
    out.forEach(e => { e.execs = e.runs.length; e.tw = e.runs[e.runs.length - 1].tw; e.execMs = e.runs[0].execMs; });
    epiCache.set(k, out);
    return out;
  }
  // observed age at sample i (lower bound) and the exec-start bound when sqlExec is known
  function ageAt(run, i) {
    const lo = (i - run.f) * STEP;
    const hi = run.execMs != null ? M.T[i] - run.execMs : null;
    return { lo, hi: hi != null && hi >= lo ? hi : null };
  }

  // ---- release evidence per chain: ≥ RELEASE_MIN waiters of one holder gone in one sample ----
  function releases(c) {
    if (c._rel) return c._rel;
    const out = [], mem = new Set(c.members);
    for (let i = Math.max(1, c.f); i <= Math.min(N - 1, c.l + 1); i++) {
      const by = new Map();
      M.at[i - 1].forEach((r, k) => { if (mem.has(k) && !M.at[i].has(k)) { if (!by.has(r.bk)) by.set(r.bk, []); by.get(r.bk).push(k); } });
      by.forEach((ks, h) => {
        const stillBlocking = M.childrenAt(i, h).length > 0;
        if (!stillBlocking && ks.length >= RELEASE_MIN) out.push({ i, holder: h, ks, kind: 'release' });
        else if (stillBlocking && ks.length >= ABANDON_MIN) out.push({ i, holder: h, ks, kind: 'abandon' });
      });
    }
    c._rel = out; return out;
  }

  // ---- paths at one sample ----
  function pathUp(i, k) { const out = [k], seen = new Set([k]); let s = k; while (M.at[i].has(s)) { s = M.at[i].get(s).bk; if (seen.has(s)) break; seen.add(s); out.push(s); } return out; }
  function subtree(i, k) { const out = new Set(), st = [k]; while (st.length) { const x = st.pop(); M.childrenAt(i, x).forEach(w => { if (!out.has(w) && w !== k) { out.add(w); st.push(w); } }); } return out; }
  // window-level relatives (any sample): used for "focus" path highlighting
  const upW = new Map(), downW = new Map();
  M.rows.forEach(r => {
    if (!upW.has(r.k)) upW.set(r.k, new Set()); upW.get(r.k).add(r.bk);
    if (!downW.has(r.bk)) downW.set(r.bk, new Set()); downW.get(r.bk).add(r.k);
  });
  function relatives(k) {
    const up = new Set(), down = new Set();
    const walk = (m, s, out) => { const st = [s]; while (st.length) { const x = st.pop(); (m.get(x) || []).forEach(y => { if (!out.has(y) && y !== k) { out.add(y); st.push(y); } }); } };
    walk(upW, k, up); walk(downW, k, down);
    return { up, down };
  }

  // ---- search (report: computeSearch) ----
  const hay = new Map();
  M.sessions.forEach((s, k) => hay.set(k, [sidTxt(k), s.user, s.ma, ...((info.get(k) || {}).sql || [])].join(' ').toLowerCase()));
  M.rows.forEach(r => { if (r.bSqlId) hay.set(r.bk, hay.get(r.bk) + ' ' + r.bSqlId.toLowerCase()); });
  function match(q) { q = (q || '').trim().toLowerCase(); if (!q) return null; const s = new Set(); hay.forEach((h, k) => { if (h.includes(q)) s.add(k); }); return s; }

  return { N, STEP, M, U, info, chains, chainById, chainOf, chainTree, forest, defaultCollapsed, countNodes, flatten,
    waitRuns, waitEpisodes, ageAt, releases, pathUp, subtree, relatives, match, sidTxt, resOf,
    TH: { RELEASE_MIN, ABANDON_MIN, IDLE_MIN, IDLE_SHARE, GROUP_MIN, RUN_GAP } };
})(window.M);
