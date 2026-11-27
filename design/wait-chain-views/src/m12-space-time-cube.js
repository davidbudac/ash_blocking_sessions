MOCK.add({
  id: 'm12',
  title: 'Space-time cube — the whole incident as one sculpture',
  question: 'What did the incident look like as a single object: which chains were long-lived pillars, which were short bursts, and how fat did each fan-in get?',
  scores: { value: 1, effort: 3, wild: 3 },
  read: [
    'Each ASH sample is a horizontal slice; time rises upward. Every session keeps the same spot in every slice: the biggest root in the centre, the other roots on a ring, waiters spiralling around their root.',
    'A session that stays blocked draws a vertical <b>tube</b>. The lock holder is the thick pillar in its cluster. Faint spokes inside each slice are the waits-on edges.',
    'MONTH_END’s fan-in is a thick bundle that thickens as waiters join, then ends flat in one slice (mass release). ETL_LOAD’s 3 waiters are thin pillars through the whole window.',
    'Drag yaw/tilt to rotate. The slice slider highlights one sample, like selecting a sample today.',
    'At ~200 concurrent: the top 10 chains by blocked session-time keep a cluster; the rest share one grey <b>“+K more chains”</b> sleeve. A <b>handoff chain</b> (≥ 3 holders rotating on one row, block or lock) is one pillar wrapped in a queue sleeve, ticked at each holder change. Waiters that share blocker, module/action and event become one <b>×N bundle</b> whose width grows with √(sessions waiting).'
  ],
  better: [
    'Shapes do the reading: pillar height = duration, bundle thickness = blast radius, a cone = staggered joins, a flat top = everyone released at once.',
    'One picture of the whole window that non-DBAs grasp immediately. Good for post-mortems and presentations.'
  ],
  cost: [
    'Honestly a toy next to the flat views: occlusion, no exact values, and it needs interaction to be legible. Low day-to-day value.',
    'Grouping keeps the stress window (8.5k rows, ≈210 concurrent) near 2k SVG elements, and faint spokes are thinned above 1.4k. Hours of ASH (720 slices) would still need canvas and slice bucketing.',
    'Tubes join consecutive <i>observations</i>. A 10 s gap is not proof that the wait was continuous, or that it ended.'
  ],
  render(host, M) {
    const W = 760, H = 560, N = M.T.length;
    const SPOKE_BUDGET = 1400, GROUP_ROWS = 3000, GROUP_SESS = 150, BMAX = 16;
    // ---- scale model (the same helper is in m12/m13/m17; a candidate for common.js) ----
    // Display units: a root blocker, or a HANDOFF chain = ≥ 3 per-sample roots that rotate on one
    // resource (row / block / lock id), shown as ONE unit whose holder changes. The top `cap` units by
    // blocked session-time keep their own identity; the rest merge into one "others" unit. Pure waiters
    // that share (unit, blocker, module/action, event) form ×N groups (≥ 3 members).
    function scaleModel(M, cap) {
      const N = M.T.length, HANDOFF_MIN = 3, GROUP_MIN = 3;
      // RAC: show inst:SID only where the same SID exists on more than one instance (keys are always inst:sid)
      const instsOf = new Map();
      M.sessions.forEach(s => { if (!instsOf.has(s.sid)) instsOf.set(s.sid, new Set()); instsOf.get(s.sid).add(s.inst); });
      const multiInst = [...instsOf.values()].some(v => v.size > 1);
      const sidOf = k => { const sid = +k.split(':')[1]; return instsOf.has(sid) && instsOf.get(sid).size > 1 ? k : String(sid); };
      const topOf = m => { let b = null, bn = -1; m.forEach((n, k) => { if (n > bn) { b = k; bn = n; } }); return b; };
      const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
      const res = r => {                                   // contended resource of a waiter row: [key, short label]
        const ev = r.ev || '', o = r.obj || '?';
        if (/^enq: TX - row lock/.test(ev) && r.curFile != null) return ['TX ' + o + ' ' + r.curFile + '/' + r.curBlock + '/' + r.curRow, o];
        if (/^enq: TX/.test(ev) && r.curFile != null) return [ev + ' ' + o + ' ' + r.curFile + '/' + r.curBlock, o + ' blk ' + r.curBlock];
        if (/^enq: TM/.test(ev)) return ['TM ' + o, o];
        if (/^enq: /.test(ev) && r.p2 != null) return [ev + ' ' + r.p2, M.shortEv(ev) + ' ' + r.p2];
        if (/buffer busy|read by other|^gc /.test(ev) && r.p1 != null) return ['blk ' + r.p1 + '/' + r.p2, o + ' blk ' + r.p1 + '/' + r.p2];
        if (/^library cache/.test(ev)) return ['lib ' + (r.bObj || o), r.bObj || o];
        return [ev + ' ' + o, o];
      };
      const resAt = M.T.map(() => new Map()), holders = new Map(), short = new Map();
      for (let i = 0; i < N; i++) {
        const cnt = new Map();
        M.at[i].forEach(r => {
          if (M.rootAt(i, r.k) !== r.bk) return;           // direct waiters of the per-sample root only
          const rs = res(r); short.set(rs[0], rs[1]);
          if (!cnt.has(r.bk)) cnt.set(r.bk, new Map());
          bump(cnt.get(r.bk), rs[0]);
        });
        cnt.forEach((m, bk) => {
          const best = topOf(m); resAt[i].set(bk, best);
          if (!holders.has(best)) holders.set(best, new Set());
          holders.get(best).add(bk);
        });
      }
      const unitKeyAt = (i, rk) => { const rs = resAt[i].get(rk); return rs && holders.get(rs).size >= HANDOFF_MIN ? 'H:' + rs : 'R:' + rk; };
      const byKey = new Map();
      M.roots.forEach(R => {                               // M.roots order, so without handoffs unit order == root order
        for (let i = 0; i < N; i++) {
          if (!R.per[i]) continue;
          const uk = unitKeyAt(i, R.k);
          let U = byKey.get(uk);
          if (!U) {
            U = { key: uk, kind: uk[0] === 'H' ? 'handoff' : 'root', R: uk[0] === 'R' ? R : null, roots: new Set(),
              per: M.T.map(() => 0), samples: 0, holderAt: M.T.map(() => null), evs: new Map(), objs: new Map() };
            byKey.set(uk, U);
          }
          U.roots.add(R.k); U.per[i] += R.per[i]; U.samples += R.per[i];
          const h = U.holderAt[i]; if (!h || R.per[i] > M.rootByKey.get(h).per[i]) U.holderAt[i] = R.k;
        }
      });
      const unitAt = (i, k) => byKey.get(unitKeyAt(i, M.rootAt(i, k)));
      M.rows.forEach(r => { const U = unitAt(r.i, r.k); if (U) { bump(U.evs, r.ev); bump(U.objs, r.obj); } });
      const list = [...byKey.values()].sort((a, b) => b.samples - a.samples);
      list.forEach((U, n) => {
        U.rank = n; U.ev = topOf(U.evs); U.obj = topOf(U.objs); U.peak = Math.max(...U.per); U.sessionMs = U.samples * M.STEP;
        const nz = []; U.per.forEach((v, i) => { if (v) nz.push(i); }); U.first = nz[0]; U.last = nz[nz.length - 1];
        U.handoffs = [];
        for (let i = 1; i < N; i++) if (U.holderAt[i] && U.holderAt[i - 1] && U.holderAt[i] !== U.holderAt[i - 1]) U.handoffs.push(i);
        if (U.kind === 'root') { U.anon = U.R.anon; U.ma = U.R.ma; U.sid = sidOf(U.R.k); U.label = U.sid + ' · ' + U.ma; U.short = U.sid + ' ' + U.ma.split('/')[0]; }
        else { const sh = short.get(U.key.slice(2)) || U.obj; U.ma = '[handoff · ' + M.shortEv(U.ev) + ' · ' + sh + ']'; U.label = '⇄ ' + sh + ' · ' + U.roots.size + ' holders'; U.short = '⇄ ' + sh; }
      });
      const shown = list.length <= cap + 1 ? list.slice() : list.slice(0, cap), rest = list.slice(shown.length);
      shown.forEach((U, n) => { U.minor = n >= M.ROOT_PALETTE.length; U.color = U.minor ? M.MINOR_GREY : M.ROOT_PALETTE[n]; U.disp = U; });
      let others = null;
      if (rest.length) {
        others = { key: 'O', kind: 'others', units: rest, color: M.MINOR_GREY, minor: true, rank: shown.length, evs: new Map(),
          per: M.T.map((_, i) => rest.reduce((s, U) => s + U.per[i], 0)), samples: rest.reduce((s, U) => s + U.samples, 0) };
        rest.forEach(U => { U.minor = true; U.color = M.MINOR_GREY; U.disp = others; U.evs.forEach((n, ev) => others.evs.set(ev, (others.evs.get(ev) || 0) + n)); });
        others.sessionMs = others.samples * M.STEP; others.peak = Math.max(...others.per); others.ev = topOf(others.evs);
        const nz = []; others.per.forEach((v, i) => { if (v) nz.push(i); }); others.first = nz[0]; others.last = nz[nz.length - 1];
        others.ma = '+' + rest.length + ' more chains'; others.short = '+' + rest.length + ' more';
        others.label = others.ma + ' · ≈' + M.dur(others.sessionMs);
      }
      const dispAt = (i, k) => unitAt(i, k).disp;
      // ×N groups of pure waiters (never a blocker), keyed by window-dominant display unit, blocker, module/action, event.
      const info = new Map();
      M.rows.forEach(r => {
        let o = info.get(r.k); if (!o) info.set(r.k, o = { par: new Map(), unit: new Map(), ev: new Map() });
        bump(o.par, r.bk); bump(o.unit, dispAt(r.i, r.k).key); bump(o.ev, r.ev);
      });
      const gm = new Map(), groupOf = new Map();
      info.forEach((o, k) => {
        const s = M.sessions.get(k); if (s.blocks) return;
        const uk = topOf(o.unit), par = topOf(o.par), ev = topOf(o.ev), gk = uk + '|' + par + '|' + s.ma + '|' + ev;
        let G = gm.get(gk); if (!G) gm.set(gk, G = { key: gk, uk, parent: par, ma: s.ma, ev, members: [] });
        G.members.push(k);
      });
      gm.forEach(G => { if (G.members.length >= GROUP_MIN) G.members.forEach(k => groupOf.set(k, G)); });
      return { list, shown, others, units: others ? shown.concat([others]) : shown, unitAt, dispAt, groupOf, sidOf, multiInst };
    }
    const st = { yaw: 35, tilt: 30, slice: M.peakI, col: 'root', spin: null, cap: 10, grp: 'auto', lod: false };

    // ---- controls
    const c1 = document.createElement('div'); c1.className = 'mctl'; host.appendChild(c1);
    c1.innerHTML =
      '<span>yaw</span><input type="range" min="0" max="359" data-k="yaw" style="flex:1 1 110px" aria-label="yaw">' +
      '<span>tilt</span><input type="range" min="6" max="85" data-k="tilt" style="flex:1 1 80px" aria-label="tilt">' +
      '<select data-k="col" aria-label="colour"><option value="root">colour by chain</option><option value="ev">colour by wait event</option></select>' +
      '<select data-k="cap" aria-label="chains with their own cluster"><option value="6">top 6 chains</option><option value="10" selected>top 10 chains</option><option value="15">top 15 chains</option></select>' +
      '<select data-k="grp" aria-label="waiter grouping"><option value="auto">waiters: auto</option><option value="on">waiters: ×N bundles</option><option value="off">waiters: every session</option></select>' +
      '<button data-k="spin">⟳ spin</button>';
    const c2 = document.createElement('div'); c2.className = 'mctl'; host.appendChild(c2);
    c2.innerHTML = '<span>slice</span><input type="range" min="0" max="' + (N - 1) + '" data-k="slice" style="flex:1 1 300px" aria-label="highlighted sample"><span data-k="slabel" style="min-width:230px"></span>';
    const q = (root, k) => root.querySelector(`[data-k="${k}"]`);
    q(c1, 'yaw').value = st.yaw; q(c1, 'tilt').value = st.tilt; q(c2, 'slice').value = st.slice;
    let lodT = 0;
    const rough = () => { st.lod = true; clearTimeout(lodT); lodT = setTimeout(() => { st.lod = false; draw(); }, 180); draw(); };
    q(c1, 'yaw').oninput = e => { st.yaw = +e.target.value; rough(); };
    q(c1, 'tilt').oninput = e => { st.tilt = +e.target.value; rough(); };
    q(c1, 'col').onchange = e => { st.col = e.target.value; build(); draw(); };
    q(c1, 'cap').onchange = e => { st.cap = +e.target.value; build(); draw(); };
    q(c1, 'grp').onchange = e => { st.grp = e.target.value; build(); draw(); };
    q(c2, 'slice').oninput = e => { st.slice = +e.target.value; draw(); };
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    q(c1, 'spin').onclick = e => {
      if (st.spin) { cancelAnimationFrame(st.spin); st.spin = null; st.lod = false; e.target.textContent = '⟳ spin'; draw(); return; }
      e.target.textContent = '■ stop';
      let last = 0;
      const step = ts => {                    // spin draws the light level of detail (no faint spokes); reduced motion = 15° steps
        if (ts - last > (reduce ? 700 : 40)) { last = ts; st.yaw = (st.yaw + (reduce ? 15 : 1.5)) % 360; q(c1, 'yaw').value = Math.round(st.yaw); st.lod = true; draw(); }
        st.spin = requestAnimationFrame(step);
      };
      st.spin = requestAnimationFrame(step);
    };
    if ('IntersectionObserver' in window) new IntersectionObserver(es => es.forEach(en => {
      if (!en.isIntersecting && st.spin) q(c1, 'spin').click();
    })).observe(host);

    // ---- model: display units, entities per slice, fixed positions, primitives
    let SC, units, grouping, entAt, pos, runs, spokes, spokeStep;
    const P = k => pos.get(k) || [0, 0];
    const bw = n => Math.min(BMAX, 2.4 * Math.sqrt(n));        // bundle width (px before fit) ∝ √(sessions waiting)
    function build() {
      SC = scaleModel(M, st.cap); units = SC.units;
      const nWaiters = new Set(M.rows.map(r => r.k)).size;
      grouping = st.grp === 'on' || (st.grp === 'auto' && (M.rows.length > GROUP_ROWS || nWaiters > GROUP_SESS));
      // entity of each row at its slice: one session, a ×N group, a handoff queue, or the "others" crowd
      entAt = M.T.map(() => new Map());
      M.rows.forEach(r => {
        const D = SC.dispAt(r.i, r.k);
        let id, kind, G = null;
        if (D.kind === 'others') { id = 'O'; kind = 'others'; }
        else if (D.kind === 'handoff') { id = 'Q:' + D.key; kind = 'queue'; }
        else if (grouping && SC.groupOf.has(r.k) && SC.groupOf.get(r.k).uk === D.key) { G = SC.groupOf.get(r.k); id = 'G:' + G.key; kind = 'grp'; }
        else { id = r.k; kind = 'one'; }
        const m = entAt[r.i]; let e = m.get(id);
        if (!e) m.set(id, e = { id, kind, D, G, n: 0, rows: [] });
        e.n++; e.rows.push(r);
      });
      // fixed (u, v) positions: unit centres on a ring, members on a phyllotaxis around their unit
      pos = new Map();
      const nU = units.length;
      units.forEach((U, n) => {
        let cu = 0, cv = 0;
        if (n > 0) { const a = 2 * Math.PI * (n - 1) / (nU - 1) - Math.PI / 2; cu = 0.78 * Math.cos(a); cv = 0.78 * Math.sin(a); }
        U.u = cu; U.v = cv; pos.set('U:' + U.key, [cu, cv]);
        if (U.kind === 'root') pos.set(U.R.k, [cu, cv]);
        if (U.kind === 'handoff') pos.set('Q:' + U.key, [cu, cv]);
        if (U.kind === 'others') pos.set('O', [cu, cv]);
      });
      const home = new Map(), firstI = new Map(), depth0 = new Map();
      entAt.forEach((m, i) => m.forEach(e => {
        if (e.kind !== 'one' && e.kind !== 'grp') return;
        if (!firstI.has(e.id)) { firstI.set(e.id, i); depth0.set(e.id, M.depthAt(i, e.rows[0].k)); }
        let h = home.get(e.id); if (!h) home.set(e.id, h = new Map());
        h.set(e.D.key, (h.get(e.D.key) || 0) + 1);
      }));
      const mem = new Map(units.map(U => [U.key, []]));
      home.forEach((h, id) => { let b = null, bn = -1; h.forEach((n, uk) => { if (n > bn) { b = uk; bn = n; } }); mem.get(b).push(id); });
      units.forEach((U, n) => {
        if (U.kind !== 'root') return;
        const list = mem.get(U.key).filter(id => id !== U.R.k)
          .sort((p, q2) => depth0.get(p) - depth0.get(q2) || firstI.get(p) - firstI.get(q2) || (p < q2 ? -1 : 1));
        const big = list.length > 8, c = grouping ? 0.06 : big ? 0.042 : 0.1, off = grouping ? 0.05 : big ? 0.03 : 0;
        list.forEach((id, j) => {
          const r = c * Math.sqrt(j + 1) + off, ang = (j + 1) * 2.39996 + n * 0.7;
          pos.set(id, [U.u + r * Math.cos(ang), U.v + r * Math.sin(ang)]);
        });
      });
      // primitives: runs of consecutive presence (split on colour change), pillars, handoff ticks, spokes
      runs = []; spokes = [];
      const open = new Map();
      for (let i = 0; i < N; i++) {
        entAt[i].forEach(e => {
          const cR = e.D.color, cE = M.evColor(e.kind === 'one' ? e.rows[0].ev : e.kind === 'grp' ? e.G.ev : e.D.ev);
          let cur = open.get(e.id);
          if (cur && cur.i2 === i - 1 && cur.cRoot === cR && cur.cEv === cE) { cur.i2 = i; cur.ns.push(e.n); }
          else {
            cur = { t: e.kind === 'one' ? 'tube' : e.kind === 'grp' ? 'bundle' : 'sleeve', k: e.id, i, i2: i, ns: [e.n], cRoot: cR, cEv: cE, row: e.rows[0] };
            runs.push(cur); open.set(e.id, cur);
          }
          if (e.kind === 'one' || e.kind === 'grp') {
            const to = e.kind === 'grp' ? e.G.parent : e.rows[0].bk;
            spokes.push({ t: 'spoke', k: e.id, to: pos.has(to) ? to : 'U:' + e.D.key, i, n: e.n });
          }
        });
      }
      units.forEach(U => {
        if (U.kind === 'others') return;
        let cur = null;
        for (let i = U.first; i <= U.last; i++) {
          if (!U.per[i]) { cur = null; continue; }
          if (cur) cur.i2 = i; else { cur = { t: 'pillar', k: 'U:' + U.key, i, i2: i, U }; runs.push(cur); }
        }
        if (U.kind === 'handoff') U.handoffs.forEach(i => runs.push({ t: 'tick', k: 'U:' + U.key, i, i2: i, U }));
      });
      spokeStep = Math.max(1, Math.ceil(spokes.length / SPOKE_BUDGET));
    }
    build();

    const s = M.svg(host, W, H);
    const g = M.el('g', {}, s);
    const S = 190, DT = 0.05;
    const ring = (ii, rad, n) => { const out = []; for (let j = 0; j < n; j++) { const a = 2 * Math.PI * j / n; out.push([rad * Math.cos(a), rad * Math.sin(a), ii]); } return out; };
    const holderTip = (U, i) => U.kind === 'handoff'
      ? `<b>${M.esc(U.label)}</b> at ${M.fmt(M.T[i])}<br>holder now ◆${M.esc(SC.sidOf(U.holderAt[i]))} · ${U.per[i]} queued<br>${U.handoffs.length} holder change(s) in the window (ticks on the pillar)`
      : `<b>◆${M.esc(U.label)}</b> at ${M.fmt(M.T[i])}<br>holding ${U.per[i]} session(s)`;

    function draw() {
      const t0 = performance.now();
      while (g.firstChild) g.removeChild(g.firstChild);
      const th = st.yaw * Math.PI / 180, ph = st.tilt * Math.PI / 180;
      const ct = Math.cos(th), sn = Math.sin(th), cp = Math.cos(ph), sp = Math.sin(ph);
      const raw = (u, v, i) => {
        const X = u * ct - v * sn, Z = u * sn + v * ct, Y = i * DT;
        return { x: X * S, y: (-Y * cp + Z * sp) * S, d: Z * cp + Y * sp };
      };
      // fit the cylinder (radius 1.15, slices -1..N) into the viewport
      let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9;
      ring(-1, 1.15, 32).concat(ring(N, 1.15, 32)).forEach(([u, v, i]) => {
        const p = raw(u, v, i); bx0 = Math.min(bx0, p.x); bx1 = Math.max(bx1, p.x); by0 = Math.min(by0, p.y); by1 = Math.max(by1, p.y);
      });
      const fit = Math.min(1, (W - 150) / (bx1 - bx0), (H - 50) / (by1 - by0));
      const cx = 70 + (W - 70) / 2, cy = H / 2 + 6, mx = (bx0 + bx1) / 2, my = (by0 + by1) / 2;
      const pj = (u, v, i) => { const p = raw(u, v, i); return { x: cx + (p.x - mx) * fit, y: cy + (p.y - my) * fit, d: p.d }; };
      const poly = (pts, attrs) => M.el('polygon', Object.assign({ points: pts.map(([u, v, i]) => { const p = pj(u, v, i); return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ') }, attrs), g);
      const colour = pm => (st.col === 'ev' ? pm.cEv : pm.cRoot);

      // floor + time axis (screen-space, at the cylinder's centre line)
      poly(ring(-1, 1.15, 64), { class: 'soft', stroke: 'var(--m-line)', 'stroke-width': 1 });
      const axX = 30;
      const a0 = pj(0, 0, -1), a1 = pj(0, 0, N);
      M.el('line', { x1: axX, x2: axX, y1: a0.y, y2: a1.y, class: 'axis' }, g);
      for (let i = 0; i < N; i++) {
        const t = M.T[i]; if (t % 60000 !== 0 && i !== 0) continue;
        const p = pj(0, 0, i);
        M.el('line', { x1: axX - 4, x2: axX, y1: p.y, y2: p.y, class: 'axis' }, g);
        M.el('text', { x: axX - 6, y: p.y + 3, 'text-anchor': 'end', class: 'tick', text: M.fmtHM(t) }, g);
      }
      M.el('text', { x: axX, y: a1.y - 8, 'text-anchor': 'middle', class: 'small muted', text: 'time ↑' }, g);

      // project + split around the highlighted slice so the translucent plane occludes correctly
      const below = [], above = [];
      const seg = (pm, a, b, list) => {
        const o = Object.assign({}, pm, { a: pj(...P(pm.k), a), b: pj(...P(pm.k), b), ia: a, ib: b });
        o.d = (o.a.d + o.b.d) / 2 - (pm.t === 'sleeve' ? 1e-6 : 0); list.push(o);
      };
      runs.forEach(pm => {
        if (pm.i2 <= st.slice) seg(pm, pm.i, pm.i2, below);
        else if (pm.i >= st.slice) seg(pm, pm.i, pm.i2, above);
        else { seg(pm, pm.i, st.slice, below); seg(pm, st.slice, pm.i2, above); }
      });
      spokes.forEach(pm => {
        if (pm.i !== st.slice && (st.lod || pm.i % spokeStep)) return;     // faint spokes: thinned to the budget, none while rotating
        const o = Object.assign({}, pm, { a: pj(...P(pm.k), pm.i), b: pj(...P(pm.to), pm.i) });
        o.d = (o.a.d + o.b.d) / 2; (pm.i < st.slice ? below : above).push(o);
      });
      // a bundle/sleeve is a vertical ribbon: in an orthographic view a vertical world line stays vertical on screen,
      // so the ribbon is the projected centre line widened by ±w/2 per slice
      const ribbon = (pm, attrs) => {
        const L = [], Rr = [];
        for (let i = pm.ia; i <= pm.ib; i++) {
          const p = pj(...P(pm.k), i), w = bw(pm.ns[i - pm.i]) * fit * (pm.t === 'sleeve' ? 1.6 : 1) / 2;
          L.push((p.x - w).toFixed(1) + ',' + p.y.toFixed(1)); Rr.unshift((p.x + w).toFixed(1) + ',' + p.y.toFixed(1));
        }
        if (pm.ia === pm.ib) {
          const p = pj(...P(pm.k), pm.ia);
          return M.el('circle', Object.assign({ cx: p.x, cy: p.y, r: bw(pm.ns[pm.ia - pm.i]) * fit * (pm.t === 'sleeve' ? 0.8 : 0.5) }, attrs), g);
        }
        return M.el('polygon', Object.assign({ points: L.concat(Rr).join(' '), 'stroke-linejoin': 'round' }, attrs), g);
      };
      const paint = list => list.sort((p, q2) => p.d - q2.d).forEach(pm => {
        const hot = pm.i === st.slice;
        if (pm.t === 'spoke') {
          M.el('line', { x1: pm.a.x, y1: pm.a.y, x2: pm.b.x, y2: pm.b.y, class: 'stroke-ink',
            'stroke-width': (hot ? 1.1 : .6) * (pm.n > 1 ? Math.min(3, Math.sqrt(pm.n)) : 1), opacity: hot ? .75 : .09 }, g);
        } else if (pm.t === 'pillar' && pm.ib === pm.ia) {
          M.el('circle', { cx: pm.a.x, cy: pm.a.y, r: 3 * fit, fill: pm.U.color }, g);
        } else if (pm.t === 'pillar') {
          M.el('line', { x1: pm.a.x, y1: pm.a.y, x2: pm.b.x, y2: pm.b.y, class: 'stroke-ink', 'stroke-width': 7.5 * fit, opacity: .45, 'stroke-linecap': 'round' }, g);
          M.el('line', { x1: pm.a.x, y1: pm.a.y, x2: pm.b.x, y2: pm.b.y, stroke: pm.U.color, 'stroke-width': 5.5 * fit, 'stroke-linecap': 'round' }, g);
        } else if (pm.t === 'tick') {
          M.el('line', { x1: pm.a.x - 4.5 * fit, x2: pm.a.x + 4.5 * fit, y1: pm.a.y, y2: pm.a.y, class: 'stroke-ink', 'stroke-width': .9, opacity: .55 }, g);
        } else if (pm.t === 'bundle') {
          ribbon(pm, { fill: colour(pm), 'fill-opacity': .62, stroke: colour(pm), 'stroke-width': .8 });
        } else if (pm.t === 'sleeve') {
          ribbon(pm, { fill: colour(pm), 'fill-opacity': .26, stroke: colour(pm), 'stroke-opacity': .6, 'stroke-width': .8 });
        } else if (pm.ib === pm.ia) {
          M.el('circle', { cx: pm.a.x, cy: pm.a.y, r: 1.8 * fit, fill: colour(pm) }, g);
        } else {
          M.el('line', { x1: pm.a.x, y1: pm.a.y, x2: pm.b.x, y2: pm.b.y, stroke: colour(pm),
            'stroke-width': 2.4 * fit, 'stroke-linecap': 'round', opacity: .9 }, g);
        }
      });
      paint(below);
      // highlighted slice plane + its sessions / bundles / holders
      poly(ring(st.slice, 1.15, 64), { fill: 'var(--m-accent)', 'fill-opacity': .1, stroke: 'var(--m-accent)', 'stroke-opacity': .7, 'stroke-width': 1.2 });
      const sl = pj(0, 0, st.slice), edge = pj(...[-1.15, 0], st.slice);
      M.el('line', { x1: axX, x2: Math.min(edge.x, cx - 40), y1: sl.y, y2: sl.y, stroke: 'var(--m-accent)', 'stroke-dasharray': '3 3', opacity: .7 }, g);
      const sliceEnts = [...entAt[st.slice].values()].sort((a, b) => a.n - b.n);
      const counts = [];
      sliceEnts.forEach(e => {
        const p = pj(...P(e.id), st.slice), r0 = e.rows[0];
        const col = st.col === 'ev' ? M.evColor(e.kind === 'one' ? r0.ev : e.kind === 'grp' ? e.G.ev : e.D.ev) : e.D.color;
        if (e.kind === 'one') {
          const c = M.el('circle', { cx: p.x, cy: p.y, r: 2.8, fill: col, stroke: 'var(--m-card)', 'stroke-width': .8 }, g);
          M.tip(c, `<b>${M.fmt(M.T[st.slice])}</b> · SID ${M.esc(SC.sidOf(r0.k))} ${M.esc(r0.module + '/' + r0.action)}<br>waiting on ${M.esc(r0.ev)}<br>blocked by SID ${M.esc(SC.sidOf(r0.bk))}`);
          return;
        }
        const rr = Math.max(3, bw(e.n) * fit * (e.kind === 'grp' ? 0.5 : 0.8));
        const c = M.el('circle', { cx: p.x, cy: p.y, r: rr, fill: col, 'fill-opacity': e.kind === 'grp' ? .9 : .45, stroke: 'var(--m-card)', 'stroke-width': .8 }, g);
        const what = e.kind === 'grp' ? `×${e.n} ${M.esc(e.G.ma)} waiting on ◆${M.esc(SC.sidOf(e.G.parent))}<br>${M.esc(e.G.ev)} · group of ${e.G.members.length} similar waiters`
          : e.kind === 'queue' ? `×${e.n} queued in ${M.esc(e.D.label)}<br>waiters re-parent at each handoff; they stay in this queue`
          : `×${e.n} waiting in ${M.esc(e.D.label)}<br>` + e.D.units.filter(U => U.per[st.slice]).slice(0, 5).map(U => `◆ ${M.esc(U.label)} (${U.per[st.slice]})`).join('<br>');
        M.tip(c, `<b>${M.fmt(M.T[st.slice])}</b> · ${what}`);
        if (e.n >= 3) counts.push({ p, rr, n: e.n });
      });
      units.forEach(U => {
        if (U.kind === 'others' || !U.per[st.slice]) return;
        const p = pj(U.u, U.v, st.slice);
        const c = M.el('circle', { cx: p.x, cy: p.y, r: 5, fill: U.color, class: 'stroke-ink', 'stroke-width': 1.2 }, g);
        M.tip(c, holderTip(U, st.slice));
      });
      paint(above);
      // ×N counts on the slice (on top of everything): largest first, skip any that would overlap a placed one
      const placed = [];
      counts.sort((a, b) => b.n - a.n).slice(0, 14).forEach(cn => {
        const txt = '×' + cn.n, w = txt.length * 5.6 + 2, x0 = cn.p.x + cn.rr + 2, y0 = cn.p.y - 4;
        if (placed.some(b => x0 < b[2] && x0 + w > b[0] && y0 - 6 < b[3] && y0 + 4 > b[1])) return;
        placed.push([x0, y0 - 6, x0 + w, y0 + 4]);
        M.el('text', { x: x0, y: y0, class: 'small b', style: 'paint-order:stroke;stroke:var(--m-card);stroke-width:3px', text: txt }, g);
      });
      // ceiling outline
      poly(ring(N, 1.15, 64), { fill: 'none', stroke: 'var(--m-line)', 'stroke-dasharray': '4 4', 'stroke-width': 1 });
      // unit labels at the floor: rank order, collision-avoided (a label that does not fit is dropped; the stem keeps a tooltip)
      const boxes = [];
      const lblOrder = units.slice().sort((a, b) => (a.rank === 0 ? -2 : a.kind === 'others' ? -1 : a.rank) - (b.rank === 0 ? -2 : b.kind === 'others' ? -1 : b.rank));
      lblOrder.forEach(U => {
        const p = pj(U.u, U.v, -1), big = U.rank === 0;
        const stem = M.el('line', { x1: p.x, x2: p.x, y1: p.y, y2: pj(U.u, U.v, U.first).y, stroke: U.color, 'stroke-dasharray': '2 3', opacity: .7 }, g);
        const txt = U.kind === 'root' ? '◆' + U.short : U.short, w = txt.length * (big ? 6.4 : 5.5) + 4;
        let y = p.y + (big ? 16 : 13), ok = false;
        for (const dy of [0, 11, -24]) {
          const bx = [p.x - w / 2, y + dy - 10, p.x + w / 2, y + dy + 2];
          if (!boxes.some(b => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) { boxes.push(bx); y += dy; ok = true; break; }
        }
        const tipHtml = U.kind === 'others' ? `<b>${M.esc(U.label)}</b><br>grey sleeve: all smaller chains together, peak ${U.peak} waiting`
          : `<b>${U.kind === 'root' ? '◆' : ''}${M.esc(U.label)}</b><br>≈${M.dur(U.sessionMs)} blocked session-time (est.) · peak ${U.peak}`;
        if (!ok) { M.tip(stem, tipHtml); stem.setAttribute('stroke-width', 3); return; }
        const t = M.el('text', { x: p.x, y, 'text-anchor': 'middle', class: big ? 'b' : 'small b',
          style: 'paint-order:stroke;stroke:var(--m-card);stroke-width:3px', text: txt }, g);
        t.style.fill = U.color; M.tip(t, tipHtml);
      });
      const n = M.at[st.slice].size, chains = units.filter(U => U.kind !== 'others' && U.per[st.slice]).length;
      const oth = SC.others && SC.others.per[st.slice] ? ` · +${SC.others.per[st.slice]} in smaller chains` : '';
      q(c2, 'slabel').textContent = `${M.fmt(M.T[st.slice])} · ${n} waiting · ${chains} chain(s)${oth}`;
      s.setAttribute('data-draw-ms', (performance.now() - t0).toFixed(1));
      s.setAttribute('data-nodes', g.getElementsByTagName('*').length);
    }
    draw();
  }
});
