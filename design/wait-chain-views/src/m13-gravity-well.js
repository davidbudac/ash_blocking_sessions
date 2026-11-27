MOCK.add({
  id: 'm13',
  group: 'Even wilder',
  groupNote: 'Bolder forms, same evidence rules. Every idea below still says something true about the incident (from the fixture, or from data visibly labelled SIMULATED), and each card states plainly how much it would really help a DBA.',
  title: 'Gravity well replay — lock holders as masses, waiters in orbit',
  question: 'Which session was the centre of gravity of the incident, how fast did it pull sessions in, and what was it doing while it held them?',
  scores: { value: 2, effort: 3, wild: 3 },
  read: [
    'Each <b>lock holder</b> is a mass. Its size and the dent in the grid grow with the sessions it holds downstream (area ∝ count). Root positions never move, so any motion you see is a change in the data.',
    'Waiters orbit their blocker on rings by depth, coloured by wait event. Mid-chain blocker 271 orbits its root 49 and carries its own satellite 305. Tail length = consecutive samples the waiter has been seen waiting.',
    'Holder look = its own activity: <span style="color:#4F8A2D">●</span> green glow ON CPU, <span style="color:#1F77B4">●</span> blue I/O, <span style="color:#C8001E">●</span> red itself waiting, <b>black hole</b> = not seen active in ASH while holding (idle-in-transaction suspect). The still frame is the peak, 08:06:40: MONTH_END 600 is a black hole holding 40.',
    'Press ▶ to replay. New waiters fall in from the edge when first observed. At release they are flung out (34 leave 600 between 08:08:00 and 08:08:10, with a shock ring). Hover a body for exact numbers; click the strip to seek.',
    'At ~200 concurrent: only the top 8 chains by blocked session-time get a well; the rest share one grey <b>“+K more chains”</b> well. A <b>handoff chain</b> (≥ 3 holders rotating on one row, block or lock) is one well whose core changes holder (flash + label), its queue one cluster. Above 80 waiting, similar waiters orbit as <b>×N clusters</b> (same blocker, module/action, event), with a particle budget.'
  ],
  better: [
    'One glance shows the asymmetry: one silent session dwarfs eight busy ones. That is the post-mortem slide.',
    'Activity as material: the idle-in-transaction suspect looks physically different from a busy holder, so the root-cause hint needs no legend after one viewing.',
    'The replay builds intuition about onset (staggered fall-in vs. burst) and release (all at once vs. trickle) that stepping the tree sample by sample does not.'
  ],
  cost: [
    'Weak for exact reading. Counts are only in hover and the readout; size, orbit and grid dent are qualitative. Keep the lanes and tree for the analysis itself.',
    'Frames between samples are interpolated. A waiter falling in or being flung out is animation, not an observation of <i>when</i> inside those 10 s it happened. Sampled ≠ continuous.',
    'Black hole means “not seen active in ASH”, not proven idle. A release in one sample fits COMMIT, ROLLBACK or a kill; it does not prove which.',
    'Canvas, one frame per animation tick: per-sample entities are precomputed, ring sizes memoised, the grid bends around the 16 biggest masses only, and drawn dots stay within a fixed budget, so the stress window plays smoothly.'
  ],
  render(host, M) {
    const N = M.T.length, TAU = Math.PI * 2, STRIP = 40;
    const GROUP_PEAK = 80, PARTICLES = 420, TRANSIENT = 4, WARP_MASSES = 16, NEST = 0.5;
    const mq = q => (window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener() {} });
    const reduce = mq('(prefers-reduced-motion: reduce)').matches;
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
    // ---------- per-sample model (precomputed once per option change; nothing per frame is O(n²)) ----------
    const opt = { cap: 8, grp: 'auto' };
    let SC, wells, grouping, ents, holdI, slot, peakDown, maxMass, massScale, entMaxN, leftBy, joinBy, age, holdCount;
    const entCmp = (p, q) => {
      const po = p.kind === 'one', qo = q.kind === 'one';
      if (po && qo) return p.row.inst - q.row.inst || p.row.sid - q.row.sid;
      if (po !== qo) return po ? -1 : 1;
      return p.id < q.id ? -1 : 1;
    };
    function model() {
      SC = scaleModel(M, opt.cap); wells = SC.units;
      grouping = opt.grp === 'on' || (opt.grp === 'auto' && Math.max(...M.perSampleWaiters) > GROUP_PEAK);
      // entity of each waiter row: one session, a ×N cluster, a handoff queue, or the "others" crowd
      ents = M.T.map(() => new Map());
      for (let i = 0; i < N; i++) {
        const m = ents[i];
        M.at[i].forEach(r => {
          const D = SC.dispAt(i, r.k);
          let id, kind, G = null;
          if (D.kind === 'others') { id = 'O'; kind = 'others'; }
          else if (D.kind === 'handoff') { id = 'Q:' + D.key; kind = 'queue'; }
          else if (grouping && SC.groupOf.has(r.k) && SC.groupOf.get(r.k).uk === D.key) { G = SC.groupOf.get(r.k); id = 'G:' + G.key; kind = 'grp'; }
          else { id = r.k; kind = 'one'; }
          let e = m.get(id);
          if (!e) m.set(id, e = { id, kind, D, G, n: 0, keys: [], row: r, evs: new Map() });
          e.n++; e.keys.push(r.k); e.evs.set(r.ev, (e.evs.get(r.ev) || 0) + 1);
        });
        m.forEach(e => {                               // what the entity orbits at this sample
          const well = 'U:' + e.D.key, to = e.kind === 'one' ? e.row.bk : e.kind === 'grp' ? e.G.parent : null;
          e.par = to && m.has(to) && m.get(to).kind === 'one' ? to : well;
          let best = null, bn = -1; e.evs.forEach((n, ev) => { if (n > bn) { best = ev; bn = n; } }); e.ev = best;
        });
      }
      // mid-chain holders drawn as their own bodies (individual sessions with waiters at that sample)
      holdI = M.T.map(() => new Map());
      for (let i = 0; i < N; i++) ents[i].forEach(e => {
        if (e.kind !== 'one') return;
        const ch = M.childrenAt(i, e.id); if (ch.length) holdI[i].set(e.id, { direct: ch.length, down: M.downAt(i, e.id) });
      });
      peakDown = new Map();
      holdI.forEach(m => m.forEach((v, k) => peakDown.set(k, Math.max(peakDown.get(k) || 0, v.down))));
      wells.forEach(D => peakDown.set('U:' + D.key, D.peak));
      maxMass = Math.max(1, ...peakDown.values());
      massScale = Math.min(1, Math.sqrt(40 / maxMass));   // the biggest well never outgrows the demo's 40-session well
      // stable slot of each entity around what it orbits: order of first appearance
      slot = new Map(); entMaxN = new Map();
      for (let i = 0; i < N; i++) [...ents[i].values()].sort(entCmp).forEach(e => {
        if (!slot.has(e.par)) slot.set(e.par, new Map());
        const s = slot.get(e.par); if (!s.has(e.id)) s.set(e.id, s.size);
        if (e.kind !== 'one') entMaxN.set(e.par, Math.max(entMaxN.get(e.par) || 0, e.n));
      });
      // observed wait age of individual waiters: consecutive samples on the same blocker
      age = M.T.map(() => new Map());
      for (let i = 0; i < N; i++) M.at[i].forEach((r, k) => {
        const p = i > 0 ? M.at[i - 1].get(k) : null;
        age[i].set(k, p && p.bk === r.bk ? age[i - 1].get(k) + 1 : 1);
      });
      // departures / first observations per well between i and i+1 (attributed to the display unit)
      leftBy = M.T.map(() => new Map()); joinBy = M.T.map(() => new Map());
      for (let i = 0; i < N - 1; i++) {
        M.at[i].forEach((r, k) => { if (!M.at[i + 1].has(k)) { const d = SC.dispAt(i, k).key; leftBy[i].set(d, (leftBy[i].get(d) || 0) + 1); } });
        M.at[i + 1].forEach((r, k) => { if (!M.at[i].has(k)) { const d = SC.dispAt(i + 1, k).key; joinBy[i].set(d, (joinBy[i].get(d) || 0) + 1); } });
      }
      holdCount = M.T.map((_, i) => { const s = new Set(); M.at[i].forEach(r => s.add(r.bk)); return s.size; });
    }
    const flowMemo = new Map();                          // members joining / leaving a cluster between a and a+1
    function flow(a, id) {
      const key = a + '|' + id; if (flowMemo.has(key)) return flowMemo.get(key);
      const A = ents[a].get(id), B = a + 1 < N ? ents[a + 1].get(id) : null;
      const sa = new Set(A ? A.keys : []), sb = new Set(B ? B.keys : []);
      let jn = 0, ln = 0; sb.forEach(k => { if (!sa.has(k)) jn++; }); sa.forEach(k => { if (!sb.has(k)) ln++; });
      const v = { jn, ln }; flowMemo.set(key, v); return v;
    }
    const hash = s => { let h = 7; for (let c = 0; c < s.length; c++) h = (h * 31 + s.charCodeAt(c)) % 9973; return h / 9973 * TAU; };

    // ---------- DOM: controls, canvas, legend ----------
    const ctl = document.createElement('div'); ctl.className = 'mctl'; host.appendChild(ctl);
    ctl.innerHTML =
      '<button data-k="play" aria-label="play replay">▶ play</button>' +
      '<button data-k="rew" title="back to the first sample" aria-label="rewind">⏮</button>' +
      '<input type="range" data-k="pos" min="0" max="' + (N - 1) + '" step="0.01" aria-label="replay position (sample)">' +
      '<select data-k="spd" aria-label="speed"><option value="1">1 sample/s</option><option value="2" selected>2 samples/s</option><option value="4">4 samples/s</option></select>' +
      '<select data-k="cap" aria-label="chains with their own well"><option value="5">5 wells</option><option value="8" selected>8 wells</option><option value="12">12 wells</option></select>' +
      '<select data-k="grp" aria-label="waiter grouping"><option value="auto">waiters: auto</option><option value="on">waiters: ×N clusters</option><option value="off">waiters: every session</option></select>' +
      '<span data-k="ro" style="min-width:300px;font-variant-numeric:tabular-nums"></span>';
    const q = k => ctl.querySelector('[data-k="' + k + '"]');
    const cv = document.createElement('canvas');
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'Gravity-well replay of the blocking chains; use the slider to move through the samples');
    cv.style.display = 'block'; cv.style.width = '100%'; cv.style.borderRadius = '8px';
    host.appendChild(cv);
    const lg = document.createElement('div'); lg.className = 'mctl'; lg.style.marginTop = '6px'; host.appendChild(lg);
    const dot = (css, label) => `<span style="display:inline-flex;align-items:center;gap:5px"><span style="display:inline-block;width:11px;height:11px;border-radius:50%;${css}"></span>${label}</span>`;
    function legendHtml() {
      lg.innerHTML =
        dot('background:#4F8A2D;box-shadow:0 0 6px 2px rgba(79,138,45,.55)', 'holder ON CPU') +
        dot('background:#1F77B4;box-shadow:0 0 6px 2px rgba(31,119,180,.55)', 'holder on I/O') +
        dot('background:#C8001E;box-shadow:0 0 6px 2px rgba(200,0,30,.5)', 'holder itself waiting') +
        dot('background:#050608;border:2px solid #ffb45a', 'black hole: holder not seen active in ASH') +
        dot('background:#C8001E;width:7px;height:7px', 'waiter (colour = wait event); tail = observed wait age') +
        (grouping ? dot('background:rgba(200,0,30,.22);border:1.5px solid #C8001E', '×N cluster: similar waiters (same blocker, module/action, event)') : '') +
        (wells.some(D => D.kind === 'handoff') ? dot('background:#e07b28;outline:1.5px dashed #888;outline-offset:2px', '⇄ handoff chain: one well, the core changes holder') : '') +
        (SC.others ? dot('background:#8d98a6;outline:1.5px dashed #8d98a6;outline-offset:2px', `grey well: ${SC.others.units.length} smaller chains merged`) : '');
    }
    const ctx = cv.getContext('2d');

    // ---------- geometry (ring sizes memoised per layout; the child graph may contain cycles) ----------
    let W = 0, H = 0, sc = 1;
    const wellPos = new Map(), extent = new Map(), subMemo = new Map(), outerMemo = new Map();
    const isWell = p => p.charAt(0) === 'U' && p.charAt(1) === ':';
    const hkey = p => (p.indexOf('U:R:') === 0 ? p.slice(4) : p);
    const holderR = n => sc * (4 + 3.4 * Math.sqrt(Math.max(0, n)) * massScale);
    const dotR = () => Math.max(2.6, 3.6 * sc);
    const clusterR = n => Math.max(dotR() * 1.2, Math.min(dotR() * 6.5, dotR() * 0.75 * Math.sqrt(Math.max(0, n))));
    const kids = p => (slot.has(p) ? slot.get(p).size : 0);
    const gap = p => sc * (isWell(p) ? 15 : 9);
    const extraR = p => (entMaxN.has(p) ? Math.max(0, clusterR(entMaxN.get(p)) - dotR()) : 0);
    // satellites of satellites are damped, so a depth-5 chain grows linearly instead of doubling per level
    const subD = p => sub(p) * (isWell(p) ? 1 : NEST);
    function sub(p) {                                   // outer radius of the largest satellite system orbiting p
      if (subMemo.has(p)) return subMemo.get(p);
      subMemo.set(p, 0);                                // in-progress guard: a cycle contributes nothing
      let e = 0; if (slot.has(p)) slot.get(p).forEach((j, c) => { if (kids(c)) e = Math.max(e, ringOuter(c)); });
      subMemo.set(p, e); return e;
    }
    function ringOuter(p) {
      if (outerMemo.has(p)) return outerMemo.get(p);
      outerMemo.set(p, 0);
      const s0 = subD(p), x = extraR(p);
      const v = holderR(peakDown.get(p) || 1) + gap(p) + s0 + x + (kids(p) > 12 ? sc * 13 : 0) + Math.max(dotR() + x, s0);
      outerMemo.set(p, v); return v;
    }
    function orbit(p, j) {                              // ring radius + base angle of slot j around p
      const n = kids(p), big = n > 12;
      const r = holderR(peakDown.get(p) || 1) + gap(p) + subD(p) + extraR(p) + (big ? (j % 2) * sc * 13 : 0);
      const a = big ? j * 2.39996 : hash(hkey(p)) + TAU * j / n;
      return { r, a };
    }
    const omega = r => 0.05 * Math.pow(40 * sc / r, 1.5);   // rad per sample; decorative, tied to the replay clock
    function layout() {
      W = Math.max(320, host.clientWidth || 760);
      H = Math.round(Math.max(440, Math.min(620, W * 0.6)));
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sc = Math.max(0.6, Math.min(W / 1000, (H - STRIP) / 560));
      const cx = W / 2, cy = (H - STRIP) / 2 + 4, n = wells.length - 1;
      const rx = W / 2 - Math.max(100, 112 * sc), ry = (H - STRIP) / 2 - 62 * sc - 20;
      wellPos.clear(); subMemo.clear(); outerMemo.clear();
      wells.forEach((D, j) => {
        if (!j) { wellPos.set('U:' + D.key, { x: cx, y: cy }); return; }
        const a = -Math.PI / 2 + TAU * (j - 1) / n;
        wellPos.set('U:' + D.key, { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
      });
      wells.forEach(D => extent.set('U:' + D.key, ringOuter('U:' + D.key)));
    }

    // ---------- helpers ----------
    const hexA = (hex, a) => {
      const h = hex.replace('#', ''); const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
      return `rgba(${parseInt(v.slice(0, 2), 16)},${parseInt(v.slice(2, 4), 16)},${parseInt(v.slice(4, 6), 16)},${a})`;
    };
    const tok = () => {
      const cs = getComputedStyle(document.documentElement), g = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
      return { fg: g('--m-fg', '#1f2a36'), muted: g('--m-muted', '#5c6978'), line: g('--m-line', '#dde3ea'),
        soft: g('--m-soft', '#eaeff4'), card: g('--m-card', '#ffffff'), accent: g('--m-accent', '#2c5f86'),
        font: g('--m-font', 'sans-serif') };
    };
    const ease = u => u * u * (3 - 2 * u);
    const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, TAU); };
    const actShort = a => !a ? '' : a.kind === 'cpu' ? 'ON CPU' : a.kind === 'io' ? 'on I/O' : a.kind === 'wait' ? 'itself waiting' : a.kind === 'mixed' ? 'mixed' : 'not seen active (idle-in-txn suspect)';
    const wellAct = (D, i) => D.kind === 'root' ? M.activityAt(i, D.R.k)
      : D.kind === 'handoff' ? (D.holderAt[i] ? M.activityAt(i, D.holderAt[i]) : null)
        : { kind: 'mixed', text: 'several smaller chains' };

    function drawGlow(x, y, r, col) {
      let g = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 2.4);
      g.addColorStop(0, hexA(col, 0.55)); g.addColorStop(0.45, hexA(col, 0.22)); g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g; circle(x, y, r * 2.4); ctx.fill();
      g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.35, col); g.addColorStop(1, col);
      ctx.fillStyle = g; circle(x, y, r); ctx.fill();
    }
    function drawBlackHole(x, y, r, ph) {
      let g = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 2.5);
      g.addColorStop(0, 'rgba(255,170,70,0)'); g.addColorStop(0.15, 'rgba(255,170,70,0.5)');
      g.addColorStop(0.45, 'rgba(225,105,40,0.18)'); g.addColorStop(1, 'rgba(225,105,40,0)');
      ctx.fillStyle = g; circle(x, y, r * 2.5); ctx.fill();
      const disc = (from, to) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(-0.38);
        ctx.strokeStyle = 'rgba(255,186,92,0.9)'; ctx.lineWidth = Math.max(1.5, r * 0.2);
        ctx.beginPath(); ctx.ellipse(0, 0, r * 1.55, r * 0.46, 0, from, to); ctx.stroke();
        ctx.restore();
      };
      disc(Math.PI, TAU);                           // back half of the accretion disc
      ctx.fillStyle = '#050608'; circle(x, y, r); ctx.fill();
      ctx.strokeStyle = 'rgba(255,222,165,0.95)'; ctx.lineWidth = 1.3; circle(x, y, r); ctx.stroke();
      disc(0, Math.PI);                             // front half passes over the core
      ctx.save(); ctx.translate(x, y); ctx.rotate(-0.38);
      for (let h = 0; h < 3; h++) {                 // hot spots ride the disc with the replay clock
        const a = ph + h * 2.1, px = r * 1.55 * Math.cos(a), py = r * 0.46 * Math.sin(a);
        ctx.fillStyle = 'rgba(255,240,200,0.9)'; circle(px, py, Math.max(1.2, r * 0.09)); ctx.fill();
      }
      ctx.restore();
    }

    // ---------- one frame at fractional sample f ----------
    let hits = [];
    function draw(f) {
      const t0 = performance.now();
      const C = tok();
      const a = Math.min(N - 1, Math.floor(f)), b = Math.min(N - 1, a + 1), u = b === a ? 0 : f - a;
      const ir = Math.round(f);
      const DF = Math.max(W, H) * 0.6, DL = Math.max(W, H) * 0.35;   // fall-in from beyond the edge; fling-out distance
      const dr = dotR();
      let budget = PARTICLES;
      hits = [];
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = C.soft; ctx.fillRect(0, 0, W, H);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H - STRIP); ctx.clip();   // in-flight bodies never cross the strip

      // positions: wells fixed; entities after the body they orbit (iterative; unresolved cycles orbit their well)
      const pos = new Map(wellPos);
      const ea = ents[a], eb = ents[b];
      const orb = (E, id, par) => {
        const o = orbit(par, slot.get(par) && slot.get(par).has(id) ? slot.get(par).get(id) : 0);
        const c = pos.get(par) || { x: W / 2, y: H / 2 }, th = o.a + omega(o.r) * f;
        return { c, r: o.r, th, x: c.x + o.r * Math.cos(th), y: c.y + o.r * Math.sin(th) };
      };
      const fallAt = (B, uu) => { const s = (1 - uu) * (1 - uu), rr = B.r + DF * s, th = B.th + 1.4 * s; return { x: B.c.x + rr * Math.cos(th), y: B.c.y + rr * Math.sin(th) }; };
      const flingAt = (A, uu) => { const s = 1 - (1 - uu) * (1 - uu), rr = A.r + DL * s, th = A.th - 0.5 * s; return { x: A.c.x + rr * Math.cos(th), y: A.c.y + rr * Math.sin(th) }; };
      const bodies = [];
      let pending = [...new Set([...ea.keys(), ...eb.keys()])];
      for (let pass = 0; pending.length && pass < 14; pass++) {
        const last = pass === 13, next = [];
        pending.forEach(id => {
          const A = ea.get(id), B = b !== a ? eb.get(id) : A;
          let pa = A ? A.par : null, pb = B ? B.par : null;
          if (!last && ((pa && !pos.has(pa)) || (pb && !pos.has(pb)))) { next.push(id); return; }
          if (pa && !pos.has(pa)) pa = 'U:' + A.D.key;
          if (pb && !pos.has(pb)) pb = 'U:' + B.D.key;
          const one = (A || B).kind === 'one';
          let p, alpha = 1, state, E, ring = null, streak = null, n;
          if (A && B) {
            const PA = orb(A, id, pa), PB = pb === pa ? PA : orb(B, id, pb), e = ease(u);
            p = { x: PA.x + (PB.x - PA.x) * e, y: PA.y + (PB.y - PA.y) * e };
            state = 'wait'; E = u < 0.5 ? A : B; if (pb === pa) ring = PA; n = A.n + (B.n - A.n) * u;
          } else if (B) {
            if (u <= 0) return;
            const PB = orb(B, id, pb); E = B; state = 'join'; alpha = Math.min(1, u * 2.5);
            if (one) { p = fallAt(PB, u); streak = fallAt(PB, Math.max(0, u - 0.05)); n = 1; } else { p = PB; n = B.n * u; }
          } else {
            const PA = orb(A, id, pa); E = A; state = 'leave'; alpha = Math.pow(1 - u, 2);
            if (one) { p = flingAt(PA, u); streak = flingAt(PA, Math.max(0, u - 0.05)); n = 1; } else { p = PA; n = A.n * (1 - u); }
          }
          pos.set(id, p);
          bodies.push({ id, one, x: p.x, y: p.y, alpha, state, E, ring, streak, n });
        });
        pending = next;
      }

      // holders: wells (one per display unit) + individual mid-chain holders; mass interpolated between samples
      const holders = [];
      wells.forEach(D => {
        const key = 'U:' + D.key, na = D.per[a], nb = D.per[b], n = na * (1 - u) + nb * u;
        if (n < 0.03) return;
        const p = pos.get(key), ia = D.per[ir] ? ir : (na ? a : b);
        holders.push({ k: key, D, x: p.x, y: p.y, n, r: holderR(n), act: wellAct(D, ia), ia, well: true });
      });
      new Set([...holdI[a].keys(), ...holdI[b].keys()]).forEach(k => {
        const da = holdI[a].get(k), db = holdI[b].get(k);
        const n = (da ? da.down : 0) * (1 - u) + (db ? db.down : 0) * u;
        if (n < 0.03) return;
        const p = pos.get(k); if (!p) return;
        const ia = holdI[ir] && holdI[ir].has(k) ? ir : (da ? a : b);
        holders.push({ k, x: p.x, y: p.y, n, r: holderR(n), act: M.activityAt(ia, k), ia });
      });
      const big = holders.slice().sort((p, q2) => q2.n - p.n).slice(0, WARP_MASSES);

      // 1) warped "space-time" grid (bent by the biggest masses only)
      const masses = big.map(h => {
        const s = sc * (26 + 7 * Math.sqrt(h.n * massScale * massScale));
        return { x: h.x, y: h.y, s2: s * s, g: 0.9 * s * s * Math.pow(h.n / maxMass, 0.6) };
      });
      const warp = (px, py) => {
        let dx = 0, dy = 0;
        for (const m of masses) { const vx = m.x - px, vy = m.y - py, k2 = m.g / (vx * vx + vy * vy + m.s2); dx += vx * k2; dy += vy * k2; }
        return [px + dx, py + dy];
      };
      const gs = Math.max(18, 26 * sc), top = 0, bot = H - STRIP;
      ctx.strokeStyle = hexA(C.muted.startsWith('#') ? C.muted : '#5c6978', 0.2); ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = gs / 2; x < W; x += gs) for (let y = top; y <= bot; y += 8) { const w = warp(x, y); y === top ? ctx.moveTo(w[0], w[1]) : ctx.lineTo(w[0], w[1]); }
      for (let y = gs / 2; y < bot; y += gs) for (let x = 0; x <= W; x += 8) { const w = warp(x, y); x === 0 ? ctx.moveTo(w[0], w[1]) : ctx.lineTo(w[0], w[1]); }
      ctx.stroke();
      // 2) depth shading of each big well
      big.forEach(h => {
        const s = sc * (26 + 7 * Math.sqrt(h.n * massScale * massScale)) * 2.2, g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, s);
        g.addColorStop(0, `rgba(0,0,0,${0.16 * Math.sqrt(h.n / maxMass)})`); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; circle(h.x, h.y, s); ctx.fill();
      });
      // 3) parking orbits of every well (stable layout), then live orbit rings
      ctx.setLineDash([2, 4]); ctx.lineWidth = 1;
      wells.forEach(D => { const c = wellPos.get('U:' + D.key); ctx.strokeStyle = hexA(D.color, 0.35); circle(c.x, c.y, orbit('U:' + D.key, 0).r); ctx.stroke(); });
      ctx.setLineDash([]);
      holders.forEach(h => {
        const col = h.well ? h.D.color : SC.dispAt(h.ia, h.k).color, rr = [orbit(h.k, 0).r]; if (kids(h.k) > 12) rr.push(orbit(h.k, 1).r);
        ctx.strokeStyle = hexA(col, 0.45 * Math.min(1, h.n)); ctx.lineWidth = 1.2;
        rr.forEach(r => { circle(h.x, h.y, r); ctx.stroke(); });
      });
      // 4) tails (observed wait age, individual waiters), clusters, waiters
      const holderSet = new Set(holders.filter(h => h.n > 0.25).map(h => h.k));
      ctx.lineCap = 'round';
      bodies.forEach(B => {
        if (!B.ring || !B.one) return;
        const ag = age[B.state === 'wait' && u >= 0.5 && M.at[b].has(B.id) ? b : a].get(B.id) || 1;
        const L = Math.min(ag, 20) * 0.05, col = M.evColor(B.E.row.ev);
        ctx.lineWidth = dr * 1.1;
        for (let s = 0; s < 4; s++) {
          ctx.strokeStyle = hexA(col, 0.1 + 0.09 * s);
          ctx.beginPath(); ctx.arc(B.ring.c.x, B.ring.c.y, B.ring.r, B.ring.th - L * (1 - s / 4), B.ring.th - L * (1 - (s + 1) / 4)); ctx.stroke();
        }
      });
      const labels = [];
      bodies.filter(B => !B.one).sort((p, q2) => q2.n - p.n).forEach(B => {     // clusters, biggest first (they get the particle budget)
        const col = M.evColor(B.E.ev), r = clusterR(B.n);
        ctx.globalAlpha = B.alpha;
        ctx.fillStyle = hexA(col, B.E.kind === 'grp' ? 0.22 : 0.16); circle(B.x, B.y, r); ctx.fill();
        ctx.strokeStyle = hexA(col, 0.85); ctx.lineWidth = 1.3; if (B.E.kind !== 'grp') ctx.setLineDash([3, 2]); ctx.stroke(); ctx.setLineDash([]);
        const k = Math.min(10, Math.round(B.n), budget); budget -= k;
        for (let j = 0; j < k; j++) {                  // a few member particles inside (sunflower), rotating with the replay clock
          const rr = (r - dr * 0.7) * Math.sqrt((j + 0.5) / k), an = j * 2.39996 + f * 0.4;
          ctx.fillStyle = col; circle(B.x + rr * Math.cos(an), B.y + rr * Math.sin(an), dr * 0.62); ctx.fill();
        }
        ctx.globalAlpha = 1;
        // members falling in / flung out between samples (capped)
        if (u > 0 && !reduce) {
          const fl = flow(a, B.id), dir = hash(B.id);
          for (let j = 0; j < Math.min(TRANSIENT, fl.jn) && budget > 0; j++, budget--) {
            const s = (1 - u) * (1 - u), th = dir + j * 1.7 + 1.4 * s, rr = r + DF * s;
            ctx.globalAlpha = Math.min(1, u * 2.5); ctx.fillStyle = col; circle(B.x + rr * Math.cos(th), B.y + rr * Math.sin(th), dr * 0.8); ctx.fill();
          }
          for (let j = 0; j < Math.min(TRANSIENT, fl.ln) && budget > 0; j++, budget--) {
            const s = 1 - (1 - u) * (1 - u), th = dir + j * 1.7 + 3 - 0.5 * s, rr = r + DL * s;
            ctx.globalAlpha = Math.pow(1 - u, 2); ctx.fillStyle = col; circle(B.x + rr * Math.cos(th), B.y + rr * Math.sin(th), dr * 0.8); ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        if (B.alpha > 0.4) { hits.push({ t: 'c', k: B.id, x: B.x, y: B.y, r: r + 3, E: B.E, n: B.n }); labels.push({ x: B.x + r + 3, y: B.y + 4, n: Math.round(B.n) }); }
      });
      bodies.forEach(B => {
        if (!B.one || holderSet.has(B.id)) return;
        const col = M.evColor(B.E.row.ev);
        if (budget <= 0 && B.state !== 'wait') return;  // over budget: skip in-flight dots first
        budget--;
        if (B.streak) {
          ctx.strokeStyle = hexA(col, 0.5 * B.alpha); ctx.lineWidth = dr * 1.2;
          ctx.beginPath(); ctx.moveTo(B.streak.x, B.streak.y); ctx.lineTo(B.x, B.y); ctx.stroke();
        }
        ctx.globalAlpha = B.alpha;
        ctx.fillStyle = col; circle(B.x, B.y, dr); ctx.fill();
        ctx.strokeStyle = C.card; ctx.lineWidth = 0.8; ctx.stroke();
        ctx.globalAlpha = 1;
        if (B.alpha > 0.4) hits.push({ t: 'w', k: B.id, x: B.x, y: B.y, r: dr + 3, row: B.E.row, state: B.state });
      });
      // 5) holder bodies
      const midLabels = [];
      holders.sort((p, q2) => p.n - q2.n).forEach(h => {
        const r = Math.max(dr + 1, h.r), kind = h.act ? h.act.kind : 'unknown';
        if (kind === 'unknown') drawBlackHole(h.x, h.y, r, f * 0.6 + hash(h.k));
        else if (kind === 'mixed') {
          drawGlow(h.x, h.y, r, M.MINOR_GREY);
          ctx.setLineDash([3, 3]); ctx.strokeStyle = hexA(M.MINOR_GREY, 0.9); ctx.lineWidth = 1.2; circle(h.x, h.y, r + 4); ctx.stroke(); ctx.setLineDash([]);
        } else drawGlow(h.x, h.y, r, M.ACT[kind]);
        if (h.well && h.D.kind === 'handoff') {            // handoff chain: dashed collar; a flash when the core changes holder
          ctx.setLineDash([2, 3]); ctx.strokeStyle = hexA(h.D.color, 0.95); ctx.lineWidth = 1.6; circle(h.x, h.y, r + 4); ctx.stroke(); ctx.setLineDash([]);
          const ha = h.D.holderAt[a], hb = h.D.holderAt[b];
          if (u > 0 && ha && hb && ha !== hb) { ctx.strokeStyle = hexA(h.D.color, 0.8 * (1 - u)); ctx.lineWidth = 2.5; circle(h.x, h.y, r + 4 + u * 26 * sc); ctx.stroke(); }
        }
        hits.push({ t: 'h', k: h.k, x: h.x, y: h.y, r: r + 4, h });
        if (!h.well) midLabels.push({ txt: SC.sidOf(h.k), x: h.x + r + 3, y: h.y - r - 1, n: h.n });   // drawn after the well labels
      });
      // 6) mass-release shock rings and join/release captions (only while moving between samples)
      if (u > 0) wells.forEach(D => {
        const key = 'U:' + D.key, c = wellPos.get(key), gone = leftBy[a].get(D.key) || 0, came = joinBy[a].get(D.key) || 0;
        if (gone >= 5) {
          ctx.strokeStyle = hexA(D.color, 0.6 * (1 - u)); ctx.lineWidth = 2.5;
          circle(c.x, c.y, extent.get(key) + u * DL); ctx.stroke();
        }
        const msg = gone >= 5 ? `−${gone} released in one sample` : came >= 5 ? `+${came} first observed` : '';
        if (msg) {
          ctx.globalAlpha = Math.sin(Math.PI * u); ctx.font = `600 ${Math.max(11, 12 * sc)}px ${C.font}`;
          ctx.fillStyle = C.fg; ctx.textAlign = 'center'; ctx.fillText(msg, c.x, c.y - extent.get(key) - 8);
          ctx.globalAlpha = 1;
        }
      });
      // 7) well labels (one per well; collision-avoided, biggest first, then the grey well)
      const boxes = [];
      const order = wells.slice().sort((p, q2) => (p.kind === 'others' ? 0.5 : p.rank) - (q2.kind === 'others' ? 0.5 : q2.rank));
      order.forEach(D => {
        const key = 'U:' + D.key, c = wellPos.get(key), ex = extent.get(key), n = D.per[ir];
        let l1, l2;
        if (D.kind === 'others') { l1 = D.ma; l2 = n ? `${n} waiting in ${D.units.filter(U => U.per[ir]).length} of them` : 'none at this sample'; }
        else {
          l1 = D.kind === 'root' ? `${D.sid} ${D.ma}` : D.label;
          if (n) l2 = D.kind === 'root' ? `holds ${n} · ${actShort(wellAct(D, ir))}` : `holder ${SC.sidOf(D.holderAt[ir])} · ${actShort(wellAct(D, ir))} · ${n} queued`;
          else if (ir < D.first) l2 = 'not yet observed';
          else if (ir > D.last) l2 = 'no longer holding (last seen ' + M.fmt(M.T[D.last]) + ')';
          else l2 = 'not holding at this sample';
        }
        const fs = Math.max(10, 11 * sc), mark = D.kind === 'root' ? '◆ ' : '';
        ctx.font = `600 ${fs}px ${C.font}`;
        const w1 = ctx.measureText(mark + l1).width;
        ctx.font = `${Math.max(10, 10 * sc)}px ${C.font}`;
        const w2 = ctx.measureText(l2).width, wb = Math.max(w1, w2);
        const tryAt = y => {
          if (y - fs < 34 || y + fs + 3 > H - STRIP) return null;
          const bx = [c.x - wb / 2, y - fs, c.x + wb / 2, y + fs + 3];
          if (bx[0] < 2 || bx[2] > W - 2) return null;
          return boxes.some(p => bx[0] < p[2] && bx[2] > p[0] && bx[1] < p[3] && bx[3] > p[1]) ? null : bx;
        };
        // below the system, above it, then tight under / over the body itself (largest wells choose first)
        const br = holderR(D.peak) + 6, cands = [c.y + ex + fs + 2, c.y - ex - fs - 6, c.y + br + fs + 2, c.y - br - fs - 6];
        let bx = null, y = 0;
        for (const cy2 of cands) { bx = tryAt(cy2); if (bx) { y = cy2; break; } }
        if (!bx) return;                                   // no room: the well keeps its hover text
        boxes.push(bx);
        ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = C.soft;
        ctx.globalAlpha = n ? 1 : 0.55;
        ctx.textAlign = 'left'; ctx.font = `600 ${fs}px ${C.font}`;
        const x1 = c.x - w1 / 2 + (mark ? ctx.measureText(mark).width : 0);
        if (mark) { ctx.fillStyle = D.color; ctx.fillText('◆', c.x - w1 / 2, y); }
        ctx.strokeText(l1, x1, y); ctx.fillStyle = D.kind === 'others' ? C.muted : C.fg; ctx.fillText(l1, x1, y);
        ctx.font = `${Math.max(10, 10 * sc)}px ${C.font}`; ctx.fillStyle = C.muted; ctx.textAlign = 'center';
        ctx.strokeText(l2, c.x, y + fs + 1); ctx.fillText(l2, c.x, y + fs + 1);
        ctx.globalAlpha = 1;
      });
      // mid-chain blockers: small inline SID label, biggest first, skipped where it would overlap
      ctx.font = `600 ${Math.max(10, 10.5 * sc)}px ${C.font}`; ctx.textAlign = 'left';
      midLabels.sort((p, q2) => q2.n - p.n).forEach(L => {
        const w = ctx.measureText(L.txt).width, bx = [L.x, L.y - 10, L.x + w, L.y + 2];
        if (boxes.some(p => bx[0] < p[2] && bx[2] > p[0] && bx[1] < p[3] && bx[3] > p[1])) return;
        boxes.push(bx); ctx.fillStyle = C.fg; ctx.fillText(L.txt, L.x, L.y);
      });
      // ×N counts on clusters: largest first, never overlapping
      ctx.font = `600 ${Math.max(10, 10.5 * sc)}px ${C.font}`; ctx.textAlign = 'left';
      labels.sort((p, q2) => q2.n - p.n).slice(0, 18).forEach(L => {
        if (L.n < 2) return;
        const txt = '×' + L.n, w = ctx.measureText(txt).width, bx = [L.x, L.y - 10, L.x + w, L.y + 2];
        if (boxes.some(p => bx[0] < p[2] && bx[2] > p[0] && bx[1] < p[3] && bx[3] > p[1])) return;
        boxes.push(bx);
        ctx.lineWidth = 3; ctx.strokeStyle = C.soft; ctx.strokeText(txt, L.x, L.y); ctx.fillStyle = C.fg; ctx.fillText(txt, L.x, L.y);
      });
      // 8) HUD
      const nW = M.perSampleWaiters[ir], nH = holdCount[ir];
      ctx.textAlign = 'left'; ctx.fillStyle = C.fg; ctx.font = `600 ${Math.round(Math.max(16, 20 * sc))}px ${C.font}`;
      ctx.fillText(M.fmt(M.T[ir]), 14, 30);
      ctx.font = `${Math.max(10.5, 11 * sc)}px ${C.font}`; ctx.fillStyle = C.muted;
      ctx.fillText(`${nW} sessions waiting · ${nH} holders`, 14, 47);
      ctx.textAlign = 'right';
      ctx.fillText('10 s ASH samples · motion between samples is interpolated', W - 12, 20);
      ctx.restore();
      // 9) timeline strip (click to seek)
      const sx0 = 52, sx1 = W - 14, sw = (sx1 - sx0) / N, sy = H - STRIP + 4, sh = 18, mx = Math.max(...M.perSampleWaiters);
      ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, H - STRIP + 0.5); ctx.lineTo(W, H - STRIP + 0.5); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.font = `10px ${C.font}`; ctx.textAlign = 'left'; ctx.fillText('waiting', 8, sy + 13);
      for (let i = 0; i < N; i++) {
        const v = M.perSampleWaiters[i], hh = Math.max(1, sh * v / mx);
        ctx.fillStyle = i === ir ? C.accent : hexA(C.muted.startsWith('#') ? C.muted : '#5c6978', 0.45);
        ctx.fillRect(sx0 + i * sw + 0.5, sy + sh - hh, Math.max(0.5, sw - 1), hh);
      }
      const phx = sx0 + (f + 0.5) * sw;
      ctx.strokeStyle = C.fg; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(phx, sy - 2); ctx.lineTo(phx, sy + sh + 1); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.textAlign = 'center';
      const every = Math.max(1, Math.ceil(46 / (sw * 6)));  // minute ticks that fit
      for (let t = Math.ceil(M.T[0] / 60000) * 60000, m = 0; t <= M.T[N - 1]; t += 60000, m++) {
        if (m % every) continue;
        const i = (t - M.T[0]) / M.STEP; ctx.fillText(M.fmtHM(t), sx0 + (i + 0.5) * sw, H - 4);
      }
      strip = { x0: sx0, w: sw, y0: sy - 4, y1: H };
      q('ro').textContent = `${M.fmt(M.T[ir])} · sample ${ir + 1}/${N} · ${nW} waiting · ${nH} holders`;
      cv.setAttribute('data-frame-ms', (performance.now() - t0).toFixed(1));
      cv.setAttribute('data-info', `wells ${wells.length} · bodies ${bodies.length} · holders ${holders.length} · dots ${PARTICLES - budget}`);
    }
    let strip = null;

    // ---------- playback ----------
    let f = M.peakI, playing = false, raf = 0, last = 0, acc = 0;
    const slider = q('pos'); slider.value = f;
    function setF(v) { f = Math.max(0, Math.min(N - 1, v)); slider.value = f; draw(f); }
    function tick(ts) {
      const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0; last = ts;
      const spd = +q('spd').value;
      if (reduce) { acc += dt; if (acc >= 1 / spd) { acc = 0; setF(Math.floor(f) + 1); } }
      else setF(f + dt * spd);
      if (f >= N - 1) { pause(); return; }
      raf = requestAnimationFrame(tick);
    }
    function play() {
      if (f >= N - 1) setF(0);
      playing = true; last = 0; acc = 0; q('play').textContent = '❚❚ pause';
      raf = requestAnimationFrame(tick);
    }
    function pause() { playing = false; cancelAnimationFrame(raf); raf = 0; q('play').textContent = '▶ play'; }
    q('play').onclick = () => (playing ? pause() : play());
    q('rew').onclick = () => { pause(); setF(0); };
    slider.oninput = () => { pause(); setF(+slider.value); };
    const rebuild = () => { pause(); flowMemo.clear(); model(); legendHtml(); layout(); draw(f); };
    q('cap').onchange = () => { opt.cap = +q('cap').value; rebuild(); };
    q('grp').onchange = () => { opt.grp = q('grp').value; rebuild(); };
    if ('IntersectionObserver' in window) new IntersectionObserver(es => { es.forEach(e => { if (!e.isIntersecting && playing) pause(); }); }).observe(cv);
    mq('(prefers-color-scheme: dark)').addEventListener('change', () => draw(f));

    // ---------- hover + seek ----------
    let tipEl = null;
    const hideTip = () => { if (tipEl) tipEl.style.display = 'none'; };
    function showTip(e, html) {
      if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'mtip'; document.body.appendChild(tipEl); }
      tipEl.innerHTML = html; tipEl.style.display = 'block';
      const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
      let lx = e.clientX + 14, ly = e.clientY + 14;
      if (lx + w > innerWidth - 8) lx = e.clientX - w - 14;
      if (ly + h > innerHeight - 8) ly = e.clientY - h - 14;
      tipEl.style.left = lx + 'px'; tipEl.style.top = ly + 'px';
    }
    const idle = '<br><i>⇒ idle-in-transaction suspect (inactive sessions are not sampled), not proof</i>';
    function tipFor(hit) {
      const ir = Math.round(f);
      if (hit.t === 'h' && hit.h.well) {
        const D = hit.h.D, i = hit.h.ia, act = wellAct(D, i), win = `<br>window: ${M.fmt(M.T[D.first])}–${M.fmt(M.T[D.last])} · ≈${M.dur(D.sessionMs)} blocked session-time (est.)`;
        if (D.kind === 'others') return `<b>${M.esc(D.ma)}</b> · one grey well for every chain outside the top ${opt.cap}<br>${M.fmt(M.T[i])}: ${D.per[i]} waiting in:<br>` +
          D.units.filter(U => U.per[i]).sort((x, y) => y.per[i] - x.per[i]).slice(0, 6).map(U => `◆ ${M.esc(U.label)} (${U.per[i]})`).join('<br>') + win;
        if (D.kind === 'handoff') {
          const hk = D.holderAt[i], s = hk && M.sessions.get(hk);
          return `<b>⇄ handoff chain on ${M.esc(D.label)}</b><br>${D.handoffs.length} holder change(s) in the window; waiters re-parent at each one and stay in this well<br>` +
            `${M.fmt(M.T[i])}: holder <b>${hk ? M.esc(SC.sidOf(hk)) : '?'}</b> ${s ? M.esc(s.ma) : ''} · ${D.per[i]} queued<br>holder: ${M.esc(!act ? 'not involved' : act.kind === 'unknown' ? 'not seen active in ASH at this sample' : act.text)}` +
            (act && act.kind === 'unknown' ? idle : '') + `<br>victims wait on <b>${M.esc(M.shortEv(D.ev))}</b> · ${M.esc(D.obj || '?')}` + win;
        }
        const s = M.sessions.get(D.R.k), dir = M.childrenAt(i, D.R.k).length;
        return `<b>◆ root ${M.esc(D.sid)}</b> ${M.esc(s.ma)} · ${M.esc(s.user || '?')}<br>` +
          `${M.fmt(M.T[i])}: holds <b>${D.per[i]}</b> downstream (${dir} direct)<br>` +
          `holder: ${M.esc(!act ? 'not involved' : act.kind === 'unknown' ? 'not seen active in ASH at this sample' : act.text)}` +
          (act && act.kind === 'unknown' ? idle : '') + `<br>victims wait on <b>${M.esc(M.shortEv(D.ev))}</b> · ${M.esc(D.obj || '?')}` + win;
      }
      if (hit.t === 'h') {
        const k = hit.k, i = hit.h.ia, s = M.sessions.get(k), hk = holdI[i].get(k), act = M.activityAt(i, k);
        const ex = hk ? M.at[i].get(M.childrenAt(i, k)[0]) : null;
        return `<b>mid-chain blocker ${M.esc(SC.sidOf(k))}</b> ${M.esc(s.ma)} · ${M.esc(s.user || '?')}<br>` +
          `${M.fmt(M.T[i])}: holds <b>${hk ? hk.down : 0}</b> downstream (${hk ? hk.direct : 0} direct)<br>` +
          `holder: ${M.esc(!act ? 'not involved' : act.kind === 'unknown' ? 'not seen active in ASH at this sample' : act.text)}` +
          (ex ? `<br>victims wait on <b>${M.esc(M.shortEv(ex.ev))}</b> · ${M.esc(ex.obj || '?')}` : '');
      }
      if (hit.t === 'c') {
        const E = hit.E, n = Math.round(hit.n);
        if (E.kind === 'grp') return `<b>×${n} ${M.esc(E.G.ma)}</b> · cluster of similar waiters<br>waiting on <b>${M.esc(SC.sidOf(E.G.parent))}</b> · ${M.esc(M.shortEv(E.G.ev))} · ${M.esc(E.row.obj || '?')}<br>` +
          `${n} of the group's ${E.G.members.length} sessions waiting at ${M.fmt(M.T[ir])}<br><i>membership is window-level: same blocker, module/action and event</i>`;
        if (E.kind === 'queue') return `<b>×${n} queued</b> in ${M.esc(E.D.label)}<br>mostly ${M.esc(M.shortEv(E.ev))} · ${M.esc(E.row.obj || '?')}<br>they re-parent to each new holder and stay in this cluster`;
        return `<b>×${n} waiting</b> in ${M.esc(E.D.ma)}<br>mostly ${M.esc(M.shortEv(E.ev))}`;
      }
      const r = hit.row, ag = (age[ir] && age[ir].get(hit.k)) || age[r.i].get(hit.k) || 1;
      return `<b>SID ${M.esc(SC.sidOf(r.k))}</b> ${M.esc(r.module)}/${M.esc(r.action)} · ${M.esc(r.user || '?')}<br>` +
        `waits on <b>${M.esc(SC.sidOf(r.bk))}</b> · ${M.esc(M.shortEv(r.ev))} · ${M.esc(r.obj || '?')}<br>` +
        (hit.state === 'join' ? 'first observed at ' + M.fmt(M.T[r.i]) :
          hit.state === 'leave' ? 'last observed at ' + M.fmt(M.T[r.i]) :
            `seen waiting in ${ag} consecutive sample(s) (≈${M.dur(ag * M.STEP)}, sampled)`);
    }
    cv.addEventListener('mousemove', e => {
      const bb = cv.getBoundingClientRect(), x = e.clientX - bb.left, y = e.clientY - bb.top;
      if (strip && y >= strip.y0) {
        const i = Math.max(0, Math.min(N - 1, Math.floor((x - strip.x0) / strip.w)));
        cv.style.cursor = 'pointer';
        showTip(e, `<b>${M.fmt(M.T[i])}</b> · ${M.perSampleWaiters[i]} waiting<br>click to jump here`);
        return;
      }
      cv.style.cursor = 'default';
      let best = null, bd = 1e9;
      hits.forEach(h => { const d = Math.hypot(h.x - x, h.y - y); if (d < h.r && d < bd) { bd = d; best = h; } });
      best ? showTip(e, tipFor(best)) : hideTip();
    });
    cv.addEventListener('mouseleave', hideTip);
    cv.addEventListener('click', e => {
      const bb = cv.getBoundingClientRect(), x = e.clientX - bb.left, y = e.clientY - bb.top;
      if (strip && y >= strip.y0) { pause(); setF(Math.max(0, Math.min(N - 1, Math.floor((x - strip.x0) / strip.w)))); }
    });

    // ---------- size + first still frame (the peak sample) ----------
    model(); legendHtml(); layout(); draw(f);
    if ('ResizeObserver' in window) {
      let lw = W, tmr = 0;
      new ResizeObserver(() => {
        clearTimeout(tmr);
        tmr = setTimeout(() => { const w = Math.max(320, host.clientWidth || 760); if (Math.abs(w - lw) > 1) { lw = w; layout(); draw(f); } }, 60);
      }).observe(host);
    }
  }
});
