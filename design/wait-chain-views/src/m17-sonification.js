MOCK.add({
  id: 'm17',
  group: 'Even wilder',
  title: 'Hear the incident — the blocking window as a score you can play',
  question: 'Can you hear a pile-up building, and hear which holder is silently causing it, without looking at a chart?',
  scores: { value: 1, effort: 2, wild: 3 },
  read: [
    'A piano roll: time runs left → right, one <b>voice</b> (band) per root blocker in its chain colour. Pitch rises with log₂(1 + sessions held), snapped to a C-major pentatonic scale, so overlapping voices never clash. A note lasts while the held count stays on one pitch.',
    'Note brightness = velocity = new waiters at that sample (fan-in growth). MONTH_END 600 is the rising, loud phrase from 08:05:10; ETL_LOAD 287 is one quiet low note through the whole window.',
    'The <b>drone</b> track hums while a holder is not seen active in ASH (idle-in-transaction suspect); louder = more sessions held by such holders. ✶ on the percussion track = mass release (≥5 waiters of one chain gone in one sample): −6 at 08:07:40 and −34 at 08:08:10.',
    '▶ play renders it with WebAudio: 40 samples in ≈11 s, voices panned left → right in impact order. Audio starts only on click; volume starts low. Click a track label to mute it.',
    'At ~200 concurrent: only the top 9 chains by blocked session-time get a voice; every other chain feeds one <b>“+K more chains”</b> murmur (filtered noise whose loudness follows how many wait there). A <b>handoff chain</b> (≥ 3 holders rotating on one row, block or lock) is one voice; each holder change re-attacks the note (tick), so a convoy sounds like a stutter, not 40 voices.'
  ],
  better: [
    'Honestly, mostly a gimmick: it would play well in a post-mortem, and the score doubles as a compact one-row-per-culprit timeline.',
    'Serious angle: ambient NOC monitoring. A live version lets an on-call DBA <i>hear</i> a pitch climbing (pile-up growing) or the drone starting (a silent holder) while looking at something else.',
    'Accessibility: an audio overview of the whole window for people who cannot read a dense Gantt. The mapping is learnable: higher = more sessions stuck, hum = holder not doing anything visible.'
  ],
  cost: [
    'Sound carries little at a time: exact counts, SIDs and objects still need the visual views. Nine voices are already near what an ear can separate, so that is the default cap; long windows are squeezed to ≤ 24 s.',
    'Pitch is log-compressed and quantised, so 34 and 40 held sound the same. 10 s samples are squeezed to 0.28 s each: rhythm reflects samples, not real timing, and sampled ≠ continuous.',
    'Drone = not seen active in ASH, not proven idle. A release hit fits COMMIT, ROLLBACK or a kill; it does not prove which.',
    'Needs WebAudio, a user gesture and restraint: never autoplay, low default volume, a visible stop.'
  ],
  render(host, M) {
    const N = M.T.length, SPS = Math.max(0.05, Math.min(0.28, 24 / N));   // seconds of audio per ASH sample (≤ 24 s in total)
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const PENTA = [0, 2, 4, 7, 9], NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
    const DMAX = 13;
    const deg = n => (n > 0 ? Math.min(DMAX, Math.round(Math.log2(1 + n) * 2.5)) : null);
    const semis = d => 12 * Math.floor(d / 5) + PENTA[d % 5];
    const freq = d => 130.81 * Math.pow(2, semis(d) / 12);    // degree 0 = C3
    const noteName = d => NAMES[semis(d) % 12] + (3 + Math.floor(semis(d) / 12));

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

    // ---------- derive the score from the data ----------
    const opt = { cap: 9 };
    let SC, units, voices, unseen, unseenN, maxUnseen, gone, maxGone, maxPeak, memAt, othersMax;
    const HIT = 5;
    function model() {
    SC = scaleModel(M, opt.cap); units = SC.units;
    memAt = M.T.map((_, i) => {                             // display unit -> Set(waiters in its trees) at i
      const m = new Map();
      M.at[i].forEach((r, k) => { const uk = SC.dispAt(i, k).key; if (!m.has(uk)) m.set(uk, new Set()); m.get(uk).add(k); });
      return m;
    });
    const joinsAt = (rk, i) => {
      if (i === 0) return 0;                                // window start: already waiting, not growth
      const now = memAt[i].get(rk), prev = memAt[i - 1].get(rk) || new Set();
      let j = 0; if (now) now.forEach(k => { if (!prev.has(k)) j++; }); return j;
    };
    const voiced = SC.shown;                                // one voice per top chain (root or handoff chain)
    maxPeak = Math.max(...voiced.map(U => U.peak));
    voices = voiced.map((R, n) => {
      const notes = []; let cur = null;
      for (let i = 0; i < N; i++) {
        const c = R.per[i], d = deg(c), j = joinsAt(R.key, i);
        // a handoff chain re-attacks its note whenever the holder changes (the convoy stutters)
        const hand = R.kind === 'handoff' && i > 0 && R.holderAt[i] && R.holderAt[i - 1] && R.holderAt[i] !== R.holderAt[i - 1];
        if (d == null) { cur = null; continue; }
        if (cur && cur.deg === d && j === 0 && !hand) { cur.i1 = i; cur.nMax = Math.max(cur.nMax, c); cur.nEnd = c; continue; }
        cur = { R, i0: i, i1: i, deg: d, joins: j, hand, nStart: c, nMax: c, nEnd: c, vel: 0.32 + 0.68 * Math.min(1, j / 8) };
        notes.push(cur);
      }
      return { R, notes, pan: voiced.length > 1 ? -0.8 + 1.6 * n / (voiced.length - 1) : 0 };
    });
    // drone: sessions held by holders that are not seen active in ASH at that sample (smaller chains as one grey share)
    const unseenAt = (U, i) => {
      const hk = U.kind === 'root' ? U.R.k : U.holderAt[i];
      return U.per[i] > 0 && !!hk && (M.activityAt(i, hk) || {}).kind === 'unknown';
    };
    unseen = M.T.map((_, i) => {
      const out = voiced.filter(U => unseenAt(U, i)).map(U => ({ U, n: U.per[i] }));
      if (SC.others) { const rs = SC.others.units.filter(U => unseenAt(U, i)); const n = rs.reduce((s, U) => s + U.per[i], 0); if (n) out.push({ U: SC.others, n, rs }); }
      return out;
    });
    unseenN = unseen.map(us => us.reduce((s, x) => s + x.n, 0));
    maxUnseen = Math.max(1, ...unseenN);
    // percussion: waiters present at i-1 and gone at i, attributed to their chain at i-1. A hit (mass release) needs
    // ≥ HIT gone from ONE chain in one sample: many chains each losing a few (short buffer-busy waits, abandonment) stay ticks.
    gone = M.T.map((_, i) => {
      if (!i) return { n: 0, by: new Map(), hit: 0 };
      const by = new Map(), per = new Map(); let n = 0;
      M.at[i - 1].forEach((r, k) => {
        if (M.at[i].has(k)) return;
        n++; const U = SC.unitAt(i - 1, k);
        by.set(U.disp.key, (by.get(U.disp.key) || 0) + 1); per.set(U.key, (per.get(U.key) || 0) + 1);
      });
      let hit = 0; per.forEach(c => { if (c >= HIT) hit += c; });
      return { n, by, hit };
    });
    maxGone = Math.max(1, ...gone.map(g => g.hit));
    othersMax = SC.others ? Math.max(1, SC.others.peak) : 1;
    }
    model();

    // ---------- controls ----------
    const ctl = document.createElement('div'); ctl.className = 'mctl'; host.appendChild(ctl);
    ctl.innerHTML =
      '<button data-k="play" aria-label="play the incident as sound">▶ play (sound)</button>' +
      '<span>volume</span><input type="range" data-k="vol" min="0" max="1" step="0.01" value="0.15" style="flex:0 1 120px" aria-label="volume">' +
      '<select data-k="cap" aria-label="chains with their own voice"><option value="6">6 voices</option><option value="9" selected>9 voices</option><option value="12">12 voices</option></select>' +
      '<span data-k="st">≈' + Math.round(N * SPS) + ' s · audio starts only when you press play</span>';
    const q = k => ctl.querySelector('[data-k="' + k + '"]');

    // ---------- score (SVG; rebuilt when the voice cap changes) ----------
    const W = 760, L = 200, Rx = 746, top = 64, bandH = 30, pitch = 32;
    const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
    const muted = new Set();
    let s = null, x, g, trackEls = new Map(), noteEls = [], ph, yPerc, percH;
    const setPh = p => ph.setAttribute('transform', `translate(${(x.x0 + p * x.step).toFixed(1)},0)`);
    const yOf = (top0, d) => top0 + bandH - 5 - d / DMAX * (bandH - 10);
    function trackLabel(id, y0, l1, l2, color, glyph) {
      const lg = M.el('g', { style: 'cursor:pointer', tabindex: 0, role: 'button', 'aria-label': 'mute or unmute ' + l1 }, g);
      M.el('rect', { x: 0, y: y0, width: L - 8, height: bandH, fill: 'transparent' }, lg);
      if (color) M.el('text', { x: 0, y: y0 + 12, fill: color, style: 'fill:' + color, class: 'b', text: glyph || '◆' }, lg);
      M.el('text', { x: color ? 12 : 0, y: y0 + 12, class: 'b', text: l1 }, lg);
      const t2 = M.el('text', { x: color ? 12 : 0, y: y0 + 24, class: 'small muted', text: l2 }, lg);
      const toggle = () => {
        muted.has(id) ? muted.delete(id) : muted.add(id);
        const on = !muted.has(id);
        (trackEls.get(id) || []).forEach(n => n.style.opacity = on ? '' : '0.25');
        t2.textContent = on ? l2 : 'muted · click to unmute';
        applyMutes();
      };
      lg.addEventListener('click', toggle);
      lg.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      return lg;
    }
    const unitByKey = () => new Map(units.map(U => [U.key, U]));
    const unitName = U => (U.kind === 'root' ? '◆ ' + U.sid : U.short);
    function score() {
      if (s) s.remove();
      trackEls = new Map(); noteEls = [];
      const nBands = voices.length + (SC.others ? 1 : 0);
      const yDrone = top + nBands * pitch + 6, droneH = 34;
      yPerc = yDrone + droneH + 6; percH = 30;
      const yAxis = yPerc + percH + 6, H = yAxis + 22;
      s = M.svg(host, W, H);
      x = M.timeScale(L, Rx);
      g = M.el('g', {}, s);
      M.el('text', { x: 0, y: 13, class: 'small muted', text: 'pitch = log₂(1 + sessions held) on a C-major pentatonic scale: ' + [1, 3, 15, 40].map(n => n + ' held ≈ ' + noteName(deg(n))).join(' · ') }, g);
      M.el('text', { x: 0, y: 28, class: 'small muted', text: 'length = consecutive samples on that pitch · brightness = new waiters at the onset · beat = one 10 s sample, played as ' + (+SPS.toFixed(2)) + ' s' }, g);
      M.timeAxis(g, x, yAxis, top - 4);

      // dynamics row (total sessions waiting), with hairpins between markings
      M.el('text', { x: 0, y: 47, class: 'small muted', text: 'dynamics (all waiting)' }, g);
      const lvl = n => (n < 4 ? 'pp' : n < 10 ? 'p' : n < 25 ? 'mf' : n < 45 ? 'f' : 'ff');
      const marks = [];
      M.perSampleWaiters.forEach((n, i) => {
        const v = lvl(n), last = marks[marks.length - 1];
        if (!last) marks.push({ i, v });
        else if (v !== last.v) { if (i - last.i < 3) last.v = v; else marks.push({ i, v }); }
      });
      const ORD = ['pp', 'p', 'mf', 'f', 'ff'];
      marks.forEach((m, n) => {
        const mx = x.left(m.i) + (m.i ? 2 : 7);
        M.el('text', { x: mx, y: 47, text: m.v, style: 'font-family:Georgia,serif;font-style:italic;font-weight:700;font-size:12px' }, g);
        const nx = marks[n + 1];
        if (nx) {
          const a = mx + 18, b = x.left(nx.i) - 4, up = ORD.indexOf(nx.v) > ORD.indexOf(m.v);
          if (b - a > 10) {
            const pts = up ? [[b, 38], [a, 43], [b, 48]] : [[a, 38], [b, 43], [a, 48]];
            M.el('polyline', { points: pts.map(p => p.join(',')).join(' '), fill: 'none', stroke: 'var(--m-muted)', 'stroke-width': 1 }, g);
          }
        }
      });

      // voices: one per top chain; a handoff chain is ONE voice whose holder changes re-attack the note (tick)
      voices.forEach((V, n) => {
        const R = V.R, y0 = top + n * pitch, id = 'v' + R.key, hand = R.kind === 'handoff';
        const band = M.el('g', {}, g);
        M.el('rect', { x: L, y: y0, width: Rx - L, height: bandH, rx: 3, fill: R.color, 'fill-opacity': 0.07 }, band);
        [0, 5, 10].forEach(d => M.el('line', { x1: L, x2: Rx, y1: yOf(y0, d), y2: yOf(y0, d), stroke: R.color, 'stroke-opacity': 0.18, 'stroke-width': 0.8 }, band));
        V.notes.forEach(nt => {
          const r = M.el('rect', { x: x.left(nt.i0) + 0.6, y: yOf(y0, nt.deg) - 3.5, width: x.right(nt.i1) - x.left(nt.i0) - 1.2, height: 7, rx: 2,
            fill: R.color, 'fill-opacity': nt.vel, stroke: R.color, 'stroke-width': 1 }, band);
          if (nt.hand) M.el('line', { x1: x.left(nt.i0) + 0.6, x2: x.left(nt.i0) + 0.6, y1: yOf(y0, nt.deg) - 6, y2: yOf(y0, nt.deg) + 6, class: 'stroke-ink', 'stroke-width': 1 }, band);
          noteEls.push({ el: r, nt });
          M.tip(r, () => (hand ? `<b>⇄ ${M.esc(R.label)}</b>` : `<b>◆ ${M.esc(R.sid)}</b> ${M.esc(R.ma)}`) +
            `<br>${M.fmt(M.T[nt.i0])}${nt.i1 > nt.i0 ? '–' + M.fmt(M.T[nt.i1]) : ''} · ${nt.i1 - nt.i0 + 1} sample(s)<br>` +
            `${hand ? 'queue' : 'holds'} ${nt.nStart}${nt.nMax !== nt.nStart ? '–' + nt.nMax : ''} ${hand ? '' : 'downstream '}→ <b>${noteName(nt.deg)}</b> (degree ${nt.deg})<br>` +
            (nt.hand ? `holder changed ${M.esc(SC.sidOf(R.holderAt[nt.i0 - 1]))} → ${M.esc(SC.sidOf(R.holderAt[nt.i0]))}: note re-attacked<br>` : hand && R.holderAt[nt.i0] ? `holder ${M.esc(SC.sidOf(R.holderAt[nt.i0]))}<br>` : '') +
            (nt.i0 === 0 ? 'already waiting at window start (not growth) → soft' : `+${nt.joins} new waiter(s) at onset → velocity ${nt.vel.toFixed(2)}`) +
            `<br>stereo pan ${V.pan.toFixed(2)} (left = biggest chain)`);
        });
        trackEls.set(id, [band]);
        if (hand) trackLabel(id, y0, cut(R.short.replace(/^⇄ /, '') + ' · ' + R.roots.size + ' holders', 26), cut(`${M.shortEv(R.ev)} · ${R.handoffs.length} handoffs · peak ${R.peak}`, 34), R.color, '⇄');
        else trackLabel(id, y0, cut(`${R.sid} ${R.ma}`, 26), cut(`${M.shortEv(R.ev)} · peak ${R.peak}`, 34), R.color);
      });
      // the remainder: every smaller chain together, one band (heard as a murmur), never silently dropped
      if (SC.others) {
        const O = SC.others, y0 = top + voices.length * pitch, base = y0 + bandH - 3, band = M.el('g', {}, g);
        M.el('rect', { x: L, y: y0, width: Rx - L, height: bandH, rx: 3, fill: O.color, 'fill-opacity': 0.07 }, band);
        const pts = [];
        for (let i = 0; i < N; i++) { const h = (bandH - 6) * O.per[i] / othersMax; pts.push([x.left(i), base - h], [x.right(i), base - h]); }
        M.el('polygon', { points: [[x.left(0), base]].concat(pts, [[x.right(N - 1), base]]).map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '),
          fill: O.color, 'fill-opacity': 0.45, stroke: O.color, 'stroke-width': 0.8 }, band);
        for (let i = 0; i < N; i++) {
          if (!O.per[i]) continue;
          const hit = M.el('rect', { x: x.left(i), y: y0, width: x.step, height: bandH, fill: 'transparent' }, band);
          M.tip(hit, () => `<b>${M.fmt(M.T[i])}</b> · ${O.per[i]} waiting in smaller chains<br>` +
            O.units.filter(U => U.per[i]).sort((a, b) => b.per[i] - a.per[i]).slice(0, 4).map(U => `${M.esc(unitName(U))} ${M.esc(U.ma)} (${U.per[i]})`).join('<br>') +
            '<br><i>heard as one murmur (filtered noise): louder = more waiting</i>');
        }
        trackEls.set('others', [band]);
        trackLabel('others', y0, cut(O.ma, 26), cut(`murmur · ≈${M.dur(O.sessionMs)} · peak ${O.peak}`, 34), null);
      }

      // drone track
      const dg = M.el('g', {}, g), mid = yDrone + droneH / 2, half = droneH / 2 - 2;
      M.el('rect', { x: L, y: yDrone, width: Rx - L, height: droneH, rx: 3, class: 'soft' }, dg);
      M.el('line', { x1: L, x2: Rx, y1: mid, y2: mid, class: 'grid' }, dg);
      for (let i = 0; i < N; i++) {
        let cum = 0;
        unseen[i].slice().sort((a, b) => a.U.rank - b.U.rank).forEach(e => {
          const h = half * e.n / maxUnseen;
          M.el('rect', { x: x.left(i) + 0.4, y: mid - cum - h, width: x.step - 0.8, height: h, fill: e.U.color, 'fill-opacity': 0.75 }, dg);
          M.el('rect', { x: x.left(i) + 0.4, y: mid + cum, width: x.step - 0.8, height: h, fill: e.U.color, 'fill-opacity': 0.75 }, dg);
          cum += h;
        });
        const hit = M.el('rect', { x: x.left(i), y: yDrone, width: x.step, height: droneH, fill: 'transparent' }, dg);
        M.tip(hit, () => unseenN[i]
          ? `<b>${M.fmt(M.T[i])}</b> · drone level ${unseenN[i]}<br>sessions held by holders not seen active in ASH:<br>` +
            unseen[i].map(e => e.U.kind === 'others' ? `${e.n} in ${e.rs.length} smaller chain(s)` : `${M.esc(unitName(e.U))} ${M.esc(e.U.ma)} (${e.n})`).join('<br>') +
            '<br><i>idle-in-transaction suspects, not proof</i>'
          : `<b>${M.fmt(M.T[i])}</b> · no drone: every holder was seen active`);
      }
      trackEls.set('drone', [dg]);
      trackLabel('drone', yDrone + 2, 'drone', 'holder not seen active in ASH', null);

      // percussion track
      const pg = M.el('g', {}, g), pm = yPerc + percH / 2;
      M.el('rect', { x: L, y: yPerc, width: Rx - L, height: percH, rx: 3, class: 'soft' }, pg);
      const star = (cx, cy, r) => {
        let d = ''; for (let k = 0; k < 16; k++) { const a = Math.PI * k / 8 - Math.PI / 2, rr = k % 2 ? r * 0.42 : r; d += (k ? 'L' : 'M') + (cx + rr * Math.cos(a)).toFixed(1) + ',' + (cy + rr * Math.sin(a)).toFixed(1); }
        return d + 'Z';
      };
      const ub = unitByKey();
      const whoOf = G => {
        const es = [...G.by.entries()].sort((a, b) => b[1] - a[1]);
        return es.slice(0, 4).map(([uk, c]) => `${c} from ${M.esc(ub.has(uk) ? unitName(ub.get(uk)) : uk)}`).join(', ') + (es.length > 4 ? `, +${es.length - 4} more chains` : '');
      };
      for (let i = 1; i < N; i++) {                       // silent ticks first, so release labels sit on top
        const G = gone[i]; if (!G.n || G.hit) continue;
        const cx = x.left(i);
        M.el('line', { x1: cx, x2: cx, y1: pm - 4, y2: pm + 4, stroke: 'var(--m-muted)', 'stroke-width': 1.2 }, pg);
        const hit = M.el('rect', { x: cx - 4, y: yPerc, width: 8, height: percH, fill: 'transparent' }, pg);
        M.tip(hit, `<b>${M.fmt(M.T[i])}</b> · ${G.n} waiter(s) gone, no chain lost ${HIT}+ (silent tick)<br>${whoOf(G)}`);
      }
      // stars first, then their "−N" labels on top: biggest first, right of the star or else left, never overlapping
      const hitsI = [...gone.keys()].filter(i => gone[i].hit).sort((a, b) => gone[b].hit - gone[a].hit);
      hitsI.slice().reverse().forEach(i => {
        const G = gone[i], cx = x.left(i), r = 6 + 8 * Math.sqrt(G.hit / maxGone);
        const st = M.el('path', { d: star(cx, pm, r), class: 'ink' }, pg);
        M.tip(st, `<b>${M.fmt(M.T[i])}</b> · mass release: ${G.hit} waiters of one chain gone since ${M.fmt(M.T[i - 1])}` + (G.n > G.hit ? ` (${G.n} gone in all)` : '') + `<br>${whoOf(G)}<br>` +
          '<i>consistent with COMMIT, ROLLBACK or a kill; not proof of which</i>');
      });
      const placed = [];
      hitsI.forEach(i => {
        const G = gone[i], cx = x.left(i), r = 6 + 8 * Math.sqrt(G.hit / maxGone), lbl = '−' + G.hit, w = 8 + lbl.length * 6;
        const lx = [cx + r + 1, cx - r - 1 - w].find(x0 => x0 >= L && x0 + w <= Rx + 12 && !placed.some(b => x0 < b[1] && x0 + w > b[0]));
        if (lx == null) return;                        // no room: the star keeps its tooltip
        placed.push([lx, lx + w]);
        M.el('rect', { x: lx, y: pm - 7, width: w, height: 14, rx: 3, class: 'soft' }, pg);
        M.el('text', { x: lx + 3, y: pm + 4, class: 'small b', text: lbl }, pg);
      });
      trackEls.set('perc', [pg]);
      trackLabel('perc', yPerc, 'percussion', '✶ ≥5 of one chain gone in a sample', null);

      // playhead
      ph = M.el('g', { opacity: 0.35 }, g);
      M.el('line', { x1: 0, x2: 0, y1: top - 4, y2: yPerc + percH, stroke: 'var(--m-fg)', 'stroke-width': 1.5 }, ph);
      M.el('path', { d: 'M-4,' + (top - 9) + 'L4,' + (top - 9) + 'L0,' + (top - 3) + 'Z', class: 'ink' }, ph);
      setPh(0);
      s.setAttribute('data-info', `voices ${voices.length}${SC.others ? ' + others(' + SC.others.units.length + ')' : ''} · notes ${noteEls.length} · nodes ${g.getElementsByTagName('*').length}`);
    }
    score();
    q('cap').onchange = () => { stop(); opt.cap = +q('cap').value; model(); muted.clear(); score(); };

    // ---------- audio ----------
    let ac = null, master = null, gains = new Map(), srcs = [], t0 = 0, raf = 0, lastI = -1;
    const vol = () => +q('vol').value;
    function applyMutes() {
      if (!ac) return;
      gains.forEach((gn, id) => gn.gain.setTargetAtTime(muted.has(id) ? 0 : 1, ac.currentTime, 0.03));
    }
    function stop() {
      cancelAnimationFrame(raf); raf = 0;
      srcs.forEach(o => { try { o.stop(); } catch (e) { /* already stopped */ } });
      srcs = [];
      if (ac) { const c = ac; ac = null; c.close().catch(() => {}); }
      gains = new Map(); lastI = -1;
      noteEls.forEach(n => { n.el.setAttribute('stroke', n.nt.R.color); n.el.setAttribute('stroke-width', 1); });
      setPh(0); ph.setAttribute('opacity', 0.35);
      q('play').textContent = '▶ play (sound)';
      q('st').textContent = '≈' + Math.round(N * SPS) + ' s · audio starts only when you press play';
    }
    function play() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { q('st').textContent = 'WebAudio is not available in this browser'; return; }
      ac = new AC();
      master = ac.createGain(); master.gain.value = vol();
      const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
      t0 = ac.currentTime + 0.15;
      const bus = (id, pan) => {
        const gn = ac.createGain(); gn.gain.value = muted.has(id) ? 0 : 1; gains.set(id, gn);
        if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; gn.connect(p); p.connect(master); }
        else gn.connect(master);
        return gn;
      };
      voices.forEach(V => {
        const out = bus('v' + V.R.key, V.pan);
        V.notes.forEach(nt => {
          const o = ac.createOscillator(), ng = ac.createGain();
          o.type = 'triangle'; o.frequency.value = freq(nt.deg);
          const ts = t0 + nt.i0 * SPS, te = t0 + (nt.i1 + 1) * SPS;
          const peak = 0.16 * nt.vel * (0.55 + 0.45 * Math.log2(1 + nt.nMax) / Math.log2(1 + maxPeak));
          ng.gain.setValueAtTime(0, ts);
          ng.gain.linearRampToValueAtTime(peak, ts + 0.012);
          ng.gain.setTargetAtTime(peak * 0.6, ts + 0.02, 0.12);
          ng.gain.setTargetAtTime(0, te - 0.06, 0.02);
          o.connect(ng); ng.connect(out); o.start(ts); o.stop(te + 0.12); srcs.push(o);
        });
      });
      // drone: C2 + G2, level follows sessions held by unseen holders
      const dOut = bus('drone', 0), dg2 = ac.createGain(), lp = ac.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 260; dg2.gain.value = 0; lp.connect(dg2); dg2.connect(dOut);
      [[65.41, 'sawtooth'], [98.0, 'sine']].forEach(([fq, ty]) => {
        const o = ac.createOscillator(); o.type = ty; o.frequency.value = fq; o.connect(lp);
        o.start(t0); o.stop(t0 + N * SPS + 0.5); srcs.push(o);
      });
      for (let i = 0; i < N; i++) dg2.gain.setTargetAtTime(unseenN[i] ? 0.05 + 0.16 * Math.sqrt(unseenN[i] / maxUnseen) : 0, t0 + i * SPS, 0.06);
      dg2.gain.setTargetAtTime(0, t0 + N * SPS, 0.08);
      // percussion: noise burst + falling thump per mass release
      const pOut = bus('perc', 0), buf = ac.createBuffer(1, Math.round(ac.sampleRate * 0.5), ac.sampleRate), ch = buf.getChannelData(0);
      for (let k = 0; k < ch.length; k++) ch[k] = Math.random() * 2 - 1;
      for (let i = 1; i < N; i++) {
        if (!gone[i].hit) continue;
        const t = t0 + i * SPS, amp = 0.25 + 0.5 * Math.sqrt(gone[i].hit / maxGone);
        const nz = ac.createBufferSource(), f1 = ac.createBiquadFilter(), g1 = ac.createGain();
        nz.buffer = buf; f1.type = 'lowpass'; f1.frequency.value = 1400;
        g1.gain.setValueAtTime(amp, t); g1.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
        nz.connect(f1); f1.connect(g1); g1.connect(pOut); nz.start(t); nz.stop(t + 0.45); srcs.push(nz);
        const th = ac.createOscillator(), g2 = ac.createGain();
        th.frequency.setValueAtTime(150, t); th.frequency.exponentialRampToValueAtTime(45, t + 0.25);
        g2.gain.setValueAtTime(amp * 0.9, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        th.connect(g2); g2.connect(pOut); th.start(t); th.stop(t + 0.32); srcs.push(th);
      }
      // others: every smaller chain as ONE murmur (looped band-passed noise), level follows how many wait there
      if (SC.others) {
        const oOut = bus('others', 0.15), src = ac.createBufferSource(), bp = ac.createBiquadFilter(), og = ac.createGain();
        src.buffer = buf; src.loop = true; bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = 0.7; og.gain.value = 0;
        src.connect(bp); bp.connect(og); og.connect(oOut); src.start(t0); src.stop(t0 + N * SPS + 0.5); srcs.push(src);
        for (let i = 0; i < N; i++) og.gain.setTargetAtTime(SC.others.per[i] ? 0.03 + 0.09 * Math.sqrt(SC.others.per[i] / othersMax) : 0, t0 + i * SPS, 0.05);
        og.gain.setTargetAtTime(0, t0 + N * SPS, 0.08);
      }
      q('play').textContent = '■ stop';
      ph.setAttribute('opacity', 1);
      const frame = () => {
        if (!ac) return;
        const p = (ac.currentTime - t0) / SPS;
        if (p >= N + 0.4) { stop(); return; }
        const i = Math.max(0, Math.min(N - 1, Math.floor(p)));
        setPh(reduce ? i : Math.max(0, Math.min(N, p)));
        if (i !== lastI) {
          lastI = i;
          noteEls.forEach(n => { const on = n.nt.i0 <= i && i <= n.nt.i1; n.el.setAttribute('stroke', on ? 'var(--m-fg)' : n.nt.R.color); n.el.setAttribute('stroke-width', on ? 1.8 : 1); });
          q('st').textContent = `playing ${M.fmt(M.T[i])} · ${M.perSampleWaiters[i]} waiting` + (unseenN[i] ? ` · drone ${unseenN[i]}` : '') + (gone[i].hit ? ` · release −${gone[i].hit}` : '');
        }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    }
    q('play').onclick = () => (ac ? stop() : play());
    if ('IntersectionObserver' in window) new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting && ac) stop(); })).observe(host);   // never keep sounding off-screen
    q('vol').oninput = () => { if (ac && master) master.gain.setTargetAtTime(vol(), ac.currentTime, 0.03); };
  }
});
