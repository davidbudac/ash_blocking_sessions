MOCK.add({
  id: 'm15',
  group: 'Even wilder',
  title: 'Topology recurrence plot — time × time similarity of the blocking graph',
  question: 'Is the blocking structure stable, changing in phases or cycling, and when does an earlier configuration come back?',
  scores: { value: 2, effort: 2, wild: 3 },
  read: [
    'Both axes are time. Cell (i, j) is the <b>weighted Jaccard similarity</b> of the blocking edges seen at i and at j: Σ min(w) ÷ Σ max(w) over waiter → holder edges. Strong colour means the two moments had the same blocking. The diagonal is always 1.',
    '<b>Square blocks on the diagonal</b> are stable phases. A boundary is drawn where a sample’s similarity to its phase so far drops below θ. The band on each axis gives the phase class (the same letter means the same configuration again) and is coloured by the phase’s dominant root or holder.',
    '<b>Off-diagonal blocks</b> are recurrence. In A (real fixture) nothing repeats exactly; after 08:08 the graph only partly returns to its pre-08:05 shape. In B (<b>SIMULATED</b> 6 h) the 15-minute batch draws a checkerboard, and the one-off incident sits alone on the diagonal.',
    'Hover a cell to see both times and the edges in common, only in i and only in j. Click a cell to pin that diff below the chart. The strip under each matrix is the boundary test against θ.'
  ],
  better: [
    'Answers “have we seen this before?” within the window without comparing 40 trees by eye. A repeat is an off-diagonal square, a regime change is a block border, and gradual drift is a block that fades away from the diagonal.',
    'The edge-granularity switch carries the main lesson. With <i>session</i> edges the batch never recurs, because every run is a new SID. With <i>role</i> edges (module/action on both ends) it recurs 14 times on the old background and 9 more on the new one. Recurrence is a property of roles, not SIDs.',
    'It scales where lanes stop being readable: 6 h at one cell per minute is a single 360 × 360 canvas.'
  ],
  cost: [
    '<b>Learning curve:</b> most DBAs have never read a recurrence plot, so it needs a legend paragraph. It shows where to look, not the root cause; the tree has to stay one click away.',
    'Similarity is between <b>sampled</b> topologies. Two similar cells mean the same roles were seen blocking in the same way. That does not make it the same transaction, and it does not mean blocking was continuous in between.',
    'The result depends on the edge key, the weighting (count / √count / presence), θ and the minimum phase length. √count stops a 40-waiter fan-in from drowning the small chains, but it is a choice the UI must show.',
    'O(n²) cells: fine up to about 720. Longer windows need coarser cells (B averages 6 samples per minute), which blurs sub-minute changes.',
    '<b>At ~200 concurrent:</b> the matrix is one image (alpha masks, no per-cell elements). In “holder session” mode a <b>hand-off chain</b> (same-role holders between which waiters re-parent) is ONE holder ⇄, so a convoy passing the row every sample stays one phase (stress set: 23 → 9 phases). The side list shows the 7 longest phases + “+K shorter”, at most 4 findings, and diffs the top 7 edges + “+N more (Σ weight)”.'
  ],
  render(host, M) {
    const RP = M.ROOT_PALETTE;
    const docEl = document.documentElement;
    const tok = n => getComputedStyle(docEl).getPropertyValue(n).trim();

    // ================= similarity / phase machinery (shared by both panels) =================
    const add = (m, k, w) => m.set(k, (m.get(k) || 0) + w);
    const XF = { count: v => v, sqrt: v => Math.sqrt(v), presence: v => (v > 0 ? 1 : 0) };
    function xform(m, wm) { const o = new Map(); m.forEach((v, k) => o.set(k, XF[wm](v))); return o; }
    // weighted Jaccard: Σmin / Σmax; null when both sides are empty (no blocking at either time)
    function wjac(A, B) {
      let mn = 0, mx = 0;
      A.forEach((a, k) => { const b = B.get(k) || 0; mn += Math.min(a, b); mx += Math.max(a, b); });
      B.forEach((b, k) => { if (!A.has(k)) mx += b; });
      return mx ? mn / mx : null;
    }
    function simMatrix(vs) {
      const n = vs.length, S = new Float32Array(n * n);
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
        const s = wjac(vs[i], vs[j]); const v = s == null ? NaN : s; S[i * n + j] = v; S[j * n + i] = v;
      }
      return S;
    }
    function blockMean(S, n, P, Q) {
      let s = 0, c = 0;
      for (let i = P.a; i <= P.b; i++) for (let j = Q.a; j <= Q.b; j++) { const v = S[i * n + j]; if (v === v) { s += v; c++; } }
      return c ? s / c : 0;
    }
    function centroid(vs, a, b) { const o = new Map(); for (let i = a; i <= b; i++) vs[i].forEach((v, k) => add(o, k, v / (b - a + 1))); return o; }
    // Boundary where sim(v_i, reference) < theta. Reference = previous cell, or the running
    // centroid of the current phase ("phase so far", catches gradual ramps). Then phases
    // shorter than minLen are merged into the more similar neighbour.
    function segment(vs, S, theta, ref, minLen) {
      const n = vs.length, test = new Array(n).fill(null);
      let ph = [], a = 0, sum = new Map(), cnt = 0;
      const push = v => { v.forEach((w, k) => add(sum, k, w)); cnt++; };
      if (n) push(vs[0]);
      for (let i = 1; i < n; i++) {
        let r;
        if (ref === 'prev') r = vs[i - 1];
        else { r = new Map(); sum.forEach((w, k) => r.set(k, w / cnt)); }
        const s = wjac(vs[i], r); test[i] = s;
        if (s != null && s < theta) { ph.push({ a, b: i - 1 }); a = i; sum = new Map(); cnt = 0; }
        push(vs[i]);
      }
      if (n) ph.push({ a, b: n - 1 });
      let guard = 0;
      while (ph.length > 1 && guard++ < 1000) {
        const k = ph.findIndex(p => p.b - p.a + 1 < minLen); if (k < 0) break;
        const p = ph[k];
        const sp = k > 0 ? blockMean(S, n, p, ph[k - 1]) : -1, sn = k < ph.length - 1 ? blockMean(S, n, p, ph[k + 1]) : -1;
        if (sp >= sn) { ph[k - 1].b = p.b; ph.splice(k, 1); } else { ph[k + 1].a = p.a; ph.splice(k, 1); }
      }
      return { ph, test };
    }
    // Phase classes: a phase joins the first-seen class whose founding phase it resembles
    // (block-mean similarity >= thetaC); otherwise it founds a new class (next letter).
    function classify(ph, S, n, thetaC) {
      const cls = [];
      ph.forEach(p => {
        let best = -1, bs = -1;
        cls.forEach((c, ci) => { const s = blockMean(S, n, p, c.first); if (s > bs) { bs = s; best = ci; } });
        if (best >= 0 && bs >= thetaC) { p.cls = best; cls[best].members.push(p); }
        else { p.cls = cls.length; cls.push({ first: p, members: [p], letter: cls.length < 26 ? String.fromCharCode(65 + cls.length) : '#' + cls.length }); }
      });
      return cls;
    }
    function dominant(cent, meta) {               // heaviest holder in a centroid
      const byH = new Map(); cent.forEach((w, k) => { const m = meta.get(k); if (m) add(byH, m.holder, w); });
      let best = null, bw = -1; byH.forEach((w, h) => { if (w > bw) { bw = w; best = h; } });
      let color = '#9aa5b1'; meta.forEach(m => { if (m.holder === best) color = m.color; });
      return { holder: best || '—', color };
    }
    function topEdge(cent) { let best = null, bw = -1; cent.forEach((w, k) => { if (w > bw) { bw = w; best = k; } }); return best || '—'; }
    function diffEdges(A, B) {
      const both = [], onlyA = [], onlyB = [];
      A.forEach((a, k) => { if (B.has(k)) both.push([k, a, B.get(k)]); else onlyA.push([k, a]); });
      B.forEach((b, k) => { if (!A.has(k)) onlyB.push([k, b]); });
      const by = (p, q) => (q[q.length - 1] - p[p.length - 1]);
      both.sort((p, q) => (q[1] + q[2]) - (p[1] + p[2])); onlyA.sort(by); onlyB.sort(by);
      return { both, onlyA, onlyB };
    }
    const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const fmtW = w => (Math.abs(w - Math.round(w)) < 0.05 ? String(Math.round(w)) : w.toFixed(1));
    const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

    // ---------- tooltip (own element, so it can hide outside the matrix) ----------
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
    const hideTip = () => { if (tipEl) tipEl.style.display = 'none'; };

    function tipHtml(P, i, j) {
      const s = P.S[i * P.n + j], d = diffEdges(P.raw[i], P.raw[j]);
      const li = (arr, sign) => arr.slice(0, 3).map(x => `${sign} ${M.esc(clip(x[0], 58))} <span style="opacity:.7">${P.wl(x[x.length - 1])}</span>`).join('<br>') +
        (arr.length > 3 ? `<br><span style="opacity:.7">… +${arr.length - 3} more (Σ ${P.wl(arr.slice(3).reduce((a, x) => a + x[x.length - 1], 0))})</span>` : '');
      return `<b>${P.fmtT(i)}</b> × <b>${P.fmtT(j)}</b> · similarity <b>${s === s ? s.toFixed(2) : 'n/a (no blocking at either)'}</b>` +
        `<br>in common <b>${d.both.length}</b> · only at ${P.fmtT(i)}: <b>${d.onlyA.length}</b> · only at ${P.fmtT(j)}: <b>${d.onlyB.length}</b>` +
        (d.onlyA.length ? `<br><span style="opacity:.75">only at ${P.fmtT(i)}:</span><br>${li(d.onlyA, '−')}` : '') +
        (d.onlyB.length ? `<br><span style="opacity:.75">only at ${P.fmtT(j)}:</span><br>${li(d.onlyB, '+')}` : '') +
        (P.simulated ? '<br><span style="opacity:.7">SIMULATED data</span>' : '');
    }
    function fillDiff(box, P, i, j) {
      const s = P.S[i * P.n + j], d = diffEdges(P.raw[i], P.raw[j]);
      const list = (arr, idx) => arr.length ? '<ul style="margin:2px 0 0;padding-left:16px">' + arr.slice(0, 7).map(x =>
        `<li><span style="font-family:var(--m-mono);font-size:11px">${M.esc(clip(x[0], 64))}</span> ${P.wl(x[idx])}</li>`).join('') +
        (arr.length > 7 ? `<li style="list-style:none;color:var(--m-muted)">+${arr.length - 7} more edges (Σ ${P.wl(arr.slice(7).reduce((a, x) => a + x[idx], 0))})</li>` : '') + '</ul>' : '<div style="color:var(--m-muted)">—</div>';
      box.innerHTML =
        `<div style="margin-bottom:4px"><b>Pinned:</b> ${P.fmtT(i)} vs ${P.fmtT(j)} · similarity <b>${s === s ? s.toFixed(2) : 'n/a'}</b> · ` +
        `${d.both.length} edge(s) in common, ${d.onlyA.length} only at ${P.fmtT(i)}, ${d.onlyB.length} only at ${P.fmtT(j)}` +
        (P.simulated ? ' · <b>SIMULATED</b>' : '') + `</div>` +
        `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:4px 16px">` +
        `<div><b style="color:var(--m-muted)">− only at ${P.fmtT(i)}</b>${list(d.onlyA, 1)}</div>` +
        `<div><b style="color:var(--m-muted)">+ only at ${P.fmtT(j)}</b>${list(d.onlyB, 1)}</div>` +
        `<div><b style="color:var(--m-muted)">in both (weight at j)</b>${list(d.both, 2)}</div></div>`;
    }

    function controlRow(label, onChange, defaults) {
      const ctl = document.createElement('div'); ctl.className = 'mctl';
      ctl.innerHTML = `<b style="color:var(--m-fg)">${label}</b>` +
        `<span>edges</span><select data-k="mode"><option value="role">roles: holder module/action ← waiter module/action</option>` +
        `<option value="holder">holder session ← waiter module/action</option><option value="exact">sessions: waiter → holder (exact)</option></select>` +
        `<span>weight</span><select data-k="w"><option value="sqrt">√count</option><option value="count">count</option><option value="presence">presence</option></select>` +
        `<span>boundary vs</span><select data-k="ref"><option value="phase">phase so far</option><option value="prev">previous cell</option></select>` +
        `<span>θ</span><input data-k="th" type="range" min="0.3" max="0.9" step="0.05" style="flex:0 1 110px"><b data-k="thv"></b>`;
      const q = k => ctl.querySelector(`[data-k="${k}"]`);
      q('mode').value = defaults.mode; q('w').value = defaults.w; q('ref').value = defaults.ref; q('th').value = defaults.th;
      const st = () => ({ mode: q('mode').value, w: q('w').value, ref: q('ref').value, th: +q('th').value });
      const fire = () => { q('thv').textContent = (+q('th').value).toFixed(2); onChange(st()); };
      ['mode', 'w', 'ref'].forEach(k => q(k).addEventListener('change', fire)); q('th').addEventListener('input', fire);
      q('thv').textContent = (+defaults.th).toFixed(2);
      return { ctl, st };
    }

    // Build a panel model from raw per-cell edge maps (raw = displayed counts/averages).
    function buildModel(rawFn, opts, fmtT, simulated) {
      const meta = new Map();
      const raw = rawFn(opts.mode, meta);
      const vs = raw.map(m => xform(m, opts.w));
      const n = vs.length, S = simMatrix(vs);
      const seg = segment(vs, S, opts.th, opts.ref, 2);
      const cls = classify(seg.ph, S, n, opts.th);
      seg.ph.forEach(p => { p.cent = centroid(vs, p.a, p.b); p.rawCent = centroid(raw, p.a, p.b); p.dom = dominant(p.cent, meta); });
      cls.forEach(c => { c.dom = c.first.dom; c.top = topEdge(c.first.rawCent); });
      // weight label: per-sample counts for real samples, mean waiters per sample for 1-minute cells
      const wl = simulated ? (w => 'avg ' + fmtW(w)) : (w => '×' + fmtW(w));
      return { raw, vs, n, S, ph: seg.ph, test: seg.test, cls, meta, fmtT, simulated, opts, wl };
    }

    // ======================================================================
    // Panel A — real fixture, one cell per ASH sample (SVG)
    // ======================================================================
    // ---- hand-off chains (scale rule: a convoy is one thing) ----
    // Root sessions grouped by role (module/action, or "not sampled", + event + object). A group whose
    // waiters are seen re-parenting from one member to another (≥ 2 hand-offs) is a hand-off chain:
    // in "holder session" mode all its members share ONE holder key, so a convoy that passes the row
    // from session to session every sample stays one configuration instead of a new phase per hand-off.
    const handoff = (function () {
      const gm = new Map();
      M.roots.forEach(R => {
        const key = (R.anon ? '∅' : R.ma) + '|' + R.ev + '|' + R.obj;
        if (!gm.has(key)) gm.set(key, { key, ma: R.ma, members: [], set: new Set(), sessionMs: 0, color: R.color, rank: R.rank });
        const G = gm.get(key); G.members.push(R); G.set.add(R.k); G.sessionMs += R.sessionMs;
        if (R.rank < G.rank) { G.rank = R.rank; G.color = R.color; }
      });
      const of = new Map(), chains = [];
      gm.forEach(G => {
        if (G.members.length < 2) return;
        let hand = 0;
        for (let i = 1; i < M.T.length && hand < 2; i++) for (const r of M.at[i].values()) {
          if (!G.set.has(r.bk)) continue;
          const p = M.at[i - 1].get(r.k);
          if (p && p.bk !== r.bk && G.set.has(p.bk)) { hand++; break; }
        }
        if (hand < 2) return;
        G.label = `⇄ ${G.ma} ×${G.members.length}`;
        chains.push(G); G.set.forEach(k => of.set(k, G));
      });
      chains.sort((a, b) => b.sessionMs - a.sessionMs);
      return { of, chains };
    })();
    // Unidentified holder (never sampled → no b* identity): name it by what its waiters wait on.
    const holderMa = (hs, r) => hs.anon ? `[${M.shortEv(r.ev)} · ${r.obj}]` : hs.ma;
    function fixtureRaw(mode, meta) {
      return M.T.map((_, i) => {
        const m = new Map();
        M.at[i].forEach(r => {
          const ws = M.sessions.get(r.k), hs = M.sessions.get(r.bk), hma = holderMa(hs, r), ch = handoff.of.get(r.bk);
          let k, holder;
          if (mode === 'exact') { k = `${ws.sid} ${ws.ma} → ${hs.sid}`; holder = hs.sid + ' ' + hma; }
          else if (mode === 'holder') { holder = ch ? ch.label : hs.sid + ' ' + hma; k = `${holder} ← ${ws.ma}`; }
          else { k = `${hma} ← ${ws.ma} · ${M.shortEv(r.ev)}`; holder = hma; }
          add(m, k, 1);
          if (!meta.has(k)) { const R = M.rootByKey.get(M.rootAt(i, r.k)); meta.set(k, { holder, color: ch && mode === 'holder' ? ch.color : R ? R.color : '#9aa5b1' }); }
        });
        return m;
      });
    }

    const boxA = document.createElement('div'); host.appendChild(boxA);
    const diffA = document.createElement('div');
    diffA.style.cssText = 'font-size:12px;border:1px solid var(--m-line);border-radius:8px;padding:6px 10px;margin:4px 0 16px;background:var(--m-soft)';
    let pinA = null;
    const ctlA = controlRow(M.dataset === 'stress' ? 'A · stress window' : 'A · real fixture', st => drawA(st), { mode: 'holder', w: 'sqrt', ref: 'phase', th: 0.6 });
    boxA.appendChild(ctlA.ctl);
    const svgHostA = document.createElement('div'); boxA.appendChild(svgHostA); boxA.appendChild(diffA);

    const realLabel = M.dataset === 'stress' ? 'stress window (synthetic)' : 'real fixture';
    const PH_MAX = 7, FIND_MAX = 4;                       // right-column caps (scale rule: no unbounded lists)
    let maskN = 0;
    // n×n alpha mask as a PNG data URL (one <image> instead of n² <rect>s; colours stay CSS variables)
    function alphaURL(n, alphaAt) {
      const cv = document.createElement('canvas'); cv.width = n; cv.height = n;
      const cx = cv.getContext('2d'), im = cx.createImageData(n, n);
      for (let p = 0; p < n * n; p++) { const a = alphaAt(p); im.data[p * 4] = im.data[p * 4 + 1] = im.data[p * 4 + 2] = 255; im.data[p * 4 + 3] = a; }
      cx.putImageData(im, 0, 0); return cv.toDataURL('image/png');
    }
    function drawA(opts) {
      svgHostA.innerHTML = '';
      const P = buildModel(fixtureRaw, opts, i => M.fmt(M.T[i]), false);
      const n = P.n, W = 760, x0 = 62, y0 = 50, side = 360, c = side / n, stripY = y0 + side + 40, stripH = 34;
      let H = stripY + stripH + 22;
      const s = M.svg(svgHostA, W, H);
      const spanMs = M.T[n - 1] + M.STEP - M.T[0];
      M.el('text', { x: 0, y: 13, class: 'b', text: `A · ${realLabel} — ${n} ASH samples × ${n} samples (one cell = one pair of ${M.STEP / 1000}-s samples)` }, s);
      // background + cells: two alpha masks (similarity → accent, "no blocking at either" → soft)
      M.el('rect', { x: x0, y: y0, width: side, height: side, fill: 'var(--m-card)', stroke: 'var(--m-line)' }, s);
      const defs = s.querySelector('defs') || M.el('defs', {}, s), id = 'm15a' + (++maskN);
      const mask = (mid, url) => {
        const mk = M.el('mask', { id: mid, maskUnits: 'userSpaceOnUse', x: x0, y: y0, width: side, height: side, style: 'mask-type:alpha' }, defs);
        M.el('image', { href: url, x: x0, y: y0, width: side, height: side, preserveAspectRatio: 'none', style: 'image-rendering:pixelated' }, mk);
      };
      mask(id + 's', alphaURL(n, p => { const v = P.S[p]; return v === v ? Math.round(255 * Math.pow(v, 0.8)) : 0; }));
      mask(id + 'n', alphaURL(n, p => (P.S[p] === P.S[p] ? 0 : 255)));
      M.el('rect', { x: x0, y: y0, width: side, height: side, fill: 'var(--m-soft)', mask: `url(#${id}n)` }, s);
      M.el('rect', { x: x0, y: y0, width: side, height: side, fill: 'var(--m-accent)', mask: `url(#${id}s)` }, s);
      // phase boundaries + bands (top and left), coloured by the phase's dominant root/holder
      P.ph.forEach((p, pi) => {
        const a = x0 + p.a * c, b = x0 + (p.b + 1) * c, ay = y0 + p.a * c, by = y0 + (p.b + 1) * c;
        if (pi && P.ph.length <= 12) {                 // dashed cross lines only while they stay sparse
          M.el('line', { x1: a, x2: a, y1: y0, y2: y0 + side, stroke: 'var(--m-fg)', 'stroke-width': 0.8, 'stroke-dasharray': '3 2', opacity: 0.55 }, s);
          M.el('line', { x1: x0, x2: x0 + side, y1: ay, y2: ay, stroke: 'var(--m-fg)', 'stroke-width': 0.8, 'stroke-dasharray': '3 2', opacity: 0.55 }, s);
        }
        const L = P.cls[p.cls].letter;
        M.el('rect', { x: a + 0.5, y: y0 - 17, width: Math.max(1, b - a - 1), height: 12, rx: 2, fill: p.dom.color, 'fill-opacity': 0.85 }, s);
        M.el('rect', { x: x0 - 17, y: ay + 0.5, width: 12, height: Math.max(1, by - ay - 1), rx: 2, fill: p.dom.color, 'fill-opacity': 0.85 }, s);
        if (b - a >= 11) {
          M.el('text', { x: (a + b) / 2, y: y0 - 7.5, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: L }, s);
          M.el('text', { x: x0 - 11, y: (ay + by) / 2 + 3.5, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: L }, s);
        }
      });
      // minute ticks on both axes; bottom labels thinned to ≥ 34 px apart
      const t0 = M.T[0] - M.STEP / 2, pxMin = 60000 / M.STEP * c, every = Math.max(1, Math.ceil(34 / pxMin));
      for (let t = Math.ceil(t0 / 60000) * 60000, q = 0; t <= M.T[n - 1] + M.STEP / 2; t += 60000, q++) {
        const f = (t - t0) / M.STEP * c;
        M.el('line', { x1: x0 + f, x2: x0 + f, y1: y0 + side, y2: y0 + side + 4, class: 'axis' }, s);
        if (q % every === 0) M.el('text', { x: x0 + f, y: y0 + side + 15, 'text-anchor': 'middle', class: 'tick', text: M.fmtHM(t) }, s);
        M.el('line', { x1: x0 - 22, x2: x0 - 18, y1: y0 + f, y2: y0 + f, class: 'axis' }, s);
        if (pxMin >= 14 || q % every === 0) M.el('text', { x: x0 - 24, y: y0 + f + 3.5, 'text-anchor': 'end', class: 'tick', text: M.fmtHM(t) }, s);
      }
      // boundary-test strip
      M.el('text', { x: x0, y: stripY - 4, class: 'small muted', text: `boundary test: similarity to ${opts.ref === 'prev' ? 'previous sample' : 'phase so far'} (θ = ${opts.th.toFixed(2)})` }, s);
      M.el('line', { x1: x0, x2: x0 + side, y1: stripY + stripH, y2: stripY + stripH, class: 'axis' }, s);
      P.test.forEach((v, i) => {
        if (v == null) return;
        const h = v * stripH, cut = v < opts.th;
        M.el('rect', { x: x0 + i * c + Math.min(0.8, c * 0.15), y: stripY + stripH - h, width: Math.max(0.6, c - Math.min(1.6, c * 0.3)), height: Math.max(0.8, h), fill: cut ? '#C8001E' : 'var(--m-muted)', opacity: cut ? 0.9 : 0.45 }, s);
      });
      const thy = stripY + stripH - opts.th * stripH;
      M.el('line', { x1: x0, x2: x0 + side, y1: thy, y2: thy, stroke: '#C8001E', 'stroke-dasharray': '3 2', 'stroke-width': 1 }, s);

      // ---- right column: legend, phases (capped), generated findings (capped) ----
      const rx = 448, g = M.el('g', {}, s);
      M.el('text', { x: rx, y: 34, class: 'lg', text: 'similarity' }, g);
      for (let k = 0; k <= 10; k++) M.el('rect', { x: rx + 54 + k * 12, y: 25, width: 12, height: 11, fill: 'var(--m-accent)', 'fill-opacity': Math.pow(k / 10, 0.8), stroke: 'var(--m-line)', 'stroke-width': 0.5 }, g);
      M.el('text', { x: rx + 54, y: 46, class: 'small muted', text: '0' }, g);
      M.el('text', { x: rx + 54 + 132, y: 46, 'text-anchor': 'end', class: 'small muted', text: '1' }, g);
      M.el('text', { x: rx, y: 60, class: 'small muted', text: 'Σmin ÷ Σmax of edge weights · row = sample i, column = j' }, g);
      let y = 84;
      M.el('text', { x: rx, y, class: 'b', text: `${P.ph.length} phases · ${P.cls.length} configuration class(es)` }, g); y += 16;
      if (opts.mode === 'holder' && handoff.chains.length) {
        const hc = handoff.chains;
        y = wrap(g, rx, y, `⇄ = hand-off chain (waiters re-parent between same-role holders), counted as ONE holder: ${hc.slice(0, 2).map(G => G.label).join(', ')}${hc.length > 2 ? ` +${hc.length - 2} more` : ''}.`, 52, 12, 'small muted'); y += 4;
      }
      // more than PH_MAX phases: list the longest ones in time order, summarise the rest
      const shownPh = P.ph.length <= PH_MAX ? P.ph : P.ph.slice().sort((p, q) => (q.b - q.a) - (p.b - p.a) || p.a - q.a).slice(0, PH_MAX).sort((p, q) => p.a - q.a);
      shownPh.forEach(p => {
        const C = P.cls[p.cls], pi = P.ph.indexOf(p);
        M.el('rect', { x: rx, y: y - 10, width: 14, height: 14, rx: 3, fill: p.dom.color }, g);
        M.el('text', { x: rx + 7, y: y + 1, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: C.letter }, g);
        M.el('text', { x: rx + 20, y, class: 'small b', text: `${M.fmt(M.T[p.a])}–${M.fmt(M.T[p.b])} · ${p.b - p.a + 1} samples` }, g); y += 12;
        M.el('text', { x: rx + 20, y, class: 'small muted', text: clip('dominant: ' + p.dom.holder, 50) }, g); y += 12;
        if (pi) {
          const d = diffEdges(P.ph[pi - 1].rawCent, p.rawCent);
          const plus = d.onlyB[0], minus = d.onlyA[0];
          if (plus) { M.el('text', { x: rx + 20, y, class: 'small', text: clip('+ ' + plus[0], 42) + ' (avg ' + fmtW(plus[1]) + ')' }, g); y += 12; }
          if (minus) { M.el('text', { x: rx + 20, y, class: 'small', text: clip('− ' + minus[0], 42) + ' (avg ' + fmtW(minus[1]) + ')' }, g); y += 12; }
          if (!plus && !minus) { M.el('text', { x: rx + 20, y, class: 'small', text: 'same edges, weights changed' }, g); y += 12; }
        }
        y += 6;
      });
      if (shownPh.length < P.ph.length) {
        const rest = P.ph.filter(p => shownPh.indexOf(p) < 0), mx = Math.max(...rest.map(p => p.b - p.a + 1));
        y = wrap(g, rx, y, `+${rest.length} shorter phases (≤ ${mx} samples each): letters on the bands, hover the matrix for details.`, 52, 12, 'small muted'); y += 6;
      }
      // generated recurrence findings
      y += 4;
      M.el('text', { x: rx, y, class: 'b', text: 'Recurrence' }, g); y += 14;
      const lines = [];
      const rec = P.cls.filter(C => C.members.length > 1).sort((a, b) => b.members.length - a.members.length);
      rec.forEach(C => lines.push(`${C.letter} recurs ${C.members.length}× (${C.members.slice(0, 4).map(p => M.fmt(M.T[p.a])).join(', ')}${C.members.length > 4 ? ', …' : ''}).`));
      P.ph.forEach((p, pi) => {
        if (pi < 2) return;
        let best = -1, bs = -1;
        for (let q = 0; q < pi - 1; q++) { const v = blockMean(P.S, n, p, P.ph[q]); if (v > bs) { bs = v; best = q; } }
        if (best >= 0 && bs >= 0.4 && P.ph[best].cls !== p.cls) {
          lines.push(`${P.cls[p.cls].letter} (from ${M.fmt(M.T[p.a])}) is closest to earlier ${P.cls[P.ph[best].cls].letter} (mean similarity ${bs.toFixed(2)}): a partial return to that configuration.`);
        }
      });
      if (!rec.length) lines.push(`No configuration repeats exactly in this ${M.dur(spanMs)} window, as expected for a single incident. See B for what recurrence looks like.`);
      if (P.cls.length > P.ph.length * 0.5 && P.ph.length > PH_MAX) lines.splice(rec.length, 0, `${P.cls.length} classes for ${P.ph.length} phases: the configuration keeps changing. Try “roles” edges or a lower θ to see the coarse structure.`);
      lines.slice(0, FIND_MAX).forEach(t => { y = wrap(g, rx, y, t, 52, 12); y += 3; });
      if (lines.length > FIND_MAX) { y = wrap(g, rx, y, `+${lines.length - FIND_MAX} more findings of the same kind.`, 52, 12, 'small muted'); y += 3; }
      if (y + 10 > H) { H = y + 10; s.setAttribute('viewBox', `0 0 ${W} ${H}`); }

      // ---- hover + click on the matrix ----
      const hit = M.el('rect', { x: x0, y: y0, width: side, height: side, fill: 'transparent', style: 'cursor:crosshair' }, s);
      const mark = M.el('g', { 'pointer-events': 'none' }, s);
      const cellAt = e => {
        const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
        const p = pt.matrixTransform(s.getScreenCTM().inverse());
        const j = Math.floor((p.x - x0) / c), i = Math.floor((p.y - y0) / c);
        return (i >= 0 && j >= 0 && i < n && j < n) ? [i, j] : null;
      };
      const drawMark = () => {
        mark.innerHTML = ''; if (!pinA) return;
        const [i, j] = pinA;
        M.el('rect', { x: x0 + j * c - 1, y: y0 + i * c - 1, width: c + 2, height: c + 2, fill: 'none', stroke: '#e07b28', 'stroke-width': 2 }, mark);
        M.el('line', { x1: x0, x2: x0 + side, y1: y0 + (i + 0.5) * c, y2: y0 + (i + 0.5) * c, stroke: '#e07b28', 'stroke-width': 0.8, opacity: 0.6 }, mark);
        M.el('line', { x1: x0 + (j + 0.5) * c, x2: x0 + (j + 0.5) * c, y1: y0, y2: y0 + side, stroke: '#e07b28', 'stroke-width': 0.8, opacity: 0.6 }, mark);
      };
      hit.addEventListener('mousemove', e => { const ij = cellAt(e); showTip(e, ij ? tipHtml(P, ij[0], ij[1]) : null); });
      hit.addEventListener('mouseleave', hideTip);
      hit.addEventListener('click', e => { const ij = cellAt(e); if (!ij) return; pinA = ij; drawMark(); fillDiff(diffA, P, ij[0], ij[1]); });
      if (!pinA || pinA[0] >= n || pinA[1] >= n) {      // default pin: last sample before the biggest phase vs the peak sample
        const big = P.ph.slice().sort((p, q) => (q.b - q.a) - (p.b - p.a))[0];
        pinA = [Math.max(0, big.a - 1), M.peakI];
      }
      drawMark(); fillDiff(diffA, P, pinA[0], pinA[1]);
    }

    // simple word wrap into SVG text lines; returns the next y
    function wrap(g, x, y, text, max, lh, cls) {
      const words = text.split(' '); let line = ''; cls = cls || 'small';
      words.forEach(w => {
        if ((line + ' ' + w).trim().length > max) { M.el('text', { x, y, class: cls, text: line.trim() }, g); y += lh; line = w; }
        else line += ' ' + w;
      });
      if (line.trim()) { M.el('text', { x, y, class: cls, text: line.trim() }, g); y += lh; }
      return y;
    }

    drawA(ctlA.st());

    // ======================================================================
    // Panel B — SIMULATED 6-hour window, 2160 samples → 360 one-minute cells (canvas)
    // ======================================================================
    function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    const SIM_T0 = Date.UTC(2026, 4, 21, 6, 0, 0), NS = 2160, PER = 6, NC = NS / PER;
    const TX = 'enq: TX - row lock contention', TM = 'enq: TM - contention', RBO = 'read by other session';
    const SIM = (function simulate() {
      const rnd = mulberry32(15015), S = Array.from({ length: NS }, () => []);
      const E = (i, w, wma, h, hma, ev) => { if (i >= 0 && i < NS) S[i].push({ w, wma, h, hma, ev }); };
      let third = true;
      for (let i = 0; i < NS; i++) {                     // background chain; holder role changes at 09:20 (regime change)
        if (i % 30 === 0) third = rnd() < 0.7;
        if (i < 200 * PER) {
          [1101, 1102].concat(third ? [1103] : []).forEach(w => E(i, w, 'ORDERS_API/POST_INVOICE', 287, 'ETL_LOAD/HOLD_ROW1', TX));
        } else {
          [1201, 1202].concat(third ? [1203] : []).forEach(w => E(i, w, 'DW_QUERY/SCAN_FACT', 500, 'REPORTING/BUILD_CUBE', RBO));
        }
      }
      for (let k = 0; k < 24; k++) {                     // batch every 15 min, a NEW holder session each run
        const s0 = k * 90 + Math.floor(rnd() * 9), D = 24 + Math.floor(rnd() * 13), maxN = 7 + Math.floor(rnd() * 5), h = 700 + (k * 7) % 40;
        const pool = []; while (pool.length < maxN) { const c = 1300 + Math.floor(rnd() * 60); if (pool.indexOf(c) < 0) pool.push(c); }
        for (let e = 0; e < D; e++) {
          const nW = Math.min(maxN, 1 + Math.floor(e / 3));
          for (let q = 0; q < nW; q++) E(s0 + e, pool[q], 'ORDERS_API/SUBMIT_ORDER', h, 'INVOICE_BATCH/POST_RUN', TX);
          if (e >= 6) E(s0 + e, 1400 + k % 5, 'BILLING_BATCH/APPLY_PAYMENT', h, 'INVOICE_BATCH/POST_RUN', TX);
        }
      }
      const s1 = 247 * PER;                              // one unique incident: 12-minute TM fan-in
      for (let e = 0; e < 72; e++) {
        const nW = Math.min(16, 1 + Math.floor(e / 2));
        for (let q = 0; q < nW; q++) E(s1 + e, 1500 + q, 'SALES_SVC/INSERT_ORDER', 150, 'MAINT_REORG/LOCK_TABLE_EXCL', TM);
        if (e >= 8) for (let q = 0; q < 3; q++) E(s1 + e, 1550 + q, 'PRICING_SVC/REFRESH_PRICES', 150, 'MAINT_REORG/LOCK_TABLE_EXCL', TM);
      }
      return S;
    })();
    const SIM_COL = { 'ETL_LOAD/HOLD_ROW1': RP[1], 'REPORTING/BUILD_CUBE': RP[8], 'MAINT_REORG/LOCK_TABLE_EXCL': RP[4], 'INVOICE_BATCH/POST_RUN': RP[9] };
    const simColor = hma => SIM_COL[hma] || RP[7];
    function simRaw(mode, meta) {
      const out = [];
      for (let cI = 0; cI < NC; cI++) {
        const m = new Map();
        for (let i = cI * PER; i < (cI + 1) * PER; i++) SIM[i].forEach(r => {
          let k, holder;
          if (mode === 'exact') { k = `${r.w} ${r.wma} → ${r.h}`; holder = r.h + ' ' + r.hma; }
          else if (mode === 'holder') { k = `${r.h} ${r.hma} ← ${r.wma}`; holder = r.h + ' ' + r.hma; }
          else { k = `${r.hma} ← ${r.wma} · ${M.shortEv(r.ev)}`; holder = r.hma; }
          add(m, k, 1 / PER);                            // mean waiters per sample in this minute
          if (!meta.has(k)) meta.set(k, { holder, color: simColor(r.hma) });
        });
        out.push(m);
      }
      return out;
    }
    const fmtSim = cI => M.fmtHM(SIM_T0 + cI * 60000);

    const boxB = document.createElement('div'); host.appendChild(boxB);
    let pinB = null, PB = null;
    const ctlB = controlRow('B · SIMULATED 6 h', st => { PB = buildModel(simRaw, st, fmtSim, true); pinB = null; layoutB(); }, { mode: 'role', w: 'sqrt', ref: 'phase', th: 0.6 });
    boxB.appendChild(ctlB.ctl);
    const flex = document.createElement('div'); flex.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px 16px;align-items:flex-start';
    const cbox = document.createElement('div'); cbox.style.cssText = 'flex:1 1 420px;max-width:560px;min-width:0';
    const cv = document.createElement('canvas'); cv.style.cssText = 'display:block;width:100%;cursor:crosshair'; cbox.appendChild(cv);
    const side = document.createElement('div'); side.style.cssText = 'flex:1 1 240px;min-width:0;font-size:12px';
    flex.appendChild(cbox); flex.appendChild(side); boxB.appendChild(flex);
    const diffB = document.createElement('div');
    diffB.style.cssText = 'font-size:12px;border:1px solid var(--m-line);border-radius:8px;padding:6px 10px;margin:8px 0 2px;background:var(--m-soft)';
    boxB.appendChild(diffB);

    let geo = null;
    function drawB() {
      const P = PB, n = P.n;
      const cssW = Math.max(280, cbox.clientWidth || 520);
      const L = 46, T = 50, sideLen = Math.min(cssW - L - 8, 500), stripH = 30, H = T + sideLen + 22 + 18 + stripH + 8;
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(cssW * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px';
      const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cssW, H);
      const fg = tok('--m-fg'), muted = tok('--m-muted'), line = tok('--m-line'), card = tok('--m-card'), acc = tok('--m-accent'), soft = tok('--m-soft');
      const rgb = h => { const x = h.replace('#', ''); const f = x.length === 3 ? x.split('').map(ch => ch + ch).join('') : x; return [0, 2, 4].map(o => parseInt(f.substr(o, 2), 16)); };
      const C0 = rgb(card), C1 = rgb(acc), CS = rgb(soft);
      const font = (sz, w) => `${w || ''} ${sz}px ${tok('--m-font') || 'sans-serif'}`;
      // title + SIMULATED badge (in the chart itself)
      ctx.fillStyle = fg; ctx.font = font(12, 600); ctx.textBaseline = 'alphabetic';
      ctx.fillText('B · 6 h, 2160 samples → 360 one-minute cells', 0, 13);
      ctx.font = font(10.5, 700); const bw = ctx.measureText('SIMULATED').width + 12;
      ctx.fillStyle = '#b9770e'; ctx.fillRect(cssW - bw, 2, bw, 16); ctx.fillStyle = '#fff'; ctx.fillText('SIMULATED', cssW - bw + 6, 14);
      ctx.fillStyle = muted; ctx.font = font(10);
      ctx.fillText('15-min batch + background holder that changes at 09:20 + one unique incident', 0, 28);
      // matrix via an n×n image, scaled without smoothing
      const off = document.createElement('canvas'); off.width = n; off.height = n;
      const oc = off.getContext('2d'), img = oc.createImageData(n, n);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const v = P.S[i * n + j], o = (i * n + j) * 4;
        if (v !== v) { img.data[o] = CS[0]; img.data[o + 1] = CS[1]; img.data[o + 2] = CS[2]; }
        else { const t = Math.pow(v, 0.8); for (let q = 0; q < 3; q++) img.data[o + q] = Math.round(C0[q] + (C1[q] - C0[q]) * t); }
        img.data[o + 3] = 255;
      }
      oc.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false; ctx.drawImage(off, L, T, sideLen, sideLen);
      ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.strokeRect(L - 0.5, T - 0.5, sideLen + 1, sideLen + 1);
      const c = sideLen / n;
      // phase bands
      P.ph.forEach(p => {
        const a = p.a * c, b = (p.b + 1) * c;
        ctx.fillStyle = p.dom.color; ctx.globalAlpha = 0.9;
        ctx.fillRect(L + a + 0.4, T - 15, Math.max(0.6, b - a - 0.8), 11);
        ctx.fillRect(L - 15, T + a + 0.4, 11, Math.max(0.6, b - a - 0.8));
        ctx.globalAlpha = 1;
        if (b - a >= 12) {
          ctx.fillStyle = '#fff'; ctx.font = font(9.5, 700); ctx.textAlign = 'center';
          ctx.fillText(P.cls[p.cls].letter, L + (a + b) / 2, T - 6.5);
          ctx.fillText(P.cls[p.cls].letter, L - 9.5, T + (a + b) / 2 + 3.5);
          ctx.textAlign = 'start';
        }
      });
      // hour ticks
      ctx.fillStyle = muted; ctx.strokeStyle = muted; ctx.font = font(10);
      for (let h = 0; h <= 6; h++) {
        const f = h * 60 * c, lab = M.fmtHM(SIM_T0 + h * 3600000);
        ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(L + f, T + sideLen); ctx.lineTo(L + f, T + sideLen + 4); ctx.moveTo(L - 20, T + f); ctx.lineTo(L - 16, T + f); ctx.stroke(); ctx.globalAlpha = 1;
        ctx.textAlign = 'center'; ctx.fillText(lab, Math.min(cssW - 14, L + f), T + sideLen + 15);
        ctx.textAlign = 'end'; ctx.fillText(lab, L - 21, T + f + 3.5); ctx.textAlign = 'start';
      }
      // boundary-test strip
      const sy = T + sideLen + 40;
      ctx.fillStyle = muted; ctx.font = font(9.5);
      ctx.fillText(`boundary test vs ${P.opts.ref === 'prev' ? 'previous cell' : 'phase so far'} (θ ${P.opts.th.toFixed(2)})`, L, sy - 4);
      P.test.forEach((v, i) => {
        if (v == null) return; const hh = v * stripH, cut = v < P.opts.th;
        ctx.fillStyle = cut ? '#C8001E' : muted; ctx.globalAlpha = cut ? 0.9 : 0.4;
        ctx.fillRect(L + i * c, sy + stripH - hh, Math.max(0.7, c - 0.2), Math.max(0.7, hh));
      });
      ctx.globalAlpha = 1; ctx.strokeStyle = '#C8001E'; ctx.setLineDash([3, 2]); ctx.beginPath();
      ctx.moveTo(L, sy + stripH - P.opts.th * stripH); ctx.lineTo(L + sideLen, sy + stripH - P.opts.th * stripH); ctx.stroke(); ctx.setLineDash([]);
      // pinned marker
      if (pinB) {
        const [i, j] = pinB; ctx.strokeStyle = '#e07b28'; ctx.lineWidth = 1; ctx.globalAlpha = 0.7;
        ctx.beginPath(); ctx.moveTo(L, T + (i + 0.5) * c); ctx.lineTo(L + sideLen, T + (i + 0.5) * c);
        ctx.moveTo(L + (j + 0.5) * c, T); ctx.lineTo(L + (j + 0.5) * c, T + sideLen); ctx.stroke(); ctx.globalAlpha = 1;
        ctx.lineWidth = 2; ctx.strokeRect(L + j * c - 3, T + i * c - 3, c + 6, c + 6); ctx.lineWidth = 1;
      }
      geo = { L, T, sideLen, c, n };
    }
    function sideB() {
      const P = PB, cls = P.cls;
      cls.forEach(C => {
        const st = C.members.map(p => p.a), gaps = st.slice(1).map((v, q) => v - st[q]);
        C.spacing = median(gaps); C.firstT = C.members[0].a; C.lastT = C.members[C.members.length - 1].b;
        let mo = 0; C.members.forEach(p => P.ph.forEach(q => { if (q.cls !== p.cls) mo = Math.max(mo, blockMean(P.S, P.n, p, q)); })); C.maxOther = mo;
      });
      const order = cls.slice().sort((a, b) => b.members.length - a.members.length || a.firstT - b.firstT);
      const shown = order.slice(0, 7);
      const findings = [];
      const top = order[0];
      if (top && top.members.length >= 3) findings.push(`<b>${top.letter}</b> recurs <b>${top.members.length}×</b>${top.spacing ? `, a new phase about every <b>${top.spacing} min</b>` : ''}: <code>${M.esc(clip(top.top, 70))}</code>.`);
      const uniq = order.filter(C => C.members.length === 1 && C.maxOther < 0.45 && (C.lastT - C.firstT) >= 4);
      uniq.slice(0, 2).forEach(C => findings.push(`<b>${C.letter}</b> occurs once (${fmtSim(C.firstT)}–${fmtSim(C.lastT + 1)}) and resembles no other phase (best mean similarity ${C.maxOther.toFixed(2)}): <code>${M.esc(clip(C.top, 60))}</code>. A one-off in this window.`));
      const rg = regime(P);
      if (rg) {
        const cb = cls.filter(C => C.lastT < rg.tau).map(C => C.letter), ca = cls.filter(C => C.firstT >= rg.tau).map(C => C.letter);
        findings.push(`<b>Regime change at ${fmtSim(rg.tau)}</b>: cells before and after it share little (mean similarity ${rg.cross.toFixed(2)}, against ${rg.within.toFixed(2)} within each side)` +
          (cb.length && ca.length ? `; classes ${cb.join(', ')} occur only before, ${ca.join(', ')} only after` : '') + '.' +
          (rg.gone.length ? ` Gone after: <code>${M.esc(rg.gone.join(', '))}</code>.` : '') + (rg.came.length ? ` New after: <code>${M.esc(rg.came.join(', '))}</code>.` : ''));
      }
      if (cls.length > P.ph.length * 0.5) findings.push(`${cls.length} classes for ${P.ph.length} phases: at this edge granularity most phases look new. When holders are new sessions on every run (batch jobs, pooled connections), only <b>roles</b> edges can show the recurrence.`);
      side.innerHTML =
        `<div style="font-weight:600;margin-bottom:2px">${P.ph.length} phases · ${cls.length} configuration classes</div>` +
        `<div style="color:var(--m-muted);margin-bottom:6px">Same letter = same configuration seen again (mean block similarity ≥ θ). Colour = dominant holder.</div>` +
        shown.map(C => `<div style="display:flex;gap:6px;align-items:baseline;margin:3px 0">` +
          `<span style="flex:0 0 auto;display:inline-block;min-width:16px;text-align:center;border-radius:3px;background:${C.dom.color};color:#fff;font-weight:700;font-size:11px">${C.letter}</span>` +
          `<span style="min-width:0"><b>×${C.members.length}</b> · ${fmtSim(C.firstT)}–${fmtSim(C.lastT + 1)}${C.members.length > 2 && C.spacing ? ` · every ~${C.spacing} min` : ''}${C.members.length === 1 ? ` · best match elsewhere ${C.maxOther.toFixed(2)}` : ''}` +
          `<br><span style="font-family:var(--m-mono);font-size:10.5px;color:var(--m-muted);overflow-wrap:anywhere">${M.esc(clip(C.top, 62))}</span></span></div>`).join('') +
        (cls.length > shown.length ? `<div style="color:var(--m-muted)">+${cls.length - shown.length} more classes</div>` : '') +
        `<div style="font-weight:600;margin:8px 0 2px">Findings (generated)</div>` +
        findings.map(f => `<div style="margin:0 0 4px">${f}</div>`).join('') +
        `<div style="color:var(--m-muted);font-size:11px">One cell averages 6 ASH samples. Similar cells mean the same roles were seen blocking in the same way, not the same transaction.</div>`;
      if (!pinB) {                                       // default pin: two occurrences of the most frequent class
        if (top && top.members.length > 1) {
          const p = top.members[1], q = top.members[Math.min(top.members.length - 1, 7)];
          pinB = [Math.floor((p.a + p.b) / 2), Math.floor((q.a + q.b) / 2)];
        } else pinB = [0, NC - 1];
      }
      fillDiff(diffB, P, pinB[0], pinB[1]);
    }
    // Regime change: the phase boundary tau that best splits the matrix into two blocks
    // (max of mean within-side similarity minus mean cross similarity), via a summed-area table.
    function regime(P) {
      const n = P.n, sum = new Float64Array((n + 1) * (n + 1)), cnt = new Float64Array((n + 1) * (n + 1)), W1 = n + 1;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const v = P.S[i * n + j], o = (i + 1) * W1 + j + 1;
        sum[o] = (v === v ? v : 0) + sum[i * W1 + j + 1] + sum[o - 1] - sum[i * W1 + j];
        cnt[o] = (v === v ? 1 : 0) + cnt[i * W1 + j + 1] + cnt[o - 1] - cnt[i * W1 + j];
      }
      const box = (A, r0, r1, c0, c1) => A[r1 * W1 + c1] - A[r0 * W1 + c1] - A[r1 * W1 + c0] + A[r0 * W1 + c0];
      const mean = (r0, r1, c0, c1) => { const c = box(cnt, r0, r1, c0, c1); return c ? box(sum, r0, r1, c0, c1) / c : 0; };
      let best = null;
      P.ph.forEach(p => {
        const t = p.a; if (t < n * 0.15 || t > n * 0.85) return;
        const within = (mean(0, t, 0, t) + mean(t, n, t, n)) / 2, cross = mean(0, t, t, n);
        if (!best || within - cross > best.score) best = { tau: t, within, cross, score: within - cross };
      });
      if (!best || best.score < 0.15) return null;
      // holders that carry >= 10% of one side, < 1% of the other, and occur in 3+ phases (not a one-off)
      const hb = new Map(), ha = new Map(), nph = new Map(); let tb = 0, ta = 0;
      P.raw.forEach((m, i) => m.forEach((w, k) => { const h = P.meta.get(k).holder; if (i < best.tau) { add(hb, h, w); tb += w; } else { add(ha, h, w); ta += w; } }));
      P.ph.forEach(p => { const seen = new Set(); p.rawCent.forEach((w, k) => seen.add(P.meta.get(k).holder)); seen.forEach(h => add(nph, h, 1)); });
      best.gone = []; best.came = [];
      hb.forEach((w, h) => { if (w / tb >= 0.1 && (ha.get(h) || 0) / ta < 0.01 && nph.get(h) > 2) best.gone.push(h); });
      ha.forEach((w, h) => { if (w / ta >= 0.1 && (hb.get(h) || 0) / tb < 0.01 && nph.get(h) > 2) best.came.push(h); });
      return best;
    }
    function layoutB() { drawB(); sideB(); drawB(); }
    const cellB = e => {
      if (!geo) return null; const r = cv.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const j = Math.floor((x - geo.L) / geo.c), i = Math.floor((y - geo.T) / geo.c);
      return (i >= 0 && j >= 0 && i < geo.n && j < geo.n) ? [i, j] : null;
    };
    cv.addEventListener('mousemove', e => { const ij = cellB(e); showTip(e, ij ? tipHtml(PB, ij[0], ij[1]) : null); });
    cv.addEventListener('mouseleave', hideTip);
    cv.addEventListener('click', e => { const ij = cellB(e); if (!ij) return; pinB = ij; drawB(); fillDiff(diffB, PB, ij[0], ij[1]); });
    PB = buildModel(simRaw, ctlB.st(), fmtSim, true);
    layoutB();
    let raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawB); };
    if (window.ResizeObserver) new ResizeObserver(redraw).observe(cbox); else window.addEventListener('resize', redraw);
    if (window.matchMedia) { const mq = matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', redraw); }
    new MutationObserver(redraw).observe(docEl, { attributes: true, attributeFilter: ['data-theme'] });
  }
});
