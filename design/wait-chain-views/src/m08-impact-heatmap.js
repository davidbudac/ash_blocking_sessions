MOCK.add({
  id: 'm08',
  title: 'Impact heatmap + horizon rows — one row per blocker, built for 2-hour windows',
  question: 'Over a long window with hundreds of sessions, which blockers mattered, when, and do the same ones keep coming back?',
  scores: { value: 3, effort: 2, wild: 1 },
  read: [
    'Rows = sessions that blocked anyone, roots (◆) and mid-chain blockers (↳), sorted by total impact. The bill is on the right. The top <b>15</b> rows are shown; the rest share one <b>“+K more blockers”</b> row.',
    'Cell colour = sessions held downstream (transitive) at that sample, √-scaled.',
    'A <b>hand-off chain</b> (⇄: short-lived holders taking turns on one row or block) is one row, not one row per holder. The brown strip under it changes shade at every hand-off.',
    'The horizon variant (B) folds each row into 2 bands (light = up to half the peak, dark = the upper half laid over it). At 3 px a plain heat strip (C) reads better.',
    'The bottom block is <b>simulated</b>: this window’s rows tiled and jittered over 2 h, only to show the density. Its annotations come from detectors (busiest column; rows with ≥ 4 evenly spaced bursts).'
  ],
  better: [
    'Today’s lanes draw one lane per <i>session</i>. 7 minutes already needs a 40-lane cap plus stacking. A 2-hour window with hundreds of victims cannot be read.',
    'Here the row count is the number of <i>blockers</i>, usually 10–50× fewer than waiters. Hand-off chains and the remainder row bound it further. Horizon folding packs rows about 1.5× tighter again.',
    'Recurrence and correlation (same blocker every 15 min; many blockers lighting up at once) become visible. Neither shows in a per-sample tree.'
  ],
  cost: [
    'Cheap: per-sample <code>downAt()</code> per blocker. ECharts heatmap, or a custom series for the horizon.',
    'Hides <i>who</i> was waiting. Clicking a row would open today’s lanes and tree for that blocker only.',
    'At ~200 concurrent (115 roots): each hand-off chain becomes one row (the stress set’s 40 + 14 holders → 2 rows). Top 15 rows plus one remainder row, whose cells count distinct sessions held by the hidden blockers (not a sum). Label density stays at one label per 17 px (A) / 11 px (B) row.',
    'For the 2 h case the report would need longer windows than today’s 100k-row guard comfortably allows. The data volume is ASH’s, not the chart’s.'
  ],
  render(host, M) {
    const W = 760, L = 214, R = 676, NT = M.T.length;
    const TOPN_OPTS = [10, 15, 30, Infinity];
    let topN = 15;
    const CV_HOLDERS = 3, CV_HANDOFFS = 3, CV_MEAN_HOLD = 6;   // hand-off chain thresholds (shared with m07)
    const CV = ['#6d5440', '#a88b70'];

    // ---- hand-off chains: per-resource holder rotation (resource key as in m07) ----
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
    // resources whose holder sets overlap form one chain (union-find on shared holders)
    const par = new Map(), find = a => { while (par.get(a) !== a) a = par.get(a); return a; };
    cands.forEach(o => par.set(o.lk, o.lk));
    const firstBy = new Map();
    cands.forEach(o => o.holders.forEach(h => { if (firstBy.has(h)) par.set(find(o.lk), find(firstBy.get(h))); else firstBy.set(h, o.lk); }));
    const comps = new Map();
    cands.forEach(o => { const c = find(o.lk); if (!comps.has(c)) comps.set(c, []); comps.get(c).push(o); });
    const cvAt = M.T.map(() => new Map());          // sample -> holderKey -> chain
    const chains = [...comps.values()].map((rs, n) => {
      rs.sort((a, b) => b.rows - a.rows);
      const C = { id: 'cv' + n, res: rs, obj: rs[0].obj || '(unknown object)', holders: new Set(), handoffs: rs.reduce((a, o) => a + o.handoffs, 0) };
      rs.forEach(o => { o.holders.forEach(h => C.holders.add(h)); o.cnt.forEach((c, i) => { if (c) c.forEach((_, h) => cvAt[i].set(h, C)); }); });
      const ma = new Map(); C.holders.forEach(h => { const s = M.sessions.get(h); ma.set(s.ma, (ma.get(s.ma) || 0) + 1); });
      C.ma = [...ma.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return C;
    });

    // ---- units = blocker sessions, or one hand-off chain for all its holders ----
    const units = new Map(), blkAt = M.T.map(() => []);
    for (let i = 0; i < NT; i++) {
      const bks = new Set(); M.at[i].forEach(r => bks.add(r.bk));
      bks.forEach(k => {
        const v = M.downAt(i, k); if (!v) return;
        const C = cvAt[i].get(k), id = C ? C.id : k;
        if (!units.has(id)) units.set(id, C ? { id, chain: C, vals: new Array(NT).fill(0), hold: new Array(NT).fill(null), holdV: new Array(NT).fill(0) }
          : { id, k, vals: new Array(NT).fill(0), isRoot: M.rootByKey.has(k), sObj: M.sessions.get(k) });
        const u = units.get(id); u.vals[i] += v;
        if (C && v > u.holdV[i]) { u.holdV[i] = v; u.hold[i] = k; }
        blkAt[i].push([k, u]);
      });
    }
    const all = [...units.values()];
    all.forEach(u => {
      u.total = u.vals.reduce((a, b) => a + b, 0) * M.STEP; u.peak = Math.max(...u.vals); u.first = u.vals.findIndex(v => v > 0);
    });
    all.sort((a, b) => b.total - a.total || a.first - b.first);

    // RAC: prefix the instance only when the same SID number occurs on more than one instance
    const sidInst = new Map();
    M.sessions.forEach(o => { if (!sidInst.has(o.sid)) sidInst.set(o.sid, new Set()); sidInst.get(o.sid).add(o.inst); });
    const sidLab = k => { const o = M.sessions.get(k); return o ? (sidInst.get(o.sid).size > 1 ? o.inst + ':' + o.sid : String(o.sid)) : k; };
    const nameOf = k => {                           // never-sampled root → [event · object] of its waiters
      const s = M.sessions.get(k), Rt = M.rootByKey.get(k);
      return s.anon && Rt ? Rt.ma : s.ma;
    };
    const labelOf = u => u.chain ? `⇄ ${u.chain.obj} · ${u.chain.holders.size} holders`
      : u.rest ? `+${u.n} more blockers` : `${u.isRoot ? '◆' : '↳'}${sidLab(u.k)} ${nameOf(u.k)}`;
    function downSet(i, k, set) {                   // transitive waiters of k at sample i, cycle-safe
      const st = [k];
      while (st.length) { const b = st.pop(); M.childrenAt(i, b).forEach(c => { if (!set.has(c)) { set.add(c); st.push(c); } }); }
      return set;
    }

    // colour helpers
    const hex2rgb = h => [1, 3, 5].map(o => parseInt(h.slice(o, o + 2), 16));
    const rgb2hex = a => '#' + a.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const mix = (a, b, t) => { const p = hex2rgb(a), q = hex2rgb(b); return rgb2hex(p.map((v, j) => v + (q[j] - v) * t)); };
    const stops = ['#fcd9c4', '#ef6548', '#b2182b', '#5c0a16'];
    const ramp = t => { t = Math.max(0, Math.min(1, t)) * (stops.length - 1); const n = Math.min(stops.length - 2, Math.floor(t)); return mix(stops[n], stops[n + 1], t - n); };
    const B1 = '#f4a582', B2 = '#b2182b';

    // ---- controls + note ----
    const ctl = document.createElement('div'); ctl.className = 'mctl'; host.appendChild(ctl);
    ctl.appendChild(document.createTextNode('Top blockers'));
    const sel = document.createElement('select');
    TOPN_OPTS.forEach(v => { const op = document.createElement('option'); op.value = v; op.textContent = v === Infinity ? 'all' : v; if (v === topN) op.selected = true; sel.appendChild(op); });
    ctl.appendChild(sel);
    const note = document.createElement('span'); ctl.appendChild(note);
    const box = document.createElement('div'); host.appendChild(box);
    sel.onchange = () => { topN = +sel.value; draw(); };

    function draw() {
      while (box.firstChild) box.removeChild(box.firstChild);
      // top-N + one remainder row (never a remainder of one)
      const cut = all.length - topN >= 2 ? topN : all.length;
      const rows = all.slice(0, cut), hidden = all.slice(cut);
      if (hidden.length) {
        const hid = new Set(hidden), vals = new Array(NT).fill(0), top = new Array(NT).fill(null);
        for (let i = 0; i < NT; i++) {
          const set = new Set(); let best = null, bv = 0;
          blkAt[i].forEach(([k, u]) => { if (!hid.has(u)) return; downSet(i, k, set); if (u.vals[i] > bv) { bv = u.vals[i]; best = u; } });
          vals[i] = set.size; top[i] = best;
        }
        rows.push({ rest: true, n: hidden.length, hidden, vals, top, total: vals.reduce((a, b) => a + b, 0) * M.STEP, peak: Math.max(...vals) });
      }
      const maxV = Math.max(...rows.map(r => r.peak));
      const holders = chains.reduce((a, C) => a + C.holders.size, 0);
      note.textContent = `${rows.length - (hidden.length ? 1 : 0)} of ${all.length} blocker rows` +
        (chains.length ? ` · ${chains.length} hand-off chain${chains.length > 1 ? 's' : ''} = ${holders} holders` : '') +
        (hidden.length ? ` · +${hidden.length} in the remainder row` : '');

      const rh = 17, hz = 11;
      const yA = 26, hA = rows.length * rh;
      const yB = yA + hA + 58, hB = rows.length * hz;
      const SIMN = 100, SIMT = 720, sh = 3;
      const yC = yB + hB + 84, hC = SIMN * sh;
      const H = yC + hC + 34;
      const s = M.svg(box, W, H);
      const x = M.timeScale(L, R);
      const svgPt = e => { const p = s.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(s.getScreenCTM().inverse()); };

      const head = (yy, t, sub) => {
        M.el('text', { x: 0, y: yy, class: 'b', text: t }, s);
        if (sub) M.el('text', { x: 0, y: yy + 13, class: 'small muted', text: sub }, s);
      };
      const trunc = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t;
      const handoffStrip = (g, u, y0, h) => {        // one rect per holder run; the shade flips at every hand-off
        let shade = 0, prev = null, run = null;
        const flush = () => { if (run) M.el('rect', { x: x.left(run.i0) + .4, y: y0, width: x.right(run.i1) - x.left(run.i0) - .8, height: h, fill: CV[run.shade] }, g); run = null; };
        u.hold.forEach((k, i) => {
          if (run && (k !== run.k || i !== run.i1 + 1)) flush();
          if (!k) return;
          if (prev && k !== prev) shade = 1 - shade;
          prev = k;
          if (!run) run = { k, i0: i, i1: i, shade }; else run.i1 = i;
        });
        flush();
      };

      // ===== A: heatmap =====
      head(12, 'A · Real window, heatmap', null);
      const kx = R - 150;
      for (let n = 0; n <= 30; n++) M.el('rect', { x: kx + n * 4, y: 3, width: 4.2, height: 9, fill: ramp(n / 30) }, s);
      M.el('text', { x: kx - 4, y: 11, 'text-anchor': 'end', class: 'small muted', text: 'held: 1' }, s);
      M.el('text', { x: kx + 128, y: 11, class: 'small muted', text: maxV }, s);
      M.el('text', { x: W - 2, y: 11, 'text-anchor': 'end', class: 'small muted', text: 'session-time' }, s);
      const gA = M.el('g', {}, s);
      M.timeAxis(gA, x, yA + hA + 2, yA);
      rows.forEach((r, n) => {
        const yy = yA + n * rh;
        if (n % 2 === 0) M.el('rect', { x: L, y: yy, width: R - L, height: rh, class: 'soft', opacity: .55 }, gA);
        if (r.rest) M.el('line', { x1: 0, x2: W, y1: yy + .5, y2: yy + .5, class: 'grid' }, gA);
        M.el('text', { x: 0, y: yy + rh / 2 + 3.5, class: r.rest ? 'small muted' : 'small b', text: trunc(labelOf(r), 36) }, gA);
        const ch = r.chain ? rh - 7 : rh - 3;       // a chain row keeps 3 px for its hand-off strip
        r.vals.forEach((v, i) => {
          if (!v) return;
          M.el('rect', { x: x.left(i) + .4, y: yy + 1.5, width: x.step - .8, height: ch, rx: 1.5, fill: ramp(Math.sqrt(v / maxV)) }, gA);
        });
        if (r.chain) handoffStrip(gA, r, yy + rh - 4.5, 3);
        M.el('text', { x: W - 2, y: yy + rh / 2 + 3.5, 'text-anchor': 'end', class: 'small' + (n === 0 ? ' b' : r.rest ? ' muted' : ''), text: (r.rest ? '≈' : '') + M.dur(r.total) }, gA);
        const hit = M.el('rect', { x: L, y: yy, width: R - L, height: rh, fill: 'transparent' }, gA);
        M.tip(hit, e => {
          const i = x.invert(svgPt(e).x), v = r.vals[i], t = `<b>${M.fmt(M.T[i])}</b> · `;
          if (r.rest) {
            const b = r.top[i];
            return t + `${r.n} lower-impact blockers (each outside the top ${cut})<br>` +
              (v ? `together holding <b>${v}</b> distinct session(s) downstream` + (b ? `<br>largest: ${M.esc(labelOf(b))} (${b.vals[i]})` : '') : 'none of them seen blocking at this sample');
          }
          if (r.chain) {
            const k = r.hold[i], hs = k && M.sessions.get(k), a = k && M.activityAt(i, k);
            return t + `hand-off chain on <b>${M.esc(r.chain.obj)}</b> (${r.chain.res.length} resource${r.chain.res.length > 1 ? 's' : ''})<br>` +
              `${r.chain.holders.size} holders (mostly ${M.esc(r.chain.ma)}), ${r.chain.handoffs} hand-offs<br>` +
              (v ? `holding <b>${v}</b> session(s) downstream<br>holder now: ${sidLab(k)} ${M.esc(hs.ma)} — ${M.esc(a ? a.text : '')}` : 'not seen blocking at this sample');
          }
          const a = M.activityAt(i, r.k);
          return t + `${r.isRoot ? 'root' : 'mid-chain'} blocker <b>${sidLab(r.k)}</b> ${M.esc(nameOf(r.k))}<br>` +
            (v ? `holding <b>${v}</b> session(s) downstream (${M.childrenAt(i, r.k).length} direct)<br>holder: ${M.esc(a ? a.text : '')}` : 'not seen blocking at this sample');
        });
      });

      // ===== B: horizon, same rows =====
      head(yB - 20, 'B · Same rows as 2-band horizon charts (11 px per row)', null);
      M.legend(s, R - 196, yB - 24, [{ color: B1, label: '≤ ½ peak' }, { color: B2, label: '> ½ peak (folded)' }]);
      const gB = M.el('g', {}, s);
      const horizon = (g, vals, y0, h, xs, maxv) => {
        // two folded bands, √-scaled, drawn as step areas from the row baseline
        let d1 = '', d2 = '';
        vals.forEach((v, i) => {
          if (!v) return;
          const t = Math.sqrt(v / maxv);
          const a = Math.min(t, .5) * 2 * h, b = Math.max(0, t - .5) * 2 * h;
          const x0 = xs.l(i), w = xs.w;
          d1 += `M${x0},${y0 + h}h${w}v${-a}h${-w}Z`;
          if (b > 0) d2 += `M${x0},${y0 + h}h${w}v${-b}h${-w}Z`;
        });
        if (d1) M.el('path', { d: d1, fill: B1 }, g);
        if (d2) M.el('path', { d: d2, fill: B2 }, g);
      };
      M.timeAxis(gB, x, yB + hB + 2, yB);
      rows.forEach((r, n) => {
        const yy = yB + n * hz;
        M.el('text', { x: 0, y: yy + hz - 1.5, class: r.rest ? 'small muted' : 'small', style: 'font-size:9.5px', text: trunc(labelOf(r), 36) }, gB);
        M.el('line', { x1: L, x2: R, y1: yy + hz, y2: yy + hz, class: 'grid', opacity: .6 }, gB);
        horizon(gB, r.vals, yy + .5, hz - 1, { l: i => x.left(i), w: x.step }, maxV);
      });

      // ===== C: simulated 2-hour window =====
      let seed = 42;
      const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const tpls = all.map(r => { const nz = r.vals.map((v, i) => v ? i : -1).filter(i => i >= 0); return r.vals.slice(nz[0], nz[nz.length - 1] + 1); });
      const sim = [];
      for (let j = 0; j < SIMN; j++) {
        const vals = new Array(SIMT).fill(0);
        const tpl = tpls[Math.floor(rnd() * tpls.length)];
        const stretch = 1 + Math.floor(rnd() * 3), amp = .2 + rnd() * rnd() * 1.6;
        const len = tpl.length * stretch;
        const recurring = rnd() < .14;
        const incident = !recurring && rnd() < .22;       // correlated burst somewhere in the window
        let start = incident ? 400 + Math.floor((rnd() - .5) * 24) : Math.floor(rnd() * Math.max(1, SIMT - len));
        const reps = recurring ? 8 : 1, period = 90;          // every 15 min
        for (let rp = 0; rp < reps; rp++) {
          const st = recurring ? (start % period) + rp * period : start;
          for (let q = 0; q < len && st + q < SIMT; q++) {
            const v = Math.round(tpl[Math.floor(q / stretch)] * (recurring ? Math.min(amp, .8) : amp) * (incident ? 1.6 : 1));
            vals[st + q] = Math.max(vals[st + q], v);
          }
        }
        sim.push({ vals, total: vals.reduce((a, b) => a + b, 0), peak: Math.max(...vals) });
      }
      sim.sort((a, b) => b.total - a.total);
      const simMax = Math.max(...sim.map(r => r.peak));
      const lanesNeeded = sim.reduce((a, r) => a + r.peak, 0);
      head(yC - 42, 'C · SIMULATED 2-hour window: 100 blockers × 720 samples as 3 px heat strips', `This window’s rows tiled and jittered, not real data. The lanes view would need ≈${lanesNeeded} waiter lanes (≈${Math.round(lanesNeeded * 16 / 100) * 100} px).`);
      const t0 = Date.UTC(2026, 4, 20, 8, 0, 0);
      const xs = M.lin(0, SIMT, L, R), sw = (R - L) / SIMT;
      const gC = M.el('g', {}, s);
      M.el('rect', { x: L, y: yC, width: R - L, height: hC, fill: 'none', class: 'stroke-ink', 'stroke-opacity': .15 }, gC);
      // 3 px rows are too thin for folded bands: plain heat strips, quantised into 8 colour buckets (8 paths total)
      const NB = 8, bucket = new Array(NB).fill('');
      sim.forEach((r, n) => r.vals.forEach((v, i) => {
        if (!v) return;
        const b = Math.min(NB - 1, Math.floor(Math.sqrt(v / simMax) * NB));
        bucket[b] += `M${xs(i).toFixed(2)},${yC + n * sh}h${(sw + .05).toFixed(2)}v${sh - .4}h${-(sw + .05).toFixed(2)}Z`;
      }));
      bucket.forEach((d, b) => { if (d) M.el('path', { d, fill: ramp(.12 + .88 * (b + .5) / NB) }, gC); });
      M.el('line', { x1: L, x2: R, y1: yC + hC + 2, y2: yC + hC + 2, class: 'axis' }, gC);
      for (let m = 0; m <= 120; m += 15) {
        const px = xs(m * 6);
        M.el('line', { x1: px, x2: px, y1: yC + hC + 2, y2: yC + hC + 6, class: 'axis' }, gC);
        M.el('text', { x: px, y: yC + hC + 17, 'text-anchor': 'middle', class: 'tick', text: M.fmtHM(t0 + m * 60000) }, gC);
      }
      // the same row cap at 2 h: labelled rows above the line, everything below → one remainder row
      const simCut = Math.min(SIMN, topN);
      if (simCut < SIMN) {
        const cut = simCut, cy = yC + cut * sh;
        M.el('line', { x1: L, x2: R + 4, y1: cy, y2: cy, class: 'stroke-ink', 'stroke-dasharray': '3 3', 'stroke-opacity': .45 }, gC);
        M.el('text', { x: R + 8, y: cy - 3, class: 'small muted', text: `↑ top ${cut} rows` }, gC);
        M.el('text', { x: R + 8, y: cy + 10, class: 'small muted', text: `↓ +${SIMN - cut} → 1 row` }, gC);
      }
      // detector 1: the column where most rows are active (±3 samples) = one incident hitting many blockers
      const act = new Array(SIMT).fill(0);
      sim.forEach(r => r.vals.forEach((v, i) => { if (v) act[i]++; }));
      const sm = act.map((_, i) => { let a = 0; for (let d = -3; d <= 3; d++) a += act[i + d] || 0; return a / 7; });
      const med = sm.slice().sort((a, b) => a - b)[SIMT >> 1], si = sm.indexOf(Math.max(...sm));
      if (sm[si] >= 2 * Math.max(1, med)) {
        const ax = xs(si);
        M.el('line', { x1: ax, x2: ax, y1: yC - 4, y2: yC + hC, stroke: 'var(--m-fg)', 'stroke-dasharray': '2 3', opacity: .5 }, gC);
        const lab = `vertical stripe = one incident hitting ${Math.round(sm[si])} blockers`, right = ax + 4 + lab.length * 5.6 > W;
        M.el('text', { x: right ? ax - 4 : ax + 4, y: yC - 6, 'text-anchor': right ? 'end' : 'start', class: 'small b', text: lab }, gC);
      }
      // detector 2: a row with ≥ 4 bursts whose start gaps vary < 15 % = recurring job
      let rec = -1, per = 0;
      sim.some((r, n) => {
        const st = r.vals.map((v, i) => v && !r.vals[i - 1] ? i : -1).filter(i => i >= 0);
        if (st.length < 4) return false;
        const gaps = st.slice(1).map((v, k) => v - st[k]), mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
        const sd = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) * (b - mean), 0) / gaps.length);
        if (sd / mean < .15) { rec = n; per = mean; return true; }
        return false;
      });
      if (rec >= 0) {
        const ry = yC + rec * sh + 2;
        M.el('path', { d: `M${L - 6},${ry + 14} L${L - 1},${ry}`, fill: 'none', class: 'stroke-ink', 'stroke-width': .8, opacity: .5 }, gC);
        M.el('text', { x: L - 8, y: ry + 24, 'text-anchor': 'end', class: 'small muted', text: `dashes every ${Math.round(per * 10 / 60)} min` }, gC);
        M.el('text', { x: L - 8, y: ry + 36, 'text-anchor': 'end', class: 'small muted', text: '= recurring job' }, gC);
      }
    }
    draw();
  }
});
