MOCK.add({
  id: 'm02',
  title: 'Blocking flame chart — every instant’s blocking forest, stacked into strata',
  question: 'How big did each chain get, how deep did it cascade, and when did the shape change — in one picture instead of one lane per session?',
  scores: { value: 2, effort: 3, wild: 2 },
  read: [
    'Each sample column is the whole blocking forest at that instant, height = sessions involved.',
    'Per chain: the dark bottom cell is the <b>root blocker</b>, the stratum above it its direct waiters, lighter strata above that are deeper levels. Total height of a block = holders + sessions downstream.',
    'When sessions are tall enough (≥ 3 px), each one keeps its slot while it waits, so a stable wait draws a horizontal band and joiners stack on top. A dark top edge or dark slice marks a waiter that is itself blocking someone (cascade).',
    'Hover for the path root → … → session (or the ×N slice: module/action and event). Click a block to focus that chain; click again for all.'
  ],
  better: [
    'Fan-in (wide stratum), depth (number of strata) and duration (band length) in a single glance — today you need the lanes <i>and</i> stepping through the tree.',
    'A cascade becoming deeper shows up as new pale strata growing on top; a mass release shows as a cliff.',
    'Scales with sessions, not lanes: a 150-waiter fan-in is one tall block, not 150 rows.'
  ],
  cost: [
    'Medium-high: per-sample DFS (already done for the tree), a resource-keyed root grouping, and two render modes (per-session runs, ×N slice areas) in one ECharts custom series.',
    'Stacking order between chains shifts blocks up/down when a big chain appears; the ridges view (01) avoids that, this one wins on depth.',
    'Observed only at 10s samples: a band is “seen waiting at every sample”, not proof of one continuous wait.',
    '<b>At ~200 concurrent:</b> roots contending for the same row/lock (a convoy) are one block with handoff ticks; top 10 blocks by session-time, the other roots one grey band on top; below 3 px per session the cells become ×N slices (same blocker, module/action, event), so the SVG stays a few hundred elements.'
  ],
  render(host, M) {
    const W = 760, L = 44, R = 748, GAP = 2, CELL_MIN = 3, MAX_RUNS = 1500;
    const NS = M.el;
    // ---- colour helpers (local) ----
    const hex2rgb = h => [1, 3, 5].map(o => parseInt(h.slice(o, o + 2), 16));
    const rgb2hex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
    const mix = (h, to, t) => { const a = hex2rgb(h), b = hex2rgb(to); return rgb2hex(a.map((v, j) => v + (b[j] - v) * t)); };
    const shade = (h, depth) => depth === 0 ? mix(h, '#000000', .35) : mix(h, '#ffffff', Math.min(.62, (depth - 1) * .3));

    // ---- root groups (local copy; same code in m02/m03/m09) ----
    // Per-sample roots folded by the resource their direct waiters contend for, so a convoy /
    // handoff (holders rotating on one row, block or lock id) is ONE group, not 40 roots.
    function rootGroups(M, topN) {
      const resKey = r => {
        const ev = r.ev || '';
        if (/^enq: TX - row lock/.test(ev)) return 'TX|' + r.obj + (r.curFile != null ? '|' + r.curFile + '/' + r.curBlock + '/' + r.curRow : '');
        if (/^enq: TX/.test(ev)) return 'TX|' + r.obj + (r.curFile != null ? '|' + r.curFile + '/' + r.curBlock : '');
        if (/^enq: TM/.test(ev)) return 'TM|' + (r.obj || r.p2);
        if (/^enq: UL/.test(ev)) return 'UL|' + r.p2;
        if (/^enq: /.test(ev)) return ev + '|' + r.p2 + '|' + r.p3;
        if (/buffer busy|read by other|^gc /.test(ev)) return 'BLK|' + r.obj;   // hot blocks migrate: key by object
        if (/^library cache|^cursor: /.test(ev)) return 'LC|' + (r.bObj || r.obj);
        return ev + '|' + r.obj;
      };
      // RAC: SIDs on the window's first instance print bare, others as inst:sid.
      const inst0 = Math.min(...M.rows.map(r => r.inst));
      const sidOf = k => +k.split(':')[0] === inst0 ? k.split(':')[1] : k;
      const dres = new Map();                        // root -> Map(resource -> direct-waiter rows)
      M.rows.forEach(r => {
        const rk = M.rootAt(r.i, r.k); if (r.bk !== rk) return;
        if (!dres.has(rk)) dres.set(rk, new Map());
        const m = dres.get(rk), rs = resKey(r); m.set(rs, (m.get(rs) || 0) + 1);
      });
      const top1 = m => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const byRes = new Map();
      M.roots.forEach(R => { R._res = dres.has(R.k) ? top1(dres.get(R.k)) : 'ROOT|' + R.k; if (!byRes.has(R._res)) byRes.set(R._res, []); byRes.get(R._res).push(R); });
      const groups = [], groupOf = new Map();
      byRes.forEach((rs, res) => {
        // ≥ 3 roots on one resource = one group (a convoy/handoff or a storm); 1–2 stay named culprits.
        (rs.length >= 3 ? [rs] : rs.map(R => [R])).forEach(list => {
          const per = M.T.map(() => 0), hold = M.T.map(() => 0), evs = new Map(), objs = new Map();
          let samples = 0;
          list.forEach(R => {
            R.per.forEach((v, i) => { per[i] += v; if (v) hold[i]++; });
            samples += R.samples;
            R.evs.forEach((v, e) => evs.set(e, (evs.get(e) || 0) + v));
            R.objs.forEach((v, o) => objs.set(o, (objs.get(o) || 0) + v));
          });
          const nz = per.map((v, i) => v ? i : -1).filter(i => i >= 0);
          const G = { key: list.length > 1 ? 'res:' + res : list[0].k, res, roots: list, per, hold, samples, sessionMs: samples * M.STEP,
            first: nz[0], last: nz[nz.length - 1], peak: Math.max(...per), maxHold: Math.max(...hold), ev: top1(evs), obj: top1(objs),
            rank0: Math.min(...list.map(R => R.rank)) };
          const R0 = list[0], n = list.length;
          G.kind = n === 1 ? 'single' : (G.maxHold <= 2 ? 'convoy' : 'multi');
          if (G.kind === 'single') {
            G.label = `◆${sidOf(R0.k)} ${R0.ma}`;
            G.short = `◆${sidOf(R0.k)} ${R0.anon ? R0.ma : (M.sessions.get(R0.k).module || R0.ma)}`;
          } else if (G.kind === 'convoy') {
            G.label = `⇄ convoy on ${G.obj} · ${n} holders`; G.short = `⇄ convoy ${G.obj} (${n})`;
          } else {
            G.label = `${n} holders · ${M.shortEv(G.ev)} on ${G.obj}`; G.short = `${n} holders ${G.obj}`;
          }
          G.tag = G.kind === 'single' ? '◆' + sidOf(R0.k) : G.kind === 'convoy' ? '⇄ convoy' : n + ' holders';
          groups.push(G); list.forEach(R => groupOf.set(R.k, G));
        });
      });
      groups.sort((a, b) => b.samples - a.samples || a.rank0 - b.rank0);
      const N = Math.min(topN, groups.length);
      groups.forEach((G, n) => { G.rank = n; G.minor = n >= N; G.color = n < Math.min(N, M.ROOT_PALETTE.length) ? M.ROOT_PALETTE[n] : M.MINOR_GREY; });
      const rest = groups.slice(N);
      return { groups, shown: groups.slice(0, N), rest, groupOf, sidOf, resKey,
        restRoots: rest.reduce((s, G) => s + G.roots.length, 0), restMs: rest.reduce((s, G) => s + G.sessionMs, 0),
        groupAt: (i, k) => groupOf.get(M.rootAt(i, k)) };
    }

    // ---- per-sample entries (independent of the view settings) ----
    const firstSeen = new Map();
    M.rows.forEach(r => { if (!firstSeen.has(r.k) || firstSeen.get(r.k) > r.i) firstSeen.set(r.k, r.i); });
    const depthTo = (i, k) => {                      // hops to the per-sample root, cycle-guarded
      let d = 0, s = k; const seen = new Set([k]);
      while (M.at[i].has(s) && d < 60) { const p = M.at[i].get(s).bk; if (seen.has(p)) break; seen.add(p); s = p; d++; }
      return d;
    };
    const maOf = r => r.module ? r.module + (r.action ? '/' + r.action : '') : '(no module)';
    const ent = M.T.map((_, i) => {
      const out = [], roots = new Set();
      M.at[i].forEach(r => {
        const rk = M.rootAt(i, r.k), d = depthTo(i, r.k), blk = M.childrenAt(i, r.k).length > 0;
        roots.add(rk);
        // ×N slice key: a waiter that also blocks gets its own slice; pure waiters share
        // (blocker — "the holder" at depth 1, so convoy waiters stay together — , module/action, event)
        out.push({ k: r.k, rk, d, blk, row: r, sub: blk ? '⊕blk' : (d === 1 ? 'HOLDER' : r.bk) + '|' + maOf(r) + '|' + r.ev });
      });
      roots.forEach(rk => out.push({ k: rk, rk, d: 0, blk: true, root: true, cyc: M.at[i].has(rk) }));
      return out;
    });
    const gapBefore = i => i > 0 && M.T[i] - M.T[i - 1] > 1.5 * M.STEP;

    // ---- controls ----
    const ctl = document.createElement('div'); ctl.className = 'mctl';
    ctl.innerHTML = '<label for="m02top">chains</label><select id="m02top"><option value="6">top 6</option><option value="10" selected>top 10</option><option value="15">top 15</option></select>' +
      '<label for="m02focus">show</label><select id="m02focus"></select><span class="m02note"></span>';
    host.appendChild(ctl);
    const selTop = ctl.querySelector('#m02top'), selFocus = ctl.querySelector('#m02focus'), note = ctl.querySelector('.m02note');
    const box = document.createElement('div'); host.appendChild(box);
    let RG = null, focus = '';
    function fillFocus() {
      selFocus.innerHTML = '<option value="">all (top N + rest)</option>' +
        RG.shown.map(G => `<option value="${M.esc(G.key)}">${M.esc(G.label.length > 44 ? G.label.slice(0, 43) + '…' : G.label)}</option>`).join('');
      selFocus.value = RG.shown.some(G => G.key === focus) ? focus : '';
      focus = selFocus.value;
    }
    selTop.onchange = () => { RG = rootGroups(M, +selTop.value); fillFocus(); draw(); };
    selFocus.onchange = () => { focus = selFocus.value; draw(); };
    const toggleFocus = G => { focus = focus === G.key ? '' : G.key; selFocus.value = focus; draw(); };
    RG = rootGroups(M, 10); fillFocus(); draw();

    function draw() {
      box.innerHTML = '';
      const groupOf = rk => RG.groupOf.get(rk);
      const visible = focus ? RG.shown.filter(G => G.key === focus) : RG.shown;
      const visKeys = new Set(visible.map(G => G.key));
      const order = visible.slice().sort((a, b) => a.first - b.first || b.samples - a.samples);
      const showRest = !focus && RG.rest.length > 0;

      // ---- column model: per sample, per visible group, entries; plus remainder count ----
      const cols = M.T.map((_, i) => {
        const byG = new Map(); let rest = 0;
        ent[i].forEach(e => {
          const G = groupOf(e.rk);
          if (!G || !visKeys.has(G.key)) { if (showRest) rest++; return; }
          if (!byG.has(G.key)) byG.set(G.key, []);
          byG.get(G.key).push(e);
        });
        return { byG, rest };
      });
      let maxUnits = 0, maxPresent = 0;
      cols.forEach(c => { let n = c.rest; c.byG.forEach(es => { n += es.length; }); maxUnits = Math.max(maxUnits, n); maxPresent = Math.max(maxPresent, c.byG.size + (c.rest ? 1 : 0)); });
      const PH = Math.max(360, Math.min(520, maxUnits * 2));
      let u = Infinity;
      cols.forEach(c => { let n = c.rest; c.byG.forEach(es => { n += es.length; }); const pres = c.byG.size + (c.rest ? 1 : 0); if (n) u = Math.min(u, (PH - GAP * pres) / n); });
      if (!isFinite(u)) u = PH;

      // ---- legend (measured; decides where the plot starts) ----
      const s = M.svg(box, W, 600);
      let lx = L, ly = 12;
      const legendItem = (fill, label, opts) => {
        const sw = NS('rect', { x: lx, y: ly - 8, width: 10, height: 10, rx: 2, fill, opacity: opts && opts.op }, s);
        const tx = NS('text', { x: lx + 14, y: ly + 1, class: 'lg', text: label }, s);
        const w = 14 + tx.getComputedTextLength() + 14;
        if (lx + w > R && lx > L) { lx = L; ly += 15; sw.setAttribute('x', lx); sw.setAttribute('y', ly - 8); tx.setAttribute('x', lx + 14); tx.setAttribute('y', ly + 1); }
        lx += w; return [sw, tx];
      };
      order.forEach(G => {
        const lab = G.label.length > 40 ? G.label.slice(0, 39) + '…' : G.label;
        const it = legendItem(G.color, lab);
        it.forEach(n => { n.style.cursor = 'pointer'; n.addEventListener('click', () => toggleFocus(G)); });
        M.tip(it[1], `<b>${M.esc(G.label)}</b><br>≈ ${M.dur(G.sessionMs)} blocked session-time · peak ${G.peak} waiting<br>${M.fmt(M.T[G.first])}–${M.fmt(M.T[G.last])}` +
          (G.kind !== 'single' ? `<br>${G.roots.length} holders on one resource (${M.esc(G.res)}), max ${G.maxHold} at once` : '') + '<br><i>click to ' + (focus ? 'show all' : 'focus') + '</i>');
      });
      if (showRest) legendItem(M.MINOR_GREY, `+${RG.restRoots} more roots · ≈ ${M.dur(RG.restMs)} (grey, on top)`, { op: .6 });
      const sy = ly + 17;
      const demo = order.length ? order[0].color : M.ROOT_PALETTE[0];
      const sk = M.el('g', {}, s);
      let kx = L;
      const keyItem = (fill, t, extra) => {
        NS('rect', { x: kx, y: sy - 8, width: 10, height: 10, rx: 2, fill }, sk);
        if (extra) extra(kx);
        const tx = NS('text', { x: kx + 14, y: sy + 1, class: 'lg', text: t }, sk);
        kx += 14 + tx.getComputedTextLength() + 16;
      };
      keyItem(shade(demo, 0), 'root blocker'); keyItem(shade(demo, 1), 'direct waiters'); keyItem(shade(demo, 2), 'depth 2'); keyItem(shade(demo, 3), 'depth 3+');
      keyItem(shade(demo, 1), 'waiter that also blocks', x0 => NS('line', { x1: x0, x2: x0 + 10, y1: sy - 7.4, y2: sy - 7.4, stroke: '#1a1a1a', 'stroke-width': 1.8 }, sk));
      if (order.some(G => G.kind !== 'single')) {
        NS('line', { x1: kx + 5, x2: kx + 5, y1: sy - 8, y2: sy + 2, class: 'stroke-ink', 'stroke-width': 1.4 }, sk);
        const tx = NS('text', { x: kx + 12, y: sy + 1, class: 'lg', text: 'holder handoff' }, sk); kx += 12 + tx.getComputedTextLength() + 16;
      }

      // a headroom strip above the plot carries the cliff / cascade callouts, so they never sit on marks
      const HEAD = 30, top = sy + 16, plotTop = top + HEAD, base = plotTop + PH, H = base + 30;
      s.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const x = M.timeScale(L, R);
      const g = M.el('g', {}, s);
      M.timeAxis(g, x, base, plotTop);
      const yStep = [5, 10, 20, 25, 50, 100, 200, 250, 500].find(v => maxUnits / v <= 7) || 1000;
      for (let v = 0; v <= maxUnits; v += yStep) {
        const yy = base - v * u;
        if (v) NS('line', { x1: L, x2: R, y1: yy, y2: yy, class: 'grid', opacity: .5 }, g);
        NS('text', { x: L - 6, y: yy + 3, 'text-anchor': 'end', class: 'tick', text: v }, g);
      }
      NS('text', { x: 2, y: plotTop - 4, class: 'small muted', text: 'sessions' }, g);

      const svgPt = e => { const p = s.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(s.getScreenCTM().inverse()); };
      const colAt = (e, i0, i1) => Math.max(i0, Math.min(i1, x.invert(svgPt(e).x)));
      const pathOf = (i, k) => {
        const p = []; let s2 = k; const seen = new Set();
        while (!seen.has(s2) && p.length < 60) { seen.add(s2); p.unshift(RG.sidOf(s2)); const row = M.at[i].get(s2); if (!row) break; s2 = row.bk; }
        return p.length > 5 ? p.slice(0, 2).concat(['…'], p.slice(-2)) : p;
      };
      const blockAt = new Map();      // G.key -> [i] -> {y0 bottom, y1 top}
      const colTop = M.T.map(() => base);
      const depthTop = new Map();     // G.key|i|d -> top y of that depth layer
      const cg = M.el('g', {}, g);

      // ---- decide the mode: per-session cells, or ×N slices when a session would be < CELL_MIN px ----
      let runs = null;
      if (u >= CELL_MIN) {
        const cells = [];
        M.T.forEach((_, i) => {
          let y = base;
          order.forEach(G => {
            const es = cols[i].byG.get(G.key); if (!es) return;
            const y0 = y, layers = [];
            es.forEach(e => { (layers[e.d] = layers[e.d] || []).push(e); });
            layers.forEach((ls, d) => {
              (ls || []).sort((a, b) => (firstSeen.get(a.k) || 0) - (firstSeen.get(b.k) || 0) || a.k.localeCompare(b.k, 'en', { numeric: true }))
                .forEach((e, n) => { y -= u; cells.push({ i, e, G, depth: d, slot: Math.round((base - y) / u), y, blocker: d > 0 && e.blk }); });
              depthTop.set(G.key + '|' + i + '|' + d, y);
            });
            if (!blockAt.has(G.key)) blockAt.set(G.key, []);
            blockAt.get(G.key)[i] = { y0, y1: y };
            y -= GAP;
          });
          colTop[i] = y;
        });
        const byKey = new Map(); runs = [];
        cells.forEach(c => {
          const kk = c.e.k + '|' + c.e.d + '|' + c.slot, last = byKey.get(kk);
          if (last && last.i1 === c.i - 1 && !gapBefore(c.i)) { last.i1 = c.i; last.blocker = last.blocker || c.blocker; }
          else { const run = Object.assign({}, c, { i0: c.i, i1: c.i }); byKey.set(kk, run); runs.push(run); }
        });
        if (runs.length > MAX_RUNS) runs = null;
      }
      const perSession = !!runs;
      const layerKeys = [];
      let layers = null;               // ×N slice mode: G|d|sub -> {G, d, sub, pts:[{i, y0, y1, es}]}
      if (perSession) {
        runs.forEach(r => {
          const x0 = x.left(r.i0), x1 = x.right(r.i1);
          const rect = NS('rect', { x: x0, y: r.y, width: x1 - x0, height: Math.max(.8, u - .35), fill: shade(r.G.color, r.depth),
            stroke: r.e.cyc ? 'var(--m-fg)' : null, 'stroke-dasharray': r.e.cyc ? '2 1.5' : null }, cg);
          if (r.blocker) NS('line', { x1: x0, x2: x1, y1: r.y + .6, y2: r.y + .6, stroke: '#1a1a1a', 'stroke-width': 1.4 }, cg);
          rect.addEventListener('click', () => toggleFocus(r.G));
          M.tip(rect, e => {
            const i = colAt(e, r.i0, r.i1);
            const sObj = M.sessions.get(r.e.k), row = M.at[i].get(r.e.k), down = M.downAt(i, r.e.k);
            return `<b>${M.fmt(M.T[i])}</b> · ${M.esc(r.G.label)}<br>path <b>${pathOf(i, r.e.k).join(' → ')}</b> (depth ${r.depth})<br>` +
              `${M.esc(sObj.user || '?')} · ${M.esc(sObj.ma)}<br>` +
              (r.depth > 0 && row ? `waiting: ${M.esc(row.ev)}` : `root holder: ${M.esc((M.activityAt(i, r.e.k) || {}).text || 'not in ASH (unknown)')}`) +
              (r.e.cyc ? '<br><b>cycle observed</b> (holder is itself waiting in this chain)' : '') +
              (down ? `<br>holding <b>${down}</b> session(s) downstream` : '') +
              `<br><span style="opacity:.7">seen here ${r.i1 - r.i0 + 1} consecutive sample(s) · click to ${focus ? 'show all' : 'focus this chain'}</span>`;
          });
        });
      } else {
        // ×N slices: per (group, depth) the pure waiters sharing (blocker, module/action, event) are one slice;
        // slices smaller than 3 sessions fold into "other"; waiters that also block form a dark top slice.
        const subStat = new Map();      // G|d -> Map(sub -> {tot, max})
        M.T.forEach((_, i) => cols[i].byG.forEach((es, gk) => {
          const cnt = new Map();
          es.forEach(e => { if (e.d === 0) return; const kk = gk + '|' + e.d; if (!cnt.has(kk)) cnt.set(kk, new Map()); const m = cnt.get(kk); m.set(e.sub, (m.get(e.sub) || 0) + 1); });
          cnt.forEach((m, kk) => { if (!subStat.has(kk)) subStat.set(kk, new Map()); const st = subStat.get(kk); m.forEach((v, sb) => { const o = st.get(sb) || { tot: 0, max: 0 }; o.tot += v; o.max = Math.max(o.max, v); st.set(sb, o); }); });
        }));
        const subOrder = new Map(), fold = new Map();
        subStat.forEach((st, kk) => {
          const named = [...st.entries()].filter(([sb, o]) => sb !== '⊕blk' && o.max >= 3).sort((a, b) => b[1].tot - a[1].tot).map(a => a[0]);
          st.forEach((o, sb) => { if (sb !== '⊕blk' && o.max < 3) fold.set(kk + '|' + sb, '·other'); });
          subOrder.set(kk, named.concat(['·other', '⊕blk']));
        });
        layers = new Map();
        M.T.forEach((_, i) => {
          let y = base;
          order.forEach(G => {
            const es = cols[i].byG.get(G.key); if (!es) return;
            const y0 = y, byD = [];
            es.forEach(e => { (byD[e.d] = byD[e.d] || []).push(e); });
            byD.forEach((ls, d) => {
              if (!ls) return;
              const kk = G.key + '|' + d, bySub = new Map();
              ls.forEach(e => { const sb = d === 0 ? 'root' : (fold.get(kk + '|' + e.sub) || e.sub); if (!bySub.has(sb)) bySub.set(sb, []); bySub.get(sb).push(e); });
              (d === 0 ? ['root'] : subOrder.get(kk)).forEach(sb => {
                const list = bySub.get(sb); if (!list) return;
                const lk = kk + '|' + sb;
                if (!layers.has(lk)) { layers.set(lk, { G, d, sub: sb, pts: [] }); layerKeys.push(lk); }
                layers.get(lk).pts.push({ i, y0: y, y1: y - list.length * u, es: list });
                y -= list.length * u;
              });
              depthTop.set(G.key + '|' + i + '|' + d, y);
            });
            if (!blockAt.has(G.key)) blockAt.set(G.key, []);
            blockAt.get(G.key)[i] = { y0, y1: y };
            y -= GAP;
          });
          colTop[i] = y;
        });
        const stepPath = pts => {           // step area over runs of consecutive samples
          let d = '', run = [];
          const flush = () => {
            if (!run.length) return;
            d += 'M' + run.map(p => `${x.left(p.i).toFixed(1)},${p.y1.toFixed(1)} L${x.right(p.i).toFixed(1)},${p.y1.toFixed(1)}`).join(' L') +
              ' L' + run.slice().reverse().map(p => `${x.right(p.i).toFixed(1)},${p.y0.toFixed(1)} L${x.left(p.i).toFixed(1)},${p.y0.toFixed(1)}`).join(' L') + 'Z ';
            run = [];
          };
          pts.forEach(p => { if (run.length && (p.i !== run[run.length - 1].i + 1 || gapBefore(p.i))) flush(); run.push(p); });
          flush(); return d;
        };
        const topEdge = pts => {
          let d = '', prev = null;
          pts.forEach(p => { d += (prev && prev.i === p.i - 1 && !gapBefore(p.i) ? ' L' : ' M') + `${x.left(p.i).toFixed(1)},${p.y1.toFixed(1)} L${x.right(p.i).toFixed(1)},${p.y1.toFixed(1)}`; prev = p; });
          return d;
        };
        layerKeys.forEach(lk => {
          const ly2 = layers.get(lk), G = ly2.G;
          const fill = ly2.sub === '⊕blk' ? mix(shade(G.color, ly2.d), '#000000', .45) : shade(G.color, ly2.d);
          const p = NS('path', { d: stepPath(ly2.pts), fill }, cg);
          const order2 = subOrder.get(G.key + '|' + ly2.d) || [];
          if (ly2.d > 0 && ly2.sub !== order2.filter(sb => layers.has(G.key + '|' + ly2.d + '|' + sb)).slice(-1)[0])
            NS('path', { d: topEdge(ly2.pts), fill: 'none', stroke: 'var(--m-card)', 'stroke-width': .7, opacity: .9 }, cg);
          p.addEventListener('click', () => toggleFocus(G));
          const byI = new Map(ly2.pts.map(q => [q.i, q]));
          const i0 = ly2.pts[0].i, i1 = ly2.pts[ly2.pts.length - 1].i;
          M.tip(p, e => {
            let i = colAt(e, i0, i1); if (!byI.has(i)) i = [...byI.keys()].sort((a, b) => Math.abs(a - i) - Math.abs(b - i))[0];
            const q = byI.get(i), n = q.es.length, ex = q.es[0];
            const total = (cols[i].byG.get(G.key) || []).length;
            let what;
            if (ly2.d === 0) {
              const hs = q.es.map(e2 => RG.sidOf(e2.k));
              what = `${n > 1 ? n + ' holders' : 'holder'} <b>${hs.slice(0, 4).join(', ')}${hs.length > 4 ? '…' : ''}</b>: ${M.esc((M.activityAt(i, ex.k) || {}).text || 'not in ASH (unknown)')}` +
                (q.es.some(e2 => e2.cyc) ? '<br><b>cycle observed</b>' : '');
            } else if (ly2.sub === '⊕blk') {
              what = `${n} waiter(s) that also block: <b>${q.es.slice(0, 4).map(e2 => RG.sidOf(e2.k) + ' (' + M.downAt(i, e2.k) + ' below)').join(', ')}</b><br>path ${pathOf(i, ex.k).join(' → ')}`;
            } else if (ly2.sub === '·other') {
              what = `${n} other waiter(s) (slices &lt; 3 sessions), e.g. ${q.es.slice(0, 3).map(e2 => RG.sidOf(e2.k) + ' ' + M.esc(maOf(e2.row))).join(', ')}`;
            } else {
              what = `<b>×${n}</b> ${M.esc(maOf(ex.row))} · ${M.esc(M.shortEv(ex.row.ev))} behind ${ly2.d === 1 ? 'the holder' : RG.sidOf(ex.row.bk)}<br>e.g. path ${pathOf(i, ex.k).join(' → ')}`;
            }
            return `<b>${M.fmt(M.T[i])}</b> · ${M.esc(G.label)}<br>${ly2.d === 0 ? 'root' : ly2.d === 1 ? 'direct waiters' : 'depth ' + ly2.d}: ${what}` +
              `<br>${total} session(s) in this chain at this sample<br><span style="opacity:.7">click to ${focus ? 'show all' : 'focus this chain'}</span>`;
          });
        });
      }

      // ---- remainder band: every root outside the top N, one grey area on top of each column ----
      if (showRest) {
        let d = '', prev = null;
        const pts = [];
        M.T.forEach((_, i) => { const n = cols[i].rest; if (!n) return; pts.push({ i, y0: colTop[i], y1: colTop[i] - n * u, n }); colTop[i] -= n * u; });
        let run = [];
        const flush = () => { if (!run.length) return; d += 'M' + run.map(p => `${x.left(p.i)},${p.y1} L${x.right(p.i)},${p.y1}`).join(' L') + ' L' + run.slice().reverse().map(p => `${x.right(p.i)},${p.y0} L${x.left(p.i)},${p.y0}`).join(' L') + 'Z '; run = []; };
        pts.forEach(p => { if (prev && p.i !== prev.i + 1) flush(); run.push(p); prev = p; }); flush();
        if (d) {
          const rp = NS('path', { d, fill: M.MINOR_GREY, 'fill-opacity': .55 }, cg);
          const byI = new Map(pts.map(p => [p.i, p]));
          M.tip(rp, e => {
            let i = colAt(e, pts[0].i, pts[pts.length - 1].i); if (!byI.has(i)) i = pts.reduce((b, p) => Math.abs(p.i - i) < Math.abs(b.i - i) ? p : b).i;
            const cnt = new Map();
            ent[i].forEach(en => { const G = groupOf(en.rk); if (G && !visKeys.has(G.key)) cnt.set(G, (cnt.get(G) || 0) + 1); });
            const lst = [...cnt.entries()].sort((a, b) => b[1] - a[1]);
            return `<b>${M.fmt(M.T[i])}</b> · ${lst.length} more chain(s) outside the top ${RG.shown.length}: ${byI.get(i).n} session(s)<br>` +
              lst.slice(0, 5).map(([G, n]) => `${M.esc(G.label)} · ${n}`).join('<br>') + (lst.length > 5 ? `<br>… +${lst.length - 5} more` : '');
          });
        }
      }

      // ---- handoff ticks: holder set changed vs the previous sample (convoys / multi-holder groups) ----
      let tk = '';
      order.filter(G => G.kind !== 'single').forEach(G => {
        const bl = blockAt.get(G.key) || [];
        for (let i = 1; i < M.T.length; i++) {
          if (!bl[i] || !bl[i - 1] || gapBefore(i)) continue;
          const a = new Set(ent[i].filter(e => e.root && groupOf(e.rk) === G).map(e => e.k));
          const b = ent[i - 1].filter(e => e.root && groupOf(e.rk) === G).map(e => e.k);
          if (b.length !== a.size || b.some(k => !a.has(k))) tk += `M${x.left(i).toFixed(1)},${(bl[i].y0 + 2).toFixed(1)} v-6 `;
        }
      });
      if (tk) NS('path', { d: tk, class: 'stroke-ink', 'stroke-width': 1.2, opacity: .8 }, g);

      // ---- labels: largest block first, only where they fit, never overlapping ----
      const boxes = [];
      const free = b => !boxes.some(o => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
      const halo = 'paint-order:stroke;stroke:rgba(0,0,0,.35);stroke-width:2.5px;fill:#fff';
      const bestRun = (ext, minH) => {    // longest run of samples whose common vertical extent stays ≥ minH
        let best = null;
        for (let i0 = 0; i0 < M.T.length; i0++) {
          if (!ext[i0]) continue;
          let yTop = ext[i0].y1, yBot = ext[i0].y0, i1 = i0;
          while (i1 + 1 < M.T.length && ext[i1 + 1] && !gapBefore(i1 + 1) && Math.min(yBot, ext[i1 + 1].y0) - Math.max(yTop, ext[i1 + 1].y1) >= minH) {
            i1++; yTop = Math.max(yTop, ext[i1].y1); yBot = Math.min(yBot, ext[i1].y0);
          }
          if (yBot - yTop >= minH && (!best || i1 - i0 > best.i1 - best.i0)) best = { i0, i1, yTop, yBot };
        }
        return best;
      };
      const place = (b, lines, cls) => {
        const cx = (x.left(b.i0) + x.right(b.i1)) / 2, w = x.right(b.i1) - x.left(b.i0) - 6, cy = (b.yTop + b.yBot) / 2 - (lines.length - 1) * 6.5 + 4;
        const nodes = lines.map((ln, n) => NS('text', { x: cx, y: cy + n * 13.5, 'text-anchor': 'middle', class: n ? 'small' : cls, style: halo + (n || cls === 'small' ? '' : ';font-size:12px'), text: ln[0] }, g));
        // shorten each line through its variants until it fits; drop the label if even the shortest does not
        for (let n = 0; n < nodes.length; n++) {
          let v = 0; while (nodes[n].getComputedTextLength() > w && v + 1 < lines[n].length) nodes[n].textContent = lines[n][++v];
          if (nodes[n].getComputedTextLength() > w) { if (n === 0) { nodes.forEach(t => t.remove()); return false; } nodes[n].remove(); nodes[n] = null; }
        }
        const bw = Math.max(...nodes.filter(Boolean).map(t => t.getComputedTextLength()));
        const bb = { x0: cx - bw / 2 - 2, x1: cx + bw / 2 + 2, y0: cy - 11, y1: cy + (nodes.filter(Boolean).length - 1) * 13.5 + 4 };
        if (!free(bb)) { nodes.forEach(t => t && t.remove()); return false; }
        boxes.push(bb); return true;
      };
      order.slice().sort((a, b) => b.samples - a.samples).forEach(G => {
        const b = bestRun(blockAt.get(G.key) || [], 28);
        if (!b || b.i1 - b.i0 < 5) return;
        const sub = G.kind === 'single' ? `fan-in ${G.peak} · ${M.shortEv(G.ev)} on ${G.obj}` : `${G.roots.length} holders · peak ${G.peak} waiting · ${M.shortEv(G.ev)}`;
        place(b, [[G.label, G.short, G.tag], [sub, `fan-in ${G.peak}`]], 'b');
      });
      if (layers) {                // ×N slice labels, biggest first, max 6, only where they fit
        let nLab = 0;
        [...layers.values()].filter(l => l.d > 0 && l.sub !== '·other' && l.sub !== '⊕blk')
          .map(l => Object.assign(l, { area: l.pts.reduce((a, q) => a + q.es.length, 0) })).sort((a, b) => b.area - a.area)
          .forEach(l => {
            if (nLab >= 6) return;
            const ext = []; l.pts.forEach(q => { ext[q.i] = q; });
            const b = bestRun(ext, 11);
            if (!b || b.i1 - b.i0 < 3) return;
            let n = 0; for (let i = b.i0; i <= b.i1; i++) n = Math.max(n, ext[i].es.length);
            const parts = l.sub.split('|'), ma = parts[1], ev = M.shortEv(parts[2]);
            if (place(b, [[`×${n} ${ma} · ${ev}`, `×${n} ${ma}`, `×${n} ${ma.split('/')[0]}`]], 'small')) nLab++;
          });
      }

      // ---- callouts ----
      // cliffs (shared mass-release threshold): ≥ max(5, 25% of the chain's peak) waiters of ONE holder are gone
      // (not waiting at all, not merely re-parented) at the next sample. The biggest gets the full text in the
      // headroom, the next three a "−N" tag where free. Rotating holders (convoys, hot blocks) rarely qualify.
      const cliffs = [];
      order.forEach(G => {
        for (let i = 1; i < M.T.length; i++) {
          if (gapBefore(i)) continue;
          const gone = new Map();
          ent[i - 1].forEach(e => { if (!e.root && groupOf(e.rk) === G && !M.at[i].has(e.k)) gone.set(e.rk, (gone.get(e.rk) || 0) + 1); });
          gone.forEach((dr, rk) => { if (dr >= Math.max(5, .25 * G.peak)) cliffs.push({ i, G, dr, rk, ev: G.ev }); });
        }
      });
      cliffs.sort((a, b) => b.dr - a.dr);
      cliffs.slice(0, 4).forEach((c, n) => {
        const px = x.left(c.i);
        NS('line', { x1: px, x2: px, y1: n ? top + 14 : top + 25, y2: base, stroke: 'var(--m-fg)', 'stroke-dasharray': '3 3', opacity: n ? .3 : .5 }, g);
        if (n === 0) {
          const why = /^enq: /.test(c.ev) ? 'holder COMMIT / ROLLBACK / killed?' : /^library cache|^cursor/.test(c.ev) ? 'DDL / compile finished?' : 'holder released?';
          const lines = [`cliff: −${c.dr} waiters of ${c.G.kind === 'single' ? c.G.tag : '◆' + RG.sidOf(c.rk)} in one sample`, '⇒ mass release: ' + why];
          const w = Math.max(...lines.map(t => t.length)) * 5.2, right = px + 6 + w < R;
          const tx = right ? px + 5 : px - 5;
          boxes.push({ x0: right ? tx : tx - w, x1: right ? tx + w : tx, y0: top - 2, y1: top + 24 });
          lines.forEach((t, k) => NS('text', { x: tx, y: top + 8 + k * 12, 'text-anchor': right ? 'start' : 'end', class: k ? 'small muted' : 'small b', text: t }, g));
        } else {
          const t = `−${c.dr}`, bb = { x0: px + 1, x1: px + 6 + t.length * 6, y0: top + 2, y1: top + 14 };
          if (free(bb)) { boxes.push(bb); NS('text', { x: px + 3, y: top + 11, class: 'small b', text: t }, g); }
        }
      });
      // deepest cascade: the deepest stratum observed (earliest sample where it appears). The text goes
      // in empty plot space above the stack next to the point, else into the headroom.
      let deep = null;
      M.T.forEach((_, i) => cols[i].byG.forEach((es, gk) => es.forEach(e => { if (e.d >= 2 && (!deep || e.d > deep.e.d)) deep = { i, e, gk }; })));
      if (deep) {
        const py = depthTop.get(deep.gk + '|' + deep.i + '|' + deep.e.d) + Math.min(u, 4) / 2, px = x(deep.i);
        const lines = [`${deep.e.d + 1} strata = a cascade`, `${pathOf(deep.i, deep.e.k).join(' → ')} (depth ${deep.e.d})`];
        const w = Math.max(...lines.map(t => t.length)) * 5.3;
        let spot = null;
        [1, -1].forEach(dir => {
          if (spot) return;
          const tx = px + dir * 24, x0 = dir > 0 ? tx : tx - w, x1 = dir > 0 ? tx + w : tx;
          if (x0 < L || x1 > R) return;
          const under = M.T.map((_, i) => i).filter(i => x.right(i) >= x0 - 4 && x.left(i) <= x1 + 4);
          const floor = Math.min(...under.map(i => colTop[i]));
          for (let ty = Math.min(py - 24, floor - 8); ty >= plotTop + 26; ty -= 4) {
            const bb = { x0, x1, y0: ty - 22, y1: ty + 4 };
            if (free(bb)) { spot = { tx, ty, bb, anchor: dir > 0 ? 'start' : 'end' }; break; }
          }
        });
        if (!spot) {
          const right = px + 10 + w < R, tx = right ? px + 8 : px - 8, bb = { x0: right ? tx : tx - w, x1: right ? tx + w : tx, y0: top - 2, y1: top + 24 };
          if (free(bb)) spot = { tx, ty: top + 20, bb, anchor: right ? 'start' : 'end' };
        }
        if (spot) {
          boxes.push(spot.bb);
          NS('line', { x1: spot.tx, y1: spot.ty + 3, x2: px, y2: py, class: 'stroke-ink', 'stroke-width': .8, opacity: .55 }, g);
          NS('circle', { cx: px, cy: py, r: 2.2, class: 'ink' }, g);
          lines.forEach((t, n) => NS('text', { x: spot.tx, y: spot.ty - (lines.length - 1 - n) * 12, 'text-anchor': spot.anchor, class: n ? 'small muted' : 'small b', text: t }, g));
        }
      }

      note.textContent = `${RG.groups.length} chains from ${M.roots.length} root sessions` +
        (RG.groups.length < M.roots.length ? ' (holders of one row/lock merged)' : '') +
        ` · ${perSession ? 'one cell per session' : `×N slices (a session would be ${u.toFixed(1)} px)`}`;
    }
  }
});
