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
    id: 'm06',
    title: 'Union graph with edge timelines — today’s tree, but nothing ever moves',
    question: 'Which blocking relationships existed at all in this window, how long did each one last — and which were live at a given instant?',
    scores: { value: 3, effort: 3, wild: 2 },
    read: [
      'One fixed diagram of <b>every</b> blocker → waiter relationship seen in the window (union over all samples), roots on the left, busiest chain first. Similar waiters (same blocker + module/action + event, ≥3) are one ×N node, as in the report today.',
      'Each edge <i>is</i> a timeline: the barcode on the edge has one cell per ASH sample (colour = wait event; for ×N, opacity = share of members waiting; hollow = waiting on a different blocker then). All barcodes in a column share the time axis at the top.',
      'Node size ∝ blocked session-time it caused (roots) or suffered (waiters). Orange = blocks <i>and</i> waits (own row, its waiters below). ⇄ = a handoff hub: holders rotating on one resource drawn as one node.',
      'Drag the slider / ▶ play: edges live at that sample stay solid, the rest fade — the layout never jumps, so change is readable.'
    ],
    better: [
      'The tree today relayouts on every step, so “what changed?” has to be spotted by eye. Here position = identity and only opacity changes.',
      'Shows window-level structure and per-edge duration together — e.g. which waiters were blocked for the <i>whole</i> window and which pile-up lasted under 3 minutes.',
      'Natural home for re-parenting: a waiter that switches blocker shows hollow cells on its barcode and a dashed link to the other blocker.'
    ],
    cost: [
      'Substantial: a deterministic layered layout (the tree’s leaf-cursor idea on the union instead of one sample) + per-edge custom bars, plus the scale machinery below (handoff hub, remainder row, binning).',
      'At ~200 concurrent (≈500 distinct edges): ×N grouping, a convoy collapsed into one ⇄ hub, whole chains busiest-first up to <b>Rows</b> (default 30) plus one “+K more chains” remainder row with its own barcode, depth ≤ 3 columns (deeper = “+n deeper”), barcodes binned to ≥ 2px and coalesced into runs, and a scroll box beyond ~860px. ~500 SVG elements and ~45 ms on the stress set.',
      'Gaps inside a barcode are unsampled or unblocked moments, not proof of release.'
    ],
    render(host, M) {
      const U = chainUnits(M), N = M.T.length;
      const W = 760, ROW = 18, CG = 9, RX = 176, DMAX = 3;
      const sidTxt = k => { const s = M.sessions.get(k); return (s.inst > 1 ? s.inst + ':' : '') + s.sid; };

      // ---- per-session facts and chain membership (the unit a session spent most samples in) ----
      const info = new Map();
      M.rows.forEach(r => {
        let o = info.get(r.k);
        if (!o) info.set(r.k, o = { f: r.i, l: r.i, n: 0, par: new Map(), evs: new Map() });
        o.f = Math.min(o.f, r.i); o.l = Math.max(o.l, r.i); o.n++;
        o.par.set(r.bk, (o.par.get(r.bk) || 0) + 1); o.evs.set(r.ev, (o.evs.get(r.ev) || 0) + 1);
      });
      const dom = m => { let b = null, bn = -1; m.forEach((v, k) => { if (v > bn) { bn = v; b = k; } }); return b; };
      info.forEach(o => { o.p = dom(o.par); o.ev = dom(o.evs); });
      const score = new Map(), rootSeen = new Set();
      const bump = (k, u) => { let m = score.get(k); if (!m) score.set(k, m = new Map()); m.set(u, (m.get(u) || 0) + 1); };
      M.rows.forEach((r, n) => {
        const u = U.unitOf[n]; bump(r.k, u);
        const key = r.i + '|' + U.rootOfRow[n]; if (!rootSeen.has(key)) { rootSeen.add(key); bump(U.rootOfRow[n], u); }
      });
      const chainOf = new Map();
      score.forEach((m, k) => { let b = null, bn = -1; m.forEach((v, u) => { if (v > bn || (v === bn && u.rank < b.rank)) { bn = v; b = u; } }); chainOf.set(k, b); });
      const chains = new Map();
      chainOf.forEach((u, k) => { if (!chains.has(u)) chains.set(u, { u, members: [], rows: 0 }); chains.get(u).members.push(k); });
      M.rows.forEach(r => { chains.get(chainOf.get(r.k)).rows++; });
      const chainList = [...chains.values()].filter(c => c.rows > 0).sort((a, b) => b.rows - a.rows || a.u.rank - b.u.rank);

      // ---- union forest of one chain: DFS on the dominant parent, every walk cycle-guarded ----
      const byFirst = (a, b) => info.get(a).f - info.get(b).f || M.sessions.get(a).sid - M.sessions.get(b).sid;
      // ≥3 pure waiters with the same module/action + event → one ×N node. Under a handoff hub every member
      // groups (they all hold the resource at some point — that is what the hub already shows).
      function leafItems(ks, depth, parent, any) {
        const out = [], byG = new Map(), pure = k => any || !M.sessions.get(k).blocks;
        ks.filter(pure).forEach(k => { const g = M.sessions.get(k).ma + '|' + info.get(k).ev; if (!byG.has(g)) byG.set(g, []); byG.get(g).push(k); });
        [...byG.values()].sort((a, b) => b.length - a.length).forEach(ks2 => {
          if (ks2.length >= 3) out.push({ kind: 'group', members: ks2, ma: M.sessions.get(ks2[0]).ma, depth, parent, kids: [] });
          else ks2.forEach(k => out.push({ kind: 'waiter', key: k, members: [k], depth, parent, kids: [] }));
        });
        ks.filter(k => !pure(k)).forEach(k => out.push({ kind: 'both', key: k, members: [k], depth, parent, kids: [] }));
        const dupMa = new Set(); out.forEach((a, n) => { if (a.kind === 'group' && out.some((b, m) => m !== n && b.kind === 'group' && b.ma === a.ma)) dupMa.add(a.ma); });
        out.forEach(a => { if (a.kind === 'group' && dupMa.has(a.ma)) a.tag = M.shortEv(info.get(a.members[0]).ev).replace(/^library cache /, 'lib '); });
        return out;
      }
      function chainTree(c) {
        const u = c.u;
        if (u.handoff) {
          const hub = { kind: 'hub', u, members: [], depth: 0, kids: [], hubSet: new Set(u.roots) };
          hub.kids = leafItems(c.members.filter(k => info.has(k)).sort(byFirst), 1, hub, true);
          return hub;
        }
        const rk = u.roots[0], mem = new Set(c.members), kids = new Map();
        c.members.forEach(k => {
          if (k === rk || !info.has(k)) return;
          let p = info.get(k).p; if (!mem.has(p) && p !== rk) p = rk;
          if (!kids.has(p)) kids.set(p, []); kids.get(p).push(k);
        });
        const seen = new Set();
        function build(nd) {
          const k = nd.key; seen.add(k);
          const cs = (kids.get(k) || []).filter(x => !seen.has(x)).sort(byFirst); cs.forEach(x => seen.add(x));
          if (nd.depth >= DMAX && cs.length) {         // depth cap: the rest of the chain is one "+n deeper" tail
            const q = cs.slice(); nd.deeper = [];
            while (q.length) { const x = q.shift(); nd.deeper.push(x); (kids.get(x) || []).forEach(y => { if (!seen.has(y)) { seen.add(y); q.push(y); } }); }
            return nd;
          }
          const inner = cs.filter(x => kids.has(x)), leafs = cs.filter(x => !kids.has(x));
          nd.kids = leafItems(leafs, nd.depth + 1, nd);
          inner.forEach(x => nd.kids.push(build({ kind: 'both', key: x, members: [x], depth: nd.depth + 1, parent: nd, kids: [] })));
          return nd;
        }
        const root = build({ kind: 'root', key: rk, members: [rk], depth: 0, kids: [], u });
        const orphans = c.members.filter(x => !seen.has(x) && info.has(x)).sort(byFirst);   // cycles / parent in another chain
        if (orphans.length) root.kids.push(...leafItems(orphans, 1, root));
        return root;
      }
      const walk = (nd, fn) => { fn(nd); nd.kids.forEach(c => walk(c, fn)); };   // trees are acyclic by construction

      // ---- controls ----
      const ctl = document.createElement('div'); ctl.className = 'mctl';
      ctl.innerHTML = `<button type="button">▶ play</button><input type="range" min="0" max="${N - 1}" step="1" value="${M.peakI}">` +
        `<span class="ro" style="min-width:250px;font-variant-numeric:tabular-nums"></span>` +
        `<label>Rows <select>${[15, 30, 60].map(v => `<option${v === 30 ? ' selected' : ''}>${v}</option>`).join('')}</select></label><span class="ro2"></span>`;
      host.appendChild(ctl);
      const btn = ctl.querySelector('button'), rng = ctl.querySelector('input'), ro = ctl.querySelector('.ro'), sel = ctl.querySelector('select'), ro2 = ctl.querySelector('.ro2');
      const headBox = document.createElement('div'); host.appendChild(headBox);
      const bodyBox = document.createElement('div'); bodyBox.style.cssText = 'max-height:860px;overflow-y:auto;overscroll-behavior:contain'; host.appendChild(bodyBox);
      let state = null;

      function draw(cap) {
        headBox.textContent = ''; bodyBox.textContent = '';
        // whole chains, busiest first, until the row cap (the first chain always fits)
        const vis = [], hidden = []; let nr = 0;
        chainList.forEach(c => {
          const t = chainTree(c); let rows = 0; walk(t, nd => { if (nd.depth) rows++; });
          rows = Math.max(1, rows);
          if (vis.length && nr + rows > cap) { hidden.push(c); return; }
          c.tree = t; c.nrows = rows; vis.push(c); nr += rows;
        });
        const D = Math.max(1, Math.min(DMAX, Math.max(...vis.map(c => { let d = 0; walk(c.tree, nd => { d = Math.max(d, nd.depth); }); return d; }))));
        // columns: depth ≤ 2 keeps the original geometry; depth 3 narrows the barcodes
        const COLS = D <= 2 ? [null, { bx: 206, bw: 210 }, { bx: 450, bw: 150 }] : [null, { bx: 206, bw: 150 }, { bx: 390, bw: 110 }, { bx: 534, bw: 90 }];
        COLS.forEach(c => { if (c) { c.nx = c.bx + c.bw + 12; c.xs = M.timeScale(c.bx, c.bx + c.bw); c.bin = Math.max(1, Math.ceil(2 / (c.bw / N))); } });
        const nodeX = nd => nd.depth === 0 ? RX : COLS[nd.depth].nx;

        // rows: every non-root node owns a row (leaf, ×N, or blocks & waits); a root/hub sits mid-way
        let y = 14; const nodes = [];
        vis.forEach(c => {
          const rowsY = [];
          (function lay(nd) { nodes.push(nd); if (nd.depth) { nd.y = y + rowsY.length * ROW; rowsY.push(nd.y); } nd.kids.forEach(lay); })(c.tree);
          if (!rowsY.length) rowsY.push(y);
          c.tree.y = (rowsY[0] + rowsY[rowsY.length - 1]) / 2;
          y += rowsY.length * ROW + CG;
        });
        const hidRows = M.T.map(() => 0); let hidTotal = 0;
        if (hidden.length) { const hs = new Set(hidden); M.rows.forEach(r => { if (hs.has(chains.get(chainOf.get(r.k)))) { hidRows[r.i]++; hidTotal++; } }); }
        const remY = hidden.length ? y + 4 : null;
        const H = (hidden.length ? remY + ROW : y) + 4;

        // per node: live[i] = members waiting on this node's parent at i; other[i] = waiting on someone else
        nodes.forEach(nd => {
          nd.samples = nd.depth === 0 ? (chains.get(nd.u || nd.parent) || {}).rows : nd.members.reduce((a, k) => a + info.get(k).n, 0);
          if (!nd.depth) return;
          const p = nd.parent, hub = p.kind === 'hub';
          nd.live = new Array(N).fill(0); nd.other = new Array(N).fill(0); nd.evAt = new Array(N).fill(null);
          for (let i = 0; i < N; i++) nd.members.forEach(k => {
            const r = M.at[i].get(k); if (!r) return;
            if (hub ? p.hubSet.has(r.bk) : r.bk === p.key) { nd.live[i]++; nd.evAt[i] = nd.evAt[i] || r.ev; } else nd.other[i]++;
          });
        });
        vis.forEach(c => { c.tree.samples = c.rows; });
        const maxS = Math.max(1, ...nodes.map(nd => nd.samples || 0));
        const rad = nd => nd.depth === 0 ? 5 + 13 * Math.sqrt(nd.samples / maxS) : 3.5 + 8 * Math.sqrt(nd.samples / maxS);

        // ---- header (stays visible while the body scrolls) ----
        const hs = M.svg(headBox, W, 34);
        for (let d = 1; d <= D; d++) {
          const c = COLS[d];
          M.el('text', { x: c.bx, y: 12, class: 'small muted', text: d === 1 ? `edge timelines (${c.bin > 1 ? 'one cell = ' + c.bin + ' samples' : 'one cell per ASH sample'})` : `depth-${d} edges` }, hs);
          M.el('line', { x1: c.bx, x2: c.bx + c.bw, y1: 30, y2: 30, class: 'axis' }, hs);
          const t0 = M.T[0] - M.STEP / 2, t1 = M.T[N - 1] + M.STEP / 2, every = Math.max(1, Math.ceil(26 / (c.xs.t(t0 + 60000) - c.xs.t(t0))));
          for (let t = Math.ceil(t0 / 60000) * 60000; t <= t1; t += 60000) if (((t / 60000) % every) === 0) M.el('text', { x: c.xs.t(t), y: 26, 'text-anchor': 'middle', class: 'tick', text: M.fmtHM(t) }, hs);
        }
        M.el('text', { x: RX, y: 12, 'text-anchor': 'end', class: 'small muted', text: 'root blockers' }, hs);

        const s = M.svg(bodyBox, W, H);
        const sAt = (e, xs) => { const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return xs.invert(pt.matrixTransform(s.getScreenCTM().inverse()).x); };
        const fitEl = (el, px) => {
          const full = el.textContent; let w = el.getComputedTextLength ? el.getComputedTextLength() : 0;
          if (!w) { const n = Math.floor(px / 5.4); if (full.length > n) el.textContent = full.slice(0, Math.max(1, n - 1)) + '…'; return el.textContent !== full; }
          if (w <= px) return false;
          let n = Math.floor(full.length * px / w);
          do { el.textContent = full.slice(0, Math.max(1, n - 1)) + '…'; n--; } while (n > 2 && el.getComputedTextLength() > px);
          return true;
        };
        const gAxis = M.el('g', {}, s);
        for (let d = 1; d <= D; d++) {
          const c = COLS[d], t0 = M.T[0] - M.STEP / 2, t1 = M.T[N - 1] + M.STEP / 2;
          for (let t = Math.ceil(t0 / 60000) * 60000; t <= t1; t += 60000) M.el('line', { x1: c.xs.t(t), x2: c.xs.t(t), y1: 0, y2: H - 2, class: 'grid', opacity: .6 }, gAxis);
        }
        const cursor = M.el('g', {}, s);
        const curs = []; for (let d = 1; d <= D; d++) curs.push(M.el('rect', { y: 0, height: H - 2, width: Math.max(1.5, COLS[d].xs.step), fill: '#2980b9', opacity: .16 }, cursor));
        const gE = M.el('g', {}, s), gN = M.el('g', {}, s);

        // barcode: bins of ≥ 2px, coalesced into runs of equal (opacity level, colour); hollow = waiting elsewhere
        function barcode(g, c, nd, color) {
          const nb = Math.ceil(N / c.bin), cells = [];
          for (let b = 0; b < nb; b++) {
            let fr = 0, oth = 0; const evs = new Map();
            for (let i = b * c.bin; i < Math.min(N, (b + 1) * c.bin); i++) {
              fr = Math.max(fr, nd.live[i] / nd.members.length); oth = Math.max(oth, nd.other[i]);
              if (nd.evAt[i]) evs.set(nd.evAt[i], (evs.get(nd.evAt[i]) || 0) + 1);
            }
            const q = fr ? (nd.members.length > 1 ? Math.ceil(4 * fr) : 4) : 0;
            cells.push(q ? { key: q + '|' + dom(evs), q, ev: dom(evs) } : (oth ? { key: 'o', o: 1 } : null));
          }
          let cur = null; const runs = [];
          cells.forEach((v, b) => { if (v && cur && cur.key === v.key && cur.l === b - 1) cur.l = b; else { if (cur) runs.push(cur); cur = v ? Object.assign({ f: b, l: b }, v) : null; } });
          if (cur) runs.push(cur);
          runs.forEach(rn => {
            const x0 = c.xs.left(rn.f * c.bin), x1 = c.xs.right(Math.min(N - 1, (rn.l + 1) * c.bin - 1));
            if (rn.o) M.el('rect', { x: x0 + .5, y: nd.y - 3.5, width: Math.max(1, x1 - x0 - 1), height: 7, fill: 'none', stroke: color || '#888', 'stroke-width': .9, opacity: .8 }, g);
            else M.el('rect', { x: x0 + .35, y: nd.y - 4.5, width: Math.max(1, x1 - x0 - .7), height: 9, fill: color || M.evColor(rn.ev), opacity: .3 + .7 * rn.q / 4 }, g);
          });
        }

        const els = [];
        nodes.forEach(nd => {
          const chain = vis.find(c => c.tree === nd || false);
          const nx = nodeX(nd), r = rad(nd), ng = M.el('g', {}, gN);
          const root = (function up(n) { let g = 0; while (n.parent && g++ < 50) n = n.parent; return n; })(nd);
          const col = root.kind === 'hub' ? root.u.color : root.u.color;
          let eg = null;
          if (nd.depth) {
            const p = nd.parent, c = COLS[nd.depth], px = nodeX(p) + rad(p) - 1;
            eg = M.el('g', {}, gE);
            const tot = nd.live.reduce((a, b) => a + b, 0);
            M.el('path', { d: `M${px},${p.y} C${px + 18},${p.y} ${c.bx - 18},${nd.y} ${c.bx},${nd.y}`, fill: 'none', stroke: col, 'stroke-width': 1 + 3 * Math.sqrt(tot / maxS), opacity: .55 }, eg);
            M.el('line', { x1: c.bx, x2: c.bx + c.bw, y1: nd.y, y2: nd.y, class: 'grid' }, eg);
            barcode(eg, c, nd);
            M.el('line', { x1: c.bx + c.bw, x2: nx - r, y1: nd.y, y2: nd.y, stroke: col, 'stroke-width': 1, opacity: .55 }, eg);
            const hit = M.el('rect', { x: c.bx, y: nd.y - 7, width: c.bw, height: 14, fill: 'transparent' }, eg);
            const f = nd.live.findIndex(v => v), l = N - 1 - nd.live.slice().reverse().findIndex(v => v), seen = nd.live.filter(Boolean).length;
            const who = p.kind === 'hub' ? `the ${M.esc(p.u.obj)} holders (handoff)` : sidTxt(p.key);
            M.tip(hit, e => {
              const i = sAt(e, c.xs);
              return `<b>${M.esc(nd.members.length > 1 ? '×' + nd.members.length + ' ' + nd.ma : M.sessions.get(nd.members[0]).label)}</b> waits on <b>${who}</b><br>` +
                (f >= 0 ? `${M.esc(nd.evAt[f])}<br>seen ${M.fmt(M.T[f])} – ${M.fmt(M.T[l])} (${seen} samples)` : 'never on this blocker') +
                `<br>at ${M.fmt(M.T[i])}: ${nd.live[i] ? nd.live[i] + (nd.members.length > 1 ? ' of ' + nd.members.length : '') + ' waiting' : 'not observed on this edge'}` +
                (nd.other[i] ? `<br>${nd.other[i]} waiting on another blocker` : '');
            });
          }
          // node glyph + label
          if (nd.kind === 'root' || nd.kind === 'hub') {
            const u = nd.u;
            if (nd.kind === 'hub') M.el('rect', { x: nx - r, y: nd.y - r, width: 2 * r, height: 2 * r, rx: 3, fill: u.color, style: 'stroke:var(--m-card)', 'stroke-width': 1.5 }, ng);
            else M.el('circle', { cx: nx, cy: nd.y, r, fill: u.color, style: 'stroke:var(--m-card)', 'stroke-width': 1.5 }, ng);
            if (nd.kind === 'hub') M.el('text', { x: nx, y: nd.y + 3.5, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: '⇄' }, ng);
            const c = chains.get(u), l1 = nd.kind === 'hub' ? `⇄ ${u.obj} handoff` : `◆ ${sidTxt(nd.key)} ${u.ma}`;
            const l2 = nd.kind === 'hub' ? `${u.roots.length} holders · ${u.handoffs} changes` : `≈${M.dur(c.rows * M.STEP)} held · ${M.shortEv(u.ev)}`;
            fitEl(M.el('text', { x: nx - r - 5, y: nd.y - 1, 'text-anchor': 'end', class: 'small b', text: l1 }, ng), nx - r - 8);
            fitEl(M.el('text', { x: nx - r - 5, y: nd.y + 10, 'text-anchor': 'end', class: 'small muted', text: l2 }, ng), nx - r - 8);
          } else {
            const both = nd.kind === 'both';
            if (nd.members.length > 1) M.el('circle', { cx: nx + 3, cy: nd.y - 3, r, class: 'card', style: `stroke:${col}`, 'stroke-width': 1.3 }, ng);
            M.el('circle', { cx: nx, cy: nd.y, r, fill: both ? '#e67e22' : 'var(--m-card)', style: both ? '' : `fill:var(--m-card);stroke:${col}`, stroke: both ? 'none' : col, 'stroke-width': 2 }, ng);
            const sObj = M.sessions.get(nd.members[0]);
            let lab = nd.members.length > 1 ? `×${nd.members.length} ${nd.ma}${nd.tag ? ' · ' + nd.tag : ''}` : `${sidTxt(nd.members[0])} ${sObj.ma}`;
            if (both && nd.kids.length) lab += '  (blocks & waits)';
            if (nd.deeper) lab = `${sidTxt(nd.members[0])} · ⋯ +${nd.deeper.length} deeper`;
            const t = M.el('text', { x: nx + r + 5, y: nd.y + 3.4, class: nd.members.length > 1 || both ? 'small b' : 'small', text: lab }, ng);
            fitEl(t, W - (nx + r + 5) - 2);
          }
          M.tip(ng, () => {
            if (nd.kind === 'hub') return `<b>Handoff chain on ${M.esc(nd.u.obj)}</b><br>${nd.u.roots.length} holders took turns (${nd.u.handoffs} holder changes); every waiter re-parented at each handoff — drawn as one hub<br>≈${M.dur(nd.samples * M.STEP)} blocked session-time`;
            const tot = nd.depth === 0 ? `caused ≈${M.dur(nd.samples * M.STEP)} blocked session-time` : `suffered ≈${M.dur(nd.samples * M.STEP)} blocked session-time`;
            return `<b>${M.esc(nd.depth === 0 ? nd.u.label : (nd.members.length > 1 ? '×' + nd.members.length + ' ' + nd.ma : M.sessions.get(nd.members[0]).label))}</b><br>${tot}` +
              (nd.members.length > 1 ? `<br>SIDs ${nd.members.slice(0, 10).map(sidTxt).join(', ')}${nd.members.length > 10 ? '…' : ''}` : '') +
              (nd.deeper ? `<br>deeper in the chain: ${nd.deeper.slice(0, 8).map(sidTxt).join(' → ')}${nd.deeper.length > 8 ? '…' : ''}` : '');
          });
          els.push({ nd, eg, ng });
        });

        // secondary links: a session also seen waiting on another drawn blocker (re-parenting, cycle back-edge) — dashed, max 20
        const nodeOfKey = new Map(); nodes.forEach(nd => { if (nd.key) nodeOfKey.set(nd.key, nd); });
        let sec = 0;
        nodes.forEach(nd => {
          if (sec >= 20 || nd.members.length !== 1 || nd.kind === 'hub') return;
          const k = nd.members[0], o = info.get(k); if (!o) return;
          o.par.forEach((cnt, b) => {
            const bn = nodeOfKey.get(b); if (sec >= 20 || !bn || bn === nd.parent || bn === nd) return;
            sec++;
            const x0 = nodeX(bn), x1 = nodeX(nd), bend = Math.max(24, Math.abs(nd.y - bn.y) / 2);
            const pth = M.el('path', { d: `M${x0},${bn.y} C${x0 + bend},${bn.y} ${x1 + bend},${nd.y} ${x1 + rad(nd)},${nd.y}`, fill: 'none', stroke: '#b9770e', 'stroke-width': 1.2, 'stroke-dasharray': '3 2.5', opacity: .8 }, gE);
            M.tip(pth, `${sidTxt(k)} also waited on ${sidTxt(b)} in ${cnt} sample(s) (via ${sidTxt(b)})`);
          });
        });

        // remainder: every hidden chain as one row with its own barcode
        if (hidden.length) {
          const c = COLS[1], ng = M.el('g', {}, gN), eg = M.el('g', {}, gE), mx = Math.max(1, ...hidRows);
          const rem = { y: remY, live: hidRows.map(v => v), other: hidRows.map(() => 0), evAt: hidRows.map(() => null), members: { length: mx } };
          M.el('line', { x1: c.bx, x2: c.bx + c.bw, y1: remY, y2: remY, class: 'grid' }, eg);
          barcode(eg, c, rem, M.MINOR_GREY);
          M.el('circle', { cx: RX, cy: remY, r: 6, fill: M.MINOR_GREY }, ng);
          M.el('path', { d: `M${RX + 6},${remY} L${c.bx},${remY}`, stroke: M.MINOR_GREY, 'stroke-width': 1, opacity: .55 }, eg);
          fitEl(M.el('text', { x: RX - 11, y: remY - 1, 'text-anchor': 'end', class: 'small b', style: `fill:${M.MINOR_GREY}`, text: `+${hidden.length} more chain${hidden.length > 1 ? 's' : ''}` }, ng), RX - 14);
          fitEl(M.el('text', { x: RX - 11, y: remY + 10, 'text-anchor': 'end', class: 'small muted', text: `≈${M.dur(hidTotal * M.STEP)} · raise Rows` }, ng), RX - 14);
          const hit = M.el('rect', { x: 0, y: remY - 8, width: c.bx + c.bw, height: 16, fill: 'transparent' }, eg);
          M.tip(hit, e => { const i = sAt(e, c.xs); return `<b>${hidden.length} chain(s) not drawn</b> · ≈${M.dur(hidTotal * M.STEP)}<br>` +
            hidden.slice(0, 6).map(h => `${M.esc(h.u.label)} · ≈${M.dur(h.rows * M.STEP)}`).join('<br>') + (hidden.length > 6 ? '<br>…' : '') +
            (i >= 0 ? `<br>at ${M.fmt(M.T[i])}: ${hidRows[i]} waiting in them` : ''); });
          els.push({ rem: true, eg, ng });
        }
        state = { els, curs, COLS, D, hidRows, vis };
        ro2.textContent = `${vis.length} of ${chainList.length} chains · ${nodes.length - vis.length} edges drawn` + (hidden.length ? ` · +${hidden.length} in the remainder row` : '');
        setT(+rng.value);
      }

      // ---- time scrub ----
      function setT(i) {
        if (!state) return;
        state.curs.forEach((cr, d) => cr.setAttribute('x', state.COLS[d + 1].xs.left(i)));
        const on = new Set();
        state.els.forEach(o => { if (o.nd && o.nd.depth && o.nd.live[i] > 0) { let p = o.nd, g = 0; while (p && g++ < 50) { on.add(p); p = p.parent; } } });
        let live = 0;
        state.els.forEach(o => {
          if (o.rem) { const v = state.hidRows[i] > 0; o.eg.setAttribute('opacity', v ? 1 : .16); o.ng.setAttribute('opacity', v ? 1 : .22); return; }
          const nd = o.nd;
          if (o.eg) o.eg.setAttribute('opacity', nd.live[i] > 0 ? 1 : .16);
          o.ng.setAttribute('opacity', on.has(nd) ? 1 : .22);
          if (!nd.depth && on.has(nd)) live++;
        });
        ro.textContent = `${M.fmt(M.T[i])} · ${M.perSampleWaiters[i]} waiting · ${live} chain(s) live` + (state.hidRows[i] ? ` (+${state.hidRows[i]} waiting in hidden chains)` : '');
      }
      rng.addEventListener('input', () => setT(+rng.value));
      let timer = null;
      const stop = () => { if (timer) { clearInterval(timer); timer = null; btn.textContent = '▶ play'; } };
      btn.addEventListener('click', () => {
        if (timer) { stop(); return; }
        if (+rng.value >= N - 1) rng.value = 0;
        btn.textContent = '❚❚ pause';
        timer = setInterval(() => {
          const v = +rng.value + 1;
          if (v > N - 1) { stop(); return; }
          rng.value = v; setT(v);
        }, 320);
      });
      if (typeof IntersectionObserver === 'function') new IntersectionObserver(es => { if (!es[0].isIntersecting) stop(); }).observe(host);
      sel.addEventListener('change', () => draw(+sel.value));
      draw(+sel.value);
    }
  });
})();
