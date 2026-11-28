(function () {
  'use strict';
  // m18 — counterfactual "kill" sandbox. Everything after the kill marker is a SIMULATION
  // driven by the observed queue (who waited on whom, on which resource, since when).
  const SAVE = '#3c9a5f', ADD = '#d0453a';
  const COMPAT = { 1: [1, 2, 3, 4, 5, 6], 2: [1, 2, 3, 4, 5], 3: [1, 2, 3], 4: [1, 2, 4], 5: [1, 2], 6: [1] };
  const MODE = { 1: 'N', 2: 'SS', 3: 'SX', 4: 'S', 5: 'SSX', 6: 'X' };
  const lockMode = r => (/^enq: /.test(r.ev || '') && r.p1 != null) ? (r.p1 % 65536) : 6;
  const compatible = (a, b) => (COMPAT[a] || []).indexOf(b) >= 0;
  const clip = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t;
  const killable = ev => /^enq: |library cache/.test(ev || '');
  // Scale caps: holder list = top N roots by blocked session-time (+ search); the baton strip draws one
  // row per waiter only up to ROW_CAP rows, beyond that a cumulative-flow band per queue (top BANDS queues).
  const TOP_HOLDERS = 12, SEARCH_CAP = 30, ROW_CAP = 48, BANDS = 3;

  // Waiters only form a queue when they want the SAME thing: same row for a TX row lock,
  // same table for TM, same block for ITL, same handle (holder's object) for library cache.
  function resKey(r) {
    const ev = r.ev || '';
    if (/row lock/.test(ev)) return 'row|' + r.obj + '|' + r.curFile + '/' + r.curBlock + '/' + r.curRow;
    if (/^enq: TM/.test(ev)) return 'tm|' + r.p2;
    if (/ITL/.test(ev)) return 'itl|' + r.curFile + '/' + r.curBlock;
    if (/library cache/.test(ev)) return 'lib|' + (r.bObj || r.obj);
    return ev + '|' + r.p1 + '/' + r.p2;
  }
  function resLabel(r) {
    const ev = r.ev || '';
    if (/row lock/.test(ev)) return r.obj + ' row ' + r.curFile + '/' + r.curBlock + '/' + r.curRow;
    if (/^enq: TM/.test(ev)) return r.obj + ' (table lock)';
    if (/ITL/.test(ev)) return r.obj + ' block ' + r.curFile + '/' + r.curBlock + ' (ITL)';
    if (/library cache/.test(ev)) return 'library cache handle (' + (r.bObj || r.obj) + ')';
    return ev;
  }
  const topOf = m => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];

  function makeEngine(M) {
    const N = M.T.length, STEP = M.STEP, winEnd = M.T[N - 1] + STEP;
    const tAt = i => M.T[0] + i * STEP;                  // regular cadence; extends past the window
    const pres = new Map(), byHolder = new Map();        // waiter -> sorted sample indices; holder -> its waiters' rows
    M.rows.forEach(r => {
      let a = pres.get(r.k); if (!a) { a = []; pres.set(r.k, a); } a.push(r.i);
      let b = byHolder.get(r.bk); if (!b) { b = []; byHolder.set(r.bk, b); } b.push(r);
    });
    pres.forEach(a => a.sort((p, q) => p - q));
    byHolder.forEach(a => a.sort((p, q) => p.i - q.i));
    const sidOf = k => M.sessions.get(k).sid;

    // ---- hand-off chains (convoys): roots of one role (module/action, or "not sampled", + event + object)
    // holding one at a time, with waiters observed re-parenting from one to the next. One entry, not 40 holders.
    const gm = new Map();
    M.roots.forEach(R => {
      const key = (R.anon ? '∅' : R.ma) + '|' + R.ev + '|' + R.obj;
      if (!gm.has(key)) gm.set(key, { key, ma: R.ma, ev: R.ev, members: [], holdersAt: M.T.map(() => []) });
      const G = gm.get(key); G.members.push(R); R.per.forEach((v, i) => { if (v) G.holdersAt[i].push(R.k); });
    });
    const convoys = [], convoyOf = new Map(), convoyByKey = new Map();
    gm.forEach(G => {
      if (G.members.length < 2) return;
      const maxConc = Math.max(...G.holdersAt.map(h => h.length)); if (maxConc !== 1) return;
      let hand = 0;
      for (let i = 1; i < N; i++) {
        const cur = G.holdersAt[i], prev = G.holdersAt[i - 1]; if (!cur.length || !prev.length || cur[0] === prev[0]) continue;
        for (const r of M.at[i].values()) { if (r.bk !== cur[0]) continue; const p = M.at[i - 1].get(r.k); if (p && p.bk === prev[0]) { hand++; break; } }
      }
      if (hand < 2) return;
      const set = new Set(G.members.map(R => R.k)), holderAt = new Array(N).fill(null), qAt = M.T.map(() => []), rk = new Map();
      for (let i = 0; i < N; i++) M.at[i].forEach(r => { if (set.has(r.bk)) { qAt[i].push(r); holderAt[i] = r.bk; const q = resKey(r); rk.set(q, (rk.get(q) || 0) + 1); } });
      const nz = qAt.map((q, i) => q.length ? i : -1).filter(i => i >= 0), res = topOf(rk);
      const sample = M.rows.find(r => set.has(r.bk) && resKey(r) === res);
      const best = G.members.slice().sort((a, b) => a.rank - b.rank)[0];
      const C = { key: 'cv:' + G.key, isConvoy: true, ma: G.ma, ev: G.ev, members: G.members, set, holderAt, qAt, first: nz[0], last: nz[nz.length - 1],
        res, label: resLabel(sample), ok: killable(G.ev), sessMs: G.members.reduce((n, R) => n + R.sessionMs, 0), hand,
        peakI: nz.reduce((b, i) => qAt[i].length > qAt[b].length ? i : b, nz[0]), color: best.minor ? '#2f6db5' : best.color };
      // queue runs: contiguous presence of one waiter in the queue (it re-parents, but stays queued on the row)
      const open = new Map(), runs = [];
      for (let i = C.first; i <= C.last + 1; i++) {
        const here = new Set(i <= C.last ? qAt[i].map(r => r.k) : []);
        open.forEach((st, w) => { if (!here.has(w)) { runs.push({ w, first: st, last: i - 1 }); open.delete(w); } });
        here.forEach(w => { if (!open.has(w)) open.set(w, i); });
      }
      C.runs = runs;
      C.handoffs = []; let ph = null;                     // observed hand-off samples (holder changed)
      for (let i = C.first; i <= C.last; i++) if (holderAt[i]) { if (ph && holderAt[i] !== ph) C.handoffs.push(i); ph = holderAt[i]; }
      convoys.push(C); convoyByKey.set(C.key, C); G.members.forEach(R => convoyOf.set(R.k, C));
    });
    convoys.sort((a, b) => b.sessMs - a.sessMs);

    // ---- holders: sessions some waiter blocks on; killable = enqueue / library-cache queues
    const hold = new Map();
    M.rows.forEach(r => {
      let h = hold.get(r.bk);
      if (!h) { h = { k: r.bk, rows: 0, first: r.i, last: r.i, waiters: new Set(), evs: new Map(), objs: new Map(), res: new Set() }; hold.set(r.bk, h); }
      h.rows++; h.first = Math.min(h.first, r.i); h.last = Math.max(h.last, r.i); h.waiters.add(r.k);
      h.evs.set(r.ev, (h.evs.get(r.ev) || 0) + 1); h.objs.set(r.obj, (h.objs.get(r.obj) || 0) + 1); h.res.add(resKey(r));
    });
    const holders = [...hold.values()].map(h => {
      const s = M.sessions.get(h.k);
      h.ev = topOf(h.evs); h.ok = killable(h.ev); h.R = M.rootByKey.get(h.k) || null; h.isRoot = !!h.R; h.sid = sidOf(h.k);
      h.ma = s.anon ? `[${M.shortEv(h.ev)} · ${topOf(h.objs)}]` : s.ma;    // unidentified holder → what its waiters wait on
      h.sessMs = h.R ? h.R.sessionMs : h.rows * STEP; h.convoy = convoyOf.get(h.k) || null; h.nRes = h.res.size;
      return h;
    });
    const holderByKey = new Map(holders.map(h => [h.k, h]));
    // the select's default list: roots that are not part of a hand-off chain, by blocked session-time
    const ranked = holders.filter(h => h.isRoot && !h.convoy).sort((a, b) => b.sessMs - a.sessMs);

    // Observed calibration: how many of the holder's biggest exclusive queue cleared between two samples?
    const calMemo = new Map();
    function calibration(H) {
      if (calMemo.has(H)) return calMemo.get(H);
      const qs = new Map();
      (byHolder.get(H) || []).forEach(r => { if (lockMode(r) === 6) { const q = resKey(r); if (!qs.has(q)) qs.set(q, new Set()); qs.get(q).add(r.k); } });
      let best = null;
      qs.forEach(set => {
        const lasts = [...set].map(w => { const p = pres.get(w); return p[p.length - 1]; });
        const qLast = Math.max(...lasts), n = lasts.filter(x => x === qLast).length;
        if (qLast < N - 1 && n >= 3 && (!best || n > best.n)) best = { n, at: tAt(qLast + 1), holdS: Math.max(0.1, Math.round(STEP / n / 100) / 10), qLast };
      });
      calMemo.set(H, best);
      return best;
    }

    function kidsOf(X, k) {
      const out = new Map();
      (byHolder.get(X) || []).forEach(r => { if (r.i >= k && !out.has(r.k)) out.set(r.k, r); });
      return out;
    }

    function simulate(H, k, RB, h) {
      const tk = M.T[k], end = new Map(), ev = [], queues = [];
      if (pres.has(H)) end.set(H, tk);                   // a killed waiter stops waiting too
      (function release(X, free, depth) {
        if (depth > 12) return;
        const qs = new Map();
        kidsOf(X, k).forEach((r, w) => { if (end.has(w)) return; const q = resKey(r); if (!qs.has(q)) qs.set(q, []); qs.get(q).push({ w, r }); });
        qs.forEach((list, q) => {
          list.forEach(o => { const p = pres.get(o.w); o.first = p[0]; o.last = p[p.length - 1]; o.a = M.T[o.first]; o.mode = lockMode(o.r); });
          list.sort((a, b) => a.first - b.first || sidOf(a.w) - sidOf(b.w));   // FIFO; ties inside one sample by SID
          const qLast = Math.max(...list.map(o => o.last));
          const Q = { holder: X, depth, res: q, label: resLabel(list[0].r), n: list.length, free, obsRelease: qLast < N - 1 ? tAt(qLast + 1) : null, members: [] };
          queues.push(Q);
          let cur = free, n = 0;
          while (n < list.length) {
            const g = Math.max(cur, list[n].a), batch = [list[n]]; let j = n + 1;
            while (j < list.length && list[j].a <= g && batch.every(b => compatible(b.mode, list[j].mode))) batch.push(list[j++]);
            let took = false;
            batch.forEach(b => {
              // left before the queue as a whole did -> assume it gave up on its own (timeout/cancel)
              const quit = b.last < qLast ? M.T[b.last] + STEP : Infinity;
              const e = { w: b.w, first: b.first, last: b.last, mode: b.mode, depth, parent: X, Q };
              if (quit <= g) { e.kind = 'quit'; e.g = quit; end.set(b.w, quit); }
              else { e.kind = 'grant'; e.g = g; e.until = g + h; end.set(b.w, g); took = true; }
              ev.push(e); Q.members.push(e);
              if (e.kind === 'grant') release(b.w, g + h, depth + 1);
            });
            if (took) cur = g + h;
            n = j;
          }
        });
      })(H, tk + RB, 0);

      let maxEnd = tk + RB;
      ev.forEach(e => { maxEnd = Math.max(maxEnd, e.until || e.g); });
      const extra = Math.min(90, Math.max(0, Math.ceil((maxEnd - winEnd) / STEP)));
      const NN = N + extra;
      const z = () => new Array(NN).fill(0);
      const act = z(), sim = z(), actA = z(), simA = z();
      pres.forEach((p, w) => {
        const aff = end.has(w);
        p.forEach(i => { act[i]++; if (aff) actA[i]++; if (!aff || i <= k) sim[i]++; if (aff && i <= k) simA[i]++; });
        if (aff) {
          const e = end.get(w);
          for (let i = Math.max(p[0], k + 1); i < NN; i++) { if (tAt(i) < e) { sim[i]++; simA[i]++; } else break; }
        }
      });
      const activeAtEnd = actA[N - 1] > 0;
      let dIn = 0, tail = 0;
      for (let i = 0; i < NN; i++) { if (i < N) dIn += (simA[i] - actA[i]) * STEP; else tail += simA[i] * STEP; }
      const net = activeAtEnd ? dIn : dIn + tail;
      const grants = ev.filter(e => e.kind === 'grant');
      const drained = grants.length ? Math.max(...grants.map(e => e.g)) : tk + RB;
      return { H, k, tk, RB, h, ev, queues, end, NN, extra, act, sim, actA, simA, dIn, tail, net, activeAtEnd, drained, maxEnd };
    }

    // Hand-off chain: killing the CURRENT holder only moves one hand-off. The row is free at tk + RB instead
    // of at the observed next hand-off th, so every later hand-off (and every queued waiter's exit) shifts
    // by δ = tk + RB − th. The queue itself persists: the next session in line takes the row.
    function simulateConvoy(C, k, RB) {
      let kk = k; while (kk <= C.last && !C.holderAt[kk]) kk++; if (kk > C.last) kk = k;
      const X = C.holderAt[kk], tk = M.T[k];
      let j = kk + 1; while (j <= C.last && (!C.holderAt[j] || C.holderAt[j] === X)) j++;
      const th = j <= C.last ? M.T[j] : M.T[C.last] + STEP;   // observed next hand-off (or the queue's end)
      const free = tk + RB, delta = free - th;
      const tI = i => i < N ? M.T[i] : M.T[N - 1] + (i - N + 1) * STEP;
      const runs = C.runs.map(r => { const a = M.T[r.first], e = M.T[r.last] + STEP, shift = e >= th; return { w: r.w, first: r.first, last: r.last, a, e, se: shift ? Math.max(a, e + delta) : e, shift }; });
      const maxEnd = Math.max(free, ...runs.map(r => r.se));
      const extra = Math.min(90, Math.max(0, Math.ceil((maxEnd - winEnd) / STEP))), NN = N + extra;
      const z = () => new Array(NN).fill(0), act = z(), sim = z(), actA = z(), simA = z();
      for (let i = 0; i < N; i++) { act[i] = M.perSampleWaiters[i]; actA[i] = C.qAt[i].length; }
      runs.forEach(r => { for (let i = r.first; i < NN && tI(i) < r.se; i++) simA[i]++; });
      for (let i = 0; i < NN; i++) sim[i] = i < N ? act[i] - actA[i] + simA[i] : simA[i];
      const activeAtEnd = actA[N - 1] > 0;
      let dIn = 0, tail = 0;
      for (let i = 0; i < NN; i++) { if (i < N) dIn += (simA[i] - actA[i]) * STEP; else tail += simA[i] * STEP; }
      const net = activeAtEnd ? dIn : dIn + tail;
      const after = C.handoffs.filter(i => M.T[i] >= th);
      return { convoy: C, X, H: X, k, tk, RB, h: 0, ev: [], end: new Map(), NN, extra, act, sim, actA, simA, dIn, tail, net, activeAtEnd,
        drained: free, maxEnd, th, delta, runs, handObs: after.map(i => M.T[i]), queueAtKill: C.qAt[kk].length,
        queues: [{ depth: 0, n: C.qAt[kk].length, label: C.label, obsRelease: th, members: [] }] };
    }
    return { N, STEP, winEnd, tAt, pres, holders, holderByKey, ranked, convoys, convoyByKey, calibration, simulate, simulateConvoy };
  }

  MOCK.add({
    id: 'm18',
    group: 'Even wilder',
    title: 'Kill simulator: an incident flight simulator for “what if we had killed it?”',
    question: 'If we had killed this holder at that moment, how much waiting would it really have saved? Or would the rollback and the queue behind it have made things worse?',
    scores: { value: 2, effort: 3, wild: 3 },
    read: [
      'Pick a holder, then drag the <b>✕ kill marker</b> or the slider. Top chart: waiting sessions, <b>observed</b> (solid) vs <b>SIMULATED</b> (dashed). Green = waiting removed, red = waiting added. The headline is the net session-time estimate.',
      'Model (also stated on screen): the killed holder <b>rolls back</b> with its locks still held. Then the lock passes in <b>FIFO</b> order to the waiters on the <i>same resource</i> (arrival = first observed sample, ties by SID). Each new holder keeps it for the <b>hold time</b>, then hands it on.',
      'Bottom strip, the baton: one row per queued waiter. Faint = observed wait, solid = simulated wait, ink block = simulated hold. A diagonal staircase is a convoy; a vertical one means everyone gets through at once.',
      'The data bounds the hold time: in the demo fixture 34 of ◆600’s waiters cleared between two samples, so one-at-a-time holds were ≲ 0.3 s each. The presets (computed: top root at onset + 60 s, the same with a 10 s hold, late with a 60 s rollback, a root with several resources, a hand-off chain if any) compare that with a 10 s convoy.'
    ],
    better: [
      'Goes past m09’s “instant relief”: it charges the kill for the rollback and for the queue that forms behind the killed session, so it can answer “worse than doing nothing”.',
      'Shows the shape of the resource. ◆600’s 40 waiters want <i>one</i> GL_BALANCE row, so they convoy. ◆287’s 3 waiters want three different ORDERS rows, so a kill frees all three at once. Compatible TM modes are granted together.',
      'A runbook rehearsal. For ◆600 with a 10 s rollback, the kill pays off only before ≈ 08:07:50; with a 60 s rollback, only before ≈ 08:07:00. If every waiter needs the row for 10 s, no kill time helps, because the single-row queue is the bottleneck.'
    ],
    cost: [
      '<b>SIMULATED estimate</b>, not evidence. Enqueue hand-off is not strictly FIFO for every lock type, and TX waiters re-queue on the new holder’s transaction. Buffer, latch and mutex waits (◆200, ◆400, ◆500) are not queues, so they are not offered.',
      'ROLLBACK can take <i>longer</i> than the transaction took to run, and the locks stay held until it ends. Killed applications retry and batch jobs rerun. Neither is modelled.',
      'Arrival order inside one 10 s sample is unknown, and waiters that left early are assumed to have given up on their own. Session-time = rows × 10 s. Without a release in the window, the hold time is a guess.',
      '<b>At ~200 concurrent:</b> the holder list shows the top 12 roots by blocked session-time plus a search box; a hand-off convoy is ONE entry (“⇄ hand-off chain · 40 holders”) whose kill only shifts the next hand-off (the queue persists). Queues over 48 waiters draw as cumulative-flow bands (arrivals vs observed vs simulated exits) instead of one row per waiter.'
    ],
    render(host, M) {
      const E = makeEngine(M), STEP = M.STEP, N = E.N;
      const st = { H: null, k: 0, RB: 10, hold: '10', preset: 0, q: '' };
      const getH = key => !key ? null : key.indexOf('cv:') === 0 ? E.convoyByKey.get(key) : E.holderByKey.get(key);
      const sid = k => M.sessions.get(k).sid;

      // ---------- controls ----------
      const mk = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
      const pre = mk('div', 'mctl', '<span>Presets:</span>'); host.appendChild(pre);
      const c1 = mk('div', 'mctl', '<span>Kill</span><select class="h" style="max-width:100%"></select>' +
        '<input class="q" type="search" placeholder="find SID / module" aria-label="find a holder by SID or module" style="flex:0 1 150px">' +
        '<span>at</span><input class="k" type="range" step="1"><b class="kt" style="min-width:58px"></b>');
      host.appendChild(c1);
      const c2 = mk('div', 'mctl', '<span>rollback</span><input class="rb" type="range" min="0" max="120" step="5" style="flex:0 1 170px"><b class="rbt" style="min-width:34px"></b>' +
        '<span>hold per new holder</span><select class="hd"></select>');
      host.appendChild(c2);
      const model = mk('div', 'mctl', ''); host.appendChild(model);
      const MODEL_FIFO = '<span style="font-size:11.5px">Model (SIMULATED): ✕ kill → holder rolls back, locks still held → lock passes to waiters of the <b>same resource</b> in FIFO order (arrival = first observed sample, ties by SID) → each keeps it for the hold time, then hands on. Compatible lock modes go together; waiters that left early still leave; other chains unchanged.</span>';
      const MODEL_CONVOY = '<span style="font-size:11.5px">Model (SIMULATED), <b>hand-off chain</b>: the resource already passes from session to session. ✕ kill the holder of the moment → it rolls back, lock still held → the row is free at kill + rollback instead of at the observed next hand-off, so <b>every later hand-off shifts by that difference</b>; the queue itself persists (the next session takes the row). Other chains unchanged.</span>';
      const out = mk('div', ''); out.style.cssText = 'margin:2px 0 4px;font-size:12.5px'; host.appendChild(out);
      const box = mk('div', ''); host.appendChild(box);
      const selH = c1.querySelector('.h'), inQ = c1.querySelector('.q'), rngK = c1.querySelector('.k'), kt = c1.querySelector('.kt');
      const rngRB = c2.querySelector('.rb'), rbt = c2.querySelector('.rbt'), selHd = c2.querySelector('.hd');

      const optLabel = h => h.isConvoy
        ? `⇄ hand-off chain ${h.ma} · ${h.members.length} holders · ${M.shortEv(h.ev)} on ${h.label} · ≈${M.dur(h.sessMs)}` + (h.ok ? '' : ' (not a lock queue — not modelled)')
        : (h.isRoot ? '◆' : '') + h.sid + ' ' + h.ma + ' · ' + h.waiters.size + ' waiter' + (h.waiters.size > 1 ? 's' : '') + ' · ' + M.shortEv(h.ev) + ' · ≈' + M.dur(h.sessMs) +
          (h.convoy ? ' (in a hand-off chain — pick the ⇄ entry)' : h.ok ? '' : ' (not a lock queue — not modelled)') + (h.isRoot ? '' : ' (mid-chain)');
      function addOpt(parent, h) {
        const o = document.createElement('option'); o.value = h.isConvoy ? h.key : h.k; o.textContent = optLabel(h);
        o.disabled = !h.ok || (!h.isConvoy && !!h.convoy); parent.appendChild(o); return o;
      }
      function fillSelect() {
        selH.innerHTML = '';
        const o0 = document.createElement('option'); o0.value = ''; o0.textContent = '— nobody (kill nothing) —'; selH.appendChild(o0);
        const listed = new Set();
        const group = label => { const g = document.createElement('optgroup'); g.label = label; selH.appendChild(g); return g; };
        const q = st.q.trim().toLowerCase();
        if (q) {
          const hit = E.holders.filter(h => String(h.sid).indexOf(q) >= 0 || h.ma.toLowerCase().indexOf(q) >= 0).sort((a, b) => b.sessMs - a.sessMs);
          const cv = E.convoys.filter(c => c.ma.toLowerCase().indexOf(q) >= 0);
          const g = group(`${hit.length + cv.length} match${hit.length + cv.length === 1 ? '' : 'es'} for “${st.q.trim()}”`);
          cv.forEach(c => { addOpt(g, c); listed.add(c.key); });
          hit.slice(0, SEARCH_CAP).forEach(h => { addOpt(g, h); listed.add(h.k); });
          if (hit.length > SEARCH_CAP) { const o = document.createElement('option'); o.disabled = true; o.textContent = `… +${hit.length - SEARCH_CAP} more — refine the search`; g.appendChild(o); }
        } else {
          const top = E.ranked.slice(0, TOP_HOLDERS), g = group(`Top ${top.length} root blockers by blocked session-time`);
          top.forEach(h => { addOpt(g, h); listed.add(h.k); });
          if (E.convoys.length) { const gc = group('Hand-off chains (one entry each)'); E.convoys.forEach(c => { addOpt(gc, c); listed.add(c.key); }); }
          const rest = E.holders.length - top.length - E.convoys.reduce((n, c) => n + c.members.length, 0);
          if (rest > 0) { const o = document.createElement('option'); o.disabled = true; o.textContent = `— ${rest} more holders (smaller roots, mid-chain): type in the search box —`; selH.appendChild(o); }
        }
        const cur = getH(st.H);                            // keep the current choice visible even when filtered out
        if (cur && !listed.has(cur.isConvoy ? cur.key : cur.k)) addOpt(group('Current choice'), cur);
        selH.value = st.H || '';
      }

      // ---------- presets: computed from the data (no SIDs or times from the demo fixture) ----------
      const PRESETS = [];
      {
        const killR = E.ranked.filter(h => h.ok), top = killR[0], six = Math.round(60000 / STEP);
        if (top) {
          const cal = E.calibration(top.k), on = Math.min(top.last, top.first + six);
          PRESETS.push({ label: `Kill ◆${top.sid} at onset + 60 s`, H: top.k, k: on, RB: 10, hold: cal ? 'obs' : '10' });
          PRESETS.push({ label: '… same, 10 s hold (convoy)', H: top.k, k: on, RB: 10, hold: '10' });
          const late = Math.max(top.first, Math.min(top.last, (cal ? cal.qLast : top.last) - 2));
          PRESETS.push({ label: `Kill ◆${top.sid} late, 60 s rollback`, H: top.k, k: late, RB: 60, hold: cal ? 'obs' : '10' });
        }
        // contrast case: a big root whose waiters want several different resources (no shared queue), else the 2nd root
        const multi = killR.slice(0, TOP_HOLDERS).find(h => h !== top && h.nRes >= 2) || killR[1];
        if (multi) PRESETS.push({ label: `Kill ◆${multi.sid} at start`, H: multi.k, k: multi.first, RB: 10, hold: '10' });
        const cv = E.convoys.find(c => c.ok);
        if (cv) PRESETS.push({ label: '⇄ Hand-off chain: kill the holder at peak queue, no rollback', H: cv.key, k: cv.peakI, RB: 0, hold: '10' });
        PRESETS.push({ label: 'Kill nothing', H: null });
      }
      const pbtn = PRESETS.map((p, n) => {
        const b = document.createElement('button'); b.textContent = p.label; b.type = 'button';
        b.onclick = () => applyPreset(n); pre.appendChild(b); return b;
      });

      function holdOptions() {
        const h = getH(st.H);
        selHd.innerHTML = '';
        if (h && h.isConvoy) {                             // the chain's own hand-offs set the pace
          const o = document.createElement('option'); o.value = 'obs'; o.textContent = 'observed hand-offs (shifted)'; selHd.appendChild(o);
          selHd.disabled = true; return null;
        }
        const cal = h ? E.calibration(h.k) : null;
        if (cal) { const o = document.createElement('option'); o.value = 'obs'; o.textContent = '≈' + cal.holdS + ' s (observed: ' + cal.n + ' cleared between two samples)'; selHd.appendChild(o); }
        ['0', '1', '2', '5', '10', '20', '30'].forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v + ' s' + (v === '10' ? ' (one sample of own work)' : ''); selHd.appendChild(o); });
        if (st.hold === 'obs' && !cal) st.hold = '10';
        selHd.value = st.hold; selHd.disabled = !h;
        return cal;
      }
      function holdS() { const h = getH(st.H); if (!h || h.isConvoy) return 0; if (st.hold === 'obs') { const c = E.calibration(h.k); return c ? c.holdS : 10; } return +st.hold; }
      function syncControls() {
        fillSelect();
        const h = getH(st.H);
        rngK.disabled = !h; rngRB.disabled = !h;
        if (h) { rngK.min = h.first; rngK.max = h.last; st.k = Math.max(h.first, Math.min(h.last, st.k)); rngK.value = st.k; }
        rngRB.value = st.RB; rbt.textContent = st.RB + ' s';
        kt.textContent = h ? M.fmt(M.T[st.k]) : '—';
        model.innerHTML = h && h.isConvoy ? MODEL_CONVOY : MODEL_FIFO;
        holdOptions();
        pbtn.forEach((b, n) => { const on = n === st.preset; b.style.borderColor = on ? 'var(--m-accent)' : ''; b.style.fontWeight = on ? '600' : ''; b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      }
      function applyPreset(n) {
        const p = PRESETS[n]; st.preset = n;
        if (p.H == null) { st.H = null; }
        else { st.H = p.H; st.k = p.k; st.RB = p.RB; st.hold = p.hold; }
        syncControls(); draw();
      }
      const touched = () => { st.preset = -1; };
      selH.onchange = () => { touched(); st.H = selH.value || null; const h = getH(st.H); if (h) st.k = h.isConvoy ? h.peakI : Math.min(h.last, h.first + 3); syncControls(); draw(); };
      inQ.oninput = () => { st.q = inQ.value; fillSelect(); };
      rngK.oninput = () => { touched(); st.k = +rngK.value; kt.textContent = M.fmt(M.T[st.k]); pbtn.forEach(b => { b.style.borderColor = ''; b.style.fontWeight = ''; }); draw(); };
      rngRB.oninput = () => { touched(); st.RB = +rngRB.value; rbt.textContent = st.RB + ' s'; pbtn.forEach(b => { b.style.borderColor = ''; b.style.fontWeight = ''; }); draw(); };
      selHd.onchange = () => { touched(); st.hold = selHd.value; syncControls(); draw(); };

      // ---------- drawing ----------
      const W = 760, X0 = 150, X1 = 748, cTop = 30, cBot = 232;
      let clipN = 0;
      // step points of a cumulative count over [ta, tb] (for the cumulative-flow bands)
      function cumPts(times, ta, tb, xt, yv) {
        const ts = times.filter(t => t <= tb).sort((a, b) => a - b); let c = 0; const p = [[xt(ta), yv(0)]];
        ts.forEach(t => { const x = xt(Math.max(ta, t)); p.push([x, yv(c)]); c++; p.push([x, yv(c)]); });
        p.push([xt(tb), yv(c)]); return p;
      }
      const ptsD = p => p.map((q, n) => (n ? 'L' : 'M') + q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');

      function draw() {
        while (box.firstChild) box.removeChild(box.firstChild);
        const h = getH(st.H);
        const hs = holdS();
        const R = !h ? null : h.isConvoy ? E.simulateConvoy(h, st.k, st.RB * 1000) : E.simulate(h.k, st.k, st.RB * 1000, hs * 1000);
        const NN = R ? R.NN : N;
        const act = R ? R.act : M.perSampleWaiters, sim = R ? R.sim : M.perSampleWaiters;
        const actA = R ? R.actA : act.map(() => 0), simA = R ? R.simA : act.map(() => 0);
        const rootR = h && !h.isConvoy ? (M.rootByKey.get(h.k) || M.rootByKey.get(M.rootAt(h.first, h.k))) : null;
        const col = h && h.isConvoy ? h.color : rootR && !rootR.minor ? rootR.color : '#2f6db5';
        const hName = !h ? '' : h.isConvoy ? `⇄${sid(R.X)}` : (h.isRoot ? '◆' : '') + h.sid;

        // ---- strip layout: per-waiter rows (≤ ROW_CAP), else cumulative-flow bands per queue; convoy = one band ----
        const rows = R && !h.isConvoy ? R.ev.slice().sort((a, b) => a.g - b.g || a.depth - b.depth || sid(a.w) - sid(b.w)) : [];
        const mode = !R ? 'none' : h.isConvoy ? 'convoy' : rows.length > ROW_CAP ? 'flow' : 'rows';
        const rowH = mode === 'rows' && rows.length ? Math.max(3.4, Math.min(13, Math.floor(150 / (rows.length + 1) * 10) / 10)) : 13;
        const sTop = 286;
        let bands = [], restQ = [];
        if (mode === 'flow') {
          const qs = R.queues.filter(q => q.members.length).sort((a, b) => a.depth - b.depth || b.members.length - a.members.length);
          const big = q => q.members.length >= 3;           // tiny queues go to the "+K more" line, not a band
          const main = qs.filter(q => q.depth === 0).sort((a, b) => b.members.length - a.members.length);
          const sub = qs.filter(q => q.depth > 0).sort((a, b) => b.members.length - a.members.length);
          const pick = main.slice(0, 1).concat(main.slice(1).concat(sub).filter(big).sort((a, b) => b.members.length - a.members.length).slice(0, BANDS - 1));
          bands = pick.map((q, n) => ({ q, h: n ? 48 : Math.max(60, Math.min(120, q.members.length * 1.2)) }));
          restQ = qs.filter(q => pick.indexOf(q) < 0);
        } else if (mode === 'convoy') bands = [{ cv: true, h: 110 }];
        const bandsH = bands.reduce((n, b) => n + b.h + 22, 0) + (restQ.length ? 14 : 0);
        const stripH = mode === 'rows' ? (rows.length + 1) * rowH : mode === 'none' ? 26 : 13 + 6 + bandsH + (mode === 'convoy' ? 16 : 0);
        const labelAll = rowH >= 10;
        // strip labels (row mode): holder, then every row (roomy) or first / "⋮ n more" / last (dense); pushed apart ≥ 11 px
        const labs = [];
        if (mode === 'rows') {
          const mid = j => sTop + j * rowH + rowH / 2;
          labs.push({ y: mid(0), text: `✕ ${h.sid} rolls back`, red: true });
          rows.forEach((e, n) => {
            const sObj = M.sessions.get(e.w);
            if (labelAll || n === 0 || n === rows.length - 1) labs.push({ y: mid(n + 1), text: clip(`${sObj.sid} ${sObj.ma}`, 26) });
          });
          if (!labelAll && rows.length > 2) labs.push({ y: mid(Math.round(rows.length / 2)), text: `⋮ ${rows.length - 2} more, FIFO order`, muted: true });
          labs.sort((a, b) => a.y - b.y);
          labs.forEach((l, n) => { l.ly = n ? Math.max(l.y, labs[n - 1].ly + 11) : l.y; });
        }
        const by = sTop + Math.max(stripH, labs.length ? labs[labs.length - 1].ly - sTop + 6 : 0) + 4;
        const H = by + (R ? 40 : 10);
        const s = M.svg(box, W, H);
        const t0 = M.T[0], t1 = M.T[0] + NN * STEP;
        const xt = M.lin(t0, t1, X0, X1);
        const yMax = Math.max(10, Math.ceil(Math.max(...act, ...sim) / 10) * 10);
        const y = M.lin(0, yMax, cBot, cTop);
        const g = M.el('g', {}, s);
        const unk = M.hatch(s, 'rgba(127,140,155,.55)', null);
        const addHatch = M.hatch(s, ADD, 'rgba(208,69,58,.22)');

        // title + SIMULATED badge
        M.el('text', { x: X0, y: 12, class: 'small muted', text: 'waiting sessions per sample · observed vs SIMULATED' }, g);
        M.el('rect', { x: X1 - 128, y: 0, width: 128, height: 16, rx: 3, fill: 'none', stroke: ADD, 'stroke-width': 1.2 }, g);
        M.el('text', { x: X1 - 64, y: 11.5, 'text-anchor': 'middle', class: 'small b', style: 'fill:' + ADD + ';letter-spacing:.04em', text: 'SIMULATED · ESTIMATE' }, g);

        // after-window zone
        const winEndX = xt(E.winEnd);
        if (NN > N) {
          M.el('rect', { x: winEndX, y: cTop, width: X1 - winEndX, height: cBot - cTop, fill: unk, opacity: .35 }, g);
          M.el('text', { x: X1 - 4, y: cTop + 10, 'text-anchor': 'end', class: 'small muted', text: 'after window end:' }, g);
          M.el('text', { x: X1 - 4, y: cTop + 22, 'text-anchor': 'end', class: 'small muted', text: 'simulated queue only' }, g);
        }
        // grid + y axis
        const yStep = yMax > 150 ? 50 : yMax > 60 ? 20 : 10;
        for (let v = 0; v <= yMax; v += yStep) {
          M.el('line', { x1: X0, x2: X1, y1: y(v), y2: y(v), class: v ? 'grid' : 'axis' }, g);
          M.el('text', { x: X0 - 5, y: y(v) + 3, 'text-anchor': 'end', class: 'tick', text: v }, g);
        }
        const axis = (yy, labels) => {
          const every = Math.max(1, Math.ceil(34 / (xt(t0 + 60000) - xt(t0))));
          for (let t = Math.ceil(t0 / 60000) * 60000, q = 0; t <= t1; t += 60000, q++) {
            M.el('line', { x1: xt(t), x2: xt(t), y1: yy, y2: yy + 4, class: 'axis' }, g);
            if (labels && q % every === 0) M.el('text', { x: xt(t), y: yy + 14, 'text-anchor': 'middle', class: 'tick', text: M.fmtHM(t) }, g);
          }
        };
        axis(cBot, true);

        const xl = i => xt(E.tAt(i)), xr = i => xt(E.tAt(i + 1));
        const stepPath = (vals, from, to) => {
          let d = '';
          for (let i = from; i < to; i++) d += (i === from ? 'M' : 'L') + xl(i) + ',' + y(vals[i]) + ' L' + xr(i) + ',' + y(vals[i]) + ' ';
          return d;
        };
        const band = (lo, hi, from, to) => {             // area between two step series
          let top = '', bot = '';
          for (let i = from; i < to; i++) top += (i === from ? 'M' : 'L') + xl(i) + ',' + y(hi[i]) + ' L' + xr(i) + ',' + y(hi[i]) + ' ';
          for (let i = to - 1; i >= from; i--) bot += 'L' + xr(i) + ',' + y(lo[i]) + ' L' + xl(i) + ',' + y(lo[i]) + ' ';
          return top + bot + 'Z';
        };
        const base = act.map((v, i) => i < N ? v - actA[i] : 0);
        // other chains (identical in both worlds)
        M.el('path', { d: band(act.map(() => 0), base, 0, N), class: 'soft', stroke: 'var(--m-line)' }, g);
        // the killed holder's subtree (or the hand-off chain's queue), observed
        if (R) M.el('path', { d: band(base, act, 0, N), fill: col, 'fill-opacity': .2 }, g);
        // delta
        if (R) {
          for (let i = R.k + 1; i < NN; i++) {
            const a = i < N ? act[i] : (R.activeAtEnd ? null : 0), b = i < N ? sim[i] : simA[i];
            if (a == null) {                               // beyond the window, actual not observed: not compared
              if (b > 0) M.el('rect', { x: xl(i), y: y(b), width: xr(i) - xl(i), height: y(0) - y(b), fill: 'none', stroke: 'var(--m-muted)', 'stroke-dasharray': '2 2' }, g);
              continue;
            }
            if (b < a) M.el('rect', { x: xl(i), y: y(a), width: xr(i) - xl(i) + .4, height: y(b) - y(a), fill: SAVE, 'fill-opacity': .55 }, g);
            else if (b > a) M.el('rect', { x: xl(i), y: y(b), width: xr(i) - xl(i) + .4, height: y(a) - y(b), fill: addHatch }, g);
          }
        }
        // lines: observed (solid), simulated (dashed; beyond window = queue only)
        M.el('path', { d: stepPath(act, 0, N), fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': 1.3, opacity: .75 }, g);
        if (R) {
          M.el('path', { d: stepPath(sim, R.k, N), fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': 1.9, 'stroke-dasharray': '5 3' }, g);
          if (NN > N) M.el('path', { d: stepPath(simA, N, NN), fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': 1.9, 'stroke-dasharray': '5 3' }, g);
        }
        // kill marker + rollback band + releases
        if (R) {
          const kx = xt(R.tk), rx = xt(R.tk + R.RB);
          if (R.RB > 0) {
            M.el('rect', { x: kx, y: cTop, width: Math.max(1, rx - kx), height: cBot - cTop, fill: unk, opacity: .8 }, g);
          }
          M.el('line', { x1: kx, x2: kx, y1: cTop - 4, y2: cBot, stroke: ADD, 'stroke-width': 2 }, g);
          const kl = (h.isConvoy ? `✕ kill current holder ${sid(R.X)} at ${M.fmt(R.tk)}` : `✕ kill ${hName} at ${M.fmt(R.tk)}`) + (R.RB ? ` · rolls back ${R.RB / 1000} s` : '');
          const flip = kx > X1 - 200;
          M.el('text', { x: kx + (flip ? -4 : 4), y: cTop + 6, 'text-anchor': flip ? 'end' : 'start', class: 'small b', style: 'fill:' + ADD, text: kl }, g);
          const Q0 = R.queues.filter(q => q.depth === 0).sort((a, b) => b.n - a.n)[0];
          if (Q0 && Q0.obsRelease) {
            const ox = xt(Q0.obsRelease);
            M.el('line', { x1: ox, x2: ox, y1: cTop + 14, y2: cBot, stroke: 'var(--m-fg)', 'stroke-dasharray': '1 3', opacity: .8 }, g);
            M.el('text', { x: ox + 3, y: cBot - 6, class: 'small muted', text: (h.isConvoy ? 'observed next hand-off ' : 'observed release ') + M.fmt(Q0.obsRelease) }, g);
          }
        }
        // left legend
        const lg = (yy, sw, label) => { sw(M.el('g', {}, g), yy); M.el('text', { x: 20, y: yy + 3.5, class: 'small', text: label }, g); };
        const box10 = (attrs) => (gg, yy) => M.el('rect', Object.assign({ x: 2, y: yy - 5, width: 13, height: 10, rx: 2 }, attrs), gg);
        lg(cTop + 8, box10({ class: 'soft', stroke: 'var(--m-line)' }), 'other chains (unchanged)');
        lg(cTop + 24, box10({ fill: col, 'fill-opacity': .25 }), R ? (h.isConvoy ? 'hand-off queue, observed' : `${hName}’s queue, observed`) : 'killed queue, observed');
        lg(cTop + 40, (gg, yy) => M.el('line', { x1: 2, x2: 15, y1: yy, y2: yy, stroke: 'var(--m-fg)', 'stroke-width': 1.3 }, gg), 'observed total');
        lg(cTop + 56, (gg, yy) => M.el('line', { x1: 2, x2: 15, y1: yy, y2: yy, stroke: 'var(--m-fg)', 'stroke-width': 1.9, 'stroke-dasharray': '4 2' }, gg), 'SIMULATED total');
        lg(cTop + 72, box10({ fill: SAVE, 'fill-opacity': .55 }), 'waiting removed');
        lg(cTop + 88, box10({ fill: addHatch, stroke: ADD }), 'waiting added');
        lg(cTop + 104, box10({ fill: unk }), 'rollback / not observed');

        // hover columns (when a holder is selected the drag layer below carries the tooltip)
        for (let i = 0; i < (h ? 0 : NN); i++) {
          const hit = M.el('rect', { x: xl(i), y: cTop, width: xr(i) - xl(i), height: cBot - cTop, fill: 'transparent' }, g);
          M.tip(hit, () => {
            const inW = i < N;
            return `<b>${M.fmt(E.tAt(i))}</b>${inW ? '' : ' (after window end)'}<br>` +
              (inW ? `observed waiting: <b>${act[i]}</b>` + (R ? ` (queue ${actA[i]})` : '') + '<br>' : '') +
              (R ? `SIMULATED: <b>${inW ? sim[i] : simA[i] + ' in the queue'}</b>` + (inW ? ` (queue ${simA[i]})` : '') +
                (inW && sim[i] !== act[i] ? `<br>Δ ${sim[i] > act[i] ? '+' : ''}${sim[i] - act[i]} sessions × 10 s` : '') : '');
          });
        }
        // drag the kill marker on the chart
        if (h) {
          const drag = M.el('rect', { x: X0, y: cTop, width: X1 - X0, height: cBot - cTop, fill: 'transparent', style: 'cursor:ew-resize' }, g);
          const pt = e => { const p = s.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(s.getScreenCTM().inverse()); };
          const onDrag = e => {
            if (e.type !== 'pointerdown' && !(e.buttons & 1)) return;
            const t = t0 + (pt(e).x - X0) / (X1 - X0) * (t1 - t0);
            const k = Math.max(h.first, Math.min(h.last, Math.floor((t - M.T[0]) / STEP)));
            if (k !== st.k) { st.k = k; touched(); syncControls(); draw(); }
          };
          drag.addEventListener('pointerdown', onDrag); drag.addEventListener('pointermove', onDrag);
          M.tip(drag, e => {
            const t = t0 + (pt(e).x - X0) / (X1 - X0) * (t1 - t0), i = Math.max(0, Math.min(NN - 1, Math.floor((t - M.T[0]) / STEP))), inW = i < N;
            return `<b>${M.fmt(E.tAt(i))}</b>${inW ? '' : ' (after window end)'} · drag to move ✕<br>` +
              (inW ? `observed waiting: <b>${act[i]}</b> (queue ${actA[i]})<br>` : '') +
              `SIMULATED: <b>${inW ? sim[i] : simA[i]}</b> ${inW ? '(queue ' + simA[i] + ')' : 'in the queue'}`;
          });
          drag.style.cursor = 'ew-resize';                 // M.tip resets the cursor
        }

        // ---------- (b) queue hand-off strip ----------
        const sg = M.el('g', {}, s);
        M.el('text', { x: 0, y: sTop - 8, class: 'b', text: mode === 'convoy' ? 'Hand-off chain after the kill — SIMULATED' : 'Queue hand-off after the kill — SIMULATED' }, sg);
        const kx = R ? xt(R.tk) : 0, rbx = R ? xt(R.tk + R.RB) : 0;
        if (!R) {
          M.el('text', { x: 0, y: sTop + 14, class: 'small muted', text: 'No kill selected: the simulated world equals the observed one. Choose a holder or a preset.' }, sg);
        } else if (mode === 'rows') {
          const qd = R.queues.filter(q => q.depth === 0);
          const qtxt = qd.length === 1 ? `${qd[0].n} waiter${qd[0].n > 1 ? 's' : ''} on ${qd[0].label}` : `${qd.length} separate resources (${qd.map(q => q.n).join(' + ')} waiters) → no shared queue`;
          M.el('text', { x: X1, y: sTop - 8, 'text-anchor': 'end', class: 'small muted', text: qtxt + ` · hold ${hs} s each` }, sg);
          const ry = j => sTop + j * rowH;
          // holder row (rolling back)
          M.el('rect', { x: kx, y: ry(0) + rowH * .1, width: Math.max(2, rbx - kx), height: rowH * .8, fill: unk, stroke: ADD, 'stroke-width': .8 }, sg);
          labs.forEach(l => {
            M.el('text', { x: X0 - 8, y: l.ly + 3.5, 'text-anchor': 'end', class: 'small' + (l.red ? ' b' : ''), style: l.red ? 'fill:' + ADD : l.muted ? 'fill:var(--m-muted)' : null, text: l.text }, sg);
            if (Math.abs(l.ly - l.y) > 1) M.el('path', { d: `M${X0 - 6},${l.ly} L${X0 - 2},${l.y}`, fill: 'none', stroke: 'var(--m-muted)', 'stroke-width': .7 }, sg);
          });
          let prev = { x: rbx, y: ry(0) + rowH / 2 }; const prevByQ = new Map();
          rows.forEach((e, n) => {
            const j = n + 1, yy = ry(j), mid = yy + rowH / 2, sObj = M.sessions.get(e.w);
            const rg = M.el('g', {}, sg);
            M.el('rect', { x: xt(M.T[e.first]), y: yy + rowH * .1, width: Math.max(1, xt(M.T[e.last] + STEP) - xt(M.T[e.first])), height: rowH * .8, fill: col, 'fill-opacity': .16 }, rg);
            const wEnd = e.g;
            if (wEnd > M.T[e.first]) M.el('rect', { x: xt(M.T[e.first]), y: yy + rowH * .3, width: Math.max(.8, xt(wEnd) - xt(M.T[e.first])), height: Math.max(1.4, rowH * .4), fill: col, 'fill-opacity': .9 }, rg);
            if (e.kind === 'grant') {
              const bx = xt(e.g), bw = Math.max(2.2, xt(e.until) - bx);
              const from = e.depth === 0 ? (prevByQ.get(e.Q) || { x: rbx, y: ry(0) + rowH / 2 }) : (prevByQ.get(e.Q) || prev);
              M.el('path', { d: `M${from.x},${from.y} L${bx},${from.y} L${bx},${mid}`, fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': .8, opacity: .5 }, rg);
              M.el('rect', { x: bx, y: yy + rowH * .05, width: bw, height: rowH * .9, class: 'ink' }, rg);
              prevByQ.set(e.Q, { x: bx + bw, y: mid }); prev = { x: bx + bw, y: mid };
            } else {
              M.el('text', { x: xt(e.g) + 1, y: mid + 3.5, class: 'small b', style: 'fill:var(--m-muted)', text: '×' }, rg);
            }
            M.tip(rg, `<b>${sObj.sid}</b> ${M.esc(sObj.ma)}${e.depth ? ' (waits on ' + sid(e.parent) + ')' : ''}<br>` +
              `wants: ${M.esc(e.Q.label)} · mode ${MODE[e.mode] || e.mode}<br>` +
              `observed waiting ${M.fmt(M.T[e.first])} → ${M.fmt(M.T[e.last] + STEP)}<br>` +
              (e.kind === 'grant' ? `SIMULATED: gets the lock ${M.fmt(e.g)}, holds ${hs} s` : `SIMULATED: leaves at ${M.fmt(e.g)} without the lock (left early in reality → assumed to give up on its own)`));
          });
        } else {
          // ---- aggregated strip: holder row + cumulative-flow bands (arrivals vs observed exits vs SIMULATED exits)
          const qn = mode === 'convoy' ? `${R.queueAtKill} queued at the kill · ${h.members.length} holders · ${h.handoffs.length} hand-offs observed`
            : `${rows.length} queued waiters on ${R.queues.length} resource${R.queues.length > 1 ? 's' : ''} · hold ${hs} s each`;
          M.el('text', { x: X1, y: sTop - 8, 'text-anchor': 'end', class: 'small muted', text: qn }, sg);
          M.el('rect', { x: kx, y: sTop + 1.3, width: Math.max(2, rbx - kx), height: 10.4, fill: unk, stroke: ADD, 'stroke-width': .8 }, sg);
          M.el('text', { x: X0 - 8, y: sTop + 10, 'text-anchor': 'end', class: 'small b', style: 'fill:' + ADD, text: `✕ ${mode === 'convoy' ? sid(R.X) : h.sid} rolls back` }, sg);
          let yb = sTop + 13 + 6;
          // before the kill both worlds are identical: the SIMULATED queue fill is clipped to t ≥ kill
          const clipId = 'm18c' + (++clipN), cdefs = s.querySelector('defs') || M.el('defs', {}, s);
          M.el('rect', { x: kx, y: 0, width: Math.max(0, X1 - kx), height: H }, M.el('clipPath', { id: clipId }, cdefs));
          const drawBand = (yTop, hB, list, label1, label2, tipLabel) => {
            const n = Math.max(1, list.length), yv = c => yTop + hB - c / n * hB;
            const A = cumPts(list.map(m => m.a), t0, t1, xt, yv), Dob = cumPts(list.map(m => m.dObs), t0, t1, xt, yv), Ds = cumPts(list.map(m => m.dSim), t0, t1, xt, yv);
            M.el('rect', { x: X0, y: yTop, width: X1 - X0, height: hB, fill: 'none', stroke: 'var(--m-line)', 'stroke-width': .6 }, sg);
            M.el('path', { d: ptsD(A.concat(Dob.slice().reverse())) + ' Z', fill: col, 'fill-opacity': .16, stroke: 'none' }, sg);
            M.el('path', { d: ptsD(A.concat(Ds.slice().reverse())) + ' Z', fill: col, 'fill-opacity': .55, stroke: 'none', 'clip-path': `url(#${clipId})` }, sg);
            M.el('line', { x1: kx, x2: kx, y1: yTop, y2: yTop + hB, stroke: ADD, 'stroke-width': 1, opacity: .8 }, sg);
            M.el('path', { d: ptsD(A), fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': 1 }, sg);
            M.el('path', { d: ptsD(Dob), fill: 'none', stroke: 'var(--m-muted)', 'stroke-width': 1, 'stroke-dasharray': '2 2' }, sg);
            M.el('path', { d: ptsD(Ds), fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': 1.4 }, sg);
            M.el('text', { x: X0 - 8, y: yTop + 10, 'text-anchor': 'end', class: 'small', text: clip(label1, 26) }, sg);
            M.el('text', { x: X0 - 8, y: yTop + 22, 'text-anchor': 'end', class: 'small muted', text: label2 }, sg);
            M.el('text', { x: X0 + 3, y: yTop + 9, class: 'small muted', text: String(list.length) }, sg);
            const hit = M.el('rect', { x: X0, y: yTop, width: X1 - X0, height: hB, fill: 'transparent' }, sg);
            M.tip(hit, e => {
              const p = s.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const q = p.matrixTransform(s.getScreenCTM().inverse());
              const t = t0 + (q.x - X0) / (X1 - X0) * (t1 - t0), cnt = k => list.filter(m => m[k] <= t).length;
              const a = cnt('a'), o = cnt('dObs'), sm = cnt('dSim');
              return `<b>${M.fmt(t)}</b> · ${M.esc(tipLabel)}<br>arrived ${a} · left (observed) ${o} → queue <b>${a - o}</b><br>SIMULATED: left ${sm} → queue <b>${Math.max(0, a - sm)}</b>`;
            });
          };
          if (mode === 'convoy') {
            const C = h, list = R.runs.map(r => ({ a: r.a, dObs: r.e, dSim: r.se }));
            // hand-off ticks: observed (ink, whole span) and SIMULATED (shifted, after the kill)
            C.handoffs.forEach(i => M.el('line', { x1: xt(M.T[i]), x2: xt(M.T[i]), y1: yb, y2: yb + 5, stroke: 'var(--m-fg)', 'stroke-width': .8, opacity: .7 }, sg));
            [R.drained].concat(R.handObs.slice(1).map(t => t + R.delta)).forEach(t => { if (t <= t1) M.el('line', { x1: xt(t), x2: xt(t), y1: yb + 6, y2: yb + 11, stroke: R.delta > 0 ? ADD : R.delta < 0 ? SAVE : 'var(--m-muted)', 'stroke-width': 1 }, sg); });
            M.el('text', { x: X0 - 8, y: yb + 9, 'text-anchor': 'end', class: 'small muted', text: 'hand-offs obs. / sim.' }, sg);
            yb += 16;
            drawBand(yb, 110, list, `⇄ ${C.label}`, `${list.length} queue visits`, `hand-off chain on ${C.label}`);
            yb += 110 + 22;
          } else {
            bands.forEach(b => {
              const q = b.q, list = q.members.map(e => ({ a: M.T[e.first], dObs: M.T[e.last] + STEP, dSim: e.g }));
              drawBand(yb, b.h, list, q.label, `${q.members.length} waiter${q.members.length > 1 ? 's' : ''}${q.depth ? ' · via ' + sid(q.holder) : ''}`, q.label);
              yb += b.h + 22;
            });
            if (restQ.length) {
              M.el('text', { x: X0, y: yb - 6, class: 'small muted', text: `+${restQ.length} more queue${restQ.length > 1 ? 's' : ''} further down the chain (${restQ.reduce((n, q) => n + q.members.length, 0)} waiters), simulated the same way` }, sg);
            }
          }
          // legend for the bands
          const ly = by - 6, items = [['var(--m-fg)', 1, null, 'arrivals'], ['var(--m-muted)', 1, '2 2', 'observed exits'], ['var(--m-fg)', 1.4, null, 'SIMULATED exits (grant / give up)']];
          let lx = X0;
          items.forEach(it => { M.el('line', { x1: lx, x2: lx + 14, y1: ly, y2: ly, stroke: it[0], 'stroke-width': it[1], 'stroke-dasharray': it[2] }, sg); M.el('text', { x: lx + 18, y: ly + 3.5, class: 'small muted', text: it[3] }, sg); lx += 26 + it[3].length * 5.4; });
          M.el('rect', { x: lx, y: ly - 5, width: 12, height: 9, fill: col, 'fill-opacity': .16 }, sg); M.el('text', { x: lx + 16, y: ly + 3.5, class: 'small muted', text: 'observed queue' }, sg); lx += 100;
          M.el('rect', { x: lx, y: ly - 5, width: 12, height: 9, fill: col, 'fill-opacity': .55 }, sg); M.el('text', { x: lx + 16, y: ly + 3.5, class: 'small muted', text: 'SIMULATED queue' }, sg);
        }
        if (R) {
          for (let t = Math.ceil(t0 / 60000) * 60000; t <= t1; t += 60000) M.el('line', { x1: xt(t), x2: xt(t), y1: sTop, y2: by, class: 'grid', opacity: .6 }, sg);
          axis(by, true);
          // baton sentence
          let baton;
          if (mode === 'convoy') {
            baton = `baton: ✕${sid(R.X)} → rollback until ${M.fmt(R.tk + R.RB)} (observed hand-off ${M.fmt(R.th)}) → every later hand-off ${R.delta > 0 ? '+' : R.delta < 0 ? '−' : '±'}${M.dur(Math.abs(R.delta))} · the chain continues (${R.handObs.length} hand-offs after the kill)`;
          } else {
            const gr = rows.filter(e => e.kind === 'grant'), quits = rows.filter(e => e.kind === 'quit').length;
            const names = gr.map(e => sid(e.w)), same = gr.length > 1 && gr.every(e => e.g === gr[0].g);
            const chain = names.length > 5 ? names.slice(0, 3).join(' → ') + ' → … → ' + names[names.length - 1] : names.join(' → ');
            baton = `baton: ✕${h.sid} → rollback until ${M.fmt(R.tk + R.RB)} → ` + (gr.length ? (mode === 'flow' ? `${gr.length} grants, first ${M.fmt(gr[0].g)}` : chain) + (same ? ' (all at once)' : ` (last grant ${M.fmt(R.drained)})`) : 'nobody') +
              (quits ? ` · ${quits} leave without the lock (left early in reality)` : '');
          }
          M.el('text', { x: 0, y: by + 32, class: 'small', text: baton }, sg);
        }

        // ---------- readout + warning (HTML) ----------
        out.innerHTML = '';
        if (!R) { out.innerHTML = '<b>Kill nothing:</b> simulated = observed, Δ 0. <span style="color:var(--m-muted)">Pick a preset to compare.</span>'; return; }
        const netAbs = Math.abs(R.net), worse = R.net > 0;
        const ge = R.activeAtEnd && !worse ? '≥ ' : '≈ ';
        const head = R.net === 0 ? 'no change' : `${ge}${M.dur(netAbs)} blocked session-time ${worse ? 'added' : 'saved'}`;
        const actTot = R.actA.reduce((a, b) => a + b, 0) * STEP;
        const headHtml = `<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:baseline">` +
          `<b style="font-size:15px;color:${worse ? ADD : R.net < 0 ? SAVE : 'var(--m-fg)'}">${head}</b>` +
          `<span style="color:var(--m-muted)">SIMULATED estimate (rows × 10 s) · this ${h.isConvoy ? 'chain’s queue' : 'queue'} observed: ≈ ${M.dur(actTot)}${R.activeAtEnd ? ' and still blocking at window end' : ''}</span></div>`;
        if (h.isConvoy) {
          const d = R.delta, sgn = d > 0 ? '+' : d < 0 ? '−' : '±';
          let html = headHtml + `<div style="color:var(--m-muted)">hand-off chain on ${M.esc(h.label)}: ${h.members.length} holders, ${R.queueAtKill} queued at the kill · holder of the moment ${sid(R.X)} · ` +
            `observed next hand-off ${M.fmt(R.th)} → simulated ${M.fmt(R.tk + R.RB)} (${sgn}${M.dur(Math.abs(d))} for every later hand-off)</div>`;
          html += `<div style="margin-top:4px;padding:5px 8px;border:1px solid ${worse ? ADD : 'var(--m-line)'};border-radius:6px;background:${worse ? 'rgba(208,69,58,.08)' : 'var(--m-soft)'}">` +
            (worse ? `<b style="color:${ADD}">⚠ Worse than not killing (in this model):</b> the ${R.RB / 1000} s rollback keeps the row until ${M.fmt(R.tk + R.RB)}, later than the observed hand-off at ${M.fmt(R.th)}, and the whole queue waits that much longer. `
              : `<b>A convoy is a queue, not a culprit.</b> At best the kill saves one hand-off’s remaining hold for each queued session (here ${R.net < 0 ? '≈ ' + M.dur(-R.net) : 'nothing'} of the chain’s ≈ ${M.dur(actTot)} of queueing). `) +
            `The next session in line takes the row and the chain goes on (${R.handObs.length} more hand-offs observed); only removing the hot spot (the shared row) ends it.</div>`;
          out.innerHTML = html; return;
        }
        const Q0 = R.queues.filter(q => q.depth === 0).sort((a, b) => b.n - a.n)[0];
        const nQ0 = R.queues.filter(q => q.depth === 0).length;
        const lastSim = Math.max(R.tk + R.RB, ...R.ev.map(e => e.until || e.g));
        let html = headHtml +
          `<div style="color:var(--m-muted)">${!Q0 ? 'no queued waiters after the kill' : nQ0 > 1 ? `${R.queues.filter(q => q.depth === 0).reduce((a, q) => a + q.n, 0)} waiters on ${nQ0} different resources` : `queue: ${Q0.n} on ${M.esc(Q0.label)}`} · simulated: lock free ${M.fmt(R.tk + R.RB)}, last hand-off done ${M.fmt(lastSim)}` +
          (Q0 && Q0.obsRelease ? ` · observed release ${M.fmt(Q0.obsRelease)}` : '') +
          (R.activeAtEnd ? ' · after the window the observed cost is unknown, so saving is a lower bound' : '') + '</div>';
        if (worse) {
          const why = [];
          if (Q0 && Q0.obsRelease && R.tk + R.RB >= Q0.obsRelease) why.push(`the ${R.RB / 1000} s rollback alone keeps the lock until ${M.fmt(R.tk + R.RB)}, later than the observed release at ${M.fmt(Q0.obsRelease)}`);
          if (Q0 && Q0.obsRelease && lastSim > Q0.obsRelease && hs > 0) why.push(`the convoy (${Q0.n} waiters × ${hs} s hold, one at a time) runs until ${M.fmt(lastSim)}`);
          if (!why.length) why.push('the queue behind the killed session drains more slowly than the observed release');
          html += `<div style="margin-top:4px;padding:5px 8px;border:1px solid ${ADD};border-radius:6px;background:rgba(208,69,58,.08)">` +
            `<b style="color:${ADD}">⚠ Worse than not killing (in this model):</b> ${why.join('; and ')}. ` +
            `In the observed window the queue cleared ${Q0 && Q0.obsRelease ? 'at ' + M.fmt(Q0.obsRelease) : 'later'} without a kill.</div>`;
        } else if (nQ0 > 1) {
          html += `<div style="margin-top:3px;color:var(--m-muted)">No convoy: the waiters want different resources, so all proceed when the rollback ends.</div>`;
        }
        out.innerHTML = html;
      }

      applyPreset(0);
    }
  });
})();
