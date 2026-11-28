// m14 · git log --graph for locks. Change-only rows ("commits"), one lane per chain root
// (trunk) plus one branch per waiter / ×N group; fork = starts waiting, merge back = released.
// At scale: top-N trunks + one grey "other roots" trunk, a convoy is one trunk with hand-off ticks,
// branches are capped per trunk, minor rows are squashed per trunk and the rest folded to a row budget.
(function () {
  function css() {
    if (document.getElementById('m14-style')) return;
    const st = document.createElement('style'); st.id = 'm14-style';
    const dark = `svg.mk tspan.m14-hash{fill:#d8b64c} svg.mk tspan.m14-head{fill:#4fd1c5} svg.mk tspan.m14-tag{fill:#d8b64c}`;
    st.textContent = `
svg.mk tspan.m14-hash{fill:#946f00;font-family:var(--m-mono);font-size:10px}
svg.mk tspan.m14-head{fill:#0b7f75;font-weight:700}
svg.mk tspan.m14-tag{fill:#946f00;font-weight:700}
svg.mk tspan.m14-graft{fill:var(--m-muted);font-weight:700}
svg.mk tspan.m14-mut,svg.mk text.m14-mut{fill:var(--m-muted)}
svg.mk tspan.m14-b{font-weight:700}
svg.mk text.m14-cmd{font-family:var(--m-mono);font-size:10px;fill:var(--m-muted)}
svg.mk text.m14-time{font-family:var(--m-mono);font-size:10px}
svg.mk rect.m14-row{fill:transparent}
svg.mk rect.m14-row.hl{fill:var(--m-soft)}
svg.mk .m14-hl{stroke-width:5 !important}
.m14-warn{color:#b9770e;font-weight:600}
.m14-scroll{max-height:900px;overflow-y:auto;overscroll-behavior:contain}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]) ${dark.replace(/} /g, '} :root:not([data-theme="light"]) ')}}
:root[data-theme="dark"] ${dark.replace(/} /g, '} :root[data-theme="dark"] ')}`;
    document.head.appendChild(st);
  }

  // ---- convoy / hand-off detection (same copy in m11, m14, m19; candidate for common.js) ----
  // A resource whose per-sample root holder rotates (≥ 3 holders, ≥ 3 changes, one holder in ≥ 80 % of
  // its samples) is a hand-off chain. Resources of one object + event merge into one convoy.
  const CONVOY = { MIN_HOLDERS: 3, MIN_HANDOFFS: 3, SINGLE_SHARE: 0.8 };
  function resKey(r) {
    const ev = r.ev || '';
    if (/^enq: TX - row lock/.test(ev) && r.curFile != null) return r.obj + '|row ' + r.curFile + '/' + r.curBlock + '/' + r.curRow;
    if (/^enq: (UL|TM)/.test(ev) && r.p2 != null) return ev + '|' + r.p2;
    if (r.curBlock != null && r.curFile != null) return r.obj + '|blk ' + r.curFile + '/' + r.curBlock;
    return r.obj + '|' + ev;
  }
  const cvCache = new WeakMap();
  function detectConvoys(M) {
    if (cvCache.has(M)) return cvCache.get(M);
    const N = M.T.length, byRes = new Map(), rootRes = new Map();
    for (let i = 0; i < N; i++) {
      const hold = new Map();
      M.at[i].forEach(r => {
        if (M.at[i].has(r.bk)) return;                       // blocker is itself waiting: not a root holder
        let h = hold.get(r.bk); if (!h) hold.set(r.bk, h = new Map());
        const k = resKey(r); h.set(k, (h.get(k) || 0) + 1);
      });
      hold.forEach((m, bk) => {
        let best = null, bv = -1; m.forEach((v, k) => { if (v > bv) { bv = v; best = k; } });
        let e = byRes.get(best); if (!e) byRes.set(best, e = { key: best, at: new Map(), holders: new Set(), obj: null, ev: null });
        if (!e.at.has(i)) e.at.set(i, new Set()); e.at.get(i).add(bk); e.holders.add(bk);
        if (!e.obj) { const r0 = [...M.at[i].values()].find(r => r.bk === bk && resKey(r) === best); e.obj = r0.obj; e.ev = r0.ev; }
        let rr = rootRes.get(bk); if (!rr) rootRes.set(bk, rr = new Map()); rr.set(best, (rr.get(best) || 0) + 1);
      });
    }
    const fam = new Map();
    byRes.forEach(e => {
      if (e.holders.size < CONVOY.MIN_HOLDERS) return;
      const is = [...e.at.keys()].sort((a, b) => a - b);
      let single = 0; const ticks = [];
      is.forEach((i, j) => {
        const s = e.at.get(i); if (s.size === 1) single++;
        if (j && is[j - 1] === i - 1) { const p = e.at.get(i - 1); if ([...s].some(k => !p.has(k))) ticks.push(i); }
      });
      if (ticks.length < CONVOY.MIN_HANDOFFS || single / is.length < CONVOY.SINGLE_SHARE) return;
      const fk = e.obj + '|' + e.ev;
      let c = fam.get(fk); if (!c) fam.set(fk, c = { obj: e.obj, ev: e.ev, res: [], ticks: new Set(), holders: new Set() });
      c.res.push(e.key); ticks.forEach(t => c.ticks.add(t)); e.holders.forEach(h => c.holders.add(h));
    });
    const out = [];
    fam.forEach(c => {
      const resSet = new Set(c.res), roots = new Set();
      c.holders.forEach(h => {
        let tot = 0, on = 0; rootRes.get(h).forEach((v, k) => { tot += v; if (resSet.has(k)) on += v; });
        if (on / tot >= 0.5) roots.add(h);
      });
      const per = M.T.map(() => 0), sess = new Set();
      M.rows.forEach(r => { if (roots.has(M.rootAt(r.i, r.k))) { per[r.i]++; sess.add(r.k); } });
      const nz = per.map((v, i) => v ? i : -1).filter(i => i >= 0);
      if (!nz.length) return;
      const ticks = [...c.ticks].sort((a, b) => a - b);
      out.push({ id: 'cv:' + c.obj + '|' + c.ev, obj: c.obj, ev: c.ev, res: c.res, roots, per, sess, first: nz[0], last: nz[nz.length - 1],
        peak: Math.max(...per), samples: per.reduce((a, b) => a + b, 0), handoffs: ticks.length, ticks,
        where: c.res.length > 1 ? c.res.length + ' hot ' + (/\|row /.test(c.res[0]) ? 'rows' : 'blocks') : c.res[0].split('|')[1] });
    });
    out.sort((a, b) => b.samples - a.samples);
    cvCache.set(M, out);
    return out;
  }
  // Display units: convoys + the roots that are not convoy holders, ranked by blocked session-time;
  // identity colours go to the top 10 units after merging (the long tail is M.MINOR_GREY).
  function displayUnits(M) {
    const cvs = detectConvoys(M), inCv = new Map();
    cvs.forEach(c => c.roots.forEach(k => inCv.set(k, c)));
    const units = cvs.map(c => ({ kind: 'convoy', cv: c, k: c.id, samples: c.samples, per: c.per, first: c.first, last: c.last, peak: c.peak, obj: c.obj, ev: c.ev }))
      .concat(M.roots.filter(R => !inCv.has(R.k)).map(R => ({ kind: 'root', R, k: R.k, samples: R.samples, per: R.per, first: R.first, last: R.last, peak: R.peak, obj: R.obj, ev: R.ev })));
    units.sort((a, b) => b.samples - a.samples);
    units.forEach((u, n) => { u.rank = n; u.minor = n >= M.ROOT_PALETTE.length; u.color = u.minor ? M.MINOR_GREY : M.ROOT_PALETTE[n]; });
    const byK = new Map(units.map(u => [u.k, u]));
    return { units, cvs, byK, ofRoot: k => byK.get(inCv.has(k) ? inCv.get(k).id : k) };
  }

  const inc = (m, k, n) => { if (k != null) m.set(k, (m.get(k) || 0) + (n || 1)); };
  const top = m => { let b = null, bv = -1; m.forEach((v, k) => { if (v > bv) { bv = v; b = k; } }); return b; };
  const groupBy = (arr, f) => { const m = new Map(); arr.forEach(x => { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return m; };
  // budgets: rows shown before squashing/folding, branches per trunk, squash window
  // budgets: raw rows shown as-is up to ROW_CAP; above it minor rows are squashed per trunk (SQUASH_MS)
  // and the least important rows folded until the rows fit H_BUDGET px; BR_CAP branches per trunk;
  // a holder-activity change must persist ACT_MIN involved samples to become a commit.
  const ROW_CAP = 28, BR_CAP = 6, SQUASH_MS = 60000, MINOR_IMP = 40, ACT_MIN = 3, RH = 30, FH = 18, H_BUDGET = 860;

  function build(box, M, G, opt) {
    const N = M.T.length, T = M.T, esc = M.esc, fmt = M.fmt;
    const multiInst = new Set(M.rows.map(r => r.inst).concat(M.rows.map(r => r.bInst))).size > 1;
    const sidTxt = k => { const p = k.split(':'); return multiInst && p[0] !== '1' ? p[1] + '@' + p[0] : p[1]; };
    const D = displayUnits(M);

    // ---------- sessions that waited (observed spans) ----------
    const S = new Map();
    M.rows.forEach(r => {
      let s = S.get(r.k);
      if (!s) S.set(r.k, s = { k: r.k, first: r.i, last: r.i, n: 0, at: new Set(), par: new Map(), evs: new Map(), sqls: new Map(), objs: new Map(), units: new Map(), mid: false });
      s.first = Math.min(s.first, r.i); s.last = Math.max(s.last, r.i); s.n++; s.at.add(r.i);
      inc(s.par, r.bk); inc(s.evs, r.ev); inc(s.sqls, r.sqlId); inc(s.objs, r.obj); inc(s.units, D.ofRoot(M.rootAt(r.i, r.k)).k);
      if (M.childrenAt(r.i, r.k).length) s.mid = true;               // waits AND blocks at the same sample
    });
    S.forEach(s => {
      s.parent = top(s.par); s.ev = top(s.evs); s.sql = top(s.sqls); s.obj = top(s.objs); s.unitK = top(s.units);
      const se = M.sessions.get(s.k); s.ma = se.ma; s.user = se.user || '?';
    });
    // holder evidence (roots + mid-chain blockers): dominant holder SQL_ID and XID
    const HI = new Map();
    M.rows.forEach(r => {
      let h = HI.get(r.bk); if (!h) HI.set(r.bk, h = { sqls: new Map(), xids: new Map() });
      inc(h.sqls, r.bSqlId); inc(h.xids, r.bXid);
    });
    HI.forEach((h, k) => { h.sql = top(h.sqls); h.xid = top(h.xids); const se = M.sessions.get(k); h.user = se.user || '?'; h.ma = se.ma; });

    // ---------- trunks: top-N display units (convoys merged) + one "other roots" trunk ----------
    const memOf = groupBy([...S.values()], s => s.unitK);
    const ranked = D.units.filter(u => memOf.has(u.k));
    const cut = ranked.length > opt.top + 1 ? opt.top : ranked.length;   // never fold a single chain into "other"
    const shown = ranked.slice(0, cut), rest = ranked.slice(cut);
    const trunks = shown.map((u, n) => ({ k: u.k, u, R: u.R, cv: u.cv, color: u.color, rank: n, other: false, mem: memOf.get(u.k),
      holders: new Set(u.cv ? [...u.cv.roots] : [u.k]), hFirst: u.first, hLast: u.last }));
    if (rest.length) trunks.push({ k: 'other', other: true, color: M.MINOR_GREY, rank: trunks.length, units: rest, mem: [].concat(...rest.map(u => memOf.get(u.k))),
      holders: new Set([].concat(...rest.map(u => u.cv ? [...u.cv.roots] : [u.k]))), hFirst: Math.min(...rest.map(u => u.first)), hLast: Math.max(...rest.map(u => u.last)) });
    const trunkOfUnit = new Map(); trunks.forEach(t => (t.other ? t.units : [t.u]).forEach(u => trunkOfUnit.set(u.k, t)));
    const trunkOf = new Map(); trunks.forEach(t => t.mem.forEach(s => trunkOf.set(s.k, t)));
    trunks.forEach(t => {
      t.per = T.map(() => 0);
      t.first = Math.min(t.hFirst, ...t.mem.map(s => s.first)); t.end = Math.max(t.hLast, ...t.mem.map(s => s.last));
      t.name = t.other ? 'other roots' : t.cv ? '⇄' + t.cv.obj : '◆' + sidTxt(t.k);
      t.label = t.other ? `other roots (${t.units.length} chains)` : t.cv ? `convoy on ${t.cv.obj} · ${t.cv.roots.size} holders` : `◆${sidTxt(t.k)} ${t.R.ma}`;
    });
    M.rows.forEach(r => { const t = trunkOfUnit.get(D.ofRoot(M.rootAt(r.i, r.k)).k); if (t) t.per[r.i]++; });

    // ---------- branches (×N groups of pure waiters: same parent, module/action, event) ----------
    const branches = [], branchOf = new Map();
    trunks.forEach(t => {
      t.branches = [];
      if (t.other) return;                                              // the other-roots trunk carries counts only
      const singles = [], groups = new Map();
      t.mem.slice().sort((a, b) => a.first - b.first || a.k.localeCompare(b.k)).forEach(s => {
        if (s.mid || G <= 0) { singles.push([s]); return; }
        const g = (t.cv ? 'cv' : s.parent) + '|' + s.ma + '|' + s.ev;      // a convoy's waiters re-parent: group on the convoy
        if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s);
      });
      let bs = singles.slice();
      groups.forEach(g => { if (g.length >= G) bs.push(g); else g.forEach(s => bs.push([s])); });
      bs = bs.map(mem => ({ mem, group: mem.length > 1, more: false, w: mem.reduce((a, m) => a + m.n, 0) }));
      if (G > 0 && bs.length > BR_CAP) {                                // cap branches per trunk; the rest share one "×K more" branch
        bs.sort((a, b) => (b.mem[0].mid - a.mem[0].mid) || b.w - a.w);
        const keep = bs.slice(0, BR_CAP - 1), fold = bs.slice(BR_CAP - 1);
        bs = keep.concat([{ mem: [].concat(...fold.map(b => b.mem)), group: true, more: true }]);
      }
      bs.forEach(b => {
        const m0 = b.mem[0];
        Object.assign(b, { id: branches.length, t, parent: (b.more || (t.cv && b.group)) ? null : m0.parent, ma: b.more ? 'more waiters' : m0.ma,
          ev: m0.ev, obj: m0.obj, user: m0.user, first: Math.min(...b.mem.map(m => m.first)), last: Math.max(...b.mem.map(m => m.last)) });
        branches.push(b); t.branches.push(b); b.mem.forEach(m => branchOf.set(m.k, b));
      });
    });
    const cnt = (b, i) => b.mem.filter(m => m.at.has(i)).length;
    const firstChild = new Map();
    S.forEach(s => { if (!firstChild.has(s.parent) || firstChild.get(s.parent) > s.first) firstChild.set(s.parent, s.first); });

    // ---------- raw commits = samples where something changes ----------
    const C = [];
    trunks.forEach(t => {
      const joinsAt = groupBy(t.mem, m => m.first), lastAt = groupBy(t.mem, m => m.last);
      if (t.other) {
        const uStart = groupBy(t.units, u => u.first), uEnd = groupBy(t.units, u => u.last);
        for (let i = 0; i < N; i++) {
          const j = joinsAt.get(i) || [], l = i > 0 ? (lastAt.get(i - 1) || []) : [];
          if (j.length || l.length) C.push({ i, kind: 'other', t, holder: 'other', ms: j.concat(l), joins: j, leaves: l,
            nStart: (uStart.get(i) || []).length, nEnd: i > 0 ? (uEnd.get(i - 1) || []).length : 0 });
        }
        return;
      }
      let prevAct = null, cand = null, candI = -1, candN = 0, candTxt = '';
      for (let i = 0; i < N; i++) {
        const joins = joinsAt.get(i) || [], leaves = i > 0 ? (lastAt.get(i - 1) || []) : [];
        if (i > 0 && t.hLast === i - 1) C.push({ i, kind: 'release', t, holder: t.cv ? t.k : t.k, ms: leaves, still: t.mem.filter(m => m.at.has(i)) });
        else if (leaves.length) groupBy(leaves, m => t.cv ? t.k : m.parent).forEach((ms, p) =>
          C.push({ i, kind: i - 1 > t.hLast ? 'release' : 'leave', t, holder: p, ms, heir: i - 1 > t.hLast }));
        if (joins.length) {
          if (i === 0) C.push({ i, kind: 'graft', t, holder: t.k, ms: joins });
          else groupBy(joins, m => t.cv ? t.k : m.parent).forEach((ms, p) => {
            const kind = (t.cv || t.holders.has(p)) ? (i === t.hFirst ? 'start' : 'join') : (firstChild.get(p) === i ? 'cascade' : 'join');
            C.push({ i, kind, t, holder: p, ms });
          });
        }
        if (!t.cv && i >= t.hFirst && i <= t.hLast) {             // debounced: the new activity must persist ACT_MIN samples
          const a = M.activityAt(i, t.k), kind = a ? a.kind : null;
          if (!kind) continue;
          if (!prevAct || kind === prevAct) { prevAct = kind; cand = null; continue; }
          if (kind !== cand) { cand = kind; candI = i; candN = 1; candTxt = a.text; } else candN++;
          if (candN >= ACT_MIN) { C.push({ i: candI, kind: 'act', t, holder: t.k, ms: [], from: prevAct, to: cand, text: candTxt }); prevAct = cand; cand = null; }
        }
      }
    });
    const isJoin = k => k === 'graft' || k === 'start' || k === 'join' || k === 'cascade';
    const prio = { graft: 0, release: 1, leave: 2, act: 3, start: 4, join: 5, cascade: 6, other: 7, squash: 8 };
    const ord = (a, b) => a.i - b.i || prio[a.kind] - prio[b.kind] || a.t.first - b.t.first || a.t.rank - b.t.rank;
    C.sort(ord);
    const openT = trunks.filter(t => t.end === N - 1);
    const head = { i: N - 1, kind: 'head', t: openT[0] || trunks[0], holder: (openT[0] || trunks[0]).k, ms: [], open: openT };
    const peakC = C.filter(c => c.i <= M.peakI).pop();
    if (peakC) peakC.tag = 'peak ' + M.perSampleWaiters[M.peakI];
    // importance: what must survive squashing/folding
    const bigOf = t => t.other ? 0 : t.rank < 3 ? 10 : t.rank < 6 ? 5 : 0;
    C.forEach(c => {
      const n = c.ms.length, big = bigOf(c.t);
      c.imp = c.tag ? 95 : c.kind === 'graft' ? 90 : c.kind === 'start' ? 90 + big : c.kind === 'cascade' ? 60   // ≥ 90 is never folded
        : c.kind === 'release' ? (n >= 5 ? 70 : 30) + big : c.kind === 'join' ? (n >= 5 ? 50 : 10 + n) + big
        : c.kind === 'leave' ? (n >= 3 ? 45 : 8) + big : c.kind === 'act' ? 5 + big : 2 + Math.min(10, n / 3);
    });

    // ---------- condense: squash minor runs per trunk, then fold to the row budget ----------
    let rows = C.map(c => ({ i: c.i, kind: c.kind, t: c.t, parts: [c], imp: c.imp }));
    let squashed = 0, folded = 0;
    if (!opt.all && rows.length + 1 > ROW_CAP) {
      const sqW = Math.max(1, Math.round(SQUASH_MS / M.STEP)), out = [];
      groupBy(rows, r => r.t.k).forEach(rs => {
        let run = [];
        const flush = () => {
          if (run.length > 1) {                                       // a squash that adds ≥ 10 waiters is a fan-in jump: keep it visible
            const last = run[run.length - 1], parts = [].concat(...run.map(r => r.parts));
            const nj = parts.filter(c => isJoin(c.kind)).reduce((a, c) => a + c.ms.length, 0), nl = parts.filter(c => c.kind === 'leave').reduce((a, c) => a + c.ms.length, 0);
            const imp = Math.max(Math.max(...run.map(r => r.imp)), (nj >= 10 ? 50 : 10 + nj / 2) + (nl >= 3 ? 5 : 0) + bigOf(last.t));
            out.push({ i: last.i, i0: run[0].i, kind: 'squash', t: last.t, parts, imp }); squashed += run.length;
          }
          else if (run.length) out.push(run[0]);
          run = [];
        };
        rs.forEach(r => {
          const minor = r.imp < MINOR_IMP && !r.parts[0].tag && r.kind !== 'graft' && r.kind !== 'start' && r.kind !== 'cascade';
          if (minor && run.length && r.i - run[0].i <= sqW) run.push(r);
          else { flush(); if (minor) run.push(r); else out.push(r); }
        });
        flush();
      });
      rows = out.sort((a, b) => ord(a, b));
      const px = drop => { let h = RH; drop.forEach((d, j) => { h += !d ? RH : (!j || !drop[j - 1]) ? FH : 0; }); return h; };
      if (px(rows.map(() => false)) > H_BUDGET) {                     // fold the least important rows into "⋯ N more changes"
        const drop = new Array(rows.length).fill(false);              // (prefer rows next to an existing fold: fewer, longer folds)
        while (px(drop) > H_BUDGET) {
          let best = -1, bc = Infinity;
          rows.forEach((r, j) => {
            if (drop[j] || r.imp >= 90) return;
            const l = j > 0 && drop[j - 1], rr = j + 1 < rows.length && drop[j + 1];
            const cost = r.imp * (l && rr ? 0.6 : l || rr ? 0.75 : 1);   // joining an existing fold is cheaper (fewer, longer folds)
            if (cost < bc) { bc = cost; best = j; }
          });
          if (best < 0) break; drop[best] = true;
        }
        const out2 = []; let fr = null;
        rows.forEach((r, j) => {
          if (!drop[j]) { fr = null; out2.push(r); return; }
          folded++;
          if (!fr) { fr = { i: r.i, i0: r.parts[0].i, kind: 'fold', t: r.t, parts: [], imp: 0, nRows: 0 }; out2.push(fr); }
          fr.parts = fr.parts.concat(r.parts); fr.i = r.i; fr.nRows++;
        });
        rows = out2;
      }
    }
    rows.push({ i: N - 1, kind: 'head', t: head.t, parts: [head], imp: 100 });
    rows.forEach((r, j) => { r.row = j; r.parts.forEach(c => { c.row = j; }); });
    const HEADROW = rows.length - 1;

    // ---------- row intervals ----------
        const memJoin = new Map(), memEnd = new Map();
    C.forEach(c => c.ms.forEach(m => {
      if (c.kind === 'other') { if (c.joins.indexOf(m) >= 0) memJoin.set(m.k, c); else memEnd.set(m.k, c); }
      else if (isJoin(c.kind)) memJoin.set(m.k, c); else memEnd.set(m.k, c);
    }));
    branches.forEach(b => {
      b.startRow = b.first === 0 ? -1 : Math.min(...b.mem.filter(m => m.first > 0).map(m => memJoin.get(m.k).row));
      if (b.last === N - 1) { b.endRow = HEADROW + 1; b.endKind = 'open'; }
      else {
        const ec = b.mem.map(m => memEnd.get(m.k)).reduce((a, c) => (!a || c.row > a.row || (c.row === a.row && c.kind === 'release')) ? c : a, null);
        b.endRow = ec.row; b.endKind = rows[ec.row].kind === 'fold' ? 'fold' : ec.kind === 'release' ? 'merge' : 'peel';
      }
    });
    trunks.forEach(t => {
      const tc = C.filter(c => c.t === t);
      t.startRow = t.first === 0 ? -1 : Math.min(...tc.map(c => c.row));
      t.endRow = t.end === N - 1 ? HEADROW + 1 : Math.max(...tc.map(c => c.row));
    });

    // ---------- columns: one block per trunk (trunk + sub-columns), blocks packed by row interval ----------
    const TW = 8, SW = 6, GW = 18, BG = 4;
    trunks.forEach(t => {
      const cols = [];
      t.branches.slice().sort((a, b) => a.startRow - b.startRow || a.id - b.id).forEach(u => {
        const w = u.group ? GW : SW;
        let c = cols.findIndex(cc => cc.w === w && cc.end < u.startRow);
        if (c < 0) { cols.push({ w, end: u.endRow }); c = cols.length - 1; } else cols[c].end = u.endRow;
        u.col = c;
      });
      const tw = t.other ? GW : TW;
      let off = tw; const cx = cols.map(cc => { const x = off + cc.w / 2; off += cc.w; return x; });
      t.trunkX = tw / 2; t.width = off; t.branches.forEach(u => { u.dx = cx[u.col]; });
    });
    const placed = [];
    trunks.slice().sort((a, b) => a.startRow - b.startRow || b.width - a.width).forEach(t => {
      const cands = [0].concat(placed.map(p => p.x + p.width + BG)).sort((a, b) => a - b);
      for (const x of cands) {
        const ok = placed.every(p => p.endRow < t.startRow || p.startRow > t.endRow || x + t.width + BG <= p.x || x >= p.x + p.width + BG);
        if (ok) { t.x = x; break; }
      }
      placed.push(t);
    });
    const rawW = Math.max(...trunks.map(t => t.x + t.width));
    const GX = 58, GMAX = 250, f = Math.min(1, GMAX / rawW), graphW = rawW * f;
    const X = v => GX + v * f;
    const trunkX = t => X(t.x + t.trunkX), unitX = u => X(u.t.x + u.dx);
    const laneX = (k, t) => { const b = branchOf.get(k); return b && b.t === t && !b.group ? unitX(b) : trunkX(t); };
    const laneCount = trunks.length + branches.length;

    // ---------- canvas ----------
    const hasCv = trunks.some(t => t.cv), hasSq = rows.some(r => r.kind === 'squash' || r.kind === 'fold');
    const TOP = 80 + (hasCv || hasSq || trunks.some(t => t.other) ? 17 : 0), W = 760;
    const rh = r => r.kind === 'fold' ? FH : RH, Y = [TOP];         // fold rows are half height
    rows.forEach((r, j) => { Y[j + 1] = Y[j] + rh(r); });
    const H = Y[rows.length] + 22;
    const s = M.svg(box, W, H);
    const ny = r => (r < rows.length ? Y[r] : Y[rows.length] + (r - rows.length) * RH) + (r < rows.length && rows[r].kind === 'fold' ? 6 : 10);
    const L = {}; ['bg', 'lane', 'curve', 'node', 'badge', 'text', 'hit', 'bhit'].forEach(n => { L[n] = M.el('g', {}, s); });
    const TX = GX + graphW + 14, AV = W - TX - 2;

    // header: the "command" and a legend
    M.el('text', { x: 0, y: 12, class: 'm14-cmd', text: `$ git log --graph --reverse --format='%h%d %s%n%an <%ae>' ash/${M.meta.dbName || 'CDB'} --since=${fmt(T[0])} --until=${fmt(T[N - 1])}` }, s);
    const lg = M.el('g', {}, s); let lx = 0;
    const lgItem = (ly, pad) => (draw, label) => { draw(lx, ly); const t = M.el('text', { x: lx + pad, y: ly + 3.5, class: 'lg', text: label }, lg); lx += pad + label.length * 5.6 + 14; };
    let li = lgItem(31, 16);
    li((x, y) => { M.el('path', { d: `M${x + 2},${y - 6} C${x + 2},${y - 1} ${x + 11},${y - 3} ${x + 11},${y + 6}`, fill: 'none', stroke: '#2f6db5', 'stroke-width': 1.8 }, lg); M.el('circle', { cx: x + 2, cy: y - 6, r: 3.6, fill: '#C8001E', stroke: 'var(--m-card)', 'stroke-width': 1.2 }, lg); }, 'fork = starts waiting (node = wait event)');
    li((x, y) => { M.el('path', { d: `M${x + 11},${y - 6} C${x + 11},${y + 1} ${x + 2},${y - 1} ${x + 2},${y + 4}`, fill: 'none', stroke: '#2f6db5', 'stroke-width': 1.8 }, lg); M.el('circle', { cx: x + 2, cy: y + 4, r: 4, fill: 'var(--m-card)', stroke: '#2f6db5', 'stroke-width': 2.2 }, lg); }, 'merge back = released');
    li((x, y) => { M.el('path', { d: `M${x + 3},${y - 6} L${x + 3},${y - 1} C${x + 3},${y + 3} ${x + 10},${y + 1} ${x + 10},${y + 5}`, fill: 'none', stroke: '#2f6db5', 'stroke-width': 1.8 }, lg); M.el('line', { x1: x + 6.5, x2: x + 13.5, y1: y + 5.5, y2: y + 5.5, stroke: '#2f6db5', 'stroke-width': 1.8 }, lg); }, 'peel-off = left while holder still blocked');
    lx = 0; li = lgItem(48, 22);
    li((x, y) => { M.el('line', { x1: x + 2, x2: x + 2, y1: y - 7, y2: y + 7, stroke: '#e07b28', 'stroke-width': 3 }, lg); M.el('line', { x1: x + 10, x2: x + 10, y1: y - 7, y2: y + 7, stroke: '#e07b28', 'stroke-width': 3, 'stroke-dasharray': '4 3' }, lg); }, 'root trunk: solid = holder seen active · dashed = not seen active in ASH');
    li((x, y) => { M.el('rect', { x: x, y: y - 5.5, width: 19, height: 11, rx: 5.5, fill: '#2f6db5' }, lg); M.el('text', { x: x + 9.5, y: y + 3.5, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: '×N' }, lg); }, 'grouped fan-in');
    li((x, y) => { M.el('line', { x1: x + 6, x2: x + 6, y1: y - 7, y2: y + 7, stroke: '#9aa5b1', 'stroke-width': 2, 'stroke-dasharray': '1 2.5' }, lg); }, 'history beyond the window');
    if (TOP > 80) {
      lx = 0; li = lgItem(65, 22);
      if (hasCv) li((x, y) => { M.el('line', { x1: x + 6, x2: x + 6, y1: y - 7, y2: y + 7, stroke: '#2a9d8f', 'stroke-width': 3 }, lg); [-4, 0, 4].forEach(d => M.el('line', { x1: x + 2, x2: x + 10, y1: y + d, y2: y + d, class: 'stroke-ink', 'stroke-width': 1.3, opacity: .7 }, lg)); }, 'convoy trunk: ticks = hand-offs');
      if (trunks.some(t => t.other)) li((x, y) => { M.el('line', { x1: x + 6, x2: x + 6, y1: y - 7, y2: y + 7, stroke: M.MINOR_GREY, 'stroke-width': 3 }, lg); }, 'other roots (counts only)');
      if (hasSq) li((x, y) => { M.el('rect', { x: x + 2.5, y: y - 3.5, width: 7, height: 7, rx: 1.5, fill: 'var(--m-card)', stroke: 'var(--m-fg)', 'stroke-width': 1.6 }, lg); }, 'squash = minor changes merged · ⋯ = folded rows');
    }

    // ---------- lanes ----------
    const unknownSpan = (k, i0, i1) => { for (let i = i0; i <= i1; i++) { const a = M.activityAt(i, k); if (a && a.kind !== 'unknown') return false; } return true; };
    const dotted = (x, y0, y1, color, w) => M.el('line', { x1: x, x2: x, y1: y0, y2: y1, stroke: color, 'stroke-width': w, 'stroke-dasharray': '1 2.5', 'stroke-linecap': 'round', opacity: .8 }, L.lane);
    const yTop = TOP - 12, yBot = ny(HEADROW) + 18;
    trunks.forEach(t => {
      const x = trunkX(t), color = t.color, R = t.R;
      const r0 = Math.max(0, t.startRow), r1 = Math.min(HEADROW, t.endRow);
      for (let r = r0; r < r1; r++) {
        const a = rows[r].i, b = rows[r + 1].i;
        const dash = R && unknownSpan(R.k, Math.max(a, t.hFirst), Math.min(b, t.hLast));
        M.el('line', { x1: x, x2: x, y1: ny(r), y2: ny(r + 1), stroke: color, 'stroke-width': 3, 'stroke-dasharray': dash ? '4 3' : null }, L.lane);
        if (t.cv) {                                                     // hand-off ticks between these two rows
          const k = t.cv.ticks.filter(i => i > a && i <= b).length, room = Math.floor((ny(r + 1) - ny(r) - 6) / 3.5), m = Math.min(k, room);
          for (let j = 1; j <= m; j++) { const yy = ny(r) + (ny(r + 1) - ny(r)) * j / (m + 1); M.el('line', { x1: x - 4, x2: x + 4, y1: yy, y2: yy, class: 'stroke-ink', 'stroke-width': 1.3, opacity: .7 }, L.lane); }
        }
      }
      if (t.startRow < 0) { dotted(x, yTop, ny(0) - 2, color, 3); M.el('text', { x, y: yTop - 3, 'text-anchor': 'middle', class: 'small b', style: `fill:${color}`, text: t.other ? 'other' : t.cv ? '⇄' : '◆' + R.sid }, L.text); }
      if (t.endRow > HEADROW) dotted(x, ny(HEADROW) + 2, yBot, color, 3);
      const hit = M.el('line', { x1: x, x2: x, y1: t.startRow < 0 ? yTop : ny(t.startRow), y2: t.endRow > HEADROW ? yBot : ny(t.endRow), stroke: 'transparent', 'stroke-width': 8, 'pointer-events': 'stroke' }, L.bhit);
      const ms = t.per.reduce((a, v) => a + v, 0) * M.STEP, pk = Math.max(...t.per);
      if (t.other) {
        M.tip(hit, `<b>other roots</b> · ${t.units.length} smaller chains folded into one trunk (counts only)<br>${t.mem.length} waiting sessions · peak ${pk} at once · ≈ ${M.dur(ms)} blocked session-time (rows × 10 s)<br>` +
          `top objects: ${[...groupBy(t.units, u => u.obj).entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([o, a]) => a.length + '× ' + esc(o)).join(', ')}`);
      } else if (t.cv) {
        M.tip(hit, `<b>convoy on ${esc(t.cv.obj)}</b> (${esc(t.cv.where)}, ${esc(M.shortEv(t.cv.ev))})<br>${t.cv.handoffs} hand-offs among ${t.cv.roots.size} holders, ${fmt(T[t.cv.first])} → ${fmt(T[t.cv.last])} (first/last seen)<br>` +
          `peak ${t.cv.peak} waiting · ≈ ${M.dur(ms)} blocked session-time (rows × 10 s)<br>One trunk for the whole hand-off chain: the per-sample holder rotates (ticks), its waiters re-parent at every tick.`);
      } else {
        const acts = new Map(); for (let i = R.first; i <= R.last; i++) { const a = M.activityAt(i, R.k); if (a) inc(acts, a.text); }
        M.tip(hit, `<b>◆${R.sid}</b> ${esc(R.ma)} (${esc(R.user || '?')}) · root blocker trunk<br>${esc(M.shortEv(R.ev))} · ${esc(R.obj)}<br>` +
          `blocking ${fmt(T[R.first])} → ${fmt(T[R.last])} (first/last seen${R.first === 0 ? '; already blocking at window start' : ''}${R.last === N - 1 ? '; still blocking at window end' : ''})<br>` +
          `peak ${R.peak} held · ≈ ${M.dur(ms)} blocked session-time (rows × 10 s)<br>` +
          `holder: ${[...acts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([x, n]) => `${esc(x)} ×${n}`).join(', ')}` +
          (HI.get(R.k) && HI.get(R.k).xid ? `<br>txn ${esc(HI.get(R.k).xid)}` : ''));
      }
    });
    branches.forEach(u => {
      const color = u.t.color, x = unitX(u), w = u.group ? 3.4 : 1.8;
      const y0 = u.startRow < 0 ? ny(0) - 2 : ny(u.startRow) + (rows[u.startRow].kind === 'fold' ? 0 : 12);
      const y1 = u.endKind === 'merge' ? ny(u.endRow) - 12 : u.endKind === 'open' ? ny(HEADROW) + 2 : ny(u.endRow);
      const ln = M.el('line', { x1: x, x2: x, y1: y0, y2: y1, stroke: color, 'stroke-width': w, opacity: .92, 'stroke-dasharray': u.more ? '5 2' : null }, L.lane);
      if (u.startRow < 0) dotted(x, yTop, ny(0) - 2, color, w);
      if (u.endKind === 'open') dotted(x, ny(HEADROW) + 2, yBot, color, w);
      const hit = M.el('line', { x1: x, x2: x, y1: u.startRow < 0 ? yTop : y0, y2: u.endKind === 'open' ? yBot : y1, stroke: 'transparent', 'stroke-width': 8, 'pointer-events': 'stroke' }, L.bhit);
      hit.addEventListener('mouseenter', () => ln.classList.add('m14-hl')); hit.addEventListener('mouseleave', () => ln.classList.remove('m14-hl'));
      const parentName = u.parent == null ? u.t.name : (u.t.holders.has(u.parent) ? '◆' : '') + sidTxt(u.parent);
      const ms = u.mem.reduce((n, m) => n + m.n, 0) * M.STEP;
      const lastSeen = [...groupBy(u.mem, m => m.last).entries()].sort((a, b) => a[0] - b[0]);
      M.tip(hit, () => `<b>${u.group ? '×' + u.mem.length + ' ' : sidTxt(u.mem[0].k) + ' '}${esc(u.ma)}</b>${u.more ? ' (branches beyond the per-trunk cap)' : ` (${esc(u.user)})`} → waits on <b>${esc(parentName)}</b><br>` +
        `${esc(u.ev)} · ${esc(u.obj)}<br>first seen ${fmt(T[u.first])} · last seen ${lastSeen.slice(0, 4).map(([i, a]) => fmt(T[i]) + (u.group ? ` (${a.length})` : '')).join(', ')}${lastSeen.length > 4 ? ', …' : ''}` +
        `${u.endKind === 'open' ? ' (still waiting at window end)' : ''}<br>≈ ${M.dur(ms)} blocked session-time (rows × 10 s)` +
        (u.group ? `<br>SIDs ${u.mem.slice(0, 24).map(m => sidTxt(m.k)).join(' ')}${u.mem.length > 24 ? ' …' : ''}` : '') +
        (u.mem[0].mid && !u.group ? '<br>also a blocker: lane is the parent of its own waiters' : ''));
    });

    // ---------- curves, nodes, badges per row ----------
    const pill = (x, y, txt, color) => {
      const w = 6 + 5.4 * txt.length;
      M.el('rect', { x: x - w / 2, y: y - 5.5, width: w, height: 11, rx: 5.5, fill: color, stroke: 'var(--m-card)', 'stroke-width': 1 }, L.badge);
      M.el('text', { x, y: y + 3.4, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: txt }, L.badge);
    };
    const uniq = ms => [...new Set(ms.map(m => branchOf.get(m.k)).filter(Boolean))];
    rows.forEach(row => {
      const y = ny(row.row);
      if (row.kind === 'head') { row.parts[0].open.forEach(t => M.el('circle', { cx: trunkX(t), cy: y, r: 4.6, fill: 'var(--m-fg)', stroke: 'var(--m-card)', 'stroke-width': 1.5 }, L.node)); return; }
      if (row.kind === 'fold') { M.el('line', { x1: GX - 4, x2: GX + graphW + 4, y1: y, y2: y, class: 'stroke-ink', 'stroke-dasharray': '1 3', opacity: .45 }, L.node); return; }
      const forked = new Set(), ended = new Set(), pills = new Set();
      row.parts.forEach(c => {
        const color = c.t.color, hx = c.kind === 'other' ? trunkX(c.t) : laneX(c.holder, c.t);
        if (c.kind === 'other') return;
        if (isJoin(c.kind) && c.kind !== 'graft') {
          uniq(c.ms).forEach(u => {
            if (forked.has(u)) return; forked.add(u);
            const ux = unitX(u);
            M.el('path', { d: `M${hx},${y} C${hx},${y + 8} ${ux},${y + 4} ${ux},${y + 12}`, fill: 'none', stroke: color, 'stroke-width': u.group ? 2.6 : 1.8 }, L.curve);
            if (u.group) pills.add(u);
          });
          if (row.kind === 'squash') return;
          const ev = top(c.ms.reduce((m, x) => { inc(m, x.ev); return m; }, new Map()));
          if (c.kind === 'cascade') M.el('circle', { cx: hx, cy: y, r: 6.4, fill: 'var(--m-card)', stroke: color, 'stroke-width': 1.8 }, L.node);
          M.el('circle', { cx: hx, cy: y, r: 4.2, fill: M.evColor(ev), stroke: 'var(--m-card)', 'stroke-width': 1.4 }, L.node);
        } else if (c.kind === 'graft') {
          M.el('circle', { cx: hx, cy: y, r: 4.4, fill: 'var(--m-card)', stroke: color, 'stroke-width': 2, 'stroke-dasharray': '2 1.6' }, L.node);
          uniq(c.ms).forEach(u => { if (u.group) pills.add(u); });
        } else if (c.kind === 'release') {
          uniq(c.ms).forEach(u => {
            if (ended.has(u) || u.endRow !== row.row || u.endKind !== 'merge') return; ended.add(u);
            const ux = unitX(u);
            M.el('path', { d: `M${ux},${y - 12} C${ux},${y - 4} ${hx},${y - 8} ${hx},${y}`, fill: 'none', stroke: color, 'stroke-width': u.group ? 2.6 : 1.8 }, L.curve);
          });
          if (row.kind !== 'squash') M.el('circle', { cx: hx, cy: y, r: c.ms.length >= 5 ? 6 : 4.8, fill: 'var(--m-card)', stroke: color, 'stroke-width': 2.4 }, L.node);
        } else if (c.kind === 'leave') {
          uniq(c.ms).forEach(u => {
            if (ended.has(u)) return; ended.add(u);
            const ux = unitX(u);
            M.el('path', { d: `M${ux},${y} C${ux},${y + 5} ${ux + 8},${y + 3} ${ux + 8},${y + 10}`, fill: 'none', stroke: color, 'stroke-width': 1.6 }, L.curve);
            M.el('line', { x1: ux + 4.5, x2: ux + 11.5, y1: y + 10.5, y2: y + 10.5, stroke: color, 'stroke-width': 1.6 }, L.curve);
            if (u.group && u.endRow !== row.row) pills.add(u);
          });
          if (row.kind !== 'squash') M.el('circle', { cx: hx, cy: y, r: 3.6, fill: 'var(--m-card)', stroke: color, 'stroke-width': 1.8 }, L.node);
        } else if (c.kind === 'act' && row.kind !== 'squash') {
          M.el('rect', { x: hx - 3.5, y: y - 3.5, width: 7, height: 7, fill: M.ACT[c.to] || '#9aa5b1', stroke: 'var(--m-card)' }, L.node);
        }
      });
      const t = row.t;
      if (row.kind === 'squash') M.el('rect', { x: trunkX(t) - 3.5, y: y - 3.5, width: 7, height: 7, rx: 1.5, fill: 'var(--m-card)', stroke: t.color, 'stroke-width': 2 }, L.node);
      if (t.other && row.kind !== 'squash') M.el('circle', { cx: trunkX(t), cy: y, r: 3.4, fill: 'var(--m-card)', stroke: t.color, 'stroke-width': 1.8 }, L.node);
      if (t.other && t.per[row.i]) pill(trunkX(t), y + 13, '×' + t.per[row.i], t.color);
      // badges: biggest group first; a badge that would overlap a placed one is skipped (count stays in the hover)
      const placedP = [];
      [...pills].map(u => ({ u, n: cnt(u, row.i) })).sort((a, b) => b.n - a.n).forEach(p => {
        const x = unitX(p.u), w = 6 + 5.4 * String(p.n).length + 5.4;
        if (placedP.some(q => Math.abs(q.x - x) < (q.w + w) / 2 - 0.5)) return;
        placedP.push({ x, w }); pill(x, y + 20, '×' + p.n, t.color);
      });
    });

    // ---------- messages ----------
    const evo = (ev, obj) => `${M.shortEv(ev)} · ${obj}`;
    const sidList = ms => ms.length > 12 ? ms.slice(0, 12).map(m => sidTxt(m.k)).join(' ') + ` … (+${ms.length - 12})` : ms.map(m => sidTxt(m.k)).join(' ');
    const holderName = (k, t) => t.cv && (k === t.k || t.holders.has(k)) ? t.name : (t.holders.has(k) ? '◆' : '') + sidTxt(k);
    const countMa = ms => [...groupBy(ms, m => m.ma).entries()].sort((a, b) => b[1].length - a[1].length).map(([ma, a]) => [ma, a.length]);
    const sqlOf = ms => top(ms.reduce((m, x) => { inc(m, x.sql); return m; }, new Map()));
    const seenMemo = new Map();
    const holderSeen = k => { if (seenMemo.has(k)) return seenMemo.get(k); let v = null; for (let i = 0; i < N && !v; i++) { const a = M.activityAt(i, k); if (a && a.kind !== 'unknown') v = a.text; } seenMemo.set(k, v); return v; };
    const cvHolderAt = (t, i) => { for (const h of t.holders) if (!M.at[i].has(h) && M.childrenAt(i, h).length) return h; return null; };
    function text(c) {
      const t = c.t, R = t.R, hk = c.holder, hi = (R && HI.get(R.k)) || {};
      const deco = [], hseen = R ? holderSeen(R.k) : null;
      const who = R && R.anon ? `◆${sidTxt(R.k)} not sampled in ASH (no identity)` : `${hi.user} <${hi.ma}>`;
      const holderLine = R ? who + (hi.xid ? ` · txn ${hi.xid}` : '') + (hseen ? ` · holder ${hseen}` : R.anon ? '' : ' · holder not seen active in ASH') : '';
      let hash = '', msg = '', tail = '', l2 = '', bold = false, tipx = '';
      const n = c.ms.length;
      if (c.kind === 'graft') {
        deco.push(['m14-graft', 'grafted']); hash = hi.sql;
        msg = `${t.name} already holding ${t.per[c.i]} when the window opens`; tail = ' · onset may be earlier';
        l2 = R ? (R.anon ? 'holder ' : '') + holderLine : t.label;
        tipx = `Window starts mid-incident: like a shallow clone, the history before ${fmt(T[0])} is cut off.<br>Branches: ${countMa(c.ms).map(([m, k]) => k + ' ' + esc(m)).join(', ')} · SIDs ${sidList(c.ms)}`;
      } else if (c.kind === 'start' || c.kind === 'join' || c.kind === 'cascade') {
        hash = sqlOf(c.ms);
        const cm = countMa(c.ms), sameEo = c.ms.every(m => m.ev === t.u.ev && m.obj === t.u.obj);
        const on = t.cv ? `${t.name}${cvHolderAt(t, c.i) ? ' (holder ' + sidTxt(cvHolderAt(t, c.i)) + ')' : ''}` : holderName(hk, t);
        if (c.kind === 'cascade') {
          const gp = M.parentAt(c.i, hk); const gpn = gp ? holderName(gp, t) : t.name;
          msg = `cascade: ${sidTxt(hk)} waits on ${gpn} while blocking ${sidList(c.ms)}`; tail = ` · ${M.depthAt(c.i, c.ms[0].k) + 1}-level chain`; bold = true;
        } else if (cm.length === 1) msg = `+${n} ${cm[0][0]} wait on ${on}`;
        else msg = `+${n} wait on ${on}: ${cm.slice(0, 3).map(([m, k]) => k + ' ' + m.split('/').pop()).join(', ')}${cm.length > 3 ? ', …' : ''}`;
        if (c.kind === 'start') { deco.push(['m14-head-c', t.name]); bold = t.u.peak >= 10; }
        if (c.kind !== 'cascade') tail = (c.kind === 'start' || !sameEo ? ` (${evo(c.ms[0].ev, c.ms[0].obj)})` : '') + ` · ${t.per[c.i]} waiting`;
        const users = [...new Set(c.ms.map(m => `${m.user} <${m.ma}>`))];
        l2 = (c.kind === 'start' ? (R ? `holder ${holderLine} · ` : `${t.label} · `) : '') + users.slice(0, 2).join(', ') + (users.length > 2 ? ', …' : '') + ` · SIDs ${sidList(c.ms)}`;
        tipx = `First seen waiting at this sample; the wait may have begun up to 10 s earlier.`;
      } else if (c.kind === 'leave') {
        hash = sqlOf(c.ms);
        msg = `−${n} left ${holderName(hk, t)}'s queue while ${t.per[c.i]} still wait`; tail = t.cv ? ' (got the row, or gave up)' : ' (timeout/cancel?)';
        l2 = countMa(c.ms).map(([m, k]) => k + ' ' + m).join(', ') + ` · SIDs ${sidList(c.ms)}`;
        tipx = `Absent from this sample while the holder still blocked others: consistent with timeout, cancel or a client giving up${t.cv ? ' (in a convoy, also with getting the lock)' : ''}, not proof. Last seen ${fmt(T[c.i - 1])}.`;
      } else if (c.kind === 'release') {
        hash = c.heir ? sqlOf(c.ms) : hi.sql; bold = n >= 5;
        if (c.heir) { msg = `−${n} released by ${sidTxt(hk)} (it held them after ${t.name} let go)`; tail = ''; }
        else { msg = n >= 2 ? `−${n} released in one sample (COMMIT/ROLLBACK/kill?)` : n === 1 ? `−1 released: ${t.name} no longer seen blocking` : `${t.name} no longer seen blocking`; tail = ` · ${t.name} branch ends`; }
        if (c.still && c.still.length) tail += ` · ${c.still.length} still wait behind ${sidTxt(M.rootAt(c.i, c.still[0].k))}`;
        l2 = R ? (R.anon ? 'holder ' : '') + who + (hi.xid ? ` · txn ${hi.xid}` : '') + ` · last seen ${fmt(T[c.i - 1])}` + (hseen ? '' : ' · never seen active in ASH: idle-in-transaction suspect') : `${t.label} · last seen ${fmt(T[c.i - 1])}`;
        tipx = `All of these waiters were last seen at ${fmt(T[c.i - 1])} and are gone at ${fmt(T[c.i])}: consistent with COMMIT/ROLLBACK/kill of the holder, not proof (10 s samples).<br>Octopus merge of ${uniq(c.ms).length} branch(es) · SIDs ${sidList(c.ms)}`;
      } else if (c.kind === 'act') {
        hash = hi.sql; msg = `${t.name} holder now ${c.text}`; tail = ` (was ${c.from})`; l2 = holderLine;
        tipx = 'Holder activity from the blocker-side enrichment (b* fields) of its waiters at this sample.';
      } else if (c.kind === 'other') {
        msg = `other roots: ` + [c.joins.length ? `+${c.joins.length} waiting` : '', c.leaves.length ? `−${c.leaves.length} gone` : ''].filter(Boolean).join(', ');
        tail = (c.nStart ? ` · ${c.nStart} new root${c.nStart > 1 ? 's' : ''}` : '') + ` · ${t.per[c.i]} waiting in other chains`;
        l2 = countMa(c.ms).slice(0, 3).map(([m, k]) => k + ' ' + m).join(', ') + ` · SIDs ${sidList(c.ms)}`;
        tipx = `Changes in the ${t.units.length} chains below the top-${opt.top} cut, folded into one grey trunk (counts only).`;
      } else if (c.kind === 'head') {
        deco.push(['m14-head', 'HEAD']); hash = c.open.length && c.open[0].R ? (HI.get(c.open[0].k) || {}).sql : '';
        msg = c.open.length ? `still blocking at window end: ${c.open.slice(0, 4).map(o => `${o.name} ×${o.per[N - 1]}`).join(', ')}${c.open.length > 4 ? ', …' : ''}` : 'window end: nothing still blocking';
        tail = ' · branches continue past the window';
        l2 = c.open.slice(0, 4).map(o => o.label).join(' · ');
        tipx = 'Window ends here; what happens next is not in this report.';
      }
      if (c.tag) deco.push(['m14-tag', 'tag: ' + c.tag]);
      return { hash: String(hash || '').slice(0, 7), deco, msg, tail, l2, bold, tipx };
    }
    function rowText(row) {
      if (row.parts.length === 1 && row.kind !== 'fold') return text(row.parts[0]);
      const ps = row.parts, t = row.t;
      const j = [].concat(...ps.filter(c => isJoin(c.kind) || c.kind === 'other').map(c => c.kind === 'other' ? c.joins : c.ms));
      const l = [].concat(...ps.filter(c => c.kind === 'leave' || c.kind === 'release' || c.kind === 'other').map(c => c.kind === 'other' ? c.leaves : c.ms));
      const acts = ps.filter(c => c.kind === 'act').length, span = `${fmt(T[row.i0])}–${fmt(T[row.i])}`;
      if (row.kind === 'fold') {
        const ks = [...groupBy(ps, c => c.kind).entries()].map(([k, a]) => a.length + ' ' + k);
        const ts = [...new Set(ps.map(c => c.t.name))];
        return { hash: '', deco: [], msg: `⋯ ${row.nRows} more change${row.nRows > 1 ? 's' : ''}`, tail: ` · ${span} · ${ts.slice(0, 3).join(', ')}${ts.length > 3 ? ', …' : ''} · click to show all`, bold: false,
          l2: `${ts.slice(0, 4).join(', ')}${ts.length > 4 ? ', …' : ''} · ${ks.join(', ')}`, tipx: 'Lowest-impact rows folded to keep the history within the row budget. Lanes keep running through the fold.' };
      }
      const hs = t.cv ? t.cv.ticks.filter(i => i >= row.i0 && i <= row.i).length : 0;
      const parts = [j.length ? `+${j.length} joined` : '', l.length ? `−${l.length} left` : '', acts ? `holder activity changed ${acts}×` : '', hs ? `${hs} hand-offs` : ''].filter(Boolean);
      const mas = countMa(j.concat(l)).slice(0, 2).map(([m, k]) => k + ' ' + m).join(', ');
      const hold = t.cv ? [...new Set(ps.map(c => cvHolderAt(t, c.i)).filter(Boolean))].map(sidTxt) : [];
      return { hash: '', deco: [['m14-graft', 'squash ' + ps.length]], msg: `${t.name}: ${parts.join(', ')}`, tail: ` · ${t.per[row.i]} waiting`, bold: false,
        l2: `${span}${mas ? ' · ' + mas : ''}${hold.length ? ' · holders ' + hold.slice(0, 5).join(' → ') + (hold.length > 5 ? ' …' : '') : ''}`,
        tipx: `${ps.length} minor changes on this lane within ${SQUASH_MS / 1000} s squashed into one row (like <code>git rebase --squash</code>).` };
    }

    const fit = (node, full, min) => {                                // estimate first; measure only when it may overflow
      if (full.length * 6.1 < AV) return;
      let ft = full; while (node.getComputedTextLength() > AV && ft.length > min) { ft = ft.slice(0, -2); node.lastChild.textContent = ft + '…'; }
    };
    let prevI = null;
    rows.forEach(row => {
      const y = ny(row.row), m = rowText(row), t = row.t;
      const hh = rh(row) - 2, fold = row.kind === 'fold';
      M.el('rect', { x: -4, y: y - (fold ? 5 : 9), width: W + 8, height: hh, rx: 4, class: 'm14-row' }, L.bg);
      const same = prevI === row.i;
      if (!fold) M.el('text', { x: 0, y: y + 4, class: 'm14-time', opacity: same ? .35 : 1, text: fmt(T[row.i]) }, L.text);
      if (!same && !fold && prevI != null) M.el('text', { x: 0, y: y + 16, class: 'small m14-mut', text: '+' + M.dur(T[row.i] - T[prevI]) }, L.text);
      if (!fold) prevI = row.i;
      const t1 = M.el('text', { x: TX, y: y + 4, class: fold ? 'm14-mut' : null }, L.text);
      if (m.hash) M.el('tspan', { class: 'm14-hash', text: m.hash + ' ' }, t1);
      if (m.deco.length) {
        M.el('tspan', { class: 'm14-mut', text: '(' }, t1);
        m.deco.forEach((d, j) => {
          const sp = M.el('tspan', { class: d[0] === 'm14-head-c' ? 'm14-b' : d[0], text: d[1] }, t1);
          if (d[0] === 'm14-head-c') sp.setAttribute('style', `fill:${t.color};fill:color-mix(in srgb, ${t.color} 72%, var(--m-fg))`);
          if (j < m.deco.length - 1) M.el('tspan', { class: 'm14-mut', text: ', ' }, t1);
        });
        M.el('tspan', { class: 'm14-mut', text: ') ' }, t1);
      }
      const ms = M.el('tspan', { class: m.bold ? 'm14-b' : null, text: m.msg }, t1);
      const tl = M.el('tspan', { class: 'm14-mut', text: m.tail }, t1);
      if ((m.hash + m.msg + m.tail).length * 6.1 + m.deco.length * 40 > AV) {   // truncate the muted tail first, then the message itself
        let ft = m.tail;
        while (t1.getComputedTextLength() > AV && ft.length > 6) { ft = ft.slice(0, -2); tl.textContent = ft + '…'; }
        if (t1.getComputedTextLength() > AV) tl.textContent = '';
        let full = m.msg;
        while (t1.getComputedTextLength() > AV && full.length > 8) { full = full.slice(0, -2); ms.textContent = full + '…'; }
      }
      if (!fold) { const t2 = M.el('text', { x: TX, y: y + 16, class: 'small m14-mut' }, L.text); M.el('tspan', { text: m.l2 }, t2); fit(t2, m.l2, 8); }
      const bg = L.bg.lastChild;
      const hit = M.el('rect', { x: -4, y: y - (fold ? 5 : 9), width: W + 8, height: hh, fill: 'transparent' }, L.hit);
      hit.addEventListener('mouseenter', () => bg.classList.add('hl')); hit.addEventListener('mouseleave', () => bg.classList.remove('hl'));
      if (row.kind === 'fold') { hit.style.cursor = 'pointer'; hit.addEventListener('click', () => opt.expand()); }
      const sqlTxt = m.hash ? Object.keys(M.meta.sqlText || {}).find(k => k.indexOf(m.hash) === 0) : null;
      const kindName = { graft: 'grafted (window start)', start: 'new chain', join: 'waiters join', cascade: 'cascade', leave: 'left the queue', release: 'release', act: 'holder activity', head: 'HEAD', other: 'other roots', squash: 'squashed changes', fold: 'folded rows' }[row.kind];
      const sub = (row.kind === 'squash' || row.kind === 'fold') ? '<br>' + row.parts.slice(0, 6).map(c => { const x = text(c); return `${fmt(T[c.i])} ${esc(x.msg)}`; }).join('<br>') + (row.parts.length > 6 ? `<br>… ${row.parts.length - 6} more` : '') : '';
      M.tip(hit, `<b>${fmt(T[row.i])}</b> · ${esc(kindName)}${row.kind === 'head' || row.kind === 'fold' ? '' : ' · lane ' + esc(row.kind === 'squash' ? t.name : holderName(row.parts[0].holder, t))}<br>` +
        `${esc(m.msg)}${esc(m.tail)}<br><span style="opacity:.8">${esc(m.l2)}</span>` + sub +
        (sqlTxt ? `<br><span style="font-family:var(--m-mono)">${esc(sqlTxt)}</span>: ${esc(String(M.meta.sqlText[sqlTxt]).slice(0, 90))}` : '') +
        `<br><i>${m.tipx}</i>`);
    });
    s.appendChild(L.bhit);
    const notes = [];
    if (rest.length) notes.push(`top ${shown.length} of ${ranked.length} chains as trunks, ${rest.length} in “other roots”`);
    if (squashed || folded) notes.push(`${C.length} changes → ${rows.length} rows (minor ones squashed per lane${folded ? `, ${rows.filter(r => r.kind === 'fold').length} folds` : ''})`);
    if (f < .85) notes.push(`⚠ ${laneCount} lanes squeezed to ${Math.round(f * 100)} % width${G > 0 ? '' : ' — this is why fan-ins are grouped'}`);
    return notes.join(' · ');
  }

  MOCK.add({
    id: 'm14',
    group: 'Even wilder',
    title: 'git log --graph for locks — the incident as a commit history',
    question: 'What changed, in what order, and who “authored” each change? Can I read the incident the way I read a branch history, top to bottom, one line per change?',
    scores: { value: 2, effort: 3, wild: 3 },
    read: [
      'Time flows <b>down</b>, as in <code>git log --graph --reverse</code>. A row is a “commit”: only samples where something changes (a chain starts, waiters join, a cascade, waiters leave, a release, a holder-activity change). The left column gives the sample time and the gap since the previous row.',
      'Each root blocker is a long-lived <b>trunk</b> in its chain colour (dashed = holder not seen active in ASH). A waiter <b>forks</b> off the lane it waits on (node colour = wait event). At release its branch <b>merges back</b>, so many branches into one node is an octopus merge: a mass release. A branch that <b>peels off</b> (⊣) left while the holder still blocked.',
      'Pure waiters with the same blocker, module/action and event share one <b>×N</b> branch (the template’s stacking rule). The badge updates as members join or leave.',
      'Message line: hash = SQL_ID prefix; decorations <code>(grafted)</code> = already blocking at window start, <code>(◆600)</code> = branch name where a new chain starts, <code>(tag: peak 56)</code>, <code>(HEAD)</code>. The second line is the author (user &lt;module/action&gt;), SIDs and holder XID. Hover a row or a branch.'
    ],
    better: [
      'Developers and DBAs already read this grammar fluently. The 08:08:00 octopus merge (34 released in one sample), the 49 → 271 → 305 cascade and the 6 early leavers are visible without reading a single timestamp.',
      'Change-only rows: 1028 samples become 26 lines with no event lost, and a 2-hour window with two incidents stays short where a time-proportional Gantt would not.',
      'Every row is ticket-ready evidence (time, SQL_ID, XID, SIDs, module/action) with hedged wording, and maps 1:1 to <code>applySelection(t, root)</code>.'
    ],
    cost: [
      '<b>Lanes and rows explode without budgets.</b> Grouping off: ◆600 alone needs 40 branches. <b>At ~200 concurrent</b> (115 roots, ~250 raw changes) it keeps the top 8 chains as trunks plus one grey “other roots” trunk (counts only), draws a convoy as one trunk with a tick per hand-off, caps branches at 6 per trunk (“×K more”), squashes minor changes per trunk within 60 s and folds the least important rows into thin “⋯ N more changes” rows to stay under ~860 px (click one, or Rows → all, for the full history in a scroll box).',
      'Rows are not proportional to time. The gap column is the only duration cue, and branch lengths mean “first → last seen”, not continuous waiting (10 s samples).',
      '“Released”, “left the queue” and “not seen active” are inferences from sampling: consistent with COMMIT/ROLLBACK/kill or timeout/cancel, not proof. Re-parenting outside a convoy still needs a rebase-style “moved” curve.'
    ],
    render(host, M) {
      css();
      const ctl = document.createElement('div'); ctl.className = 'mctl';
      ctl.innerHTML = '<label>Group fan-ins <select data-k="g"><option value="3" selected>×N when ≥ 3 alike</option><option value="2">×N when ≥ 2 alike</option><option value="0">off — one branch per session</option></select></label>' +
        '<label>Trunks <select data-k="top"><option value="8" selected>top 8 + other</option><option value="5">top 5 + other</option><option value="12">top 12 + other</option></select></label>' +
        '<label>Rows <select data-k="rows"><option value="cap" selected>condensed (≤ 28)</option><option value="all">all changes</option></select></label><span class="m14-warn"></span>';
      host.appendChild(ctl);
      const box = document.createElement('div'); host.appendChild(box);
      const sel = k => ctl.querySelector(`select[data-k="${k}"]`), warn = ctl.querySelector('.m14-warn');
      const draw = () => {
        box.textContent = ''; const all = sel('rows').value === 'all';
        box.className = all ? 'm14-scroll' : '';
        warn.textContent = build(box, M, +sel('g').value, { top: +sel('top').value, all, expand: () => { sel('rows').value = 'all'; draw(); } });
      };
      ctl.querySelectorAll('select').forEach(s => s.addEventListener('change', draw));
      draw();
    }
  });
})();
