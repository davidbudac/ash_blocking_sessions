// m11 · Incident storyline. Detectors turn the window into a short, ranked, timestamped story:
// phases on the overview, numbered pins, and one sentence per event. At scale, convoys (hand-offs
// on one resource) and short blips are condensed into single lines, repeats are merged per chain,
// and the list/pins are capped by score with a "+K minor events" toggle.
(function () {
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

  // ---- thresholds (shared HANDOFF values) ----
  const TH = { RELEASE: 5, ABANDON: 3, IDLE_SAMPLES: 6, IDLE_SHARE: 0.8, JUMP: 10, JUMP_MS: 30000, MAJOR_PEAK: 10,
    BLIP_WAITERS: 3, BLIP_MS: 30000, LIST_ALL_MAX: 20, LIST_KEEP: 15 };

  function model(M) {
    const N = M.T.length, n = M.perSampleWaiters, STEP = M.STEP;
    const D = displayUnits(M);
    const unitOfRow = r => D.ofRoot(M.rootAt(r.i, r.k));
    const rowsAt = M.T.map(() => new Map());                 // sample -> unit key -> rows
    M.rows.forEach(r => { const u = unitOfRow(r), m = rowsAt[r.i]; if (!m.has(u.k)) m.set(u.k, []); m.get(u.k).push(r); });
    const rowsOf = (i, u) => (i >= 0 && i < N && rowsAt[i].get(u.k)) || [];
    const topMods = (rs, k) => {
      const m = new Map(); rs.forEach(r => m.set(r.module, (m.get(r.module) || 0) + 1));
      return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k || 2).map(([mm, c]) => `${c}× ${mm}`).join(', ');
    };
    const B = s => `<b>${M.esc(s)}</b>`;
    const sid = k => { const s = M.sessions.get(k); return s ? s.sid : k.split(':')[1]; };
    const uName = u => u.kind === 'convoy' ? `convoy on ${u.obj}` : `◆${u.R.sid}`;
    const uFull = u => u.kind === 'convoy' ? `convoy on ${u.obj}` : `◆${u.R.sid} ${u.R.ma}`;
    const E = [];
    const add = (i, kind, sev, impact, text, u, extra) => E.push(Object.assign({ i, kind, sev, impact, text, u }, extra || {}));
    const lag = Math.max(1, Math.round(TH.JUMP_MS / STEP));

    // cycles (cycle members are reported once, never as cascades or blips)
    const cyc = new Set(), cycEv = [];
    for (let i = 0; i < N; i++) M.at[i].forEach((r, k) => {
      if (cyc.has(i + '|' + k)) return;
      const path = [k]; let s = r.bk, g = 0;
      while (M.at[i].has(s) && g++ < 60 && path.indexOf(s) < 0) { path.push(s); s = M.at[i].get(s).bk; }
      const j = path.indexOf(s); if (j < 0) return;
      const loop = path.slice(j); loop.forEach(x => cyc.add(i + '|' + x));
      cycEv.push({ i, loop });
    });
    const inCycle = new Set(); cycEv.forEach(c => c.loop.forEach(k => inCycle.add(k)));
    cycEv.forEach(c => add(c.i, 'cycle', 2, 50, `Cycle: ${c.loop.map(k => B(sid(k) + ' ' + M.sessions.get(k).ma)).join(' ⇄ ')} wait on each other at this sample. Consistent with a deadlock; Oracle raises ORA-00060 in one of them, so it is rarely seen for long.`, null));

    // blips: short, small roots (not convoys, not cycle members) are condensed into one line
    const blip = new Set();
    D.units.forEach(u => { if (u.kind === 'root' && !inCycle.has(u.k) && u.peak <= TH.BLIP_WAITERS && (u.last - u.first + 1) * STEP <= TH.BLIP_MS) blip.add(u.k); });

    const massRel = new Set();
    D.units.forEach(u => {
      if (blip.has(u.k) || inCycle.has(u.k)) return;
      const R = u.R, cv = u.cv;
      // release / abandonment (gone = no longer waiting at all at the next sample, so re-parented waiters don't count)
      const waves = [];
      for (let i = u.first; i <= u.last && i + 1 < N; i++) {
        const now = rowsOf(i, u), gone = now.filter(r => !M.at[i + 1].has(r.k));
        if (gone.length >= TH.RELEASE && u.per[i + 1] === 0) {
          massRel.add(u.k);
          const moved = now.filter(r => M.at[i + 1].has(r.k)), heir = moved.length ? M.rootAt(i + 1, moved[0].k) : null;
          add(i, 'release', 3, gone.length, (cv ? `${B('Convoy on ' + u.obj)} last seen ${M.fmt(M.T[i])}: its last ${gone.length} waiters are gone at ${M.fmt(M.T[i + 1])} (all in one sample), consistent with the queue draining.`
            : `${gone.length} sessions not seen waiting after ${M.fmt(M.T[i])}: holder ${B(uName(u))} no longer seen blocking at ${M.fmt(M.T[i + 1])}. Consistent with COMMIT, ROLLBACK or kill (all in one sample).`) +
            (heir ? ` ${moved.length} still wait, now behind ◆${sid(heir)}.` : ''), u);
        } else if (!cv && gone.length >= TH.ABANDON && u.per[i + 1] > 0) waves.push({ i, gone });
      }
      if (waves.length === 1) {
        const w = waves[0];
        add(w.i, 'abandon', 2, w.gone.length, `${w.gone.length} waiters (${topMods(w.gone)}) left ◆${R.sid}’s queue while it still blocked → client timeout / cancel?`, u);
      } else if (waves.length > 1) {
        const all = [].concat(...waves.map(w => w.gone)), a = waves[0].i, b = waves[waves.length - 1].i;
        add(a, 'abandon', 2, all.length, `${all.length} waiters (${topMods(all, 3)}) left ◆${R.sid}’s queue in ${waves.length} waves between ${M.fmt(M.T[a])} and ${M.fmt(M.T[b])} while it still blocked → client timeouts / cancels?`, u, { i1: b });
      }
      // start
      const i = u.first, rs = rowsOf(i, u);
      const pre = i === 0 ? ' Already blocking when the window opens, so the onset may be earlier.' : '';
      const major = u.peak >= TH.MAJOR_PEAK;
      if (cv) {
        const acts = new Map(); let tot = 0;              // what the holders were doing while they held it
        for (let j = cv.first; j <= cv.last; j++) cv.roots.forEach(h => { if (M.at[j].has(h) || !M.childrenAt(j, h).length) return; const a = M.activityAt(j, h); if (!a) return; tot++; const t = a.kind === 'cpu' ? 'ON CPU' : a.kind === 'unknown' ? 'not seen active' : (a.ev || a.kind); acts.set(t, (acts.get(t) || 0) + 1); });
        const actTxt = [...acts.entries()].sort((p, q) => q[1] - p[1]).slice(0, 2).map(([t, c]) => `${t} ${Math.round(100 * c / tot)} %`).join(', ');
        const hm = new Map(); cv.roots.forEach(h => { const ma = M.sessions.get(h).ma; hm.set(ma, (hm.get(ma) || 0) + 1); });
        const hma = [...hm.entries()].sort((p, q) => q[1] - p[1])[0];
        add(i, 'convoy', major ? 3 : 2, u.peak, `${B('Convoy on ' + u.obj)} (${M.esc(cv.where)}, ${M.esc(M.shortEv(u.ev))}): ${B(cv.handoffs + ' hand-offs')} among ${cv.roots.size} holders (${hma[1]}× ${M.esc(hma[0])}) between ${M.fmt(M.T[cv.first])} and ${M.fmt(M.T[cv.last])}, up to ${u.peak} waiting.` +
          (actTxt ? ` Holders ${M.esc(actTxt)}: a hot resource passed from session to session, not one stuck holder.` : '') + pre, u, { i1: cv.last });
      } else {
        const small = !major;
        const tail = small ? (u.last < N - 1 && !massRel.has(u.k) ? ` Last seen ${M.fmt(M.T[u.last])}.` : '') : '';
        const prev = i > 0 ? rs.filter(r => M.at[i - 1].has(r.k)) : [];
        const verb = prev.length * 2 > rs.length ? `now heads ${R.per[i]} session${R.per[i] > 1 ? 's' : ''} that were already waiting (${topMods(rs)})` : `starts blocking ${R.per[i]} session${R.per[i] > 1 ? 's' : ''} (${topMods(rs)})`;
        add(i, 'start', small ? 1 : 3, u.peak, `${B('◆' + R.sid + ' ' + R.ma)} ${verb} on ${M.esc(R.obj)}, ${M.esc(M.shortEv(R.ev))}.${pre}${tail}`, u);
      }
      // fan-in jump within JUMP_MS
      let best = 0, bi = -1;
      for (let j = u.first; j + lag <= u.last; j++) { const d = u.per[j + lag] - u.per[j]; if (d > best) { best = d; bi = j; } }
      if (best >= TH.JUMP) {
        const before = new Set(rowsOf(bi, u).map(r => r.k));
        const arr = rowsOf(bi + lag, u).filter(r => !before.has(r.k));
        add(bi + lag, 'jump', 3, best, `Fan-in behind ${uName(u)} grows ${B('+' + best + ' in ' + (lag * STEP / 1000) + ' s')} (${u.per[bi]} → ${u.per[bi + lag]} waiting), arrivals ${topMods(arr, 3)}.`, u);
      }
      // holder unseen (roots only: convoy holders rotate)
      if (!cv) {
        let tot = 0, unk = 0, run = 0, flagI = -1;           // flag at the end of the first run of IDLE_SAMPLES unseen involved samples
        for (let j = u.first; j <= u.last; j++) {
          const a = M.activityAt(j, R.k); if (!a) continue; tot++;
          if (a.kind === 'unknown') { unk++; run++; } else run = 0;
          if (run === TH.IDLE_SAMPLES && flagI < 0) flagI = j;
        }
        if (tot >= TH.IDLE_SAMPLES && unk / tot > TH.IDLE_SHARE && flagI >= 0) {
          add(flagI, 'idle', major ? 3 : 2, R.per[flagI], `Holder ◆${R.sid} not seen active in ASH for ${TH.IDLE_SAMPLES * STEP / 1000} s while blocking ${R.per[flagI]} → ${B('idle-in-transaction suspect')} (never seen active in ${M.dur((u.last - u.first + 1) * STEP)}. Absence is evidence, not proof).`, u);
        }
      }
    });

    // cascades: first time a waiter also blocks, merged per chain
    const casc = new Map(), cascSeen = new Set();
    for (let i = 0; i < N; i++) M.at[i].forEach((r, k) => {
      if (cascSeen.has(k) || cyc.has(i + '|' + k)) return;
      const kids = M.childrenAt(i, k); if (!kids.length) return;
      cascSeen.add(k);
      const u = unitOfRow(r), depth = Math.max(...kids.map(c => M.depthAt(i, c))) + 1;
      if (!casc.has(u.k)) casc.set(u.k, []);
      casc.get(u.k).push({ i, k, r, kids, depth });
    });
    casc.forEach((cs, uk) => {
      const u = D.byK.get(uk), c0 = cs[0], s0 = M.sessions.get(c0.k);
      const down = cs.reduce((a, c) => a + c.kids.length, 0), deep = cs.reduce((m, c) => c.depth > m.depth ? c : m, c0);
      if (cs.length === 1) add(c0.i, 'cascade', 2, down, `Cascade: ${B(s0.sid + ' ' + s0.ma)} waits on ${c0.r.bSid} and blocks ${c0.kids.map(c => sid(c)).join(', ')}, so the chain is now ${c0.depth} levels deep.`, u);
      else {
        const parts = cs.slice(0, 3).map(c => `${B(sid(c.k) + ' ' + M.sessions.get(c.k).ma)} blocks ${c.kids.length > 3 ? c.kids.length : c.kids.map(sid).join(', ')}`);
        add(c0.i, 'cascade', 2, down, `Cascade behind ${uName(u)}: ${cs.length} waiters also block others (${parts.join('; ')}${cs.length > 3 ? '; …' : ''}), so the chain reaches ${deep.depth} levels${deep.i > c0.i ? ' by ' + M.fmt(M.T[deep.i]) : ''}.`, u,
          deep.i > c0.i + 1 ? { i1: deep.i } : null);
      }
    });

    // blips summary
    if (blip.size) {
      const bl = D.units.filter(u => blip.has(u.k)); let bursts = 0;
      bl.forEach(u => { for (let j = u.first; j <= u.last; j++) if (u.per[j] && !(j > u.first && u.per[j - 1])) bursts++; });
      const objs = new Map(), hm = new Map();
      bl.forEach(u => { objs.set(u.obj, (objs.get(u.obj) || 0) + 1); const ma = u.R.anon ? 'not sampled in ASH' : M.sessions.get(u.k).module; hm.set(ma, (hm.get(ma) || 0) + 1); });
      const tops = (m, k) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([x, c]) => `${c}× ${M.esc(x)}`).join(', ');
      const a = Math.min(...bl.map(u => u.first)), b = Math.max(...bl.map(u => u.last));
      add(a, 'blips', 1, bl.length, `${bursts} short blip${bursts > 1 ? 's' : ''} across ${bl.length} root${bl.length > 1 ? 's' : ''} (≤ ${TH.BLIP_WAITERS} waiters, ≤ ${TH.BLIP_MS / 1000} s each) between ${M.fmt(M.T[a])} and ${M.fmt(M.T[b])}, on ${tops(objs, 3)}; holders: ${tops(hm, 3)}. Each is small and short: background unless the same holder recurs.`, null, b > a ? { i1: b } : null);
    }

    // peak (chains counted after convoy merging)
    const atPeak = new Map(); M.at[M.peakI].forEach(r => { const u = unitOfRow(r); atPeak.set(u.k, (atPeak.get(u.k) || 0) + 1); });
    const bigK = [...atPeak.entries()].sort((a, b) => b[1] - a[1])[0], big = D.byK.get(bigK[0]);
    const nCv = [...atPeak.keys()].filter(k => D.byK.get(k).kind === 'convoy').length;
    add(M.peakI, 'peak', 3, 0, `Peak: ${B(n[M.peakI] + ' sessions')} blocked at once across ${atPeak.size} chains${nCv ? ` (${nCv} of them convoy${nCv > 1 ? 's' : ''})` : ''}. ${uName(big)} accounts for ${bigK[1]}.`, big, { forced: 2 });
    // window end
    const open = D.units.filter(u => u.last === N - 1).sort((a, b) => b.per[N - 1] - a.per[N - 1]);
    if (open.length) add(N - 1, 'end', 2, 0, `Still blocking at window end: ${open.slice(0, 3).map(u => `${M.esc(uFull(u))} (${u.per[N - 1]})`).join(', ')}${open.length > 3 ? ` and ${open.length - 3} more` : ''}. What happened next is outside the window.`, null, { forced: 1 });

    // score: peak and window end always; then the best event of each kind (so the story keeps its
    // variety: cascade, cycle, abandonment, blips …); then severity, then impact (sessions involved)
    E.forEach(e => { e.score = (e.forced ? 1e6 * e.forced : 0) + e.sev * 1000 + Math.min(999, e.impact || 0); });
    const bestOf = new Map(); E.forEach(e => { const b = bestOf.get(e.kind); if (!b || e.score > b.score) bestOf.set(e.kind, e); });
    bestOf.forEach(e => { if (!e.forced) e.score += 5e5; });
    E.sort((a, b) => a.i - b.i || b.sev - a.sev);
    if (E.length > TH.LIST_ALL_MAX) {
      const keep = new Set(E.slice().sort((a, b) => b.score - a.score).slice(0, TH.LIST_KEEP));
      E.forEach(e => { e.minor = !keep.has(e); });
    }
    const COL = { jump: '#c0392b', cascade: '#7E398E', peak: '#c0392b', idle: '#b9770e', release: '#1e8449', abandon: '#b9770e', end: '#6b7887', cycle: '#7E398E', blips: '#8d98a6' };
    E.forEach(e => { e.color = (e.kind === 'start' || e.kind === 'convoy') ? e.u.color : COL[e.kind]; });

    // ---- phases ----
    const p = Math.max(...n);
    const a = n.findIndex(v => v >= .2 * p), b = n.findIndex(v => v >= .8 * p);
    let c = N - 1; while (c > 0 && n[c] < .8 * p) c--;
    let d = c + 1; while (d < N && n[d] > .3 * p) d++;
    const phases = [];
    if (a > 0) phases.push(['onset', 0, a - 1]);
    if (b > a) phases.push(['escalation', a, b - 1]);
    phases.push(['plateau', b, c]);
    if (d < N && d >= c + 1) phases.push(['release', c + 1, d]);
    if (d + 1 <= N - 1) phases.push(['tail', d + 1, N - 1]);

    // stacked area by wait class (computed once)
    const wcs = [...new Set(M.rows.map(r => r.wc))];
    const cnt = M.T.map((_, i) => { const m = new Map(); M.at[i].forEach(r => m.set(r.wc, (m.get(r.wc) || 0) + 1)); return m; });
    const tot = new Map(wcs.map(w => [w, cnt.reduce((t, m) => t + (m.get(w) || 0), 0)]));
    wcs.sort((u, v) => tot.get(v) - tot.get(u));
    return { E, phases, p, wcs, cnt, nMinor: E.filter(e => e.minor).length, nCv: D.cvs.length };
  }

  const ICON = { start: '▶', jump: '⇑', cascade: '↳', peak: '▲', idle: '⚠', release: '▼', abandon: '✕', end: '■', convoy: '⇄', cycle: '↻', blips: '⋯' };

  function draw(host, M, Mo, showAll) {
    const N = M.T.length;
    const E = Mo.E.filter(e => showAll || !e.minor);
    E.forEach((e, j) => { e.n = j + 1; });
    const W = 760, L = 34, R = 744;
    const x = M.timeScale(L, R);
    // point pins: greedy levelling; span events (convoys, blips, merged waves): interval-packed strip
    const pts = E.filter(e => e.i1 == null), spans = E.filter(e => e.i1 != null);
    const levels = []; pts.forEach(e => {
      const px = x(e.i); let lv = 0;
      while (levels[lv] != null && levels[lv] > px - 19) lv++;
      levels[lv] = px; e.lv = lv; e.px = px;
    });
    const srows = []; spans.slice().sort((p, q) => p.i - q.i).forEach(e => {
      const px = x(e.i), pe = Math.max(px + 10, x(e.i1)); let lv = 0;
      while (srows[lv] != null && srows[lv] > px - 12) lv++;
      srows[lv] = pe; e.lv = lv; e.px = px; e.pe = pe;
    });
    const pinTop = 10, pinRow = 19, nLv = levels.length;
    const stripTop = pinTop + nLv * pinRow + (spans.length ? 2 : 0), sRow = 18;
    const phY = stripTop + srows.length * sRow + 14, cTop = phY + 6, cBot = cTop + 130, H = cBot + 44;
    const s = M.svg(host, W, H);
    const p = Mo.p, y = M.lin(0, Math.ceil(p / 10) * 10, cBot, cTop);
    const pc = { onset: '#2e86c1', escalation: '#e67e22', plateau: '#c0392b', release: '#1e8449', tail: '#7f8c8d' };
    let lastLabelEnd = -1e9;
    Mo.phases.forEach(([name, i0, i1]) => {
      const x0 = x.left(i0), x1 = x.right(i1);
      const band = M.el('rect', { x: x0, y: cTop - 4, width: x1 - x0, height: cBot - cTop + 4, fill: pc[name], 'fill-opacity': .08 }, s);
      M.el('line', { x1: x0, x2: x0, y1: phY - 10, y2: cBot, stroke: pc[name], 'stroke-opacity': .5, 'stroke-dasharray': '2 2' }, s);
      const lw = name.length * 6.2;
      let lx = x0 + 3; if (lx < lastLabelEnd + 4) lx = lastLabelEnd + 4;
      M.el('text', { x: lx, y: phY, class: 'small b', style: `fill:${pc[name]}`, text: name }, s);
      lastLabelEnd = lx + lw;
      M.tip(band, `<b>${name}</b> ${M.fmt(M.T[i0])}–${M.fmt(M.T[i1])} (${M.dur((i1 - i0 + 1) * M.STEP)})`);
    });
    const acc = M.T.map(() => 0);
    Mo.wcs.forEach(wc => {
      let up = '', dn = '';
      M.T.forEach((_, i) => {
        const v = Mo.cnt[i].get(wc) || 0;
        up += (i ? ' L' : 'M') + `${x(i).toFixed(1)},${y(acc[i] + v).toFixed(1)}`;
        dn = ` L${x(i).toFixed(1)},${y(acc[i]).toFixed(1)}` + dn;
        acc[i] += v;
      });
      M.el('path', { d: up + dn + ' Z', fill: M.WC[wc] || '#999', 'fill-opacity': .9, stroke: 'none' }, s);
    });
    M.el('text', { x: L - 4, y: y(p) + 3, 'text-anchor': 'end', class: 'tick', text: p }, s);
    M.el('text', { x: L - 4, y: cBot, 'text-anchor': 'end', class: 'tick', text: 0 }, s);
    M.timeAxis(s, x, cBot);
    let gx = L; Mo.wcs.forEach(wc => { gx = M.legend(s, gx, cBot + 36, [{ color: M.WC[wc], label: wc }]) + 2; });
    const spanHl = M.el('rect', { x: 0, y: cTop - 4, width: 0, height: cBot - cTop + 4, class: 'ink', opacity: 0, 'pointer-events': 'none' }, s);
    const guide = M.el('line', { x1: 0, x2: 0, y1: pinTop, y2: cBot, class: 'stroke-ink', 'stroke-width': 1, 'stroke-dasharray': '3 2', opacity: 0 }, s);

    // pins
    const pins = new Map();
    const pin = (e, cy, g) => {
      const circ = M.el('circle', { cx: e.px, cy, r: 8, fill: e.color, stroke: 'var(--m-card)', 'stroke-width': 1.5 }, g);
      M.el('text', { x: e.px, y: cy + 3.5, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff;pointer-events:none', text: e.n }, g);
      pins.set(e.n, { pg: g, circ, e });
    };
    pts.forEach(e => {
      const cy = pinTop + e.lv * pinRow + 8, pg = M.el('g', {}, s);
      M.el('line', { x1: e.px, x2: e.px, y1: cy + 8, y2: cTop - 4, stroke: e.color, 'stroke-opacity': .35 }, pg);
      pin(e, cy, pg);
    });
    spans.forEach(e => {
      const cy = stripTop + e.lv * sRow + 8, pg = M.el('g', {}, s);
      M.el('line', { x1: e.px + 6, x2: e.pe, y1: cy, y2: cy, stroke: e.color, 'stroke-width': 3, 'stroke-opacity': .55, 'stroke-linecap': 'round' }, pg);
      M.el('line', { x1: e.pe, x2: e.pe, y1: cy - 4, y2: cy + 4, stroke: e.color, 'stroke-width': 1.5, 'stroke-opacity': .8 }, pg);
      pin(e, cy, pg);
    });

    // list
    const ol = document.createElement('ol'); ol.className = 'm11-list';
    const lis = new Map();
    E.forEach(e => {
      const li = document.createElement('li'); li.className = 'sev' + e.sev + (e.minor ? ' minor' : '');
      li.innerHTML = `<span class="n" style="background:${e.color}">${e.n}</span><span class="t">${M.fmt(M.T[e.i])}</span>` +
        `<span class="ic" style="color:${e.color}">${ICON[e.kind]}</span><span class="tx">${e.text}</span>`;
      ol.appendChild(li); lis.set(e.n, li);
    });
    host.appendChild(ol);
    const hl = (num, on) => {
      const P = pins.get(num), li = lis.get(num);
      P.circ.setAttribute('r', on ? 11 : 8); P.circ.setAttribute('stroke', on ? 'var(--m-fg)' : 'var(--m-card)');
      li.classList.toggle('hl', on);
      guide.setAttribute('x1', P.e.px); guide.setAttribute('x2', P.e.px); guide.setAttribute('opacity', on ? .6 : 0);
      if (P.e.i1 != null) { spanHl.setAttribute('x', x.left(P.e.i)); spanHl.setAttribute('width', x.right(P.e.i1) - x.left(P.e.i)); }
      spanHl.setAttribute('opacity', on && P.e.i1 != null ? .07 : 0);
    };
    E.forEach(e => {
      const li = lis.get(e.n), pg = pins.get(e.n).pg;
      li.addEventListener('mouseenter', () => hl(e.n, true)); li.addEventListener('mouseleave', () => hl(e.n, false));
      pg.addEventListener('mouseenter', () => hl(e.n, true)); pg.addEventListener('mouseleave', () => hl(e.n, false));
      pg.style.cursor = 'pointer';
    });
  }

  MOCK.add({
    id: 'm11',
    title: 'Incident storyline — the timeline narrates itself',
    question: 'What happened, in what order? Give me the five-sentence story for the incident ticket, with each sentence pinned to the moment it happened.',
    scores: { value: 3, effort: 2, wild: 2 },
    read: [
      'Top: today’s overview (waiting sessions by wait class) with automatically detected <b>phases</b> shaded: onset, escalation, plateau, release and tail.',
      'Numbered <b>pins</b> mark detected events; events that last (a convoy, merged waves, background blips) get a <b>span bar</b> under the pins. The list below is the screenplay, one sentence per event. Hover either one to light up the other.',
      'Bold = high-impact event. Grey = small chains (start and last-seen merged into one line).'
    ],
    better: [
      'Turns 1028 samples into about 18 sentences a DBA can paste into the incident ticket or a Slack thread, with timestamps.',
      'Surfaces things the lanes hide unless you go looking: chain cascades, fan-in bursts, abandonment, holders never seen active, and lock <b>convoys</b> (one row handed from session to session).',
      'Each line is a jump target. Clicking it would select that sample and chain in the existing lanes, tree and SQL panels.'
    ],
    cost: [
      '<b>Detectors</b> (simple and explainable): new root; fan-in Δ ≥ 10 within 30 s; cascade = a waiter that also blocks; peak; ≥ 5 waiters of one holder gone in the same sample as the holder = release; ≥ 3 gone while the holder still blocks = abandonment; holder unseen in ≥ 80 % of ≥ 6 samples = idle-in-transaction suspect; ≥ 3 rotating holders on one resource = convoy. Phases sit at 20 / 80 / 30 % of peak.',
      '<b>At ~200 concurrent</b> (115 roots): a convoy is one line (“44 hand-offs among 40 holders”), small short roots collapse into one “N short blips” line, repeated waves and cascades merge per chain, and above 20 events only the top 15 by score are listed and pinned (“+K minor events” shows the rest).',
      'Wording must stay evidential (“last seen”, “suspect”, “consistent with”). Sampled ASH proves neither continuity nor resolution.',
      'Medium effort: pure JS over the existing caches. The same events could feed the Markdown incident brief.'
    ],
    render(host, M) {
      if (!document.getElementById('m11-style')) {
        const st = document.createElement('style'); st.id = 'm11-style';
        st.textContent = `.m11-list{list-style:none;margin:8px 0 0;padding:0;font-size:12.5px}
.m11-list li{display:grid;grid-template-columns:20px 58px 14px 1fr;gap:6px;padding:2px 6px;border-radius:6px;align-items:baseline;cursor:default}
.m11-list li.hl{background:var(--m-soft)}
.m11-list .n{font:600 10px/16px var(--m-mono);color:#fff;border-radius:8px;text-align:center;height:16px}
.m11-list .t{font-family:var(--m-mono);color:var(--m-muted);font-size:11.5px}
.m11-list li.sev1 .tx{color:var(--m-muted)} .m11-list li.sev3 .tx{font-weight:600}
.m11-list li.minor{opacity:.75}
.m11-more{margin:6px 0 0 6px}`;
        document.head.appendChild(st);
      }
      const Mo = model(M);
      const box = document.createElement('div'); host.appendChild(box);
      let showAll = false;
      const render = () => {
        box.textContent = '';
        draw(box, M, Mo, showAll);
        if (Mo.nMinor) {
          const ctl = document.createElement('div'); ctl.className = 'mctl m11-more';
          ctl.innerHTML = `<button type="button" aria-expanded="${showAll}">${showAll ? 'Hide' : '+' + Mo.nMinor} minor event${Mo.nMinor > 1 ? 's' : ''}</button>` +
            `<span>${showAll ? 'all ' + Mo.E.length + ' events listed and pinned' : 'top ' + (Mo.E.length - Mo.nMinor) + ' of ' + Mo.E.length + ' events by severity and impact'}</span>`;
          ctl.querySelector('button').addEventListener('click', () => { showAll = !showAll; render(); });
          box.appendChild(ctl);
        }
      };
      render();
    }
  });
})();
