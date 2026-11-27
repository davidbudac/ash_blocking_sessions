MOCK.add({
  id: 'm10',
  title: 'Blame flow — who starved whom (Sankey with a time brush)',
  question: 'Which application held the lock, on what, and which business functions and services paid for it — over the whole window and in each phase of the incident?',
  scores: { value: 3, effort: 2, wild: 2 },
  read: [
    'Four columns: <b>holder</b> (root blocker) → <b>contended resource</b> (wait event · object) → <b>victim</b> module/action → victim <b>service</b>. Band width = estimated blocked session-time; band colour = the holder, carried through every column.',
    'Drag across the strip on top (or pick a phase) to recompute the flows for just that window. The sentence above the chart is generated from the selection.',
    'Hover a band or node for session-time and its share of the selected window.'
  ],
  better: [
    'The view you paste into the incident channel: “MONTH_END held APP.GL_BALANCE and starved ORDERS_API, INVENTORY_SVC and BILLING_BATCH” — readable without knowing a single SID.',
    'Phases show the cast changing: the build-up is spread over ETL / NIGHTLY_BATCH / MAINT_REORG; on the plateau one holder owns ~70% of it.',
    'The victim → service column maps contention straight onto owners and SLAs.'
  ],
  cost: [
    'ECharts has a <code>sankey</code> series; holder colouring across all four columns needs one link per (holder, node pair) with explicit colours.',
    'Aggregates away time and individual sessions inside the brush. The resource column is the waiter’s own event/object, so mid-chain sessions appear under the resource they wait on.',
    'At ~200 concurrent (115 roots, 33 victim modules): each column shows at most 10 holders / 18 resources / 18 victims / 12 services, the smallest folded into one “other (K)” node, recomputed per brush (< 10 ms). A hand-off chain (many short-lived holders taking turns on one row) is one brown holder node. Bands thinner than 1 px are drawn as 1 px lines.',
    'Session-time = observed samples × 10 s — an estimate, not measured wait time.'
  ],
  render(host, M) {
    const W = 760, nw = 9, y0 = 128, Hs = 380, H = y0 + Hs + 10, gap = 5, minSlot = 12;
    const COLX = [176, 302, 474, 678];
    const COLW = [25, 26, 29, 15];                    // label truncation per column
    const CAP = [10, 18, 18, 12];                     // nodes per column incl. "other (K)"; 18 × 17 px slots fit in Hs
    const MIN_LINK = 1;                               // px; thinner bands are drawn as 1 px lines
    const HEAD = ['HOLDER (root blocker)', 'CONTENDED RESOURCE', 'VICTIM module/action', 'SERVICE'];
    const OTHER = '\u0000other';
    const OTHER_LAB = ['other holders', 'other resources', 'other victims', 'other services'];
    const CV_HOLDERS = 3, CV_HANDOFFS = 3, CV_MEAN_HOLD = 6, CV_COLOR = '#6d5440';   // hand-off chain (as m07/m08)
    const N = M.T.length;
    const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
    const halo = 'paint-order:stroke;stroke:var(--m-card);stroke-width:3px;stroke-linejoin:round';

    // ---- hand-off chains: resources whose holder rotates (≥ 3 holders, ≥ 3 hand-offs, short holds) ----
    function res(r) {
      const ev = r.ev || '';
      if (/^enq: TX - row lock/.test(ev)) return r.obj + '|TX row ' + r.curFile + '/' + r.curBlock + '/' + r.curRow;
      if (/^enq: TX - allocate ITL/.test(ev)) return r.obj + '|ITL block ' + r.curFile + '/' + r.curBlock;
      if (/^enq: TM/.test(ev)) return r.obj + '|TM table lock';
      if (/^enq: UL/.test(ev)) return r.obj + '|UL lock id ' + r.p2;
      if (/^library cache/.test(ev)) return (r.bObj || r.obj) + '|lib cache handle ' + r.p1;
      if (/^gc |read by other|buffer busy/.test(ev)) return r.obj + '|block ' + r.p1 + '/' + r.p2;
      return r.obj + '|' + M.shortEv(ev);
    }
    const resMap = new Map();
    M.rows.forEach(r => {
      const lk = res(r);
      if (!resMap.has(lk)) resMap.set(lk, { lk, obj: r.obj, cnt: M.T.map(() => null), rows: 0 });
      const o = resMap.get(lk); o.rows++;
      const c = o.cnt[r.i] || (o.cnt[r.i] = new Map()); c.set(r.bk, (c.get(r.bk) || 0) + 1);
    });
    const cands = [];
    resMap.forEach(o => {
      let prev = null, last = -2, runs = 0, n = 0; o.holders = new Set(); o.handoffs = 0;
      o.cnt.forEach((c, i) => {
        if (!c) return;
        n++; c.forEach((_, h) => o.holders.add(h));
        const h = [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
        if (h !== prev || i !== last + 1) runs++;
        if (prev && h !== prev) o.handoffs++;
        prev = h; last = i;
      });
      if (o.holders.size >= CV_HOLDERS && o.handoffs >= CV_HANDOFFS && n / runs <= CV_MEAN_HOLD) cands.push(o);
    });
    const par = new Map(), find = a => { while (par.get(a) !== a) a = par.get(a); return a; };
    cands.forEach(o => par.set(o.lk, o.lk));
    const firstBy = new Map();
    cands.forEach(o => o.holders.forEach(h => { if (firstBy.has(h)) par.set(find(o.lk), find(firstBy.get(h))); else firstBy.set(h, o.lk); }));
    const comps = new Map();
    cands.forEach(o => { const c = find(o.lk); if (!comps.has(c)) comps.set(c, []); comps.get(c).push(o); });
    const cvAt = M.T.map(() => new Map()), chainById = new Map();
    [...comps.values()].forEach((rs, n) => {
      rs.sort((a, b) => b.rows - a.rows);
      const C = { id: '\u0000cv' + n, obj: rs[0].obj || '(unknown object)', nres: rs.length, holders: new Set(), handoffs: rs.reduce((a, o) => a + o.handoffs, 0) };
      rs.forEach(o => { o.holders.forEach(h => C.holders.add(h)); o.cnt.forEach((c, i) => { if (c) c.forEach((_, h) => cvAt[i].set(h, C)); }); });
      const ma = new Map(); C.holders.forEach(h => { const s = M.sessions.get(h); ma.set(s.ma, (ma.get(s.ma) || 0) + 1); });
      C.ma = [...ma.entries()].sort((a, b) => b[1] - a[1])[0][0];
      chainById.set(C.id, C);
    });

    // RAC: prefix the instance only when the same SID number occurs on more than one instance
    const sidInst = new Map();
    M.sessions.forEach(o => { if (!sidInst.has(o.sid)) sidInst.set(o.sid, new Set()); sidInst.get(o.sid).add(o.inst); });
    const sidLab = k => { const o = M.sessions.get(k); return o ? (sidInst.get(o.sid).size > 1 ? o.inst + ':' + o.sid : String(o.sid)) : k; };
    // holder unit = per-sample root, or the hand-off chain that root belongs to at that sample
    const unit = id => {
      const C = chainById.get(id);
      if (C) return { label: `⇄ ${C.obj} ×${C.holders.size}`, color: CV_COLOR, chain: C };
      const R = M.rootByKey.get(id);
      return R ? { label: `◆${sidLab(id)} ${R.ma}`, color: R.color, R } : { label: `◆${sidLab(id)}`, color: M.MINOR_GREY };
    };
    const units = new Map(), U = id => { if (!units.has(id)) units.set(id, unit(id)); return units.get(id); };

    // ---- per-row node keys, computed once (the brush only re-aggregates) ----
    const bySample = M.T.map(() => []);
    M.rows.forEach(r => {
      const rk = M.rootAt(r.i, r.k), C = cvAt[r.i].get(rk);
      const res2 = M.shortEv(r.ev) + ' · ' + (r.obj || '?');
      bySample[r.i].push({ r, k: [C ? C.id : rk, res2, (r.module || '?') + '/' + (r.action || '?'), r.svc || '(no service)'] });
    });
    // whole-window holder ranking (strip colours / stacking order)
    const winTot = new Map();
    bySample.forEach(ps => ps.forEach(p => winTot.set(p.k[0], (winTot.get(p.k[0]) || 0) + 1)));
    const stripUnits = [...winTot.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);

    // ---- phases from the waiters-per-sample curve (plateau = contiguous run ≥ 60% of peak)
    const pw = M.perSampleWaiters, mx = Math.max(...pw), thr = 0.6 * mx;
    let pa = M.peakI, pb = M.peakI;
    while (pa > 0 && pw[pa - 1] >= thr) pa--;
    while (pb < N - 1 && pw[pb + 1] >= thr) pb++;
    const phases = [['Whole window', 0, N - 1]];
    if (pa > 0) phases.push(['Build-up', 0, pa - 1]);
    phases.push(['Plateau', pa, pb]);
    if (pb < N - 1) phases.push(['Tail', pb + 1, N - 1]);

    // ---- HTML controls + generated headline
    const ctl = document.createElement('div'); ctl.className = 'mctl'; host.appendChild(ctl);
    const lab = document.createElement('span'); lab.textContent = 'Window:'; ctl.appendChild(lab);
    const btns = phases.map(([name, a, b]) => {
      const bt = document.createElement('button'); bt.textContent = name;
      bt.title = `${M.fmt(M.T[a])} – ${M.fmt(M.T[b])}`;
      bt.onclick = () => setSel(a, b); ctl.appendChild(bt); return { bt, a, b };
    });
    const hint = document.createElement('span'); hint.textContent = '…or drag across the strip'; ctl.appendChild(hint);
    const head = document.createElement('div');
    head.style.cssText = 'font-size:12.5px;line-height:1.45;margin:2px 0 6px;min-height:38px;padding:6px 10px;border-left:3px solid var(--m-accent);background:var(--m-soft);border-radius:4px';
    host.appendChild(head);

    const s = M.svg(host, W, H);
    const x = M.timeScale(40, W - 8);

    // ---- strip: blocked sessions per sample, stacked by holder colour (top 10 holders + one grey layer; one path each)
    const sy0 = 10, sh = 54, sBase = sy0 + sh;
    M.el('text', { x: 0, y: sy0 + 8, class: 'small muted', text: 'waiting' }, s);
    M.el('text', { x: 0, y: sy0 + 19, class: 'small muted', text: `peak ${mx}` }, s);
    const layers = stripUnits.slice(0, 10).concat(stripUnits.length > 10 ? [OTHER] : []);
    const layerOf = id => layers.indexOf(id) >= 0 ? id : OTHER;
    const dPath = new Map(layers.map(id => [id, '']));
    for (let i = 0; i < N; i++) {
      const cnt = new Map(); bySample[i].forEach(p => { const l = layerOf(p.k[0]); cnt.set(l, (cnt.get(l) || 0) + 1); });
      let yy = sBase;
      layers.forEach(id => {
        const v = cnt.get(id); if (!v) return;
        const h = v / mx * sh;
        dPath.set(id, dPath.get(id) + `M${(x.left(i) + .5).toFixed(1)},${(yy - h).toFixed(1)}h${(x.step - 1).toFixed(2)}v${h.toFixed(1)}h${-(x.step - 1).toFixed(2)}Z`);
        yy -= h;
      });
    }
    layers.forEach(id => { const d = dPath.get(id); if (d) M.el('path', { d, fill: id === OTHER ? M.MINOR_GREY : U(id).color, 'fill-opacity': .85 }, s); });
    M.timeAxis(s, x, sBase + 1);
    const dimL = M.el('rect', { y: sy0 - 4, height: sh + 6, fill: 'var(--m-card)', 'fill-opacity': .72 }, s);
    const dimR = M.el('rect', { y: sy0 - 4, height: sh + 6, fill: 'var(--m-card)', 'fill-opacity': .72 }, s);
    const selBox = M.el('rect', { y: sy0 - 4, height: sh + 6, fill: 'none', stroke: 'var(--m-accent)', 'stroke-width': 1.5, rx: 2 }, s);
    const selTxt = M.el('text', { y: sy0 - 7, class: 'small b', 'text-anchor': 'middle' }, s);
    const brush = M.el('rect', { x: x.x0, y: sy0 - 4, width: x.x1 - x.x0, height: sh + 22, fill: 'transparent', style: 'cursor:crosshair;touch-action:none' }, s);
    const toIdx = e => { const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return x.invert(pt.matrixTransform(s.getScreenCTM().inverse()).x); };
    let dragA = null, raf = 0, pend = null;
    const later = (a, b) => { pend = [a, b]; if (!raf) raf = requestAnimationFrame(() => { raf = 0; setSel(pend[0], pend[1]); }); };
    brush.addEventListener('pointerdown', e => { dragA = toIdx(e); brush.setPointerCapture(e.pointerId); setSel(dragA, dragA); });
    brush.addEventListener('pointermove', e => { if (dragA != null) later(dragA, toIdx(e)); });   // one redraw per frame
    brush.addEventListener('pointerup', () => { dragA = null; });

    // ---- sankey group
    HEAD.forEach((h, c) => M.el('text', {
      x: c === 0 ? COLX[c] + nw : COLX[c], y: y0 - 12, class: 'small muted b',
      'text-anchor': c === 0 ? 'end' : 'start', text: h
    }, s));
    const gS = M.el('g', {}, s);

    function compute(a, b) {
      // pass 1: node totals per column → top nodes; the rest fold into one "other (K)" node per column
      const tot = [new Map(), new Map(), new Map(), new Map()];
      let total = 0;
      for (let i = a; i <= b; i++) bySample[i].forEach(p => { p.k.forEach((k, c) => tot[c].set(k, (tot[c].get(k) || 0) + M.STEP)); total += M.STEP; });
      const keep = tot.map((m, c) => {
        if (m.size <= CAP[c]) return null;                 // fits: keep all (never an "other" of one)
        return new Set([...m.entries()].sort((p, q) => q[1] - p[1]).slice(0, CAP[c] - 1).map(e => e[0]));
      });
      const folded = keep.map((kp, c) => kp ? tot[c].size - kp.size : 0);
      const fold = (c, k) => !keep[c] || keep[c].has(k) ? k : OTHER;
      // pass 2: nodes and holder-coloured segments on the folded keys
      const cols = [new Map(), new Map(), new Map(), new Map()];
      const segs = new Map();
      const node = (c, name) => {
        if (!cols[c].has(name)) {
          const other = name === OTHER;
          cols[c].set(name, { c, name, other, label: other ? `${OTHER_LAB[c]} (${folded[c]})` : c === 0 ? U(name).label : name, v: 0, out: [], inn: [] });
        }
        return cols[c].get(name);
      };
      for (let i = a; i <= b; i++) bySample[i].forEach(p => {
        const ns = p.k.map((k, c) => node(c, fold(c, k)));
        const hk = ns[0].name;
        ns.forEach(n => { n.v += M.STEP; });
        for (let c = 0; c < 3; c++) {
          const key = c + '|' + ns[c].name + '|' + ns[c + 1].name + '|' + hk;
          if (!segs.has(key)) {
            const sg = { c, s: ns[c], t: ns[c + 1], hk, color: hk === OTHER ? M.MINOR_GREY : U(hk).color, rank: hk === OTHER ? 1e9 : stripUnits.indexOf(hk), v: 0 };
            segs.set(key, sg); ns[c].out.push(sg); ns[c + 1].inn.push(sg);
          }
          segs.get(key).v += M.STEP;
        }
      });
      return { cols: cols.map(m => [...m.values()]), segs: [...segs.values()], total, folded, tot };
    }

    function layout(cols, total) {
      const used = sc => Math.max(...cols.map(col =>
        col.reduce((acc, n) => acc + Math.max(minSlot, Math.max(1.5, n.v * sc)), 0) + gap * Math.max(0, col.length - 1)));
      let sc = Math.min(...cols.map(col => (Hs - gap * Math.max(0, col.length - 1)) / (total || 1)));
      for (let k = 0; k < 60 && used(sc) > Hs; k++) sc *= 0.95;
      const place = col => {
        let y = y0;
        col.forEach(n => {
          n.h = Math.max(1.5, n.v * sc);
          const slot = Math.max(minSlot, n.h);
          n.y = y + (slot - n.h) / 2; y += slot + gap;
        });
      };
      // holders by value ("other" last); later columns by barycentre ("other" last)
      cols[0].sort((p, q) => (p.other - q.other) || q.v - p.v); place(cols[0]);
      for (let c = 1; c < 4; c++) {
        cols[c].forEach(n => {
          let w = 0, sum = 0;
          n.inn.forEach(sg => { w += sg.v; sum += sg.v * (sg.s.y + sg.s.h / 2); });
          n.bary = w ? sum / w : 0;
        });
        cols[c].sort((p, q) => (p.other - q.other) || p.bary - q.bary || q.v - p.v); place(cols[c]);
      }
      return sc;
    }

    function draw(a, b) {
      while (gS.firstChild) gS.removeChild(gS.firstChild);
      const { cols, segs, total, folded } = compute(a, b);
      if (!total) { M.el('text', { x: W / 2, y: y0 + 40, 'text-anchor': 'middle', class: 'muted', text: 'No blocked samples in this window' }, gS); head.innerHTML = 'No blocked samples in the selected window.'; return; }
      const sc = layout(cols, total);
      const share = v => { const p = 100 * v / total; return p < 1 ? '<1%' : Math.round(p) + '%'; };
      // segment offsets: outgoing by target y, incoming by source y (ties → holder rank)
      cols.forEach(col => col.forEach(n => {
        let o = n.y;
        n.out.sort((p, q) => p.t.y - q.t.y || p.rank - q.rank).forEach(sg => { sg.sy = o; sg.w = sg.v * sc; o += sg.w; });
        let i2 = n.y;
        n.inn.sort((p, q) => p.s.y - q.s.y || p.rank - q.rank).forEach(sg => { sg.ty = i2; i2 += sg.v * sc; });
      }));
      // links (≥ MIN_LINK px: thinner flows become a 1 px centre line so they stay visible and hoverable)
      const gL = M.el('g', {}, gS);
      segs.forEach(sg => {
        const x0 = COLX[sg.c] + nw, x1 = COLX[sg.c + 1], xm = (x0 + x1) / 2, w = sg.w;
        let p;
        if (w >= MIN_LINK) {
          const d = `M${x0},${sg.sy} C${xm},${sg.sy} ${xm},${sg.ty} ${x1},${sg.ty} L${x1},${sg.ty + w} C${xm},${sg.ty + w} ${xm},${sg.sy + w} ${x0},${sg.sy + w} Z`;
          p = M.el('path', { d, fill: sg.color, 'fill-opacity': .5 }, gL);
          p.addEventListener('mouseenter', () => p.setAttribute('fill-opacity', .85));
          p.addEventListener('mouseleave', () => p.setAttribute('fill-opacity', .5));
        } else {
          const ya = sg.sy + w / 2, yb = sg.ty + w / 2;
          p = M.el('path', { d: `M${x0},${ya} C${xm},${ya} ${xm},${yb} ${x1},${yb}`, fill: 'none', stroke: sg.color, 'stroke-width': MIN_LINK, 'stroke-opacity': .6 }, gL);
        }
        M.tip(p, () => `<b>${M.esc(sg.s.label)}</b><br>→ <b>${M.esc(sg.t.label)}</b><br>` +
          `holder ${M.esc(sg.hk === OTHER ? `one of the ${folded[0]} other holders` : U(sg.hk).label)}<br>` +
          `≈ <b>${M.dur(sg.v)}</b> blocked session-time · ${share(sg.v)} of window`);
      });
      // nodes + labels (every node has a ≥ 12 px slot, so labels never overlap; truncated, full text in the tooltip)
      cols.forEach((col, c) => col.forEach(n => {
        const u = c === 0 && !n.other ? U(n.name) : null;
        const r = M.el('rect', { x: COLX[c], y: n.y, width: nw, height: n.h, rx: 1.5,
          fill: u ? u.color : n.other ? M.MINOR_GREY : 'var(--m-fg)', 'fill-opacity': u || n.other ? 1 : .55 }, gS);
        M.tip(r, () => {
          const parts = (c === 0 ? n.out : n.inn).slice().sort((p, q) => q.v - p.v).slice(0, 4)
            .map(sg => `${M.dur(sg.v)} · ${M.esc(trunc(c === 0 ? sg.t.label : sg.s.label, 36))}`).join('<br>');
          const extra = u && u.chain ? `<br>${u.chain.holders.size} sessions (mostly ${M.esc(u.chain.ma)}) took turns holding ${u.chain.nres > 1 ? u.chain.nres + ' resources of ' : ''}${M.esc(u.chain.obj)}; ${u.chain.handoffs} hand-offs`
            : n.other ? `<br>${folded[c]} smaller nodes folded together (top ${CAP[c] - 1} shown)` : '';
          return `<b>${M.esc(n.label)}</b><br>≈ <b>${M.dur(n.v)}</b> blocked session-time · ${share(n.v)}${extra}` +
            (parts ? `<br><span style="opacity:.75">${c === 0 ? 'on' : 'from'}:</span><br>${parts}` : '');
        });
        const left = c === 0, tx = left ? COLX[c] - 6 : COLX[c] + nw + 5, cy = n.y + n.h / 2;
        const two = n.h >= 26;
        M.el('text', { x: tx, y: cy + (two ? -2 : 3.5), 'text-anchor': left ? 'end' : 'start',
          class: (c === 0 ? 'b' : 'small') + (n.other ? ' muted' : ''), style: halo, text: trunc(n.label, COLW[c]) }, gS);
        if (two) M.el('text', { x: tx, y: cy + 10, 'text-anchor': left ? 'end' : 'start', class: 'small muted', style: halo,
          text: `${u && u.chain ? u.chain.holders.size + ' holders · ' : ''}${M.dur(n.v)} · ${share(n.v)}` }, gS);
      }));
      headline(a, b, cols, total);
    }

    function headline(a, b, cols, total) {
      const pct = v => Math.round(100 * v / total) + '%';
      const holders = cols[0].filter(n => !n.other).sort((p, q) => q.v - p.v);
      const nHold = new Set(); for (let i = a; i <= b; i++) bySample[i].forEach(p => nHold.add(p.k[0]));
      const top = holders[0], u = U(top.name);
      const res = top.out.reduce((m, sg) => (m.set(sg.t.label, (m.get(sg.t.label) || 0) + sg.v), m), new Map());
      const topRes = [...res.entries()].sort((p, q) => q[1] - p[1])[0][0];
      // victims of the top holder, by module
      const vm = new Map(); let vt = 0;
      for (let i = a; i <= b; i++) bySample[i].forEach(p => {
        if (p.k[0] !== top.name) return;
        const m = p.r.module || '?'; vm.set(m, (vm.get(m) || 0) + 1); vt++;
      });
      const vics = [...vm.entries()].sort((p, q) => q[1] - p[1]).slice(0, 3)
        .map(([m, v]) => `<b>${M.esc(m)}</b> ${Math.round(100 * v / vt)}%`).join(' · ');
      const who = u.chain ? `<b>⇄ hand-off chain on ${M.esc(u.chain.obj)}</b> (${u.chain.holders.size} holders, mostly ${M.esc(u.chain.ma)})`
        : `<b>${M.esc(u.label)}</b> (${M.esc((M.sessions.get(top.name) || {}).user || '?')})`;
      const nxt = holders[1] ? U(holders[1].name) : null;
      head.innerHTML = `<b>${M.fmt(M.T[a])} – ${M.fmt(M.T[b])}</b> · ≈ ${M.dur(total)} blocked session-time across ${nHold.size} holder(s). ` +
        `${who} caused <b>${pct(top.v)}</b>, holding <b>${M.esc(topRes)}</b>; ` +
        `it starved ${vics}.` + (nxt ? ` Next: ${M.esc(nxt.label)} ${pct(holders[1].v)}.` : '');
    }

    function setSel(a, b) {
      if (a > b) { const t = a; a = b; b = t; }
      const xl = x.left(a), xr = x.right(b);
      dimL.setAttribute('x', x.x0); dimL.setAttribute('width', Math.max(0, xl - x.x0));
      dimR.setAttribute('x', xr); dimR.setAttribute('width', Math.max(0, x.x1 - xr));
      selBox.setAttribute('x', xl); selBox.setAttribute('width', xr - xl);
      selTxt.setAttribute('x', (xl + xr) / 2);
      selTxt.textContent = a === 0 && b === N - 1 ? '' : `${M.fmt(M.T[a])} – ${M.fmt(M.T[b])}`;
      btns.forEach(o => { o.bt.style.outline = (o.a === a && o.b === b) ? '2px solid var(--m-accent)' : 'none'; });
      draw(a, b);
    }
    setSel(0, N - 1);
  }
});
