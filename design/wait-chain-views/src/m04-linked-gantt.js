(function () {
  'use strict';
  // ---- chain units (shared by m04/m05/m06; keep the copies identical) ----
  // A unit is one blocking "chain" at window level: a per-sample root blocker and everything
  // that waits behind it. Roots that rotate on the same resource (≥ 3 distinct holders, ≤ 3 at
  // once on average — a FIFO handoff / convoy, or a buffer-busy storm) become ONE handoff unit.
  // Cycles get a deterministic root (smallest key in the loop). Units are sorted by session-time.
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
  MOCK.add({
    id: 'm04',
    title: 'Linked Gantt — today’s lanes, but the dependencies are drawn',
    question: 'Who waited on whom, from exactly when — and what was each lock holder doing while it held everyone up?',
    scores: { value: 3, effort: 2, wild: 1 },
    read: [
      'Same lanes as today (one per session, grouped by chain, ◆ root first, ↳ indent = depth, ×N = stacked similar waiters). Chains are ordered by blocked session-time and capped by <b>Max lanes</b> (whole chains only); hidden chains collapse into one “+K chains hidden” row.',
      '<b>Arrows</b> are dependency links: drawn from a waiter’s first blocked sample to the lane of the session it waits on — a deep chain reads 305 → 271 → 49 directly. A dashed arrow crosses into another chain; a stub “→ sid (hidden)” points at a lane the cap hid. <b>⊣</b> marks the last sample a wait was seen.',
      'Holder bars are no longer empty outlines: the thin dark-outlined bar is filled with what the holder was doing (<span style="color:#4F8A2D">■ CPU</span> <span style="color:#1F77B4">■ I/O</span> <span style="color:#C8001E">■ waiting</span>, hatched = not in ASH). The pill shows the holder’s last SQL_ID.',
      'Chain header: ▶ first observed, ◀ last observed, and how the chain ended (“all 34 gone by next sample”). A brace marks the biggest one-sample release in a chain (≥ 5 waiters of one holder).'
    ],
    better: [
      'Keeps the chart DBAs already know; adds the two things it hides — <i>edges</i> (today only implied by indentation) and <i>holder evidence</i> (today an empty outline).',
      'Mass release vs. trickle is visible: a queue that ends in one sample (holder COMMIT/ROLLBACK or kill) vs. a FIFO enqueue that drains one by one.',
      'No new interaction model — clicks/zoom/search work as now.'
    ],
    cost: [
      'Moderate: connectors are an extra ECharts custom series in the same grid; fan-in collisions use 5px offsets capped at 6 (then the trunks share x, i.e. a comb), one arrow per ×N stack.',
      'At ~200 concurrent: pure waiters with the same blocker + module/action + event are one ×N lane; a convoy (holders rotating on one row/block) is <b>one handoff lane</b> with holder-change ticks and one ×N lane for its re-parenting queue; chains beyond Max lanes (default 30) fold into one aggregate row. ~800 SVG elements and ~50 ms on the stress set (≈210 concurrent).',
      'SQL_ID changes per session would add ticks on the bar; the fixture has none, so only the label is shown.',
      '“Gone by next sample” is an observation, not proof of COMMIT — the copy has to say so.'
    ],
    render(host, M) {
      const U = chainUnits(M);
      const N = M.T.length;
      const ctl = document.createElement('div'); ctl.className = 'mctl';
      ctl.innerHTML = `<label>Max lanes <select>${[20, 30, 40, 60].map(v => `<option${v === 30 ? ' selected' : ''}>${v}</option>`).join('')}</select></label><span class="ro"></span>`;
      host.appendChild(ctl);
      const box = document.createElement('div'); host.appendChild(box);
      box.style.cssText = 'max-height:980px;overflow-y:auto;overscroll-behavior:contain';   // only bites above the default cap
      const sel = ctl.querySelector('select'), note = ctl.querySelector('.ro');

      // ---- per-session facts (window level) ----
      const info = new Map();
      M.rows.forEach(r => {
        let o = info.get(r.k);
        if (!o) info.set(r.k, o = { f: r.i, l: r.i, par: new Map(), evs: new Map() });
        o.f = Math.min(o.f, r.i); o.l = Math.max(o.l, r.i);
        o.par.set(r.bk, (o.par.get(r.bk) || 0) + 1); o.evs.set(r.ev, (o.evs.get(r.ev) || 0) + 1);
      });
      const dom = m => { let b = null, bn = -1; m.forEach((v, k) => { if (v > bn) { bn = v; b = k; } }); return b; };
      info.forEach(o => { o.p = dom(o.par); o.ev = dom(o.evs); });
      const sidTxt = k => { const s = M.sessions.get(k); return (s.inst > 1 ? s.inst + ':' : '') + s.sid; };

      // ---- which chain (unit) each session belongs to: the one it spent most samples in ----
      const score = new Map();
      const bump = (k, u) => { let m = score.get(k); if (!m) score.set(k, m = new Map()); m.set(u, (m.get(u) || 0) + 1); };
      const rootSeen = new Set();
      M.rows.forEach((r, n) => {
        const u = U.unitOf[n]; bump(r.k, u);
        const rk = U.rootOfRow[n], key = r.i + '|' + rk;
        if (!rootSeen.has(key)) { rootSeen.add(key); bump(rk, u); }
      });
      const chainOf = new Map();
      score.forEach((m, k) => { let b = null, bn = -1; m.forEach((v, u) => { if (v > bn || (v === bn && u.rank < b.rank)) { bn = v; b = u; } }); chainOf.set(k, b); });
      const chains = new Map();
      chainOf.forEach((u, k) => { if (!chains.has(u)) chains.set(u, { u, members: [], rows: 0, f: Infinity, l: -1 }); chains.get(u).members.push(k); });
      M.rows.forEach(r => { const c = chains.get(chainOf.get(r.k)); c.rows++; c.f = Math.min(c.f, r.i); c.l = Math.max(c.l, r.i); });
      const chainList = [...chains.values()].filter(c => c.rows > 0).sort((a, b) => b.rows - a.rows || a.u.rank - b.u.rank);

      // ---- lanes of one chain (DFS on the dominant parent; ≥3 similar pure-waiter leaves stack) ----
      function chainLanes(c) {
        const u = c.u, mem = new Set(c.members), out = [];
        const group = (ks, depth, parentK, parentLane) => {
          const byG = new Map();
          ks.forEach(k => { const g = M.sessions.get(k).ma + '|' + info.get(k).ev; if (!byG.has(g)) byG.set(g, []); byG.get(g).push(k); });
          const singles = [], stacks = [];
          [...byG.entries()].sort((a, b) => b[1].length - a[1].length).forEach(([g, ks2]) => {
            if (ks2.length >= 3) stacks.push({ kind: 'stack', ma: M.sessions.get(ks2[0]).ma, ev: info.get(ks2[0]).ev, depth, members: ks2, parentK, parentLane });
            else singles.push(...ks2);
          });
          const dupMa = new Set(); stacks.forEach((s, n) => { if (stacks.some((o, m) => m !== n && o.ma === s.ma)) dupMa.add(s.ma); });
          stacks.forEach(s => { if (dupMa.has(s.ma)) s.evTag = M.shortEv(s.ev); });
          return { stacks, singles };
        };
        if (u.handoff) {
          const hl = { kind: 'handoff', u, depth: 0, members: [] }; out.push(hl);
          const waiters = c.members.filter(k => info.has(k)).sort((a, b) => info.get(a).f - info.get(b).f);
          const { stacks, singles } = group(waiters, 1, null, hl);
          stacks.forEach(s => out.push(s));
          singles.forEach(k => out.push({ kind: 'sess', k, depth: 1, members: [k] }));
          return out;
        }
        const rk = u.roots[0];
        const kids = new Map();
        c.members.forEach(k => {
          if (k === rk || !info.has(k)) return;
          let p = info.get(k).p; if (!mem.has(p) && p !== rk) p = rk;      // parent outside this chain → hang under the root
          if (!kids.has(p)) kids.set(p, []); kids.get(p).push(k);
        });
        const seen = new Set();
        const byFirst = (a, b) => info.get(a).f - info.get(b).f || M.sessions.get(a).sid - M.sessions.get(b).sid;
        (function walk(k, depth) {
          if (seen.has(k)) return; seen.add(k);
          if (depth === 0 && chainOf.get(k) !== u) depth = 0;           // root counted elsewhere: still the anchor
          out.push({ kind: depth ? 'sess' : 'root', k, depth, members: [k] });
          const cs = (kids.get(k) || []).filter(x => !seen.has(x)).sort(byFirst);
          const leafs = cs.filter(x => !kids.has(x) && !M.sessions.get(x).blocks), inner = cs.filter(x => kids.has(x) || M.sessions.get(x).blocks);
          const { stacks, singles } = group(leafs, depth + 1, k, null);
          stacks.forEach(s => { s.members.forEach(m => seen.add(m)); out.push(s); });
          if (stacks.length && singles.length > 2) { singles.forEach(m => seen.add(m)); out.push({ kind: 'stack', ma: 'others', depth: depth + 1, members: singles, parentK: k }); }
          else singles.forEach(x => walk(x, depth + 1));
          inner.forEach(x => walk(x, depth + 1));
          if (depth === 0) c.members.filter(x => !seen.has(x) && info.has(x)).sort(byFirst).forEach(x => walk(x, 1));   // cycles / orphans
        })(rk, 0);
        return out;
      }

      function draw(cap) {
        box.textContent = '';
        const W = 760, L = 200, R = 742, laneH = 17, barH = 11, hdrH = 15, top = 40;
        const x = M.timeScale(L, R);
        // whole chains, busiest first, until the lane cap (the first chain always fits)
        const vis = [], hidden = []; let nl = 0;
        chainList.forEach(c => {
          const ls = chainLanes(c);
          c.lanesN = ls.length;
          if (vis.length && nl + ls.length > cap) { hidden.push(c); return; }
          c.lanes = ls; vis.push(c); nl += ls.length;
        });
        const lanes = [];
        vis.forEach(c => { lanes.push({ kind: 'hdr', chain: c }); c.lanes.forEach(ln => { ln.chain = c; lanes.push(ln); }); });
        const hidRows = M.T.map(() => 0); let hidTotal = 0;
        if (hidden.length) {
          const hs = new Set(hidden);
          M.rows.forEach(r => { if (hs.has(chains.get(chainOf.get(r.k)))) { hidRows[r.i]++; hidTotal++; } });
          lanes.push({ kind: 'hidden', depth: 0, members: [] });
        }
        let y = top;
        lanes.forEach(ln => { ln.y = y; y += ln.kind === 'hdr' ? hdrH : laneH; });
        const H = y + 30;
        const s = M.svg(box, W, H);
        const unk = M.hatch(s, '#9aa5b1', 'rgba(154,165,177,.22)');
        const sAt = e => { const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return x.invert(pt.matrixTransform(s.getScreenCTM().inverse()).x); };
        const arrow = (g, x0, yTip, up, op) => M.el('path', { d: up ? `M${x0 - 3},${yTip + 5.5} L${x0},${yTip} L${x0 + 3},${yTip + 5.5} Z` : `M${x0 - 3},${yTip - 5.5} L${x0},${yTip} L${x0 + 3},${yTip - 5.5} Z`, style: 'fill:var(--m-fg)', opacity: op }, g);

        // lane lookup for connector targets: single-session lanes, and every holder of a handoff lane
        const laneOf = new Map();
        lanes.forEach(ln => {
          if (ln.kind === 'root' || ln.kind === 'sess') laneOf.set(ln.k, ln);
          if (ln.kind === 'handoff') ln.u.roots.forEach(k => { if (!laneOf.has(k)) laneOf.set(k, ln); });
        });
        lanes.forEach(ln => { if (ln.kind === 'stack' && !ln.parentLane) ln.parentLane = laneOf.get(ln.parentK) || null; });

        // legend
        const anyHandoff = vis.some(c => c.u.handoff);
        let lx = M.legend(s, 0, 12, [{ color: '#C8001E', label: 'waiting (colour = event)' }]);
        M.el('text', { x: lx, y: 13, class: 'lg', text: 'holder:' }, s);
        lx = M.legend(s, lx + 40, 12, [
          { color: M.ACT.cpu, label: 'CPU' }, { color: M.ACT.io, label: 'I/O' }, { color: M.ACT.wait, label: 'waiting' },
          { fill: unk, outline: '#9aa5b1', label: 'not in ASH' }
        ]);
        M.el('path', { d: `M${W - 146},14 L${W - 152},14 L${W - 152},7`, fill: 'none', style: 'stroke:var(--m-fg)', 'stroke-width': 1.2 }, s);
        arrow(s, W - 152, 2, true, 1);
        M.el('text', { x: W - 144, y: 13, class: 'lg', text: 'waits on   ⊣ last seen' }, s);
        if (anyHandoff) M.el('text', { x: 0, y: 28, class: 'lg', text: '⇄ handoff lane = one row for holders rotating on the same resource; ticks = holder changes' }, s);

        const g = M.el('g', {}, s);
        M.timeAxis(g, x, H - 24, top - 4);
        M.el('rect', { x: x.left(M.peakI), y: top - 4, width: x.step, height: H - 24 - top + 4, fill: '#2980b9', opacity: .10 }, g);
        M.el('line', { x1: x(M.peakI), x2: x(M.peakI), y1: top - 4, y2: H - 24, stroke: '#2980b9', 'stroke-width': 1, opacity: .6 }, g);
        const bars = M.el('g', {}, s), links = M.el('g', {}, s), marks = M.el('g', {}, s);

        function runs(fn, f0, l0) { // coalesce consecutive samples with equal non-null state key
          const out = []; let cur = null;
          for (let i = f0 == null ? 0 : f0; i <= (l0 == null ? N - 1 : l0); i++) {
            const v = fn(i);
            if (v && cur && cur.key === v.key && cur.l === i - 1) cur.l = i;
            else { if (cur) out.push(cur); cur = v ? Object.assign({ f: i, l: i }, v) : null; }
          }
          if (cur) out.push(cur);
          return out;
        }
        const sqlTxt = id => (M.meta.sqlText && M.meta.sqlText[id]) || '';
        const fitTxt = (t, px) => { const n = Math.floor(px / 5.4); return t.length > n ? t.slice(0, Math.max(1, n - 1)) + '…' : t; };
        // measured truncation (falls back to the estimate when the SVG is not laid out); full text → tooltip
        const fitEl = (el, px) => {
          const full = el.textContent; let w = el.getComputedTextLength ? el.getComputedTextLength() : 0;
          if (!w) { el.textContent = fitTxt(full, px); return el.textContent !== full; }
          if (w <= px) return false;
          let n = Math.floor(full.length * px / w);
          do { el.textContent = full.slice(0, Math.max(1, n - 1)) + '…'; n--; } while (n > 2 && el.getComputedTextLength() > px);
          return true;
        };
        const holdFill = (ln, cy, hh, f, l, keyOf) => {      // activity-filled holder cells, coalesced by class
          runs(i => { const k = keyOf(i); if (!k) return null; const a = M.activityAt(i, k); return { key: a ? a.kind : 'unknown' }; }, f, l).forEach(rn => {
            M.el('rect', { x: x.left(rn.f), y: cy - hh / 2, width: x.right(rn.l) - x.left(rn.f), height: hh, fill: rn.key === 'unknown' ? unk : M.ACT[rn.key], opacity: rn.key === 'unknown' ? 1 : .8 }, bars);
          });
        };

        // ---- draw lanes ----
        lanes.forEach(ln => {
          const cy = ln.y + laneH / 2;
          if (ln.kind === 'hdr') {
            const c = ln.chain, u = c.u;
            M.el('line', { x1: 0, x2: R, y1: ln.y + 2, y2: ln.y + 2, class: 'grid', 'stroke-dasharray': '2 3' }, g);
            const head = u.handoff ? `⇄ handoff · ${u.roots.length} holders · ≈${M.dur(c.rows * M.STEP)}` : `chain ${u.sid === '⇄' ? '' : sidTxt(u.roots[0])} · ≈${M.dur(c.rows * M.STEP)} blocked`;
            fitEl(M.el('text', { x: 0, y: ln.y + 12, class: 'small muted', text: head }, g), L - 8);
            const endN = M.rows.filter(r => r.i === c.l && chainOf.get(r.k) === u).length;
            const startTxt = c.f === 0 ? '▶ already blocking at window start' : `▶ ${M.fmt(M.T[c.f])}`;
            const endTxt = c.l === N - 1 ? `still observed at last sample ◀ ${M.fmt(M.T[c.l])}`
              : (endN >= 5 ? `all ${endN} gone by next sample ◀ ${M.fmt(M.T[c.l])}` : `last observed ◀ ${M.fmt(M.T[c.l])}`);
            const xs = x.left(c.f), xe = x.right(c.l), ws = startTxt.length * 5.4, we = endTxt.length * 5.4;
            const st = `fill:${u.color}`;
            if (xs + ws + 10 <= xe - we) {
              M.el('text', { x: xs, y: ln.y + 12, class: 'small b', style: st, text: startTxt }, marks);
              M.el('text', { x: xe, y: ln.y + 12, 'text-anchor': 'end', class: 'small b', style: st, text: endTxt }, marks);
            } else {                                               // short chain: one combined label, kept inside the plot
              const both = `${c.f === 0 ? '▶ window start' : '▶ ' + M.fmt(M.T[c.f])} · ${endTxt.replace(/ ◀ .*$/, '')} ◀ ${M.fmt(M.T[c.l])}`;
              const wb = both.length * 5.4;
              fitEl(M.el('text', { x: Math.max(L, Math.min(xs, R - wb)), y: ln.y + 12, class: 'small b', style: st, text: both }, marks), R - L);
            }
            return;
          }
          M.el('line', { x1: L, x2: R, y1: ln.y + laneH, y2: ln.y + laneH, class: 'grid', opacity: .5 }, g);
          const ind = ln.depth * 9;
          if (ln.kind === 'hidden') {
            const big = hidden[0];
            const t = M.el('text', { x: 0, y: cy + 3.5, class: 'small b', style: `fill:${M.MINOR_GREY}`, text: `⋯ +${hidden.length} chain${hidden.length > 1 ? 's' : ''} hidden · ≈${M.dur(hidTotal * M.STEP)}` }, g);
            fitEl(t, L - 6);
            M.tip(t, `<b>${hidden.length} chain(s) hidden by Max lanes</b><br>≈${M.dur(hidTotal * M.STEP)} blocked session-time<br>` +
              hidden.slice(0, 6).map(c => `${M.esc(c.u.label)} · ≈${M.dur(c.rows * M.STEP)}`).join('<br>') + (hidden.length > 6 ? '<br>…' : '') + (big ? '<br><i>raise Max lanes to see them</i>' : ''));
            const mx = Math.max(1, ...hidRows);
            runs(i => hidRows[i] ? { key: Math.ceil(6 * hidRows[i] / mx) } : null).forEach(rn => {
              const h = Math.max(2, barH * rn.key / 6);
              M.el('rect', { x: x.left(rn.f) + .3, y: cy + barH / 2 - h, width: x.right(rn.l) - x.left(rn.f) - .6, height: h, fill: M.MINOR_GREY, opacity: .75 }, bars);
            });
            const hit = M.el('rect', { x: L, y: ln.y, width: R - L, height: laneH, fill: 'transparent' }, bars);
            M.tip(hit, e => { const i = sAt(e); return `<b>${M.fmt(M.T[i])}</b><br>${hidRows[i]} waiting in hidden chains`; });
            return;
          }
          if (ln.kind === 'handoff') {
            const u = ln.u;
            const t = M.el('text', { x: ind, y: cy + 3.5, class: 'small b', style: `fill:${u.color}`, text: `⇄ ${u.obj} · ${M.shortEv(u.ev)}` }, g);
            fitEl(t, L - 6);
            M.tip(t, `<b>Handoff chain on ${M.esc(u.obj)}</b><br>${u.roots.length} different holders, ${u.handoffs} holder changes<br>every waiter re-parents at each handoff — shown as one group`);
            const hh = barH - 4;
            holdFill(ln, cy, hh, u.first, u.last, i => u.holderAt[i]);
            runs(i => u.holderAt[i] ? { key: 'h' } : null).forEach(rn => M.el('rect', { x: x.left(rn.f), y: cy - hh / 2, width: x.right(rn.l) - x.left(rn.f), height: hh, fill: 'transparent', style: 'stroke:var(--m-fg)', 'stroke-width': 1.3 }, bars));
            for (let i = 1; i < N; i++) {
              if (u.holderAt[i] && u.holderAt[i - 1] && u.holderAt[i] !== u.holderAt[i - 1])
                M.el('line', { x1: x.left(i), x2: x.left(i), y1: cy - hh / 2 - 2.5, y2: cy + hh / 2 + 2.5, style: 'stroke:var(--m-fg)', 'stroke-width': 1.1 }, bars);
            }
            const hit = M.el('rect', { x: L, y: ln.y, width: R - L, height: laneH, fill: 'transparent' }, bars);
            M.tip(hit, e => {
              const i = sAt(e), hk = u.holderAt[i];
              if (!hk) return `<b>${M.fmt(M.T[i])}</b><br>no holder observed`;
              const a = M.activityAt(i, hk), q = M.childrenAt(i, hk).length;
              return `<b>${M.fmt(M.T[i])}</b> holder <b>${sidTxt(hk)}</b> ${M.esc(M.sessions.get(hk).ma)}<br>${M.esc(a ? a.text : 'not in ASH')}<br>${q} waiting on it` +
                (i && u.holderAt[i - 1] && u.holderAt[i - 1] !== hk ? `<br>handed over from ${sidTxt(u.holderAt[i - 1])}` : '');
            });
            return;
          }
          const sObj = ln.kind === 'stack' ? null : M.sessions.get(ln.k);
          const label = ln.kind === 'stack'
            ? `↳ ×${ln.members.length} ${ln.ma === 'others' ? 'other waiters' : ln.ma}${ln.evTag ? ' · ' + ln.evTag : ''}`
            : (ln.depth === 0 ? `◆ ${sidTxt(ln.k)} ${ln.chain.u.ma}` : `↳ ${sidTxt(ln.k)} ${sObj.ma}`);
          const t = M.el('text', { x: ind, y: cy + 3.5, class: ln.depth === 0 || ln.kind === 'stack' ? 'small b' : 'small', text: label }, g);
          if (ln.kind === 'stack') t.setAttribute('style', 'fill:var(--m-accent)');
          if (fitEl(t, L - 8 - ind)) M.tip(t, M.esc(label));

          if (ln.kind === 'stack') {
            const cnt = M.T.map((_, i) => { let n = 0, ev = null; ln.members.forEach(k => { const r = M.at[i].get(k); if (r) { n++; ev = ev || r.ev; } }); return { n, ev }; });
            runs(i => cnt[i].n ? { key: cnt[i].n + '|' + cnt[i].ev, n: cnt[i].n, ev: cnt[i].ev } : null).forEach(rn => {
              const h = Math.max(3, barH * rn.n / ln.members.length);
              M.el('rect', { x: x.left(rn.f) + .4, y: cy + barH / 2 - h, width: x.right(rn.l) - x.left(rn.f) - .8, height: h, fill: M.evColor(rn.ev) }, bars);
            });
            const hit = M.el('rect', { x: L, y: ln.y, width: R - L, height: laneH, fill: 'transparent' }, bars);
            M.tip(hit, e => { const i = sAt(e), c = cnt[i]; return `<b>${M.fmt(M.T[i])}</b><br>${c.n} of ${ln.members.length} ${M.esc(ln.ma)} waiting` + (c.ev ? `<br>${M.esc(c.ev)}` : '') +
              `<br><span style="opacity:.75">SIDs ${ln.members.slice(0, 10).map(sidTxt).join(', ')}${ln.members.length > 10 ? '…' : ''}</span>`; });
          } else {
            // waiting runs (filled, event colour) and holder runs (thin, outlined, activity-filled)
            const wr = runs(i => { const r = M.at[i].get(ln.k); return r ? { key: r.ev + '|' + (M.childrenAt(i, ln.k).length ? 1 : 0), ev: r.ev, r } : null; });
            const hr = runs(i => (M.at[i].get(ln.k) || !M.childrenAt(i, ln.k).length) ? null : { key: 'h' });
            wr.forEach(run => {
              const both = M.childrenAt(run.f, ln.k).length > 0;
              const rc = M.el('rect', { x: x.left(run.f) + .5, y: cy - barH / 2, width: x.right(run.l) - x.left(run.f) - 1, height: barH, fill: M.evColor(run.ev),
                stroke: both ? '#1f2a36' : 'none', 'stroke-width': both ? 1.6 : 0 }, bars);
              M.tip(rc, `<b>${sidTxt(ln.k)}</b> ${M.esc(sObj.ma)}<br>waiting ${M.fmt(M.T[run.f])}–${M.fmt(M.T[run.l])}<br>${M.esc(run.ev)}` +
                (both ? '<br><i>and blocking others at the same time</i>' : '') + `<br><span style="opacity:.75">${M.esc(run.r.sqlOp || '')} ${M.esc(run.r.sqlId || '')}</span>`);
              const wpx = x.right(run.l) - x.left(run.f);
              if (wpx > 130 && run.r.sqlId) M.el('text', { x: x.left(run.f) + 22, y: cy + 3.3, class: 'mono', style: 'fill:#fff;font-size:9.5px', text: `${run.r.sqlOp || ''} ${run.r.sqlId}` }, bars);
            });
            hr.forEach(run => {
              const hh = barH - 4;
              holdFill(ln, cy, hh, run.f, run.l, () => ln.k);
              const bx = M.el('rect', { x: x.left(run.f), y: cy - hh / 2, width: x.right(run.l) - x.left(run.f), height: hh, fill: 'transparent', style: 'stroke:var(--m-fg)', 'stroke-width': 1.3 }, bars);
              let ref = null; M.at[run.f].forEach(r => { if (!ref && r.bk === ln.k) ref = r; });
              const a0 = M.activityAt(run.f, ln.k);
              M.tip(bx, `<b>${sidTxt(ln.k)}</b> ${M.esc(sObj.ma)} holding ${M.fmt(M.T[run.f])}–${M.fmt(M.T[run.l])}<br>holder: ${M.esc(a0 ? a0.text : '?')}` +
                (ref && ref.bSqlId ? `<br>SQL ${M.esc(ref.bSqlId)}<br><span style="opacity:.75">${M.esc(sqlTxt(ref.bSqlId).slice(0, 90))}</span>` : ''));
              if (ref && ref.bSqlId) {
                const txt = `${ref.bSqlOp ? ref.bSqlOp + ' ' : 'sql '}${ref.bSqlId}`;
                const tw = txt.length * 6.0 + 8, px = Math.max(x.left(run.f) + 30, x.right(run.l) - tw - 6);
                if (px + tw <= x.right(run.l) + 2) {
                  M.el('rect', { x: px, y: cy - 6.5, width: tw, height: 13, rx: 6.5, class: 'card', opacity: .95 }, marks);
                  M.el('text', { x: px + 4, y: cy + 3.3, class: 'mono', text: txt }, marks);
                }
              }
            });
          }
        });

        // ---- dependency links (only between rendered lanes; stub to a hidden one) ----
        const fanIdx = new Map();
        function link(ln, f, l, tl, dashed, stubK) {
          const cy = ln.y + laneH / 2;
          const key = tl ? tl.y : 'stub';
          const n = fanIdx.get(key) || 0; fanIdx.set(key, n + 1);
          const x0 = x.left(f) + 2 + Math.min(n, 6) * 5;
          if (tl) {
            const tcy = tl.y + laneH / 2, up = tcy < cy, yt = up ? tcy + barH / 2 + 1 : tcy - barH / 2 - 1;
            M.el('path', { d: `M${x0 + 5},${cy} L${x0},${cy} L${x0},${yt + (up ? 5 : -5)}`, fill: 'none', style: 'stroke:var(--m-fg)', 'stroke-width': 1.1, opacity: .85, 'stroke-dasharray': dashed ? '3 2' : null }, links);
            arrow(links, x0, yt, up, .85);
          } else {
            M.el('path', { d: `M${x0 + 5},${cy} L${x0},${cy} L${x0},${cy - 7}`, fill: 'none', style: 'stroke:var(--m-fg)', 'stroke-width': 1.1, opacity: .85 }, links);
            arrow(links, x0, cy - 8.5, true, .85);
            const tt = M.el('text', { x: x0 + 4, y: cy - 4, class: 'small muted', style: 'font-size:8.5px', text: `→ ${sidTxt(stubK)} (hidden)` }, links);
            M.tip(tt, `waits on ${M.esc(M.sessions.get(stubK).label)} — its chain is hidden by Max lanes`);
          }
          M.el('circle', { cx: x0 + 5, cy, r: 1.8, style: 'fill:var(--m-fg)' }, links);
          if (l < N - 1) {
            const xr = x.right(l) + 1;
            M.el('path', { d: `M${xr},${cy - 6} L${xr},${cy + 6} M${xr - 4},${cy} L${xr},${cy}`, fill: 'none', style: 'stroke:var(--m-fg)', 'stroke-width': 1.4 }, links);
          }
        }
        lanes.forEach(ln => {
          if (ln.kind === 'stack') {
            let f = Infinity, l = -1;
            ln.members.forEach(k => { const o = info.get(k); f = Math.min(f, o.f); l = Math.max(l, o.l); });
            if (ln.parentLane) link(ln, f, l, ln.parentLane, ln.parentLane.chain !== ln.chain);
            return;
          }
          if (ln.kind !== 'root' && ln.kind !== 'sess') return;
          // edge-runs: consecutive observations with the same target lane (gap ≤ 2 samples)
          const rr = []; let cur = null;
          for (let i = 0; i < N; i++) {
            const r = M.at[i].get(ln.k); if (!r) continue;
            const tl = laneOf.get(r.bk) || null, key = tl ? 'L' + tl.y : 'H' + r.bk;
            if (cur && cur.key === key && i - cur.l <= 2) cur.l = i;
            else { if (cur) rr.push(cur); cur = { key, f: i, l: i, tl, bk: r.bk }; }
          }
          if (cur) rr.push(cur);
          const stubbed = new Set();
          rr.slice(0, 8).forEach(run => {
            if (run.tl === ln) return;
            if (run.tl) link(ln, run.f, run.l, run.tl, run.tl.chain !== ln.chain);
            else if (!stubbed.has(run.bk)) { stubbed.add(run.bk); link(ln, run.f, run.l, null, false, run.bk); }
          });
        });

        // ---- release callouts: biggest one-sample drop of one holder's waiters per chain (≥ 5), top 3 overall ----
        const rel = [];
        vis.forEach(c => {
          let best = null;
          for (let i = Math.max(1, c.f); i <= Math.min(N - 1, c.l + 1); i++) {
            const by = new Map();
            M.at[i - 1].forEach((r, k) => { if (chainOf.get(k) === c.u && !M.at[i].has(k)) by.set(r.bk, (by.get(r.bk) || []).concat(k)); });
            by.forEach((ks, h) => { if (ks.length >= 5 && (!best || ks.length > best.ks.length)) best = { i, h, ks, c }; });
          }
          if (best) rel.push(best);
        });
        rel.sort((a, b) => b.ks.length - a.ks.length).slice(0, 3).forEach(o => {
          const ys = [], band = lanes.filter(ln => ln.chain === o.c && ln.kind !== 'hdr');
          band.forEach(ln => { if (ln.members.some(k => o.ks.includes(k))) ys.push(ln.y); });
          if (!ys.length) return;
          const bTop = band[0].y, bBot = band[band.length - 1].y + laneH;     // text stays inside this chain's rows
          const cyA = Math.min(...ys) + 3, cyB = Math.max(...ys) + laneH - 2, xr = x.right(o.i - 1) + 5;
          const lines = bBot - bTop >= 40 ? [`${o.ks.length} waiters gone`, 'in one sample', '→ holder ended txn?']
            : (bBot - bTop >= 28 ? [`${o.ks.length} gone in one sample`, '→ holder ended txn?'] : [`${o.ks.length} gone in one sample?`]);
          const tw = Math.max(...lines.map(t => t.length)) * 5.5, th = lines.length * 12;
          const right = xr + 12 + tw <= W, tx = right ? xr + 12 : x.left(o.i - 1) - 8;
          // no room on the right and the chain header already says "all N gone by next sample" → brace only
          const textOn = right || o.i - 1 !== o.c.l;
          const br = M.el('path', { d: cyB - cyA > 16 ? `M${xr},${cyA} q6,0 6,8 L${xr + 6},${cyB - 8} q0,8 -6,8` : `M${xr},${cyA} L${xr + 5},${cyA} L${xr + 5},${cyB} L${xr},${cyB}`, fill: 'none', stroke: '#b9770e', 'stroke-width': 1.3 }, marks);
          if (!textOn) { M.tip(br, `${o.ks.length} waiters of ${M.esc(sidTxt(o.h))} not observed at ${M.fmt(M.T[o.i])}<br><i>observed, not proven — holder ended its transaction?</i>`); return; }
          const ty = Math.min(Math.max((cyA + cyB) / 2 - th / 2 + 9, bTop + 9), bBot - th + 9);
          if (!right) M.el('rect', { x: tx - tw - 4, y: ty - 10, width: tw + 8, height: th + 2, rx: 4, class: 'card', opacity: .92 }, marks);
          const a = right ? null : 'end';
          let last = null;
          lines.forEach((t, n) => { last = M.el('text', { x: tx, y: ty + n * 12, 'text-anchor': a, class: n === 2 || (n === 1 && lines.length === 2) ? 'small muted' : 'small b', style: n === 2 || (n === 1 && lines.length === 2) ? null : 'fill:#b9770e', text: t }, marks); });
          M.tip(last, `${o.ks.length} waiters of ${M.esc(sidTxt(o.h))} not observed at ${M.fmt(M.T[o.i])}<br><i>observed, not proven — holder COMMIT/ROLLBACK, kill or timeout?</i>`);
        });

        const stacked = lanes.filter(l => l.kind === 'stack'), stN = stacked.reduce((a, l) => a + l.members.length, 0);
        note.textContent = `${vis.length} of ${chainList.length} chains · ${lanes.filter(l => l.kind !== 'hdr').length} lanes` +
          (stN ? ` · ${stN} similar waiters stacked into ${stacked.length} ×N lanes` : '') +
          (hidden.length ? ` · +${hidden.length} chain(s) hidden (≈${M.dur(hidTotal * M.STEP)}; largest ${hidden[0].u.label}, ${hidden[0].lanesN} lanes)` : ' · nothing hidden');
      }
      sel.addEventListener('change', () => draw(+sel.value));
      draw(+sel.value);
    }
  });
})();
