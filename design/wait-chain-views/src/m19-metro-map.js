// m19 · Metro map of the incident. One metro line per root chain, corridors = contended object,
// octilinear entry/exit spurs, stations = detected events, schematic (√-compressed) time axis.
(function () {
  function css() {
    if (document.getElementById('m19-style')) return;
    const st = document.createElement('style'); st.id = 'm19-style';
    const dark = 'svg.mk .m19-river{fill:#1c3447} svg.mk text.m19-rv{fill:#9cc3e4}';
    st.textContent = `
svg.mk text.m19-t1{font-size:10.5px;font-weight:700;paint-order:stroke;stroke:var(--m-card);stroke-width:3px;stroke-linejoin:round}
svg.mk text.m19-t2{font-size:9.5px;fill:var(--m-muted);paint-order:stroke;stroke:var(--m-card);stroke-width:3px;stroke-linejoin:round}
svg.mk text.m19-title{font-size:17px;font-weight:800;letter-spacing:-.01em}
svg.mk text.m19-corr{font-size:10.5px;font-weight:800}
svg.mk .m19-river{fill:#d3e6f4}
svg.mk text.m19-rv{fill:#2c5f86;font-size:9.5px;font-weight:700}
svg.mk .m19-band{fill:var(--m-soft)}
svg.mk .m19-case{stroke:var(--m-card);fill:none;stroke-linejoin:round}
svg.mk .m19-hl{filter:drop-shadow(0 0 2px var(--m-fg))}
.m19-ctl button[aria-pressed="true"]{background:var(--m-accent);color:var(--m-card);border-color:var(--m-accent)}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]) ${dark.replace(/} /g, '} :root:not([data-theme="light"]) ')}}
:root[data-theme="dark"] ${dark.replace(/} /g, '} :root[data-theme="dark"] ')}`;
    document.head.appendChild(st);
  }

  // stepped line width = sessions held (few widths, like a transit map's line classes)
  const WSTEP = n => n >= 30 ? 14 : n >= 10 ? 11 : n >= 4 ? 8 : n >= 2 ? 5.5 : n >= 1 ? 3.5 : 0;
  const WCLASS = [[1, '1'], [2, '2–3'], [4, '4–9'], [10, '10–29'], [30, '30+']];

  // ---- convoy / hand-off detection (same copy in m11, m14, m19; candidate for common.js) ----
  // A resource whose per-sample root holder rotates (≥ 3 holders, ≥ 3 changes, one holder in ≥ 80 % of
  // its samples) is a hand-off chain. Resources of one object + event merge into one convoy.
  const CONVOY = { MIN_HOLDERS: 3, MIN_HANDOFFS: 3, SINGLE_SHARE: 0.8 };
  function resKey(r) {
    const ev = r.ev || '';
    if (/^enq: TX - row lock/.test(ev) && r.curFile != null) return r.obj + '|row ' + r.curFile + '/' + r.curBlock + '/' + r.curRow;
    if (/^enq: (UL|TM)/.test(ev) && r.p2 != null) return ev + '|' + r.p2;
    if (r.curBlock != null && r.curFile != null) return r.obj + '|blk ' + r.curFile + '/' + r.curBlock;
    return r.obj + '|' + ev;
  }
  const cvCache = new WeakMap();
  function detectConvoys(M) {
    if (cvCache.has(M)) return cvCache.get(M);
    const N = M.T.length, byRes = new Map(), rootRes = new Map();
    for (let i = 0; i < N; i++) {
      const hold = new Map();
      M.at[i].forEach(r => {
        if (M.at[i].has(r.bk)) return;                       // blocker is itself waiting: not a root holder
        let h = hold.get(r.bk); if (!h) hold.set(r.bk, h = new Map());
        const k = resKey(r); h.set(k, (h.get(k) || 0) + 1);
      });
      hold.forEach((m, bk) => {
        let best = null, bv = -1; m.forEach((v, k) => { if (v > bv) { bv = v; best = k; } });
        let e = byRes.get(best); if (!e) byRes.set(best, e = { key: best, at: new Map(), holders: new Set(), obj: null, ev: null });
        if (!e.at.has(i)) e.at.set(i, new Set()); e.at.get(i).add(bk); e.holders.add(bk);
        if (!e.obj) { const r0 = [...M.at[i].values()].find(r => r.bk === bk && resKey(r) === best); e.obj = r0.obj; e.ev = r0.ev; }
        let rr = rootRes.get(bk); if (!rr) rootRes.set(bk, rr = new Map()); rr.set(best, (rr.get(best) || 0) + 1);
      });
    }
    const fam = new Map();
    byRes.forEach(e => {
      if (e.holders.size < CONVOY.MIN_HOLDERS) return;
      const is = [...e.at.keys()].sort((a, b) => a - b);
      let single = 0; const ticks = [];
      is.forEach((i, j) => {
        const s = e.at.get(i); if (s.size === 1) single++;
        if (j && is[j - 1] === i - 1) { const p = e.at.get(i - 1); if ([...s].some(k => !p.has(k))) ticks.push(i); }
      });
      if (ticks.length < CONVOY.MIN_HANDOFFS || single / is.length < CONVOY.SINGLE_SHARE) return;
      const fk = e.obj + '|' + e.ev;
      let c = fam.get(fk); if (!c) fam.set(fk, c = { obj: e.obj, ev: e.ev, res: [], ticks: new Set(), holders: new Set() });
      c.res.push(e.key); ticks.forEach(t => c.ticks.add(t)); e.holders.forEach(h => c.holders.add(h));
    });
    const out = [];
    fam.forEach(c => {
      const resSet = new Set(c.res), roots = new Set();
      c.holders.forEach(h => {
        let tot = 0, on = 0; rootRes.get(h).forEach((v, k) => { tot += v; if (resSet.has(k)) on += v; });
        if (on / tot >= 0.5) roots.add(h);
      });
      const per = M.T.map(() => 0), sess = new Set();
      M.rows.forEach(r => { if (roots.has(M.rootAt(r.i, r.k))) { per[r.i]++; sess.add(r.k); } });
      const nz = per.map((v, i) => v ? i : -1).filter(i => i >= 0);
      if (!nz.length) return;
      const ticks = [...c.ticks].sort((a, b) => a - b);
      out.push({ id: 'cv:' + c.obj + '|' + c.ev, obj: c.obj, ev: c.ev, res: c.res, roots, per, sess, first: nz[0], last: nz[nz.length - 1],
        peak: Math.max(...per), samples: per.reduce((a, b) => a + b, 0), handoffs: ticks.length, ticks,
        where: c.res.length > 1 ? c.res.length + ' hot ' + (/\|row /.test(c.res[0]) ? 'rows' : 'blocks') : c.res[0].split('|')[1] });
    });
    out.sort((a, b) => b.samples - a.samples);
    cvCache.set(M, out);
    return out;
  }
  // Display units: convoys + the roots that are not convoy holders, ranked by blocked session-time;
  // identity colours go to the top 10 units after merging (the long tail is M.MINOR_GREY).
  function displayUnits(M) {
    const cvs = detectConvoys(M), inCv = new Map();
    cvs.forEach(c => c.roots.forEach(k => inCv.set(k, c)));
    const units = cvs.map(c => ({ kind: 'convoy', cv: c, k: c.id, samples: c.samples, per: c.per, first: c.first, last: c.last, peak: c.peak, obj: c.obj, ev: c.ev }))
      .concat(M.roots.filter(R => !inCv.has(R.k)).map(R => ({ kind: 'root', R, k: R.k, samples: R.samples, per: R.per, first: R.first, last: R.last, peak: R.peak, obj: R.obj, ev: R.ev })));
    units.sort((a, b) => b.samples - a.samples);
    units.forEach((u, n) => { u.rank = n; u.minor = n >= M.ROOT_PALETTE.length; u.color = u.minor ? M.MINOR_GREY : M.ROOT_PALETTE[n]; });
    const byK = new Map(units.map(u => [u.k, u]));
    return { units, cvs, byK, ofRoot: k => byK.get(inCv.has(k) ? inCv.get(k).id : k) };
  }

  // caps: corridors (rest → "other objects"), lines per corridor and in total (rest → one grey bundle per
  // corridor); a blip (≤ 3 waiters, ≤ 30 s) never gets its own line.
  const CORR_CAP = 6, LINES_PER_CORR = 4, LINES_MAX = 12, BLIP_WAITERS = 3, BLIP_MS = 30000;

  function model(M) {
    const N = M.T.length, D = displayUnits(M);
    const acc = new Map(D.units.map(u => [u.k, { u, branchPer: M.T.map(() => 0), spans: new Map(), evs: new Map(), objs: new Map(), cascade: -1, bLast: -1, mid: null, leaf: new Set() }]));
    M.rows.forEach(r => {                                               // one pass: every row goes to its per-sample unit
      const u = D.ofRoot(M.rootAt(r.i, r.k)), a = acc.get(u.k);
      let sp = a.spans.get(r.k); if (!sp) a.spans.set(r.k, sp = { k: r.k, first: r.i, last: r.i, ma: r.module + '/' + r.action });
      sp.first = Math.min(sp.first, r.i); sp.last = Math.max(sp.last, r.i);
      const direct = u.cv ? u.cv.roots.has(r.bk) : r.bk === u.k;
      if (!direct) { a.branchPer[r.i]++; if (a.bLast < r.i) a.bLast = r.i; if (a.cascade < 0 || r.i < a.cascade) { a.cascade = r.i; a.mid = r.bk; a.leaf = new Set(); } if (r.i === a.cascade) a.leaf.add(r.k); }
      a.evs.set(r.ev, (a.evs.get(r.ev) || 0) + 1); a.objs.set(r.obj, (a.objs.get(r.obj) || 0) + 1);
    });
    return D.units.map(u => {
      const a = acc.get(u.k), R = u.cv ? null : u.R;
      const joins = M.T.map(() => 0), leaves = M.T.map(() => 0);
      a.spans.forEach(s => { joins[s.first]++; if (s.last + 1 < N && !M.at[s.last + 1].has(s.k)) leaves[s.last + 1]++; });   // re-parented is not released
      const main = u.per.map((v, i) => v - a.branchPer[i]);
      let unseen = 0, tot = 0; const actTxt = new Map();
      if (R) for (let i = u.first; i <= u.last; i++) { const x = M.activityAt(i, R.k); if (!x) continue; tot++; if (x.kind === 'unknown') unseen++; actTxt.set(x.text, (actTxt.get(x.text) || 0) + 1); }
      else for (let i = u.first; i <= u.last; i++) u.cv.roots.forEach(h => { if (M.at[i].has(h) || !M.childrenAt(i, h).length) return; const x = M.activityAt(i, h); if (x) actTxt.set(x.text, (actTxt.get(x.text) || 0) + 1); });
      let obj = '?', ov = -1; a.objs.forEach((v, k) => { if (v > ov) { ov = v; obj = k; } });
      const peak = Math.max(...u.per);
      // R-like view for the drawing code: identity, colour, rank, counts
      const RR = R ? { k: R.k, sid: R.sid, ma: R.ma, user: R.user, ev: R.ev, peak: R.peak, samples: u.samples, sessionMs: R.sessionMs, per: u.per, color: u.color, rank: u.rank, anon: R.anon }
        : { k: u.k, sid: null, ma: 'convoy · ' + u.cv.roots.size + ' holders', user: null, ev: u.ev, peak, samples: u.samples, sessionMs: u.samples * M.STEP, per: u.per, color: u.color, rank: u.rank, cv: u.cv };
      return { R: RR, u, cv: u.cv || null, obj: u.cv ? u.cv.obj : obj, first: u.first, last: u.last, per: u.per, main, branchPer: a.branchPer, joins, leaves,
        cascade: u.cv ? -1 : a.cascade, bLast: a.bLast, mid: a.mid, leaf: [...a.leaf], spans: [...a.spans.values()], wMax: WSTEP(Math.max(...main)),
        idle: !!R && tot >= 6 && unseen / tot > .8, actTxt, blip: !u.cv && peak <= BLIP_WAITERS && (u.last - u.first + 1) * M.STEP <= BLIP_MS };
    });
  }

  function build(box, M, toScale) {
    const N = M.T.length, T = M.T, fmt = M.fmt, esc = M.esc;
    const W = 760, X0 = 122, X1 = 704, SP = 10;
    const all = model(M);

    // ---------- corridors (dominant contended object), capped; lines capped per corridor and overall ----------
    const corr = new Map();
    all.forEach(L => { if (!corr.has(L.obj)) corr.set(L.obj, { obj: L.obj, objs: [L.obj], lines: [], samples: 0, evs: new Map() }); const c = corr.get(L.obj); c.lines.push(L); c.samples += L.R.samples; c.evs.set(M.shortEv(L.R.ev), (c.evs.get(M.shortEv(L.R.ev)) || 0) + L.R.samples); });
    let CS = [...corr.values()].sort((a, b) => b.samples - a.samples);
    if (CS.length > CORR_CAP + 1) {                                     // the tail of objects shares one "other objects" corridor
      const tail = CS.slice(CORR_CAP), o = { obj: 'other objects', other: true, objs: [].concat(...tail.map(c => c.objs)), lines: [].concat(...tail.map(c => c.lines)), samples: 0, evs: new Map() };
      tail.forEach(c => { o.samples += c.samples; c.evs.forEach((v, k) => o.evs.set(k, (o.evs.get(k) || 0) + v)); });
      CS = CS.slice(0, CORR_CAP).concat([o]);
    }
    CS.forEach(c => {
      c.lines.sort((a, b) => b.R.samples - a.R.samples); c.lines.forEach(L => { L.c = c; });
      const cand = c.lines.filter(L => !L.blip);
      c.show = cand.slice(0, LINES_PER_CORR); c.fold = c.lines.filter(L => c.show.indexOf(L) < 0);
      if (c.fold.length === 1 && !c.fold[0].blip) { c.show.push(c.fold[0]); c.fold = []; }   // never bundle a single chain
    });
    { const sh = [].concat(...CS.map(c => c.show)).sort((a, b) => b.R.samples - a.R.samples);
      sh.slice(LINES_MAX).forEach(L => { L.c.show.splice(L.c.show.indexOf(L), 1); L.c.fold.push(L); }); }
    CS = CS.filter(c => c.show.length || c.fold.length);
    const lines = [].concat(...CS.map(c => c.show)), nFold = CS.reduce((a, c) => a + c.fold.length, 0);
    CS.forEach(c => {
      c.lines = c.show;
      if (c.fold.length) {
        const per = T.map((_, i) => c.fold.reduce((a, L) => a + L.per[i], 0));
        c.bundle = { lines: c.fold, per, samples: c.fold.reduce((a, L) => a + L.R.samples, 0), first: Math.min(...c.fold.map(L => L.first)), last: Math.max(...c.fold.map(L => L.last)), c };
      }
    });
    CS.forEach(c => {
      c.lines.sort((a, b) => a.first - b.first || b.R.samples - a.R.samples);
      let up = -1, dn = 1;          // first line on the centre track, then alternate above / below
      c.lines.forEach((L, j) => {
        const hasB = L.cascade >= 0;
        if (j === 0) { L.track = 0; if (hasB) { L.btrack = 1; dn = 2; } }
        else if (j % 2 === 1) { if (hasB) { L.btrack = up; L.track = up - 1; up -= 2; } else L.track = up--; }
        else { if (hasB) { L.btrack = dn; L.track = dn + 1; dn += 2; } else L.track = dn++; }
      });
      const tr = [].concat(...c.lines.map(L => L.cascade >= 0 ? [L.track, L.btrack] : [L.track]));
      if (!tr.length) tr.push(0);
      c.tmin = Math.min(...tr); c.tmax = Math.max(...tr);
      if (c.bundle) { c.bundle.track = c.lines.length ? c.tmax + 1 : 0; c.tmax = c.bundle.track; }   // the bundle runs on the outer bottom track
      c.maxW = Math.max(3, ...c.lines.map(L => L.wMax));
    });

    // ---------- stations ----------
    lines.forEach(L => {
      const R = L.R, st = [];
      st.push(L.first > 0 ? { i: L.first, kind: 'onset' } : { i: 0, kind: 'origin' });
      let ri = -1, rv = 0;
      for (let i = L.first + 1; i <= L.last; i++) if (L.joins[i] > rv) { rv = L.joins[i]; ri = i; }
      if (ri > 0 && rv >= Math.max(5, .2 * R.peak)) st.push({ i: ri, kind: 'rush', n: rv });
      const pi = R.per.indexOf(R.peak);
      if (R.peak >= 10 && pi !== L.first && pi !== ri) st.push({ i: pi, kind: 'peak', n: R.peak });
      if (!L.cv) {                                                     // early leavers: one station per line at its biggest wave
        const waves = []; for (let i = L.first + 1; i <= L.last; i++) if (L.leaves[i] >= 3) waves.push(i);
        if (waves.length) { const bi = waves.reduce((b, i) => L.leaves[i] > L.leaves[b] ? i : b, waves[0]);
          st.push({ i: bi, kind: 'leave', n: waves.reduce((a, i) => a + L.leaves[i], 0), waves: waves.length, w0: waves[0], w1: waves[waves.length - 1] }); }
      } else {                                                          // convoy: one hand-off station mid-way (the ties mark each hand-off)
        const tk = L.cv.ticks, mid = tk[Math.floor(tk.length / 2)];
        st.push({ i: mid, kind: 'handoff', n: L.cv.handoffs });
      }
      if (L.cascade >= 0) st.push({ i: L.cascade, kind: 'inter' });
      st.push(L.last < N - 1 ? { i: L.last, kind: 'term', n: L.leaves[L.last + 1] } : { i: N - 1, kind: 'cont' });
      st.forEach(s => { s.L = L; });
      L.st = st;
    });

    // ---------- schematic x: key times spaced by √gap (or linearly when "to scale") ----------
    const keys = [...new Set([0, N - 1].concat(...lines.map(L => L.st.map(s => s.i))))].sort((a, b) => a - b);
    const wts = keys.slice(1).map((k, j) => toScale ? k - keys[j] : Math.sqrt(k - keys[j]));
    const tot = wts.reduce((a, b) => a + b, 0);
    const kx = [X0]; wts.forEach((w, j) => kx.push(kx[j] + (X1 - X0) * w / tot));
    const xf = v => {
      for (let j = 0; j < keys.length - 1; j++) if (v <= keys[j + 1]) return kx[j] + (v - keys[j]) * (kx[j + 1] - kx[j]) / (keys[j + 1] - keys[j]);
      return X1 + (v - keys[keys.length - 1]) * (kx[kx.length - 1] - kx[kx.length - 2]) / ((keys[keys.length - 1] - keys[keys.length - 2]) || 1);
    };

    // ---------- vertical layout ----------
    const LZ = 58, TOPY = 64;
    let y = TOPY;
    CS.forEach(c => {
      const half = c.maxW / 2 + 5;
      c.portalTop = y + LZ; c.bandTop = c.portalTop + 9;
      c.cy = c.bandTop + half - c.tmin * SP;
      c.bandBot = c.cy + c.tmax * SP + half; c.portalBot = c.bandBot + 9;
      y = c.portalBot;
    });
    const mapBot = y + LZ;
    const hasCv = lines.some(L => L.cv), legRows = Math.max(5 + (hasCv ? 1 : 0) + (nFold ? 1 : 0), Math.ceil(lines.length / 2));
    const riverY = mapBot + 2; let legY = riverY + 44; const legH = 104 + (legRows - 5) * 14;
    const H = legY + legH + 4;
    const s = M.svg(box, W, H);
    const G = {}; ['band', 'peak', 'case', 'line', 'stn', 'lead', 'lbl', 'hit'].forEach(n => { G[n] = M.el('g', {}, s); });
    const yT = (c, t) => c.cy + t * SP;

    // corridor bands + names
    CS.forEach(c => {
      M.el('rect', { x: X0 - 22, y: c.bandTop, width: X1 - X0 + 44, height: c.bandBot - c.bandTop, rx: Math.min(14, (c.bandBot - c.bandTop) / 2), class: 'm19-band' }, G.band);
      const mid = (c.bandTop + c.bandBot) / 2;
      const cn = M.el('text', { x: 2, y: mid - 1, class: 'm19-corr', text: c.obj }, G.band);
      const sub = c.other ? `${c.objs.length} objects · ` : '';
      const cs = M.el('text', { x: 2, y: mid + 11, class: 'small muted', text: `${sub}${c.lines.length} line${c.lines.length !== 1 ? 's' : ''}${c.bundle ? ' + ' + c.bundle.lines.length + ' small' : ''} · ${[...c.evs.entries()].sort((a, b) => b[1] - a[1])[0][0]}` }, G.band);
      if (c.other) M.tip(cs, `<b>other objects</b>: ${c.objs.slice(0, 12).map(esc).join(', ')}${c.objs.length > 12 ? ', …' : ''}`);
      let f = cs.textContent; while (cs.getComputedTextLength() > X0 - 28 && f.length > 4) { f = f.slice(0, -1); cs.textContent = f.trim() + '…'; }
      c.nameBox = [0, mid - 12, Math.max(cn.getComputedTextLength(), cs.getComputedTextLength()) + 4, mid + 14]; c.nameBox.t = true;
    });

    // peak ("rush hour") marker
    const pkx = xf(M.peakI);
    M.el('line', { x1: pkx, x2: pkx, y1: TOPY + 4, y2: mapBot, stroke: 'var(--m-muted)', 'stroke-dasharray': '2 4', opacity: .7 }, G.peak);
    const pkLbl = M.el('text', { x: pkx + 5, y: TOPY + 12, class: 'small muted', text: `rush hour · ${M.perSampleWaiters[M.peakI]} waiting at ${fmt(T[M.peakI])}` }, G.peak);

    // ---------- lines ----------
    const obstacles = [], diag = [];   // label collision boxes [x0,y0,x1,y1]
    const pathD = pts => pts.map((p, j) => (j ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    const seg = (pts, w, color, cap) => {
      M.el('path', { d: pathD(pts), class: 'm19-case', 'stroke-width': w + 3, 'stroke-linecap': cap || 'round' }, G.case);
      return M.el('path', { d: pathD(pts), fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': cap || 'round', 'stroke-linejoin': 'round' }, G.line);
    };
    lines.forEach(L => {
      const c = L.c, R = L.R, yt = yT(c, L.track), color = R.color;
      // entry / exit side: the one that crosses fewer active tracks (ties: outward; centre line enters top, leaves bottom)
      const crossings = (i, side) => {
        let n = 0;
        c.lines.forEach(o => {
          if (o === L) return;
          const tr = [[o.track, o.first, o.last]]; if (o.cascade >= 0) tr.push([o.btrack, o.cascade, o.bLast]);
          tr.forEach(t => { if (t[1] <= i && i <= t[2] && (side < 0 ? t[0] < L.track : t[0] > L.track)) n++; });
        });
        return n;
      };
      const pick = (i, dflt) => { const a = crossings(i, -1), b = crossings(i, 1); return a < b ? -1 : b < a ? 1 : dflt; };
      const pref = L.track < 0 ? -1 : L.track > 0 ? 1 : 0;
      L.inSide = pick(L.first, pref || -1); L.outSide = pick(L.last, pref || 1);
      const ypIn = L.inSide < 0 ? c.portalTop : c.portalBot, ypOut = L.outSide < 0 ? c.portalTop : c.portalBot;
      const pieces = [], dyIn = Math.abs(yt - ypIn), dyOut = Math.abs(yt - ypOut);
      const w0 = WSTEP(L.main[L.first]), w1 = WSTEP(L.main[L.last]);
      let xs = L.first === 0 ? X0 - 14 : xf(L.first) + 6 + dyIn, xe = L.last === N - 1 ? X1 + 12 : xf(L.last) - 6 - dyOut;
      if (xe - xs < 6) { const m = (xs + xe) / 2; xs = m - 3; xe = m + 3; }   // very short line: spurs steeper than 45° rather than crossing
      if (L.first === 0) L.startPt = [xs, yt];
      else {
        const x0 = xf(L.first), st = Math.max(0, Math.min(6, xs - x0 - 2));
        L.startPt = [x0, ypIn];
        pieces.push([[[x0, ypIn], [x0 + st, ypIn], [xs, yt]], w0]);
        diag.push([x0 + 4, Math.min(ypIn, yt), Math.max(xs, x0 + 6), Math.max(ypIn, yt)]);
      }
      if (L.last === N - 1) L.endPt = [xe, yt];
      else {
        const x1 = xf(L.last), st = Math.max(0, Math.min(6, x1 - xe - 2));
        L.endPt = [x1, ypOut];
        pieces.push([[[xe, yt], [x1 - st, ypOut], [x1, ypOut]], w1, 'butt']);
        diag.push([Math.min(xe, x1 - 6), Math.min(ypOut, yt), x1 - 4, Math.max(ypOut, yt)]);
      }
      L.xs = xs; L.xe = xe; L.yt = yt;
      // horizontal run, stepped width per sample
      let runs = [];
      for (let i = L.first; i <= L.last; i++) {
        const a = Math.max(xs, i === L.first ? xs : xf(i)), b = Math.min(xe, i === L.last ? xe : xf(i + 1)), w = WSTEP(L.main[i]);
        if (b <= a) continue;
        if (runs.length && runs[runs.length - 1][2] === w) runs[runs.length - 1][1] = b; else runs.push([a, b, w]);
      }
      const drawn = [];
      pieces.forEach(p => drawn.push(seg(p[0], p[1], color, p[2])));
      runs.forEach(r => drawn.push(seg([[r[0], yt], [r[1], yt]], r[2], color, 'butt')));
      // cascade branch (inner track) + interchange
      if (L.cascade >= 0) {
        const yb = yT(c, L.btrack), xb0 = Math.max(xf(L.cascade), xs + 2);
        const cont = L.bLast === N - 1 && L.last === N - 1;
        const xbe = cont ? X1 + 12 : xe - 2;
        let brs = [];
        for (let i = L.cascade; i <= L.bLast; i++) {
          const a = i === L.cascade ? xb0 : xf(i), b = i === L.bLast ? (cont ? xbe : xbe - SP) : Math.min(xbe - SP, xf(i + 1)), w = WSTEP(L.branchPer[i]);
          if (b <= a) continue;
          if (brs.length && brs[brs.length - 1][2] === w) brs[brs.length - 1][1] = b; else brs.push([a, b, w]);
        }
        brs.forEach(r => drawn.push(seg([[r[0], yb], [r[1], yb]], r[2], color, 'butt')));
        if (!cont) drawn.push(seg([[xbe - SP, yb], [xbe, yt]], WSTEP(L.branchPer[L.bLast]), color));
        L.inter = { x: xb0, y0: Math.min(yt, yb), y1: Math.max(yt, yb) };
        obstacles.push([X0 - 22, Math.min(yt, yb) - 6, X1 + 22, Math.max(yt, yb) + 6]);
      }
      // convoy: a tie across the line at every hand-off (holder change); ties closer than 3 px are merged
      if (L.cv) { let lastX = -1e9; L.cv.ticks.forEach(i => { const tx = xf(i); if (tx < xs + 2 || tx > xe - 2 || tx - lastX < 3) return; lastX = tx; const w = WSTEP(L.main[i]) / 2 + 1;
        M.el('line', { x1: tx, x2: tx, y1: yt - w, y2: yt + w, stroke: 'var(--m-card)', 'stroke-width': 1.3 }, G.line); }); }
      // direction markers: from before / beyond the window
      if (L.first === 0) M.el('path', { d: `M${xs - 7},${yt} L${xs + 1},${yt - 6} L${xs + 1},${yt + 6} Z`, fill: color }, G.line);
      if (L.last === N - 1) M.el('path', { d: `M${xe + 8},${yt} L${xe},${yt - 6} L${xe},${yt + 6} Z`, fill: color }, G.line);
      // line hover
      const hitPts = [L.startPt].concat(L.first === 0 ? [] : [[xs, yt]]).concat([[xe, yt], L.endPt]);
      const hit = M.el('path', { d: pathD(hitPts), fill: 'none', stroke: 'transparent', 'stroke-width': 10, 'pointer-events': 'stroke' }, G.hit);
      hit.addEventListener('mouseenter', () => drawn.forEach(d => d.classList.add('m19-hl')));
      hit.addEventListener('mouseleave', () => drawn.forEach(d => d.classList.remove('m19-hl')));
      M.tip(hit, () => L.cv ? `<b style="color:${color}">⇄ convoy on ${esc(L.obj)}</b> (${esc(L.cv.where)})<br>${L.cv.handoffs} hand-offs among ${L.cv.roots.size} holders · ${esc(R.ev)}<br>` +
        `first → last seen ${fmt(T[L.first])} → ${fmt(T[L.last])} · peak ${R.peak} waiting · ${L.spans.length} sessions · ≈ ${M.dur(R.sessionMs)} blocked session-time (rows × 10 s)<br>` +
        `holders: ${[...L.actTxt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, n]) => esc(t) + ' ×' + n).join(', ')}<br><i>One line for the whole hand-off chain; white ties = holder changes.</i>`
        : `<b style="color:${color}">◆${R.sid} ${esc(R.ma)}</b> (${esc(R.user || '?')})<br>corridor <b>${esc(L.obj)}</b> · ${esc(R.ev)}<br>` +
        `blocking ${fmt(T[L.first])} → ${fmt(T[L.last])} (first → last seen${L.first === 0 ? '; already blocking at window start' : ''}${L.last === N - 1 ? '; still blocking at window end' : ''})<br>` +
        `peak ${R.peak} held · ${L.spans.length} sessions · ≈ ${M.dur(R.sessionMs)} blocked session-time (rows × 10 s)<br>` +
        `holder: ${[...L.actTxt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, n]) => esc(t) + ' ×' + n).join(', ')}` +
        (L.idle ? '<br><b>never seen active in ASH: idle-in-transaction suspect</b>' : ''));
    });
    // ---------- "other lines" bundles: one thin grey line per corridor where any folded chain is active ----------
    CS.forEach(c => {
      const B = c.bundle; if (!B) return;
      const yb = yT(c, B.track), runs = []; let a = -1;
      for (let i = 0; i <= N; i++) {
        const on = i < N && B.per[i] > 0;
        if (on && a < 0) a = i;
        if (!on && a >= 0) { if (runs.length && a - runs[runs.length - 1][1] <= 3) runs[runs.length - 1][1] = i - 1; else runs.push([a, i - 1]); a = -1; }
      }
      const g = M.el('g', {}, G.line);
      runs.forEach(([p, q]) => {
        const x0 = p === 0 ? X0 - 14 : xf(p) - 2, x1 = q === N - 1 ? X1 + 12 : Math.max(xf(q) + 2, x0 + 4);
        M.el('line', { x1: x0, x2: x1, y1: yb, y2: yb, stroke: M.MINOR_GREY, 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-dasharray': '6 2.5', opacity: .9 }, g);
      });
      const hitB = M.el('line', { x1: X0 - 14, x2: X1 + 12, y1: yb, y2: yb, stroke: 'transparent', 'stroke-width': 8, 'pointer-events': 'stroke' }, G.hit);
      const byS = B.lines.slice().sort((p, q) => q.R.samples - p.R.samples), blips = B.lines.filter(L => L.blip).length;
      M.tip(hitB, () => `<b>other lines on ${esc(c.obj)}</b>: ${B.lines.length} smaller chains in one grey bundle${blips ? ` (${blips} short blips ≤ ${BLIP_WAITERS} waiters, ≤ ${BLIP_MS / 1000} s)` : ''}<br>` +
        `≈ ${M.dur(B.samples * M.STEP)} blocked session-time · peak ${Math.max(...B.per)} at once · ${fmt(T[B.first])} → ${fmt(T[B.last])}<br>` +
        byS.slice(0, 5).map(L => `${L.cv ? '⇄' : '◆' + L.R.sid} ${esc(L.R.ma)} · peak ${L.R.peak}`).join('<br>') + (byS.length > 5 ? `<br>… ${byS.length - 5} more` : ''));
      B.y = yb; B.x = runs.length ? (runs[0][0] === 0 ? X0 - 14 : xf(runs[0][0])) : X0;
    });
    CS.forEach(c => { obstacles.push([X0 - 22, c.bandTop, X1 + 22, c.bandBot]); obstacles.push(c.nameBox); });
    diag.forEach(d => obstacles.push(d));
    { const b = pkLbl.getBBox(), o = [b.x - 2, b.y - 2, b.x + b.width + 2, b.y + b.height + 2]; o.t = true; obstacles.push(o); }

    // ---------- station markers ----------
    const stations = [].concat(...lines.map(L => L.st));
    const markBox = (x, y, r) => [x - r - 1, y - r - 1, x + r + 1, y + r + 1];
    stations.forEach(st => {
      const L = st.L, c = L.c, color = L.R.color;
      let node, x, y, r;
      if (st.kind === 'onset') { [x, y] = L.startPt; r = 4.8; node = M.el('circle', { cx: x, cy: y, r, fill: 'var(--m-card)', stroke: 'var(--m-fg)', 'stroke-width': 2 }, G.stn); }
      else if (st.kind === 'origin') { x = L.xs - 3; y = L.yt; r = 7; node = M.el('rect', { x: x - 8, y: y - 8, width: 14, height: 16, fill: 'transparent' }, G.stn); }
      else if (st.kind === 'cont') { x = L.xe + 4; y = L.yt; r = 7; node = M.el('rect', { x: x - 6, y: y - 8, width: 14, height: 16, fill: 'transparent' }, G.stn); }
      else if (st.kind === 'term') {
        [x, y] = L.endPt; const w = WSTEP(L.main[L.last]); r = w / 2 + 4;
        node = M.el('line', { x1: x + 2, x2: x + 2, y1: y - r, y2: y + r, stroke: color, 'stroke-width': 5 }, G.stn);
      } else if (st.kind === 'inter') {
        const it = L.inter; x = it.x; y = (it.y0 + it.y1) / 2; r = 6;
        node = M.el('rect', { x: x - 6, y: it.y0 - 6, width: 12, height: it.y1 - it.y0 + 12, rx: 6, fill: 'var(--m-card)', stroke: 'var(--m-fg)', 'stroke-width': 2.6 }, G.stn);
        st.mid = true;
      } else {
        x = Math.min(Math.max(xf(st.i), L.xs + 4), L.xe - 4); y = L.yt; r = Math.min(WSTEP(L.main[st.i]) / 2, 5) + 1.6;
        node = M.el('circle', { cx: x, cy: y, r, fill: 'var(--m-card)', stroke: 'var(--m-fg)', 'stroke-width': 1.8 }, G.stn);
        st.mid = true;
      }
      Object.assign(st, { x, y, r, node });
      obstacles.push(markBox(x, y, r));
    });

    // ---------- station labels (greedy collision-avoiding placement) ----------
    const R0 = L => L.cv ? `⇄ convoy · ${L.cv.roots.size} holders` : `◆${L.R.sid} ${M.sessions.get(L.R.k).module || L.R.ma}`;   // module only on the map; module/action in the legend
    const nm = L => L.cv ? '⇄ convoy' : '◆' + L.R.sid;
    const span = (a, b) => M.fmtHM(T[a]) === M.fmtHM(T[b]) ? fmt(T[a]) + '–' + fmt(T[b]) : M.fmtHM(T[a]) + '–' + M.fmtHM(T[b]);
    const sidL = ks => ks.length > 3 ? ks.length + ' sessions' : ks.map(k => M.sessions.get(k).sid).join(' ');
    const evS = L => M.shortEv(L.R.ev);
    const labelText = st => {
      const L = st.L, R = L.R;
      switch (st.kind) {
        case 'onset': return [R0(L), `opens ${fmt(T[st.i])} · +${R.per[st.i]} ${evS(L)}`];
        case 'origin': return null;   // identity goes on the far end
        case 'rush': return [`rush +${st.n}`, fmt(T[st.i])];
        case 'peak': return [`peak ${st.n} held`, fmt(T[st.i])];
        case 'leave': return [`−${st.n} left early`, st.waves > 1 ? `${st.waves} waves ${span(st.w0, st.w1)} · timeout/cancel?` : `${fmt(T[st.i])} · timeout/cancel?`];
        case 'handoff': return [`⇄ ${st.n} hand-offs`, `${L.cv.roots.size} holders · ${span(L.first, L.last)}`];
        case 'inter': return [`${M.sessions.get(L.mid).sid} interchange`, `${fmt(T[st.i])} · waits on ◆${R.sid}, blocks ${sidL(L.leaf)}`];
        case 'term': {
          const rel = st.n >= 5 ? `−${st.n} released in one sample` : `−${st.n} released`;
          return [L.first === 0 ? R0(L) + ' · ' + rel : (st.n >= 5 ? rel : `${nm(L)} ${rel}`),
            `last seen ${fmt(T[st.i])}` + (L.idle && R.peak >= 10 ? ' · holder never seen active' : st.n >= 5 ? ' · COMMIT/ROLLBACK/kill?' : '')];
        }
        case 'cont': return [L.first === 0 ? R0(L) : `${nm(L)} still running`, `${L.first === 0 ? 'all window · ' : ''}${R.per[N - 1]} held at ${fmt(T[N - 1])} ▸`];
      }
      return null;
    };
    const meas = M.el('g', { visibility: 'hidden' }, s);
    const measure = (txt, cls) => { const t = M.el('text', { x: 0, y: 0, class: cls, text: txt }, meas); const w = t.getComputedTextLength(); return w; };
    const hit = (b) => obstacles.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    const ov = (b, o) => Math.max(0, Math.min(b[2], o[2]) - Math.max(b[0], o[0])) * Math.max(0, Math.min(b[3], o[3]) - Math.max(b[1], o[1]));
    const overlapArea = b => { let a = 0; for (const o of obstacles) { const v = ov(b, o); if (v && o.t) return Infinity; a += v; } return a; };   // text is never overlapped
    let hidden = 0;
    // placement order: the biggest line first, then every line's identity / end labels, then the rest
    const kp = st => (st.kind === 'onset' || st.kind === 'cont' || (st.kind === 'term' && st.L.first === 0)) ? 0 : st.kind === 'inter' ? 1 : st.kind === 'term' ? 2 : 3;
    const order = stations.slice().sort((a, b) => (a.L.R.rank === 0 ? 0 : 1) - (b.L.R.rank === 0 ? 0 : 1) || kp(a) - kp(b) || b.L.R.samples - a.L.R.samples);
    order.forEach(st => {
      const tx = labelText(st); if (!tx) return;
      const L = st.L, c = L.c;
      const w = Math.max(measure(tx[0], 'm19-t1'), measure(tx[1], 'm19-t2')), hgt = 24;
      const prefSide = st.kind === 'onset' ? L.inSide : st.kind === 'term' ? L.outSide : st.kind === 'cont' ? (L.track > 0 ? 1 : -1) : st.kind === 'peak' ? 1 : -1;
      const cands = [];
      const block = (side, extra) => {   // [top] for a label block outside the marker (and outside the band for on-line stations)
        if (side < 0) { const bottom = Math.min(st.y - st.r - 3, (st.mid || st.kind === 'cont') ? c.bandTop - 3 : 1e9) - extra; return bottom - hgt; }
        const topY = Math.max(st.y + st.r + 3, (st.mid || st.kind === 'cont') ? c.bandBot + 3 : -1e9) + extra; return topY;
      };
      [prefSide, -prefSide].forEach(side => [0, 12, 24, 40].forEach(extra => {
        const t = block(side, extra);
        [st.x - w / 2, st.x - 8, st.x - w + 8, st.x + 24, st.x - w - 24, st.x + 60, st.x - w - 60].forEach(x0 => cands.push({ x0, t, side, extra: extra + (Math.abs(x0 + w / 2 - st.x) > w / 2 + 10 ? 1 : 0) }));
      }));
      if (!st.mid && st.kind !== 'cont') { const ts = st.y < c.bandTop ? st.y - 20 : st.y - 4; [st.x + st.r + 5, st.x - st.r - 5 - w].forEach(x0 => cands.unshift({ x0, t: ts, side: 0, extra: 0 })); }
      let best = null, bestA = Infinity;
      for (const cd of cands) {
        const x0 = Math.max(2, Math.min(W - 2 - w, cd.x0));
        const b = [x0 - 1, cd.t - 1, x0 + w + 1, cd.t + hgt + 1];
        if (b[1] < TOPY - 6 || b[3] > mapBot + 2) continue;
        if (!hit(b)) { best = Object.assign({}, cd, { x0, b }); break; }
        const a = overlapArea(b); if (a < bestA) { bestA = a; best = Object.assign({}, cd, { x0, b }); }
      }
      if (!best) { hidden++; return; }                                  // no room without covering text: tooltip only
      best.b.t = true; obstacles.push(best.b);
      const g = M.el('g', {}, G.lbl);
      if (best.extra > 0) {
        const ly = best.side < 0 ? best.t + hgt : best.t, lx = Math.max(best.x0 + 4, Math.min(best.x0 + w - 4, st.x));
        M.el('line', { x1: st.x, y1: st.y + (best.side < 0 ? -st.r : st.r), x2: lx, y2: ly, stroke: 'var(--m-muted)', 'stroke-width': 1.1, 'stroke-dasharray': '3 2' }, G.lead);
      }
      const t1 = M.el('text', { x: best.x0, y: best.t + 9, class: 'm19-t1', text: tx[0] }, g);
      if (/^[◆⇄]/.test(tx[0])) t1.setAttribute('style', `fill:${L.R.color};fill:color-mix(in srgb, ${L.R.color} 72%, var(--m-fg))`);   // nudged toward ink for contrast in both themes
      M.el('text', { x: best.x0, y: best.t + 21, class: 'm19-t2', text: tx[1] }, g);
      st.lbl = g;
    });
    meas.remove();

    // station tooltips (marker + label)
    const stTip = st => {
      const L = st.L, R = L.R, i = st.i;
      const head = `<b style="color:${R.color}">${L.cv ? '⇄ convoy on ' + esc(L.obj) : '◆' + R.sid + ' ' + esc(R.ma)}</b>${L.cv ? '' : ' · ' + esc(L.obj)}<br><b>${fmt(T[i])}</b> · `;
      const mods = ks => { const m = new Map(); ks.forEach(sp => m.set(sp.ma, (m.get(sp.ma) || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => n + '× ' + esc(k)).join(', '); };
      switch (st.kind) {
        case 'onset': return head + `line opens: first ${R.per[i]} waiter(s) seen (${mods(L.spans.filter(sp => sp.first === i))}), ${esc(R.ev)}.<br><i>First seen at this sample; may have started up to 10 s earlier.</i>`;
        case 'origin': return head + `already blocking ${R.per[0]} when the window opens: onset is earlier than ${fmt(T[0])}.`;
        case 'rush': return head + `biggest join wave: +${st.n} in one sample (${mods(L.spans.filter(sp => sp.first === i))}); ${R.per[i]} held after it.`;
        case 'peak': return head + `peak: ${st.n} sessions held (directly or through a chain).`;
        case 'handoff': return head + `${st.n} hand-offs among ${L.cv.roots.size} holders on ${esc(L.cv.where)} between ${fmt(T[L.first])} and ${fmt(T[L.last])}: the per-sample holder changes at each white tie and every waiter re-parents to the next holder. Drawn as one line, not ${L.cv.roots.size}.`;
        case 'leave': return head + `${st.n} waiters gone while ◆${R.sid} still held ${R.per[i]}${st.waves > 1 ? ` (${st.waves} waves between ${fmt(T[st.w0])} and ${fmt(T[st.w1])}; biggest here)` : ` (${mods(L.spans.filter(sp => sp.last === i - 1))})`}.<br><i>Consistent with timeout/cancel, not proof (10 s samples).</i>`;
        case 'inter': return head + `interchange: SID ${M.sessions.get(L.mid).sid} (${esc(M.sessions.get(L.mid).ma)}) waits on ◆${R.sid} while blocking ${L.leaf.map(k => M.sessions.get(k).sid).join(', ')}: a ${M.depthAt(i, L.leaf[0]) + 1}-level chain from here to ${fmt(T[L.bLast])}.`;
        case 'term': return head + `terminus: last seen blocking; ${st.n} waiter(s) gone by ${fmt(T[i + 1])}.<br><i>All gone in one sample is consistent with COMMIT/ROLLBACK/kill of the holder, not proof.</i>` + (L.idle ? '<br>Holder never seen active in ASH: idle-in-transaction suspect.' : '');
        case 'cont': return head + `still blocking ${R.per[N - 1]} at window end; the line continues beyond the map.`;
      }
      return head;
    };
    stations.forEach(st => { M.tip(st.node, () => stTip(st)); if (st.lbl) M.tip(st.lbl, () => stTip(st)); });

    // ---------- title cartouche ----------
    const nSess = new Set(M.rows.map(r => r.k)).size;
    const cart = M.el('rect', { x: 1, y: 2, width: 330, height: 52, rx: 7, fill: 'var(--m-card)', stroke: 'var(--m-fg)', 'stroke-width': 2 }, s);
    M.el('circle', { cx: 26, cy: 28, r: 15, fill: 'var(--m-fg)' }, s);
    M.el('text', { x: 26, y: 33.5, 'text-anchor': 'middle', style: 'fill:var(--m-card);font-size:15px;font-weight:800', text: '◆' }, s);
    M.el('text', { x: 50, y: 25, class: 'm19-title', text: `Blocking network · ${M.meta.dbName || 'CDB'}` }, s);
    const sub = M.el('text', { x: 50, y: 42, class: 'small muted', text: `${(M.meta.beginTime || '').slice(0, 10)} · ${fmt(T[0])}–${fmt(T[N - 1])} · ${lines.length} lines${nFold ? ` (+${nFold} small chains in grey bundles)` : ''} · ${CS.length} corridors · ${nSess} waiting sessions` }, s);
    cart.setAttribute('width', Math.max(330, 50 + sub.getComputedTextLength() + 14));

    // ---------- time river ----------
    M.el('rect', { x: X0 - 22, y: riverY, width: X1 - X0 + 44, height: 18, rx: 9, class: 'm19-river' }, s);
    M.el('text', { x: 2, y: riverY + 13, class: 'small muted', text: toScale ? 'time (to scale)' : 'time (schematic)' }, s);
    for (let t = Math.ceil(T[0] / 60000) * 60000; t <= T[N - 1]; t += 60000) {
      const x = xf((t - T[0]) / M.STEP);
      M.el('line', { x1: x, x2: x, y1: riverY + 2, y2: riverY + 16, stroke: 'var(--m-card)', 'stroke-width': 1.5 }, s);
      M.el('text', { x: x + 3, y: riverY + 12.5, class: 'm19-rv', text: M.fmtHM(t) }, s);
    }
    M.el('text', { x: X0 - 22, y: riverY + 31, class: 'small muted', text: toScale
      ? 'To scale: x is proportional to time. Quiet stretches take their real width.'
      : 'Not to scale: gaps between events are drawn ∝ √(time), so quiet stretches shrink (note the uneven minute ticks).' }, s);
    if (hidden) {                                                       // labels the placer left off: say so, and grow the canvas by one line
      M.el('text', { x: X0 - 22, y: riverY + 44, class: 'small muted', text: `${hidden} station label${hidden > 1 ? 's' : ''} left off where ${hidden > 1 ? 'they' : 'it'} would cover other text: hover the stations.` }, s);
      legY += 13; s.setAttribute('viewBox', `0 0 ${W} ${legY + legH + 4}`);
    }

    // ---------- legend ----------
    M.el('rect', { x: 1, y: legY, width: W - 2, height: legH, rx: 7, fill: 'var(--m-card)', stroke: 'var(--m-fg)', 'stroke-width': 1.4 }, s);
    M.el('text', { x: 12, y: legY + 17, class: 'b', text: 'Lines' }, s);
    const byImpact = lines.slice().sort((a, b) => b.R.samples - a.R.samples);
    const half = Math.max(5, Math.ceil(byImpact.length / 2));
    byImpact.forEach((L, j) => {
      const col = j < half ? 0 : 1, row = j % half, lx = 12 + col * 196, ly = legY + 33 + row * 14;
      M.el('rect', { x: lx, y: ly - 6, width: 20, height: Math.max(3, Math.min(7, L.wMax / 2)), rx: 2, fill: L.R.color }, s);
      const full = L.cv ? `⇄ convoy on ${L.obj}` : `◆${L.R.sid} ${L.R.ma}`, t = M.el('text', { x: lx + 26, y: ly, class: 'small', text: full }, s);
      let f = full; while (t.getComputedTextLength() > 166 && f.length > 6) { f = f.slice(0, -1); t.textContent = f + '…'; }
    });
    const sx = 408;
    M.el('text', { x: sx, y: legY + 17, class: 'b', text: 'Symbols' }, s);
    const sym = (row, draw, label) => { const yy = legY + 33 + row * 14; draw(sx + 10, yy - 3); M.el('text', { x: sx + 28, y: yy, class: 'small', text: label }, s); };
    sym(0, (x, yy) => { M.el('line', { x1: x - 9, x2: x + 9, y1: yy, y2: yy, stroke: '#2f6db5', 'stroke-width': 5 }, s); M.el('circle', { cx: x, cy: yy, r: 4.2, fill: 'var(--m-card)', stroke: 'var(--m-fg)', 'stroke-width': 1.8 }, s); }, 'station = event (onset, rush, peak, early leavers)');
    sym(1, (x, yy) => { M.el('line', { x1: x - 9, x2: x + 9, y1: yy - 3, y2: yy - 3, stroke: '#8e5bb5', 'stroke-width': 4 }, s); M.el('line', { x1: x, x2: x + 9, y1: yy + 3, y2: yy + 3, stroke: '#8e5bb5', 'stroke-width': 3 }, s); M.el('rect', { x: x - 4.5, y: yy - 8, width: 9, height: 16, rx: 4.5, fill: 'var(--m-card)', stroke: 'var(--m-fg)', 'stroke-width': 2.2 }, s); }, 'interchange = a session that waits and blocks (cascade)');
    sym(2, (x, yy) => { M.el('line', { x1: x - 9, x2: x + 2, y1: yy, y2: yy, stroke: '#c4495f', 'stroke-width': 5 }, s); M.el('line', { x1: x + 2, x2: x + 2, y1: yy - 6, y2: yy + 6, stroke: '#c4495f', 'stroke-width': 5 }, s); }, 'terminus = release (last seen blocking)');
    sym(3, (x, yy) => { M.el('path', { d: `M${x - 10},${yy} L${x - 3},${yy - 5} L${x - 3},${yy + 5} Z M${x + 10},${yy} L${x + 3},${yy - 5} L${x + 3},${yy + 5} Z`, fill: '#e07b28' }, s); }, 'already running at window start / still running at the end');
    let sr = 5;
    if (hasCv) sym(sr++, (x, yy) => { M.el('line', { x1: x - 9, x2: x + 9, y1: yy, y2: yy, stroke: '#2a9d8f', 'stroke-width': 8 }, s); [-5, 0, 5].forEach(d => M.el('line', { x1: x + d, x2: x + d, y1: yy - 5, y2: yy + 5, stroke: 'var(--m-card)', 'stroke-width': 1.3 }, s)); }, 'convoy = one line for a hand-off chain; ties = holder changes');
    if (nFold) sym(sr++, (x, yy) => { M.el('line', { x1: x - 9, x2: x + 9, y1: yy, y2: yy, stroke: M.MINOR_GREY, 'stroke-width': 2.5, 'stroke-dasharray': '6 2.5' }, s); }, `other lines: ${nFold} smaller chains bundled per corridor`);
    { const yy = legY + 33 + 4 * 14; let x = sx; WCLASS.forEach(([n, lab]) => { const w = WSTEP(n); M.el('line', { x1: x, x2: x + 14, y1: yy - 3, y2: yy - 3, stroke: 'var(--m-muted)', 'stroke-width': w }, s); M.el('text', { x: x + 17, y: yy, class: 'small muted', text: lab }, s); x += 22 + lab.length * 5.6; }); M.el('text', { x: x + 2, y: yy, class: 'small', text: 'sessions held' }, s); }
  }

  MOCK.add({
    id: 'm19',
    group: 'Even wilder',
    title: 'Metro map of the incident — chains as transit lines',
    question: 'Can I put the whole incident on one slide for people who will never open the Gantt: which tables were congested, which chain was the big one, where it branched and how it ended?',
    scores: { value: 2, effort: 3, wild: 3 },
    read: [
      'Each <b>root blocker’s chain is a metro line</b> in its chain colour, running left → right through time. Line width = sessions held, stepped like line classes (1 · 2–3 · 4–9 · 10–29 · 30+).',
      'Lines contending on the same object share a <b>corridor</b> (APP.ORDERS carries ◆287, ◆49, ◆330 and ◆88 in parallel). A line enters its corridor on a 45° spur from its <b>onset station</b> and leaves on a spur to its <b>terminus</b> (release = last seen).',
      'Stations along a line: biggest join wave (“rush”), peak, early leavers. The ◎ <b>interchange</b> is a session that waits and blocks (271 starts the 49 → 271 → 305 branch). ◂ / ▸ = already running at window start / still running at the end.',
      'The pale <b>time river</b> at the bottom has uneven minute ticks because quiet stretches are compressed. Switch to “to scale” to compare. Hover stations and lines for evidence.'
    ],
    better: [
      'One glance for an incident review: the thick blue ◆600 line through APP.GL_BALANCE <i>is</i> the incident (40 held, ends in one 34-session release, holder never seen active), while APP.ORDERS is a chronic background of thin lines.',
      'Grouping by contended object answers “which table is the hotspot, and which chains fight over it” at once. Neither the session lanes nor the per-sample tree show that.',
      'Stations carry the times and counts an executive summary needs. Labels are hedged (“last seen”, “timeout/cancel?”, “COMMIT/ROLLBACK/kill?”).'
    ],
    cost: [
      '<b>Not to scale</b> by design. Don’t read durations off it; use the toggle or the lanes. It is a summary for presentations, not an investigation tool.',
      'Hand-drawn-looking layout is real work: track assignment, octilinear spurs, label collision avoidance. Effort is high for a presentation view.',
      '<b>At ~200 concurrent</b> (115 roots): a convoy becomes one line with a white tie per hand-off; each corridor shows its top 4 lines and bundles the rest (and every ≤ 3-waiter, ≤ 30 s blip) into one thin grey “other lines”; at most 12 lines and 6 corridors + “other objects”; labels that would cover text are dropped to tooltips.',
      'Corridor = dominant <code>CURRENT_OBJ#</code> of a chain’s waiters, so it inherits that column’s caveats: ◆88’s library-cache waits land in the APP.ORDERS corridor although they are not row/table contention.'
    ],
    render(host, M) {
      css();
      const ctl = document.createElement('div'); ctl.className = 'mctl m19-ctl';
      ctl.innerHTML = 'Time axis <button type="button" aria-pressed="true" data-v="0">Schematic</button><button type="button" aria-pressed="false" data-v="1">To scale</button>';
      host.appendChild(ctl);
      const box = document.createElement('div'); host.appendChild(box);
      const draw = v => { box.textContent = ''; build(box, M, v); };
      ctl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
        ctl.querySelectorAll('button').forEach(o => o.setAttribute('aria-pressed', String(o === b)));
        draw(b.dataset.v === '1');
      }));
      draw(false);
    }
  });
})();
