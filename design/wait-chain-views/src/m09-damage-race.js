MOCK.add({
  id: 'm09',
  title: 'Damage race — cumulative blocked session-time per root, with a “what if we had killed it” slider',
  question: 'Which blocker is doing the most damage right now, how fast is the bill growing, and what would killing it earlier have bought us?',
  scores: { value: 2, effort: 1, wild: 2 },
  read: [
    'One line per root blocker: y = blocked session-time it has caused so far. The <b>slope</b> is the damage rate: number of waiters × 10 s per sample.',
    'Steep and short beats flat and long: a big fan-in passes every other root within a minute of its first sample, while a small steady chain grows slowly for the whole window.',
    'Flat means the root is no longer seen blocking anyone; the line never goes down.',
    '<b>What-if:</b> drag on the chart, or use the slider, to set a kill time. The dashed line is the counterfactual and the shaded wedge is the saving. The default kill time is computed: the root’s first fan-in jump (≥ 10 more waiters within 30 s), else onset + 60 s.'
  ],
  better: [
    'Ranks culprits by <i>cost</i>, not by session count or duration alone. That is the number a manager asks for.',
    'The kill slider turns the report into a decision aid for the next incident: “after N seconds of a fan-in this steep, kill.”',
    'Very cheap to build. It is a running sum of the per-root counts the template already has.'
  ],
  cost: [
    'An <b>estimate</b>. It assumes each row stands for 10 s (the DBA_HIST cadence) and that the waiters would have been free after the kill. In reality they may hit the next lock, and rolling back the killed transaction keeps its locks while it runs.',
    'Seen at every sample does not mean continuously blocked. Gaps between samples are interpolated.',
    '<b>At ~200 concurrent / 100+ roots:</b> lines for the top 10 chains by session-time plus one grey “other roots” line (their sum); holders that take turns on one row (a convoy) are one line, and the what-if is offered only for chains with a single holder.'
  ],
  render(host, M) {
    const TOPN = 10, JUMP = 10, JUMP_WIN = 3;     // shared fan-in-jump threshold: Δ ≥ 10 within 30 s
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
    const RG = rootGroups(M, TOPN);
    const cumOf = per => { let c = 0; return per.map(v => (c += v * M.STEP)); };
    const lines = RG.shown.map(G => ({ G, color: G.color, per: G.per, first: G.first, last: G.last, total: G.sessionMs, label: G.short, full: G.label, rank: G.rank }));
    if (RG.rest.length) {
      const per = M.T.map((_, i) => RG.rest.reduce((s, G) => s + G.per[i], 0));
      const nz = per.map((v, i) => v ? i : -1).filter(i => i >= 0);
      lines.push({ other: true, color: M.MINOR_GREY, per, first: nz[0], last: nz[nz.length - 1], total: RG.restMs,
        label: `+${RG.restRoots} other roots`, full: `${RG.rest.length} smaller chains (${RG.restRoots} root sessions), summed`, rank: 99 });
    }
    lines.forEach(l => { l.cum = cumOf(l.per); });
    const grand = lines.reduce((s, l) => s + l.total, 0);
    const clip = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t;

    // ---- controls ----
    const ctl = document.createElement('div'); ctl.className = 'mctl';
    ctl.innerHTML = '<span>What-if: kill</span><select></select><span>at</span><input type="range" step="1"><b class="kt"></b><span class="ks"></span>';
    host.appendChild(ctl);
    const sel = ctl.querySelector('select'), rng = ctl.querySelector('input'), kt = ctl.querySelector('.kt'), ks = ctl.querySelector('.ks');
    // only a chain with one holder can be "killed"; convoys / multi-holder chains are listed but disabled
    lines.filter(l => !l.other).slice(0, 8).forEach((l, n) => {
      const o = document.createElement('option'); o.value = n;
      o.textContent = clip(l.full, 46) + (l.G.kind === 'single' ? '' : ' — no single holder');
      o.disabled = l.G.kind !== 'single'; sel.appendChild(o);
    });

    const W = 760, L = 56, Rx = 590, top = 26, base = 312, H = base + 34;
    const s = M.svg(host, W, H);
    const x = M.timeScale(L, Rx);
    const maxY = Math.max(...lines.map(l => l.total));
    const yStep = [60e3, 120e3, 300e3, 600e3, 900e3, 1800e3, 3600e3, 7200e3, 10800e3, 18000e3, 36000e3].find(v => maxY / v <= 7) || 72000e3;
    const yMax = Math.ceil(maxY / yStep) * yStep;
    const y = M.lin(0, yMax, base, top);
    const g = M.el('g', {}, s);
    M.timeAxis(g, x, base, top);
    for (let v = 0; v <= yMax; v += yStep) {
      const yy = y(v);
      if (v) M.el('line', { x1: L, x2: Rx, y1: yy, y2: yy, class: 'grid' }, g);
      M.el('text', { x: L - 6, y: yy + 3, 'text-anchor': 'end', class: 'tick', text: v ? M.dur(v).replace(' 0m', '') : '0' }, g);
    }
    M.el('text', { x: 0, y: top - 12, class: 'small muted', text: 'blocked session-time' }, g);
    const halo = 'paint-order:stroke;stroke:var(--m-card);stroke-width:3px;stroke-linejoin:round';
    const boxes = [{ x0: 0, x1: 130, y0: top - 24, y1: top - 8 }];
    const free = b => b.x0 >= L - 4 && b.x1 <= Rx + 2 && b.y0 >= top - 4 && b.y1 <= base && !boxes.some(o => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);

    // path: linear accrual across each sample interval (slope = waiters), flat elsewhere (and across gaps)
    const pathFor = (l, upto) => {
      const c = l.cum; let d = `M${x.x0},${y(0)} `;
      const end = upto == null ? l.last : upto;
      for (let i = l.first; i <= end; i++) {
        if (!l.per[i]) continue;
        const before = i ? c[i - 1] : 0;
        d += `L${x.left(i).toFixed(1)},${y(before).toFixed(1)} L${x.right(i).toFixed(1)},${y(c[i]).toFixed(1)} `;
      }
      return d + (upto == null ? `L${x.x1},${y(c[l.last]).toFixed(1)}` : '');
    };
    const linesG = M.el('g', {}, g);
    lines.slice().reverse().forEach(l => {
      const d = pathFor(l);
      M.el('path', { d, fill: 'none', stroke: l.color, 'stroke-width': l.rank === 0 ? 2.6 : 1.8, 'stroke-dasharray': l.other ? '5 3' : null, 'stroke-linejoin': 'round' }, linesG);
      const hit = M.el('path', { d, fill: 'none', stroke: 'transparent', 'stroke-width': 8 }, linesG);
      M.tip(hit, `<b>${M.esc(l.full)}</b><br>≈ ${M.dur(l.total)} blocked session-time (${Math.round(l.total / grand * 100)}% of the window)<br>` +
        `seen blocking ${M.fmt(M.T[l.first])}–${M.fmt(M.T[l.last])}${l.last === M.T.length - 1 ? ' (still at window end)' : ''} · peak ${Math.max(...l.per)} waiting` +
        (l.G && l.G.kind !== 'single' ? `<br>${l.G.roots.length} holders on one resource, taking turns: one line, not ${l.G.roots.length}` : '') +
        (l.other ? `<br>largest: ${RG.rest.slice(0, 3).map(G => M.esc(G.short) + ' ' + M.dur(G.sessionMs)).join(', ')}` : ''));
    });

    // right-end labels, de-overlapped: push down to a minimum gap; if the stack overflows the bottom, pin the
    // last label there and push upwards only as far as needed (isolated labels near the top stay put)
    const labs = lines.map(l => ({ l, y: y(l.cum[l.last]) })).sort((a, b) => a.y - b.y);
    const minGap = 12.5;
    for (let n = 1; n < labs.length; n++) if (labs[n].y - labs[n - 1].y < minGap) labs[n].y = labs[n - 1].y + minGap;
    if (labs[labs.length - 1].y > base - 2) {
      labs[labs.length - 1].y = base - 2;
      for (let n = labs.length - 2; n >= 0; n--) if (labs[n + 1].y - labs[n].y < minGap) labs[n].y = labs[n + 1].y - minGap;
    }
    labs.forEach(q => {
      const l = q.l, yy0 = y(l.cum[l.last]);
      M.el('path', { d: `M${Rx},${yy0} L${Rx + 8},${yy0} L${Rx + 16},${q.y}`, fill: 'none', stroke: l.color, 'stroke-width': 1 }, g);
      const tot = M.el('text', { x: W - 2, y: q.y + 3.5, 'text-anchor': 'end', class: 'small b', text: M.dur(l.total) + (l.last === M.T.length - 1 ? ' →' : '') }, g);
      const t = M.el('text', { x: Rx + 19, y: q.y + 3.5, class: 'small' + (l.rank === 0 ? ' b' : l.other ? ' muted' : ''), text: l.label }, g);
      const room = W - 2 - tot.getComputedTextLength() - 6 - (Rx + 19);     // truncate to fit before the total
      for (let n = l.label.length - 1; t.getComputedTextLength() > room && n > 4; n--) t.textContent = l.label.slice(0, n) + '…';
      M.tip(t, `<b>${M.esc(l.full)}</b><br>≈ ${M.dur(l.total)}${l.last === M.T.length - 1 ? ' · still observed at window end' : ''}`);
    });

    // annotations, placed only where their box is free (candidate offsets, else skipped)
    const ann = (l, i, txt, cands) => {
      const px = x(i), py = y((l.cum[i] + (i ? l.cum[i - 1] : 0)) / 2);
      for (const [dx, dy] of cands) {
        const anchor = dx < 0 ? 'end' : 'start', w = Math.max(...txt.map(t => t.length)) * 5.3, tx = px + dx + (dx < 0 ? -2 : 2);
        const bb = { x0: anchor === 'end' ? tx - w : tx, x1: anchor === 'end' ? tx : tx + w, y0: py + dy - 10, y1: py + dy + (txt.length - 1) * 12 + 3 };
        if (!free(bb)) continue;
        boxes.push(bb);
        M.el('line', { x1: px, y1: py, x2: px + dx, y2: py + dy + 4, class: 'stroke-ink', 'stroke-width': .8, opacity: .55 }, g);
        M.el('circle', { cx: px, cy: py, r: 2.2, class: 'ink' }, g);
        txt.forEach((t, n) => M.el('text', { x: tx, y: py + dy + n * 12, 'text-anchor': anchor, class: n ? 'small muted' : 'small b', style: halo, text: t }, g));
        return true;
      }
      return false;
    };
    const L0 = lines[0];
    const pk = Math.max(...L0.per), steep = L0.per.indexOf(pk);
    ann(L0, steep, [`slope: ${pk} waiters`, `= +${M.dur(pk * M.STEP)} of session-time`, 'per 10 s of wall clock'],
      [[-104, -62], [-140, -30], [30, 30], [-104, 20], [40, -60]]);
    // the longest-running other chain (≥ half the window): steady accrual
    const steady = lines.filter(l => !l.other && l !== L0 && l.last - l.first + 1 >= M.T.length / 2).sort((a, b) => (b.last - b.first) - (a.last - a.first) || b.total - a.total)[0];
    if (steady) {
      const span = steady.last - steady.first + 1, avg = Math.round(steady.per.reduce((a, v) => a + v, 0) / span);
      const si = Math.round(steady.first + (steady.last - steady.first) * .3);
      ann(steady, si, [`${steady.G.tag}: steady ${avg} waiters`, `= +${M.dur(avg * M.STEP)} per sample, ${steady.first === 0 && steady.last === M.T.length - 1 ? 'whole window' : M.dur(span * M.STEP)}`], [[-14, -46], [20, -40], [-14, -80], [30, 20]]);
    }
    // a convoy among the lines: why there is nothing to kill
    const cv = lines.find(l => l.G && l.G.kind === 'convoy');
    if (cv) {
      const ci = Math.round(cv.first + (cv.last - cv.first) * .6);
      ann(cv, ci, [`${cv.G.tag}: ${cv.G.roots.length} holders take turns`, 'killing one passes the lock on'], [[20, 26], [-20, 26], [20, -40], [-20, -40]]);
    }

    // ---- what-if overlay ----
    const wf = M.el('g', {}, g);
    const svgPt = e => { const p = s.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(s.getScreenCTM().inverse()); };
    let RR = null, k = 0, preset = '';
    function draw() {
      while (wf.firstChild) wf.removeChild(wf.firstChild);
      const c = RR.cum, kx = x.right(k), ky = y(c[k]);
      const saved = c[RR.last] - c[k];
      let d = `M${kx},${ky} `;
      for (let i = k + 1; i <= RR.last; i++) if (RR.per[i]) d += `L${x.left(i)},${y(c[i - 1])} L${x.right(i)},${y(c[i])} `;
      d += `L${x.x1},${y(c[RR.last])} L${x.x1},${ky} Z`;
      M.el('path', { d, fill: RR.color, 'fill-opacity': .16 }, wf);
      M.el('line', { x1: kx, x2: x.x1, y1: ky, y2: ky, stroke: RR.color, 'stroke-width': 2, 'stroke-dasharray': '5 4' }, wf);
      M.el('line', { x1: kx, x2: kx, y1: top, y2: base, stroke: RR.color, 'stroke-width': 1.2, opacity: .8 }, wf);
      const kl = `✕ kill ${RR.G.tag} at ${M.fmt(M.T[k])}`;
      M.el('text', { x: kx + 3 + kl.length * 5.6 > Rx ? kx - 3 : kx + 3, y: top + 9, 'text-anchor': kx + 3 + kl.length * 5.6 > Rx ? 'end' : 'start', class: 'small b', style: `fill:${RR.color};${halo}`, text: kl }, wf);
      if (saved > 0) {
        const mx = (kx + x.x1) / 2, my = (ky + y(c[RR.last])) / 2;
        M.el('text', { x: mx, y: Math.min(ky - 6, my + 4), 'text-anchor': 'middle', class: 'b', style: 'font-size:12px;' + halo, text: `saved ≈ ${M.dur(saved)}` }, wf);
      }
      M.el('text', { x: x.x1 - 3, y: ky - 5 < top + 20 ? ky + 12 : ky - 5, 'text-anchor': 'end', class: 'small muted', style: halo, text: 'counterfactual if killed (estimate)' }, wf);
      kt.textContent = M.fmt(M.T[k]);
      ks.innerHTML = (saved > 0
        ? `→ would have saved <b>≈ ${M.dur(saved)}</b> of ${M.dur(c[RR.last])} blocked session-time <span style="opacity:.7">(estimate)</span>`
        : '→ last observation: nothing to save within the window') + (preset ? ` <span style="opacity:.7">· ${preset}</span>` : '');
    }
    // computed default: the first fan-in jump (Δ ≥ JUMP waiters within JUMP_WIN samples), else onset + 60 s
    function presetFor(l) {
      for (let i = l.first; i <= l.last; i++) {
        let lo = Infinity; for (let j = Math.max(0, i - JUMP_WIN); j < i; j++) lo = Math.min(lo, l.per[j]);
        if (lo === Infinity) lo = 0;
        if (l.per[i] - lo >= JUMP) return { k: i, why: `preset: first fan-in jump (+${l.per[i] - lo} waiters within 30 s)` };
      }
      return { k: Math.min(l.last, l.first + Math.round(60000 / M.STEP)), why: 'preset: onset + 60 s' };
    }
    function setRoot(n) {
      RR = lines[n]; rng.min = RR.first; rng.max = RR.last;
      const p = presetFor(RR); k = p.k; preset = p.why; rng.value = k; draw();
    }
    sel.onchange = () => setRoot(+sel.value);
    rng.oninput = () => { k = +rng.value; preset = ''; draw(); };
    const hit = M.el('rect', { x: L, y: top, width: Rx - L, height: base - top, fill: 'transparent', style: 'cursor:ew-resize' }, g);
    g.insertBefore(hit, linesG);                   // under the line hit areas, so line tooltips still work
    const drag = e => { if (e.type !== 'pointerdown' && !(e.buttons & 1)) return; k = Math.max(RR.first, Math.min(RR.last, x.invert(svgPt(e).x))); rng.value = k; preset = ''; draw(); };
    hit.addEventListener('pointerdown', drag); hit.addEventListener('pointermove', drag);
    linesG.addEventListener('pointerdown', drag); linesG.addEventListener('pointermove', drag);
    const firstKillable = lines.findIndex(l => !l.other && l.G.kind === 'single');
    if (firstKillable >= 0 && firstKillable < 8) { sel.value = firstKillable; setRoot(firstKillable); }
    else { ctl.querySelectorAll('select,input').forEach(n => { n.disabled = true; }); ks.textContent = 'no chain with a single holder in the top lines'; }
  }
});
