MOCK.add({
  id: 'm16',
  group: 'Even wilder',
  title: 'Recurrence spiral — has this happened before, at this time of day?',
  question: 'Is this morning’s blocking a one-off, or does it come back every night, every weekday or every Monday at the same time, and is it the same culprit each time?',
  scores: { value: 3, effort: 3, wild: 3 },
  read: [
    '<b>SIMULATED</b> 14 days of AWR history on an Archimedean spiral. One turn is 24 h, with midnight at the top and time running clockwise. The innermost turn is the oldest day; the outermost is the report’s day and stops at the report end (08:10).',
    'Stroke colour and width show the <b>average blocked sessions per 5-minute bucket</b> (ASH rows × 10 s ÷ 300 s). The thin grey track means no blocking was sampled.',
    'Daily recurrence lines up as <b>radial spokes</b>: the 02:00 nightly batch on every turn, the 12:00 report on weekday turns only, and 08:05 on three turns. The outlined tip is this report’s real fixture window.',
    'The side panel compares the same ±1 h on every day on one shared scale and generates the sentence. Click a bucket to move the probe. Switch the period to 7 days to line up weekdays, or colour by dominant root module.'
  ],
  better: [
    'Answers the DBA’s first follow-up question without running 14 reports: “seen on 3 of 14 days, both earlier ones on Mondays, same root module”.',
    'The weekly period separates weekday-only patterns from daily ones: the 12:00 spoke has a gap at the weekend, and the two Monday 08:05 spikes land on the same angle.',
    'Colouring by dominant root module shows whether a spoke is the same culprit every day, or different culprits that happen to peak at the same busy hour.'
  ],
  cost: [
    'Needs a <b>new optional aggregated query</b>: per-5-minute blocked-row counts by root module and event over <code>DBA_HIST_ACTIVE_SESS_HISTORY</code> for N days. It is read-only but scans N days of AWR ASH, so it needs an opt-in flag and a row cap. Default AWR retention is 8 days; 14 days requires a longer retention.',
    'These are 5-minute averages of 10-s samples, so short spikes are diluted. Sampled is not continuous, and a quiet bucket only means no blocking was sampled.',
    'Spirals distort length: outer turns are longer, so the same duration looks bigger on the outside. Compare angles, not lengths. A job that drifts by a few minutes smears across neighbouring buckets.',
    'An unsampled root (idle in transaction) has no module in ASH. The query has to fall back to the waiters’ event + object, so its “root module” is weaker evidence than it looks.',
    '<b>At ~200 concurrent / 100+ roots:</b> buckets aggregate by root module, so a convoy’s 40 short-lived roots are one module. Colours: this report’s identity-coloured roots + the top 8 modules by buckets dominated, the rest one grey “other”. The hit threshold is capped at 2× the busiest earlier day, so a report day 8× bigger than history still finds the smaller earlier runs; the side panel then clips the report row (“◆ row clipped”).'
  ],
  render(host, M) {
    // ================= data: 14 days × 288 five-minute buckets =================
    const DAY = 86400000, BUCK = 300000, NB = 288, ND = 14, TODAY = ND - 1;
    const fx0 = M.T[0];
    const D0 = Date.UTC(new Date(fx0).getUTCFullYear(), new Date(fx0).getUTCMonth(), new Date(fx0).getUTCDate()) - TODAY * DAY;
    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dow = d => new Date(D0 + d * DAY).getUTCDay();
    const dayLab = d => { const t = new Date(D0 + d * DAY); return `${DOW[t.getUTCDay()]} ${t.getUTCDate()} ${MON[t.getUTCMonth()]}`; };
    const bLab = b => { const m = ((b % NB) + NB) % NB * 5; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
    const isWeekday = d => dow(d) >= 1 && dow(d) <= 5;
    const TX = 'enq: TX - row lock contention';
    const REAL = M.dataset === 'stress' ? 'the stress window' : 'real fixture';

    function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    // hist[d][b] = null (no data: after the report end) | { tot, mods: Map(module→rows), ev: Map(module→event), peak, real }
    const hist = [];
    const bucket = () => ({ tot: 0, mods: new Map(), ev: new Map(), peak: 0, real: false });
    function put(B, mod, ev, rows, peak) { if (rows <= 0) return; B.tot += rows; B.mods.set(mod, (B.mods.get(mod) || 0) + rows); if (!B.ev.has(mod)) B.ev.set(mod, ev); B.peak = Math.max(B.peak, peak); }
    function burst(rnd, day, start, shape, peakAvg, mod, ev) {
      shape.forEach((f, k) => { const b = start + k; if (b < 0 || b >= NB || !day[b]) return; const avg = peakAvg * f; put(day[b], mod, ev, Math.round(avg * 30), Math.max(1, Math.round(avg * (1.3 + rnd() * 0.5)))); });
    }
    // Real fixture buckets (this report's window), grouped by the root's module/action.
    const fxBuckets = new Map();
    M.rows.forEach(r => {
      const b = Math.floor((r.tm - (D0 + TODAY * DAY)) / BUCK);
      if (!fxBuckets.has(b)) fxBuckets.set(b, Object.assign(bucket(), { real: true, perSample: new Map() }));
      const B = fxBuckets.get(b), root = M.rootAt(r.i, r.k), s = M.sessions.get(root), R = M.rootByKey.get(root);
      put(B, R ? R.ma : s ? s.ma : '?', R ? R.ev : r.ev, 1, 0);     // unsampled root → '[event · object]', never a guessed module
      B.perSample.set(r.i, (B.perSample.get(r.i) || 0) + 1);
    });
    fxBuckets.forEach(B => { B.peak = Math.max(...B.perSample.values()); B.firstT = Math.min(...B.perSample.keys()); B.lastT = Math.max(...B.perSample.keys()); });
    const fxFirstB = Math.min(...fxBuckets.keys()), fxLastB = Math.max(...fxBuckets.keys());
    const endB = Math.floor((M.T[M.T.length - 1] - (D0 + TODAY * DAY)) / BUCK);   // last bucket with data today
    // busiest report bucket (default probe) and the report's top root module (by rows)
    let pkB = fxLastB; fxBuckets.forEach((B, b) => { if (B.tot > fxBuckets.get(pkB).tot) pkB = b; });
    const fxMods = new Map(); fxBuckets.forEach(B => B.mods.forEach((v, m) => fxMods.set(m, (fxMods.get(m) || 0) + v)));
    const topMod = [...fxMods.entries()].sort((a, b) => b[1] - a[1])[0][0], topEv = (M.roots[0] && M.roots[0].ev) || TX;
    // SIMULATED story anchors, computed from the calendar (not fixed day offsets): the two most
    // recent Mondays before the report day ran the report's top root module at the same time.
    const lastDow = (w, n) => { const out = []; for (let d = TODAY - 1; d >= 0 && out.length < n; d--) if (dow(d) === w) out.push(d); return out; };
    const MONS = lastDow(1, 2), SAT = lastDow(6, 1)[0];

    for (let d = 0; d < ND; d++) {
      const rnd = mulberry32(1600 + d * 97);
      const day = []; for (let b = 0; b < NB; b++) day.push(d === TODAY && b > endB ? null : bucket());
      for (let b = 0; b < NB; b++) {                                 // background noise
        const h = b / 12, busy = isWeekday(d) && h >= 7 && h < 19;
        if (day[b] && rnd() < (busy ? 0.16 : 0.035)) {
          const mod = ['ETL_LOAD/HOLD_ROW1', 'BULK_INGEST/HOT_BLOCK_WRITER', 'ETL_LOAD/BULK_UPDATE'][Math.floor(rnd() * 3)];
          const rows = 1 + Math.floor(rnd() * 9); put(day[b], mod, mod === 'BULK_INGEST/HOT_BLOCK_WRITER' ? 'buffer busy waits' : TX, rows, 1 + Math.floor(rows / 6));
        }
      }
      // nightly batch around 02:00, every day
      burst(rnd, day, 24 + [-1, 0, 0, 1][Math.floor(rnd() * 4)], [0.75, 1, 0.95, 0.8, 0.6, 0.4, 0.3].slice(0, 4 + Math.floor(rnd() * 3)), 3 + rnd() * 4.5, 'NIGHTLY_BATCH/CHAIN_ROOT', TX);
      // lunchtime report around 12:00, weekdays only
      if (isWeekday(d)) burst(rnd, day, 144 + (rnd() < 0.5 ? 0 : 1), [0.7, 1, 0.8, 0.5].slice(0, 3 + Math.floor(rnd() * 2)), 1.5 + rnd() * 2.5, 'REPORTING/BUILD_CUBE', 'read by other session');
      // the report's top root module on the two previous Mondays, at the report's busiest bucket (today = the real window)
      if (d === MONS[1]) burst(rnd, day, pkB + 1, [0.6, 1, 0.55], 13, topMod, topEv);
      if (d === MONS[0]) burst(rnd, day, pkB, [0.6, 1, 0.55], 19, topMod, topEv);
      // a one-off weekend maintenance TM lock
      if (d === SAT) burst(rnd, day, 270, [0.3, 0.7, 1, 1, 0.9, 0.6, 0.3], 8, 'MAINT_REORG/LOCK_TABLE_EXCL', 'enq: TM - contention');
      if (d === TODAY) fxBuckets.forEach((B, b) => { if (b >= 0 && b < NB) day[b] = B; });
      hist.push(day);
    }
    const avgOf = B => (B ? B.tot * 10 / 300 : 0);
    const domOf = B => { let best = null, bv = 0; if (B) B.mods.forEach((v, k) => { if (v > bv) { bv = v; best = k; } }); return best; };
    const at = g => (g >= 0 && g < ND * NB ? hist[Math.floor(g / NB)][g % NB] : null);

    // ================= colours =================
    const BINS = [0.25, 1, 2, 4, 8, 16];
    const SEQ = ['#f2d46a', '#f0ae45', '#e8873a', '#d9602d', '#c23b2d', '#a52241', '#8b1a5e'];
    const seqColor = v => { let k = 0; while (k < BINS.length && v >= BINS[k]) k++; return SEQ[k]; };
    // Module colours (scale rule: top-N + other). Only modules that are dominant in at least one bucket are
    // drawn, ranked by how many buckets they dominate (then rows). One of this report's identity-coloured roots
    // keeps its colour; the other top TOP_MODS modules get the unused palette colours; the rest share grey.
    const TOP_MODS = 8, OTHER = M.MINOR_GREY;
    const modDom = new Map(), modRows = new Map();
    hist.forEach(day => day.forEach(B => {
      if (!B || !B.tot) return; const m = domOf(B); modDom.set(m, (modDom.get(m) || 0) + 1);
      B.mods.forEach((v, k) => modRows.set(k, (modRows.get(k) || 0) + v));
    }));
    const modRank = [...modDom.keys()].sort((a, b) => modDom.get(b) - modDom.get(a) || modRows.get(b) - modRows.get(a));
    const MODCOL = new Map(), used = new Set();
    modRank.forEach(m => { const R = M.roots.find(r => r.ma === m && !r.minor); if (R && !used.has(R.color)) { MODCOL.set(m, R.color); used.add(R.color); } });
    // (a convoy's many short-lived roots share one module, so the hand-off chain is one colour here)
    const free = M.ROOT_PALETTE.filter(c => !used.has(c));
    modRank.slice(0, TOP_MODS).forEach(m => { if (!MODCOL.has(m) && free.length) MODCOL.set(m, free.shift()); });
    const modColor = mod => MODCOL.get(mod) || OTHER;

    // ================= controls =================
    const st = { period: 'day', color: 'load', probe: pkB };
    const ctl = document.createElement('div'); ctl.className = 'mctl';
    ctl.innerHTML = '<span>one turn =</span><select data-k="period"><option value="day">24 h (daily spiral)</option><option value="week">7 days (weekly spiral)</option></select>' +
      '<span>colour</span><select data-k="color"><option value="load">avg blocked sessions</option><option value="mod">dominant root module</option></select>' +
      '<span>probe</span><b data-k="pv"></b><button type="button" data-k="reset">back to this report</button>' +
      '<span style="margin-left:auto">click the spiral to move the probe</span>';
    host.appendChild(ctl);
    const q = k => ctl.querySelector(`[data-k="${k}"]`);
    q('period').addEventListener('change', () => { st.period = q('period').value; draw(); });
    q('color').addEventListener('change', () => { st.color = q('color').value; draw(); });
    q('reset').addEventListener('click', () => { st.probe = pkB; draw(); });
    const svgHost = document.createElement('div'); host.appendChild(svgHost);

    // ================= drawing =================
    const W = 760, H = 562, CX = 228, CY = 280, R1 = 198;
    function geom() {
      if (st.period === 'day') return { U: ND, r0: 40, u: (d, b) => d + b / NB, inv: u => { const d = Math.floor(u); return [d, Math.floor((u - d) * NB)]; }, maxW: 10.5 };
      const off = (dow(0) + 6) % 7;                                   // days since the Monday before day 0
      const U = Math.ceil((off + ND) / 7);
      return { U, r0: 74, off, u: (d, b) => (d + off + b / NB) / 7, inv: u => { const x = u * 7 - off; const d = Math.floor(x); return [d, Math.floor((x - d) * NB)]; }, maxW: 22 };
    }
    let tipEl = null;
    function showTip(e, html) {
      if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'mtip'; document.body.appendChild(tipEl); }
      if (!html) { tipEl.style.display = 'none'; return; }
      tipEl.innerHTML = html; tipEl.style.display = 'block';
      const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
      let lx = e.clientX + 14, ly = e.clientY + 14;
      if (lx + w > innerWidth - 8) lx = e.clientX - w - 14;
      if (ly + h > innerHeight - 8) ly = e.clientY - h - 14;
      tipEl.style.left = lx + 'px'; tipEl.style.top = ly + 'px';
    }

    function draw() {
      svgHost.innerHTML = '';
      q('pv').textContent = bLab(st.probe);
      const G = geom(), sp = (R1 - G.r0) / G.U;
      const rad = u => G.r0 + u * sp;
      const pt = u => { const a = 2 * Math.PI * (u - Math.floor(u)), r = rad(u); return [CX + r * Math.sin(a), CY - r * Math.cos(a)]; };
      const arcD = (u0, u1, steps) => { let d = ''; for (let k = 0; k <= steps; k++) { const p = pt(u0 + (u1 - u0) * k / steps); d += (k ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); } return d; };
      const s = M.svg(svgHost, W, H);
      const vmax = 32;
      const widthOf = v => 1.3 + (Math.min(G.maxW, sp * 0.92) - 1.3) * Math.sqrt(Math.min(1, v / vmax));

      // title + SIMULATED badge
      M.el('rect', { x: 0, y: 2, width: 74, height: 16, rx: 3, fill: '#b9770e' }, s);
      M.el('text', { x: 37, y: 14, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: 'SIMULATED' }, s);
      M.el('text', { x: 82, y: 14, class: 'b', text: `14 days of AWR ASH history, ${dayLab(0)} – ${dayLab(TODAY)} · one turn = ${st.period === 'day' ? '24 h' : '7 days (Mon at top)'}` }, s);
      M.el('text', { x: 82, y: 28, class: 'small muted', text: `inner turn = oldest · outer turn ends at this report’s end (${bLab(endB + 1)}) · outlined tip = ${REAL}` }, s);

      // hour / weekday ring
      const ring = M.el('g', {}, s);
      if (st.period === 'day') {
        for (let h = 0; h < 24; h++) {
          const a = 2 * Math.PI * h / 24, x = Math.sin(a), y = -Math.cos(a);
          M.el('line', { x1: CX + x * (R1 + 4), y1: CY + y * (R1 + 4), x2: CX + x * (R1 + (h % 3 ? 7 : 10)), y2: CY + y * (R1 + (h % 3 ? 7 : 10)), class: 'axis' }, ring);
          const lr = R1 + 17 + 10 * Math.abs(x);
          if (h % 3 === 0) M.el('text', { x: CX + x * lr, y: CY + y * lr + 3.5, 'text-anchor': 'middle', class: 'tick', text: String(h).padStart(2, '0') + ':00' }, ring);
        }
      } else {
        const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        for (let k = 0; k < 7; k++) {
          const a = 2 * Math.PI * k / 7, am = 2 * Math.PI * (k + 0.5) / 7;
          M.el('line', { x1: CX + Math.sin(a) * (G.r0 - 6), y1: CY - Math.cos(a) * (G.r0 - 6), x2: CX + Math.sin(a) * (R1 + 10), y2: CY - Math.cos(a) * (R1 + 10), class: 'grid' }, ring);
          M.el('text', { x: CX + Math.sin(am) * (R1 + 20), y: CY - Math.cos(am) * (R1 + 20) + 3.5, 'text-anchor': 'middle', class: 'tick', text: names[k] }, ring);
        }
      }
      // base track (whole covered history)
      const uA = G.u(0, 0), uZ = G.u(TODAY, endB + 1);
      M.el('path', { d: arcD(uA, uZ, Math.ceil((uZ - uA) * 360)), fill: 'none', stroke: 'var(--m-line)', 'stroke-width': 1.2 }, s);
      // the real fixture tip: a thin ink outline (ink stroke, then a card-coloured gap, then the data on top)
      const halo = M.el('g', {}, s);
      const uF0 = G.u(TODAY, fxFirstB), uF1 = G.u(TODAY, fxLastB + 1), wF = widthOf(Math.max(...[...fxBuckets.values()].map(avgOf)));
      M.el('path', { d: arcD(uF0, uF1, 10), fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': wF + 5, 'stroke-linecap': 'round' }, halo);
      M.el('path', { d: arcD(uF0, uF1, 10), fill: 'none', stroke: 'var(--m-card)', 'stroke-width': wF + 2.6, 'stroke-linecap': 'round' }, halo);
      // buckets
      const gb = M.el('g', {}, s);
      for (let d = 0; d < ND; d++) for (let b = 0; b < NB; b++) {
        const B = hist[d][b]; if (!B || !B.tot) continue;
        const v = avgOf(B);
        const col = st.color === 'load' ? seqColor(v) : modColor(domOf(B));
        M.el('path', { d: arcD(G.u(d, b), G.u(d, b + 1), st.period === 'day' ? 2 : 1), fill: 'none', stroke: col, 'stroke-width': widthOf(v) }, gb);
      }
      // turn labels (at midnight / Monday 00:00, the top spoke)
      const lab = M.el('g', {}, s);
      if (st.period === 'day') {
        for (let d = 0; d < ND; d++) {
          const y = CY - rad(d) + 3.2;
          M.el('text', { x: CX - 5, y, 'text-anchor': 'end', class: 'small' + (d === TODAY ? ' b' : ' muted'), style: 'paint-order:stroke;stroke:var(--m-card);stroke-width:3px', text: dayLab(d).replace(/ [A-Z][a-z]{2}$/, '') + (d === TODAY ? ' (report)' : '') }, lab);
        }
      } else {
        for (let k = 0; k < G.U; k++) {
          const d = k * 7 - G.off, y = CY - rad(k) + 3.2, t = new Date(D0 + d * DAY);
          M.el('text', { x: CX - 5, y, 'text-anchor': 'end', class: 'small muted', style: 'paint-order:stroke;stroke:var(--m-card);stroke-width:3px', text: `week of ${t.getUTCDate()} ${MON[t.getUTCMonth()]}` }, lab);
        }
      }
      // probe: radial line (daily mode) + rings on the hit days
      const P = probeStats(st.probe);
      if (st.period === 'day') {
        const a = 2 * Math.PI * (st.probe + 0.5) / NB;
        M.el('line', { x1: CX + Math.sin(a) * (G.r0 - 8), y1: CY - Math.cos(a) * (G.r0 - 8), x2: CX + Math.sin(a) * (R1 + 6), y2: CY - Math.cos(a) * (R1 + 6), stroke: 'var(--m-fg)', 'stroke-dasharray': '3 3', opacity: 0.55, 'pointer-events': 'none' }, s);
      }
      P.hits.forEach(d => {
        if (d === TODAY && P.at[d] >= fxFirstB && P.at[d] <= fxLastB) return;   // already outlined as the real fixture
        const p = pt(G.u(d, P.at[d] + 0.5));
        M.el('circle', { cx: p[0], cy: p[1], r: Math.max(6, widthOf(P.val[d]) / 2 + 3), fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': 1.3, 'pointer-events': 'none' }, s);
      });
      // callout for the real fixture tip, parked in the bottom-right corner of the spiral area
      {
        const p = pt((uF0 + uF1) / 2), ex = Math.max(380, Math.min(406, p[0] + 10)), ey = H - 82;
        M.el('line', { x1: p[0], y1: p[1], x2: ex - 2, y2: ey - 4, stroke: 'var(--m-fg)', 'stroke-width': 0.8, 'pointer-events': 'none' }, s);
        const pk = Math.max(...[...fxBuckets.values()].map(B => B.peak));
        M.el('text', { x: ex, y: ey + 4, class: 'small b', text: M.dataset === 'stress' ? 'this report (stress)' : 'this report (real)' }, s);
        M.el('text', { x: ex, y: ey + 16, class: 'small muted', text: `${M.fmt(M.T[0]).slice(0, 5)}–${M.fmt(M.T[M.T.length - 1] + M.STEP).slice(0, 5)}` }, s);
        M.el('text', { x: ex, y: ey + 28, class: 'small muted', text: `peak ${pk} waiting` }, s);
      }

      // legend
      const ly = H - 12;
      if (st.color === 'load') {
        M.el('text', { x: 0, y: ly, class: 'lg', text: 'avg blocked sessions / 5 min' }, s);
        const labs = ['<0.25', '0.25–1', '1–2', '2–4', '4–8', '8–16', '≥16'];
        let x = 150; SEQ.forEach((c, k) => { M.el('rect', { x, y: ly - 9, width: 12, height: 10, rx: 2, fill: c }, s); M.el('text', { x: x + 15, y: ly, class: 'small muted', text: labs[k] }, s); x += 22 + labs[k].length * 5.2; });
        M.el('text', { x: x + 6, y: ly, class: 'small muted', text: 'width ∝ √avg · ◯ = probe hit' }, s);
      } else {
        const mods = new Map(); hist.forEach(day => day.forEach(B => { if (B && B.tot) { const m = domOf(B); mods.set(m, (mods.get(m) || 0) + B.tot); } }));
        const ranked = [...mods.entries()].sort((a, b) => b[1] - a[1]).filter(([m]) => modColor(m) !== OTHER);
        const items = ranked.map(([m]) => ({ color: modColor(m), label: m }));       // every coloured module (≤ TOP_MODS + report roots)
        const nOther = mods.size - ranked.length;
        if (nOther > 0) items.push({ color: OTHER, label: `other (${nOther} module${nOther > 1 ? 's' : ''})` });
        let x = 0, y = ly - 14;
        M.el('text', { x: 0, y: y - 14, class: 'small muted', text: `dominant root module per bucket (this report’s roots keep their identity colours; top ${TOP_MODS} others coloured, rest grey):` }, s);
        items.forEach(it => { const w = 16 + it.label.length * 6.1; if (x + w > W) { x = 0; y += 14; } M.el('rect', { x, y: y - 8, width: 10, height: 10, rx: 2, fill: it.color }, s); M.el('text', { x: x + 13, y: y + 1, class: 'small muted', text: it.label }, s); x += w + 10; });
        if (y + 8 > H) s.setAttribute('viewBox', `0 0 ${W} ${y + 8}`);             // a third legend row grows the chart
      }

      // ---- side panel: same time on previous days ----
      side(s, P);

      // ---- hover + click ----
      const hit = M.el('circle', { cx: CX, cy: CY, r: R1 + 8, fill: 'transparent', style: 'cursor:crosshair' }, s);
      const locate = e => {
        const p0 = s.createSVGPoint(); p0.x = e.clientX; p0.y = e.clientY;
        const p = p0.matrixTransform(s.getScreenCTM().inverse());
        const dx = p.x - CX, dy = p.y - CY, r = Math.hypot(dx, dy);
        let a = Math.atan2(dx, -dy) / (2 * Math.PI); if (a < 0) a += 1;
        const k = Math.round((r - G.r0) / sp - a), u = k + a;
        if (Math.abs(rad(u) - r) > sp / 2 + 1) return null;
        const db = G.inv(u); if (db[0] < 0 || db[0] >= ND) return null;
        return db;
      };
      hit.addEventListener('mousemove', e => {
        const db = locate(e); if (!db) return showTip(e, null);
        const [d, b] = db, B = hist[d][b];
        let html = `<b>${dayLab(d)}</b> · ${bLab(b)}–${bLab(b + 1)}<br>`;
        if (!B) html += 'after this report’s end: no data';
        else if (!B.tot) html += 'no blocking sampled';
        else {
          const m = domOf(B);
          html += `avg <b>${avgOf(B).toFixed(1)}</b> blocked sessions (peak ${B.peak} in one sample)<br>dominant root module <b>${M.esc(m)}</b> · ${M.esc(M.shortEv(B.ev.get(m)))}`;
          const others = [...B.mods.entries()].filter(x => x[0] !== m).sort((x, y) => y[1] - x[1]).slice(0, 2);
          if (others.length) html += '<br><span style="opacity:.75">also: ' + others.map(x => M.esc(x[0]) + ' (' + Math.round(x[1] / B.tot * 100) + '%)').join(', ') + '</span>';
        }
        html += B && B.real ? `<br><b>${REAL}</b> (partial bucket: ${M.fmt(M.T[B.firstT])}–${M.fmt(M.T[B.lastT])})` : '<br><span style="opacity:.7">SIMULATED history</span>';
        showTip(e, html);
      });
      hit.addEventListener('mouseleave', () => showTip(null, null));
      hit.addEventListener('click', e => { const db = locate(e); if (db) { st.probe = db[1]; draw(); } });
    }

    // ---- probe statistics: same ±10 min on every day ----
    function probeStats(pb) {
      const val = [], at0 = [], dom = [], covered = [], hits = [];
      for (let d = 0; d < ND; d++) {
        if (!hist[d][pb]) { val.push(null); at0.push(pb); dom.push(null); continue; }
        covered.push(d);
        let best = -1, bb = pb; const mods = new Map();
        for (let k = -2; k <= 2; k++) {
          const B = at(d * NB + pb + k); if (!B) continue;
          const v = avgOf(B); if (v > best) { best = v; bb = pb + k; }
          B.mods.forEach((r, m) => mods.set(m, (mods.get(m) || 0) + r));
        }
        let dm = null, dv = 0; mods.forEach((r, m) => { if (r > dv) { dv = r; dm = m; } });
        val.push(best); at0.push(bb); dom.push(dm);
      }
      const maxV = Math.max(0, ...covered.map(d => val[d]));
      // threshold relative to the busiest day, but never above 2× the busiest OTHER day: a report day that is
      // 8× bigger than anything before must not hide the earlier, smaller occurrences of the same thing
      const maxO = Math.max(0, ...covered.filter(d => d !== TODAY).map(d => val[d]));
      const thr = Math.max(1, 0.25 * Math.min(maxV, 2 * maxO));
      covered.forEach(d => { if (val[d] >= thr) hits.push(d); });
      return { pb, val, at: at0, dom, covered, hits, thr, maxV, maxO };
    }
    function sentence(P) {
      const win = `${bLab(P.pb - 2)}–${bLab(P.pb + 3)}`, nc = P.covered.length, h = P.hits;
      const name = d => dayLab(d) + (d === TODAY ? ' (this report)' : '');
      const out = [];
      if (!h.length) return [`No bucket at ${win} reaches 1 avg blocked session on any of the ${nc} days with data.`];
      out.push(`Blocking at ${win} (≥ ${P.thr.toFixed(1)} avg blocked sessions in a 5-min bucket) on <b>${h.length} of ${nc}</b> days` +
        (h.length <= 5 ? ': ' + h.map(name).join(', ') + '.' : '.'));
      const dm = new Map(); h.forEach(d => dm.set(P.dom[d], (dm.get(P.dom[d]) || 0) + 1));
      const dms = [...dm.entries()].sort((a, b) => b[1] - a[1]);
      out.push(h.length === 1 ? `Dominant root module: <b>${M.esc(dms[0][0])}</b>.` : dms.length === 1 ? `Same dominant root module on all ${h.length}: <b>${M.esc(dms[0][0])}</b>.` :
        'Dominant root modules: ' + dms.slice(0, 3).map(x => `${M.esc(x[0])} (${x[1]})`).join(', ') + (dms.length > 3 ? ` +${dms.length - 3} more` : '') + '.');
      if (h.indexOf(TODAY) >= 0 && h.length > 1 && P.maxO >= 1 && P.val[TODAY] >= 2 * P.maxO)
        out.push(`This report is <b>${(P.val[TODAY] / P.maxO).toFixed(1)}×</b> the largest earlier value at this time (${P.val[TODAY].toFixed(0)} vs ${P.maxO.toFixed(1)} avg blocked sessions).`);
      const wk = P.covered.filter(isWeekday), we = P.covered.filter(d => !isWeekday(d));
      const prev = h.filter(d => d !== TODAY);
      if (h.length === nc) out.push('A <b>daily</b> pattern: present on every day with data.');
      else if (h.every(isWeekday) && h.length >= 0.8 * wk.length && we.length) out.push(`<b>Weekdays only</b>: ${h.length} of ${wk.length} weekdays, none of ${we.length} weekend days.`);
      else if (h.length === 1 && h[0] === TODAY) out.push(`Not seen at this time on any of the previous ${nc - 1} days: either new behaviour or older than the retained history.`);
      else if (prev.length >= 2 && prev.every(d => dow(d) === dow(prev[0]))) {
        const W0 = FULL[dow(prev[0])], nW = P.covered.filter(d => dow(d) === dow(prev[0]) && d !== TODAY).length;
        out.push(`Earlier occurrences were all on <b>${W0}s</b> (${prev.length} of ${nW} ${W0}s in range)` +
          (h.indexOf(TODAY) >= 0 && dow(TODAY) !== dow(prev[0]) ? `; this report’s day is a ${FULL[dow(TODAY)]}. An extra or moved run? Ask the application team.` : '.'));
      } else if (h.length === 1) out.push(`Seen once (${name(h[0])}).`);
      return out;
    }
    function side(s, P) {
      const x0 = 498, lw = 62, sx = x0 + lw, sw = 150, vx = sx + sw + 6, top = 50, rh = 19.5;
      const g = M.el('g', {}, s);
      M.el('text', { x: x0, y: top - 8, class: 'b', text: `Same time on other days · ${bLab(P.pb - 12)}–${bLab(P.pb + 13)}` }, g);
      // shared scale over the ±1 h window
      const series = []; let vm = 1, vo = 0;
      for (let d = TODAY; d >= 0; d--) {
        const pts = []; for (let k = -12; k <= 12; k++) { const B = at(d * NB + P.pb + k); pts.push(B ? avgOf(B) : null); if (B) { vm = Math.max(vm, avgOf(B)); if (d !== TODAY) vo = Math.max(vo, avgOf(B)); } }
        series.push([d, pts]);
      }
      // the report day can dwarf every earlier day (stress: 154 vs 19): clip it so history stays readable
      const clipAt = vo >= 1 && vm > 2 * vo ? 2 * vo : null, vmAll = vm;
      if (clipAt) vm = clipAt;
      const bx = k => sx + (k + 12.5) / 25 * sw;
      M.el('rect', { x: bx(-2.5), y: top, width: bx(2.5) - bx(-2.5), height: rh * ND, class: 'soft' }, g);
      series.forEach(([d, pts], row) => {
        const y0 = top + row * rh, base = y0 + rh - 3, hh = rh - 5;
        const hitD = P.hits.indexOf(d) >= 0;
        M.el('text', { x: x0, y: base, class: 'small' + (hitD ? ' b' : ' muted'), text: dayLab(d).replace(/ [A-Z][a-z]{2}$/, '') + (d === TODAY ? ' ◆' : '') }, g);
        M.el('line', { x1: sx, x2: sx + sw, y1: base, y2: base, class: 'grid' }, g);
        let dd = '';                                       // one closed area per run of buckets with data
        for (let k = 0; k < pts.length; k++) {
          if (pts[k] == null) continue;
          let e = k; while (e + 1 < pts.length && pts[e + 1] != null) e++;
          dd += `M${bx(k - 12.5).toFixed(1)},${base}`;
          for (let j = k; j <= e; j++) dd += `L${bx(j - 12).toFixed(1)},${(base - Math.min(1, pts[j] / vm) * hh).toFixed(1)}`;
          dd += `L${bx(e - 11.5).toFixed(1)},${base}Z`;
          k = e;
        }
        const realRow = d === TODAY;
        if (dd) M.el('path', { d: dd, fill: hitD ? (st.color === 'mod' ? modColor(P.dom[d]) : seqColor(P.val[d])) : 'var(--m-muted)', 'fill-opacity': hitD ? 0.9 : 0.45, stroke: 'none' }, g);
        if (realRow) for (let k = -12; k <= 12; k++) { const B = at(d * NB + P.pb + k); if (B && B.real) M.el('rect', { x: bx(k - 0.5), y: y0 + 1, width: bx(0.5) - bx(-0.5), height: rh - 3, fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': 1, rx: 1.5 }, g); }
        const v = P.val[d];
        M.el('text', { x: vx, y: base, class: 'small' + (hitD ? ' b' : ' muted'), text: v == null ? 'no data' : v.toFixed(1) }, g);
      });
      M.el('line', { x1: bx(0), x2: bx(0), y1: top - 2, y2: top + rh * ND, stroke: 'var(--m-fg)', 'stroke-dasharray': '2 2', opacity: 0.6 }, g);
      M.el('text', { x: x0, y: top + rh * ND + 11, class: 'small muted', text: clipAt ? `scale 0–${vm.toFixed(0)} (◆ row clipped, max ${vmAll.toFixed(0)}) · band = probe ±10 min`
        : `shared scale 0–${vm.toFixed(0)} · band = probe ±10 min · value = max in band` }, g);
      // generated sentence
      let y = top + rh * ND + 30;
      M.el('text', { x: x0, y, class: 'b', text: 'Has this happened before? (generated)' }, g); y += 14;
      sentence(P).forEach(t => { y = wrapRich(g, x0, y, t, 50, 12.5); y += 3; });
      M.el('text', { x: x0, y: y + 2, class: 'small muted', text: 'Sampled AWR ASH, 5-min averages; quiet = none sampled.' }, g);
    }
    // word wrap supporting <b>…</b> spans (rendered as bold tspans)
    function wrapRich(g, x, y, html, max, lh) {
      const toks = []; html.replace(/<b>(.*?)<\/b>|([^<]+)/g, (m0, b, t) => { (b || t).split(/(\s+)/).forEach(w => { if (w) toks.push({ w: w.replace(/&amp;/g, '&'), b: !!b }); }); return ''; });
      let line = [], len = 0;
      const flush = () => {
        while (line.length && /^\s+$/.test(line[line.length - 1].w)) line.pop();
        if (!line.length) return;
        const t = M.el('text', { x, y, class: 'small' }, g);
        line.forEach(tk => { const sp = M.el('tspan', { text: tk.w }, t); if (tk.b) sp.setAttribute('font-weight', 600); });
        y += lh; line = []; len = 0;
      };
      toks.forEach(tk => {
        if (/^\s+$/.test(tk.w)) { if (line.length) { line.push({ w: ' ', b: false }); len++; } return; }
        if (len + tk.w.length > max && line.length) flush();
        line.push(tk); len += tk.w.length;
      });
      flush();
      return y;
    }
    draw();
  }
});
