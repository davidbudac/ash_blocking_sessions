(function () {
  'use strict';
  // m20 — one radial glyph per episode. Panel A: the real fixture, annotated.
  // Panel B: a SIMULATED history (seeded generator) + nearest-neighbour lookup.
  const REF_S = 7200, REF_P = 64;              // full petal = 2 h session-time; full disc = 64 waiters
  // Scale caps / shared thresholds (HANDOFF shared rules): top-N petals + one remainder petal;
  // mass release ≥ 5 waiters (and ≥ half the unit) gone in one sample; idle suspect ≥ 6 involved samples, > 80 % unseen.
  const PETALS = 12, MASS_N = 5, MASS_FRAC = 0.5, IDLE_MIN = 6, IDLE_SHARE = 0.8, RINGS_MAX = 6;
  const EVS = {
    tx: 'enq: TX - row lock contention', tm: 'enq: TM - contention', itl: 'enq: TX - allocate ITL entry',
    bb: 'buffer busy waits', gc: 'gc buffer busy acquire', rbo: 'read by other session',
    lcl: 'library cache lock', lcp: 'library cache pin'
  };
  const BUCKETS = ['TX row lock', 'TM', 'ITL', 'hot block', 'library cache', 'other event'];
  const bucket = ev => /row lock/.test(ev) ? 0 : /^enq: TM/.test(ev) ? 1 : /ITL/.test(ev) ? 2 :
    /buffer busy|^gc |read by other/.test(ev) ? 3 : /library cache/.test(ev) ? 4 : 5;
  const FAMILY = { me: 'month-end close', etl: 'nightly ETL row lock', ddl: 'DDL during business hours', storm: 'hot block insert storm', misc: 'one-off' };
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = n => String(n).padStart(2, '0');
  const iso = t => { const d = new Date(t); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
  const hm = min => pad(Math.floor(min / 60) % 24) + ':' + pad(Math.round(min % 60));
  function mulberry32(a) {
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  // ---------- the real episode, summarised exactly like a stored history record ----------
  // Petal unit = a ROLE GROUP of root sessions (module/action, or "not sampled", + event + object; the shared
  // roleGroups() rule). A hand-off convoy (one holder at a time, waiters re-parenting between members) is one
  // unit, so its 40 short-lived per-sample roots are one petal and its hand-offs are not "mass releases".
  function realIncident(M) {
    const N = M.T.length, STEP = M.STEP, W = M.perSampleWaiters;
    const fi = W.findIndex(v => v > 0); let li = N - 1; while (li > fi && !W[li]) li--;
    const t0 = M.T[fi], span = M.T[li] + STEP - t0;
    // max chain depth: per-sample walk waiter → holder with a cycle guard (a 2-session cycle must not read as depth 30)
    let depth = 0, deep = null, cycles = 0;
    M.at.forEach((m, i) => m.forEach((r, k) => {
      let d = 0, s = k; const seen = new Set([k]);
      while (m.has(s) && d < 50) { const p = m.get(s).bk; d++; if (seen.has(p)) { cycles++; break; } seen.add(p); s = p; }
      if (d > depth) { depth = d; deep = { i, k }; }
    }));
    const gmap = new Map();
    M.roots.forEach(R => {
      const key = (R.anon ? '∅' : R.ma) + '|' + R.ev + '|' + R.obj;
      if (!gmap.has(key)) gmap.set(key, { key, members: [], per: M.T.map(() => 0), holdersAt: M.T.map(() => []), sessS: 0, ma: R.ma, ev: R.ev, obj: R.obj });
      const G = gmap.get(key); G.members.push(R); G.sessS += R.sessionMs / 1000;
      R.per.forEach((v, i) => { if (v > 0) { G.per[i] += v; G.holdersAt[i].push(R.k); } });
    });
    const units = [...gmap.values()].map(G => {
      const nz = G.per.map((v, i) => v ? i : -1).filter(i => i >= 0), first = nz[0], last = nz[nz.length - 1];
      let fan = 0, inv = 0, unseen = 0, mass = null, hand = 0, maxConc = 0;
      for (let i = first; i <= last; i++) {
        const hs = G.holdersAt[i]; maxConc = Math.max(maxConc, hs.length);
        fan = Math.max(fan, hs.reduce((n, k) => n + M.childrenAt(i, k).length, 0));
        hs.forEach(k => { const a = M.activityAt(i, k); if (a) { inv++; if (a.kind === 'unknown') unseen++; } });
        if (i + 1 < N) { const drop = G.per[i] - G.per[i + 1]; if (drop >= MASS_N && drop >= MASS_FRAC * G.per[i] && (!mass || drop > mass.n)) mass = { n: drop, i: i + 1 }; }
        if (i > first && hs.length && G.holdersAt[i - 1].length) {            // hand-off: a waiter re-parents between members
          const prev = new Set(G.holdersAt[i - 1]), cur = new Set(hs);
          for (const r of M.at[i].values()) { if (!cur.has(r.bk)) continue; const p = M.at[i - 1].get(r.k); if (p && p.bk !== r.bk && prev.has(p.bk)) { hand++; break; } }
        }
      }
      const n = G.members.length, convoy = n >= 2 && maxConc === 1 && hand >= 2, one = G.members[0];
      return { key: G.key, sid: n === 1 ? one.sid : null, n, convoy, hand, ma: G.ma, ev: G.ev, obj: G.obj, sids: G.members.map(R => R.sid),
        lab: n === 1 ? '◆' + one.sid : convoy ? '⇄×' + n : '×' + n,
        onset: (M.T[first] - t0) / span, onsetT: M.T[first], sessS: G.sessS, fanIn: fan,
        idle: inv >= IDLE_MIN && unseen / inv > IDLE_SHARE, mass: !!mass, relFrac: mass ? (M.T[mass.i] - t0) / span : null, relN: mass ? mass.n : 0,
        relT: mass ? M.T[mass.i] : null, per: G.per };
    }).sort((a, b) => b.sessS - a.sessS);
    // top-N petals + ONE remainder petal (never silently dropped)
    const top = units.slice(0, PETALS), rest = units.slice(PETALS);
    const roots = top.slice();
    if (rest.length) {
      const tot = rest.reduce((n, u) => n + u.sessS, 0), evw = new Map(); rest.forEach(u => evw.set(u.ev, (evw.get(u.ev) || 0) + u.sessS));
      const on = rest.map(u => u.onset).sort((a, b) => a - b), roots_ = rest.reduce((n, u) => n + u.n, 0);
      let conc = 0; for (let i = 0; i < N; i++) conc = Math.max(conc, rest.reduce((n, u) => n + (u.per[i] ? 1 : 0), 0));
      roots.push({ other: true, n: roots_, units: rest.length, lab: '+' + roots_, ma: `${roots_} more root sessions (${rest.length} roles)`, ev: [...evw.entries()].sort((a, b) => b[1] - a[1])[0][0],
        obj: 'various', onset: on[Math.floor(on.length / 2)], onsetT: t0 + on[Math.floor(on.length / 2)] * span, sessS: tot, fanIn: conc,
        idle: false, mass: false, idleS: rest.reduce((n, u) => n + (u.idle ? u.sessS : 0), 0), massS: rest.reduce((n, u) => n + (u.mass ? u.sessS : 0), 0) });
    }
    const d = (M.meta.beginTime || '2026-05-20').slice(0, 10), dt = Date.parse(d + 'T00:00:00Z');
    return { id: 'real', real: true, date: d, dayMs: dt, dow: (new Date(dt).getUTCDay() + 6) % 7, startMin: (t0 - dt) / 60000,
      t0, durS: span / 1000, peak: Math.max(...W), peakT: M.T[M.peakI], depth, deep, cycles, roots, nRoots: M.roots.length, nUnits: units.length,
      convoys: units.filter(u => u.convoy) };
  }

  // ---------- SIMULATED history: seeded, with recurring families ----------
  function history() {
    const rnd = mulberry32(0x5eed2605);
    const r = (a, b) => a + (b - a) * rnd(), ri = (a, b) => Math.floor(r(a, b + 1)), pick = a => a[Math.floor(rnd() * a.length)];
    const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; };
    const BG = [
      () => ({ ev: EVS.tx, ma: 'ETL_LOAD/HOLD_ROW1', fanIn: 3, sessS: r(900, 1300), idle: rnd() < .6, onset: r(0, .05) }),
      () => ({ ev: EVS.tx, ma: 'NIGHTLY_BATCH/CHAIN_ROOT', fanIn: 1, sessS: r(550, 800), onset: r(0, .1), deep: true }),
      () => ({ ev: EVS.tm, ma: 'MAINT_REORG/LOCK_TABLE_EXCL', fanIn: 2, sessS: r(300, 500), onset: r(.05, .2) }),
      () => ({ ev: EVS.bb, ma: 'BULK_INGEST/HOT_BLOCK_WRITER', fanIn: 3, sessS: r(600, 850), onset: r(.15, .3) }),
      () => ({ ev: EVS.itl, ma: 'ETL_LOAD/BULK_UPDATE', fanIn: 2, sessS: r(300, 500), onset: r(.35, .5) }),
      () => ({ ev: EVS.gc, ma: 'DW_QUERY/SCAN_FACT', fanIn: 2, sessS: r(180, 300), onset: r(.45, .6) }),
      () => ({ ev: EVS.lcl, ma: 'RELEASE/RECOMPILE_PKG', fanIn: 2, sessS: r(180, 260), onset: r(.3, .4) }),
      () => ({ ev: EVS.rbo, ma: 'REPORTING/BUILD_CUBE', fanIn: 1, sessS: r(100, 200), onset: r(.55, .7) })
    ];
    const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
    const fam = {
      me(light) {
        const fan = light ? ri(16, 22) : ri(32, 44), on = r(.24, .34);
        const main = { ev: EVS.tx, ma: 'MONTH_END/CLOSE_PERIOD', fanIn: fan, sessS: fan * r(130, 165), idle: true, onset: on, mass: true, relFrac: on + r(.38, .48) };
        const bg = shuffle(BG).slice(0, light ? ri(1, 2) : ri(5, 8)).map(f => f());
        return { family: 'me', startMin: 480 + ri(0, 35), durS: ri(360, 520), roots: [main].concat(bg),
          depth: bg.some(b => b.deep) ? 2 : 1, peak: Math.round(fan + sum(bg, b => b.fanIn * (b.deep ? 2 : 1)) * r(.7, .95)) };
      },
      etl() {
        const fan = ri(2, 4), durS = ri(1800, 5400);
        const roots = [{ ev: EVS.tx, ma: 'ETL_LOAD/MERGE_STAGE', fanIn: fan, sessS: fan * durS * r(.55, .85), idle: rnd() < .15, onset: r(0, .04) }];
        if (rnd() < .4) roots.push({ ev: EVS.itl, ma: 'ETL_LOAD/BULK_UPDATE', fanIn: 2, sessS: durS * r(.2, .5), onset: r(.2, .6) });
        return { family: 'etl', startMin: 90 + ri(0, 90), durS, roots, depth: 1, peak: sum(roots, x => x.fanIn) };
      },
      ddl() {
        const fan = ri(8, 20), durS = ri(120, 300);
        const roots = [{ ev: EVS.lcl, ma: 'RELEASE/DEPLOY_PKG', fanIn: fan, sessS: fan * durS * r(.35, .55), onset: r(0, .08), mass: true, relFrac: r(.75, .92) }];
        if (rnd() < .7) { const f = ri(3, 8); roots.push({ ev: EVS.tm, ma: 'RELEASE/ALTER_TABLE', fanIn: f, sessS: f * durS * r(.3, .5), onset: r(.05, .25), mass: true, relFrac: r(.6, .9) }); }
        if (rnd() < .4) { const f = ri(2, 5); roots.push({ ev: EVS.lcp, ma: 'RELEASE/COMPILE_VIEW', fanIn: f, sessS: f * durS * r(.2, .4), onset: r(.1, .4) }); }
        return { family: 'ddl', startMin: 600 + ri(0, 330), durS, roots, depth: ri(2, 3), peak: Math.round(sum(roots, x => x.fanIn) * r(1.1, 1.4)) };
      },
      storm() {
        const n = ri(5, 9), durS = ri(300, 900), roots = [];
        for (let j = 0; j < n; j++) roots.push({ ev: pick([EVS.bb, EVS.bb, EVS.bb, EVS.gc, EVS.gc, EVS.rbo, EVS.itl]), ma: pick(['BULK_INGEST/INSERT_EVENTS', 'BULK_INGEST/INSERT_AUDIT', 'API/LOG_WRITE']),
          fanIn: ri(2, 5), sessS: r(150, 700), onset: (j + r(0, .8)) / n * .9 });
        return { family: 'storm', startMin: 540 + ri(0, 540), durS, roots, depth: 1, peak: Math.round(sum(roots, x => x.fanIn) * r(.5, .75)) };
      },
      misc() {
        const roots = []; for (let j = ri(1, 2); j > 0; j--) roots.push({ ev: pick([EVS.tx, EVS.tm, EVS.itl, EVS.lcp]), ma: pick(['SUPPORT_TOOL/MANUAL_UPDATE', 'ADHOC/SQL_DEVELOPER', 'BILLING_BATCH/APPLY_PAYMENT']),
          fanIn: ri(1, 3), sessS: r(60, 400), onset: r(0, .5), idle: rnd() < .3 });
        return { family: 'misc', startMin: 420 + ri(0, 780), durS: ri(60, 300), roots, depth: 1, peak: sum(roots, x => x.fanIn) };
      }
    };
    const out = [], day0 = Date.UTC(2026, 0, 20);
    for (let d = 0; d < 120; d++) {                      // 2026-01-20 .. 2026-05-19
      const t = day0 + d * 864e5, dow = (new Date(t).getUTCDay() + 6) % 7, monthEnd = new Date(t + 864e5).getUTCDate() === 1;
      const list = [];
      if (monthEnd) list.push(fam.me(dow >= 5));
      if ((dow === 1 || dow === 3) && rnd() < .5) list.push(fam.ddl());
      if (rnd() < .13) list.push(fam.storm());
      if (dow < 5 && rnd() < .72) list.push(fam.etl());
      if (rnd() < .16) list.push(fam.misc());
      list.slice(0, 2).sort((a, b) => a.startMin - b.startMin).forEach((inc, n) => {
        inc.id = iso(t) + '#' + n; inc.date = iso(t); inc.dayMs = t; inc.dow = dow; inc.roots.forEach(x => { x.mass = !!x.mass; x.idle = !!x.idle; });
        out.push(inc);
      });
    }
    return out;
  }

  // ---------- feature vector + distance ----------
  const FNAMES = ['total session-time', 'peak waiters', 'chain depth', 'number of roots', 'top-root dominance', 'idle-suspect share', 'mass-release share']
    .concat(BUCKETS.map(b => b + ' share'), ['time of day', 'time of day']);
  const FW = [1, 1, .6, .8, 1, 1.2, 1, .9, .9, .9, .9, .9, .9, .4, .4];
  function features(inc) {
    // every feature is bounded, so a 115-root window does not explode the distance: roots are counted as
    // role groups (a convoy = 1) and capped at 10; the remainder petal contributes its idle/mass session-time
    const tot = inc.roots.reduce((n, x) => n + x.sessS, 0) || 1;
    const top = Math.max(...inc.roots.filter(x => !x.other).map(x => x.sessS));
    const share = f => inc.roots.reduce((n, x) => n + (f(x) ? x.sessS : 0), 0) / tot;
    const shareS = k => inc.roots.reduce((n, x) => n + (x[k + 'S'] != null ? x[k + 'S'] : x[k] ? x.sessS : 0), 0) / tot;
    const ev = BUCKETS.map((_, b) => share(x => bucket(x.ev) === b));
    const h = inc.startMin / 60 / 24 * 2 * Math.PI, nR = inc.nUnits || inc.roots.length;
    const raw = [Math.min(1.2, Math.sqrt(tot / 14400)), Math.sqrt(Math.min(inc.peak, 100) / REF_P), Math.min(inc.depth, 4) / 4,
      Math.min(1, Math.log2(1 + nR) / Math.log2(11)), top / tot, shareS('idle'), shareS('mass')].concat(ev, [Math.cos(h), Math.sin(h)]);
    return raw.map((v, n) => v * FW[n]);
  }
  const dist = (a, b) => Math.sqrt(a.reduce((n, v, i) => n + (v - b[i]) * (v - b[i]), 0));

  // ---------- glyph ----------
  function petalPath(r0, L, hw) {
    const len = L - r0;
    return `M${r0},0 C${r0 + len * .3},${-hw * 1.25} ${L},${-hw * 1.15} ${L},0 C${L},${hw * 1.15} ${r0 + len * .3},${hw * 1.25} ${r0},0 Z`;
  }
  function glyph(M, parent, cx, cy, R, inc, opt) {
    opt = opt || {};
    const big = !!opt.big;
    const g = M.el('g', { transform: `translate(${cx},${cy})` }, parent);
    const rDisc = R * (.07 + .13 * Math.min(1, Math.sqrt(inc.peak / REF_P)));
    const ringGap = R * .05, r0 = rDisc * .9;
    M.el('circle', { r: R, fill: 'none', stroke: opt.ring ? 'var(--m-accent)' : 'var(--m-line)', 'stroke-width': opt.ring ? 2 : big ? 1.2 : .8, 'stroke-dasharray': opt.ring === 'dash' ? '4 2.5' : null }, g);
    M.el('line', { x1: 0, x2: 0, y1: -R - (big ? 7 : 3), y2: -R + (big ? 7 : 3), stroke: 'var(--m-muted)', 'stroke-width': big ? 1.6 : 1 }, g);
    const ps = inc.roots.map(rt => {
      const L = r0 + (R * .97 - r0) * Math.max(.12, Math.min(1, Math.sqrt(rt.sessS / REF_S)));
      const hw = R * Math.max(.045, Math.min(.22, .03 * Math.sqrt(rt.fanIn)));
      return { rt, L, hw, r0, deg: -90 + 360 * rt.onset, color: rt.other ? M.MINOR_GREY : M.EV[rt.ev] || '#888' };
    }).sort((a, b) => b.L - a.L);
    ps.forEach(p => {
      const pg = M.el('g', { transform: `rotate(${p.deg})` }, g);
      M.el('path', { d: petalPath(p.r0, p.L, p.hw), fill: p.color, 'fill-opacity': p.rt.other ? .55 : .9, stroke: p.rt.other ? 'var(--m-fg)' : 'var(--m-card)',
        'stroke-width': p.rt.other ? (big ? .9 : .5) : big ? 1 : .6, 'stroke-dasharray': p.rt.other ? (big ? '3 2' : '1.5 1') : null }, pg);
      // hand-off chain (convoy): a dashed spine — many short-lived holders, one petal
      if (p.rt.convoy) M.el('line', { x1: p.r0 + 2, x2: p.L - 2, y1: 0, y2: 0, stroke: 'var(--m-card)', 'stroke-width': big ? 1.6 : .8, 'stroke-dasharray': big ? '4 3' : '1.5 1.5' }, pg);
      if (p.rt.idle) {
        const vn = Math.max(p.hw * .42, R * .04), dn = Math.min((p.L - p.r0) * .35, Math.max(p.hw * .7, R * .08));
        M.el('path', { d: `M${p.L + .8},${-vn} L${p.L - dn},0 L${p.L + .8},${vn} Z`, fill: '#14181d', stroke: 'var(--m-card)', 'stroke-width': big ? .8 : .4 }, pg);
      }
      p.node = pg;
    });
    for (let j = 1; j <= Math.min(inc.depth, RINGS_MAX); j++) M.el('circle', { r: rDisc + ringGap * j, fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': big ? 1.2 : .7, opacity: .6 }, g);
    M.el('circle', { r: rDisc, fill: 'var(--m-fg)', opacity: .88 }, g);
    if (big) M.el('text', { x: 0, y: 4, 'text-anchor': 'middle', style: 'fill:var(--m-card);font-weight:700;font-size:12px', text: inc.peak }, g);
    ps.forEach(p => {
      if (!p.rt.mass) return;
      const a = (-90 + 360 * p.rt.relFrac) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      const r1 = big ? .87 : .84, r2 = big ? 1.07 : 1.14;
      M.el('line', { x1: c * R * r1, y1: s * R * r1, x2: c * R * r2, y2: s * R * r2, stroke: p.color, 'stroke-width': big ? 3.2 : 1.8, 'stroke-linecap': 'round' }, g);
    });
    return { g, ps, rDisc, ringGap, R, cx, cy };
  }

  function summaryHtml(M, inc, d) {
    const tot = inc.roots.reduce((n, x) => n + x.sessS, 0);
    const top = inc.roots.filter(x => !x.other).sort((a, b) => b.sessS - a.sessS)[0], nR = inc.nRoots || inc.roots.length;
    const head = `<b>${inc.date} ${DOW[inc.dow]} ${hm(inc.startMin)}</b> · ` + (inc.real ? `this report (${M.dataset === 'stress' ? 'stress set' : 'real fixture'})` : '<b>SIMULATED</b>');
    return head + (inc.real ? '' : `<br>family (generator ground truth): ${FAMILY[inc.family]}`) +
      `<br>${M.dur(inc.durS * 1000)} · ${nR} root${nR > 1 ? 's' : ''}${inc.nUnits && inc.nUnits !== nR ? ` in ${inc.nUnits} roles` : ''} · peak ${inc.peak} waiting · depth ${inc.depth} · ≈ ${M.dur(tot * 1000)} session-time` +
      `<br>top root: ${top.lab ? top.lab + ' ' : ''}${M.esc(top.ma)} · ${M.esc(M.shortEv(top.ev))} · fan-in ${top.fanIn}` +
      (top.idle ? ' · never seen active' : '') + (top.mass ? ' · mass release' : '') +
      (d != null ? `<br>distance to this report: <b>${d.toFixed(2)}</b>` : '');
  }

  MOCK.add({
    id: 'm20',
    group: 'Even wilder',
    title: 'Incident fingerprints: one glyph per episode, so a recurring incident looks familiar',
    question: 'Have we seen this incident before? Which past episodes have the same shape, and what does a normal bad day look like?',
    scores: { value: 2, effort: 3, wild: 3 },
    read: [
      'One glyph = one episode. 12 o’clock = episode start; time runs clockwise. <b>One petal per root blocker</b> (or ×N group of same-role roots), at the angle of its first sample: length ∝ √ blocked session-time, width ∝ √ peak fan-in, colour = dominant wait event.',
      '<b>Dark notch</b> = holder (almost) never seen active in ASH: > 80 % of ≥ 6 involved samples unseen (idle-in-transaction suspect). <b>Rim tick</b> = mass release (≥ 5 waiters and ≥ half the chain gone between two samples). <b>Rings</b> = max chain depth. <b>Centre disc</b> ∝ √ peak concurrent waiters.',
      'Panel A is the real fixture with every encoding called out. Panel B is a <b>SIMULATED</b> 30-day history. Dashed rings mark this report’s nearest past episodes under a 15-number feature distance. Hover any glyph or petal for its summary.'
    ],
    better: [
      'Recurrence at a glance. Month-end closes are one huge notched petal with a release tick, nightly ETL is a long thin needle at 12 o’clock, hot-block storms are daisies, and DDL bursts are short, ringed and ticked. Spotting a family takes no table-reading.',
      'Triage shortcut: “looks like the last three month-end closes” points to the runbook, the owner and the usual fix before anyone opens the lanes.',
      'Cheap to keep. One episode summary is ~1 KB of JSON (petals + 15 features), so a year of history is a small file.'
    ],
    cost: [
      'Needs <b>history across report runs</b>, and one report has one window. Options: an append-only summary file written by run_report.sh, an optional multi-day aggregate query, or re-summarising old reports. All stay read-only on the database.',
      'Glyphs need a legend to learn, petals crowd when many roots start together, and a similar shape is not the same root cause. The distance weights are a judgement call.',
      'Panel B is <b>SIMULATED</b> (a seeded generator with recurring families). Family names are the generator’s ground truth, not a classifier, and the real report on 05-20 is the only real glyph.',
      '<b>At ~200 concurrent / 115 roots:</b> petals are role groups (module/action or “not sampled” + event + object), so a hand-off convoy is ONE petal with a dashed spine and no false release ticks. The top 12 petals by session-time are drawn plus one grey dashed “+K more roots” petal; rings cap at 6 and depth walks are cycle-guarded; every feature is bounded (roots counted as roles, capped at 10), so neighbours stay stable.'
    ],
    render(host, M) {
      const REAL = realIncident(M), HIST = history();
      const fReal = features(REAL);
      HIST.forEach(inc => { inc.f = features(inc); inc.d = dist(inc.f, fReal); });
      const nn = HIST.slice().sort((a, b) => a.d - b.d).slice(0, 3);
      const nnRank = new Map(nn.map((x, n) => [x.id, n + 1]));

      // ================= Panel A =================
      const W = 760, HA = 420, s = M.svg(host, W, HA);
      const cx = 380, cy = 222, R = 140;
      const realName = M.dataset === 'stress' ? 'stress set' : 'real fixture';
      const other = REAL.roots.find(x => x.other);
      M.el('text', { x: 0, y: 14, class: 'b', text: `A · This report’s episode (${realName}) · ${REAL.date} ${M.fmt(REAL.t0)} → ${M.fmt(REAL.t0 + REAL.durS * 1000)} · ` +
        (REAL.nUnits === REAL.nRoots && !other ? `${REAL.nRoots} root blockers` : `${REAL.nRoots} roots in ${REAL.nUnits} roles: ${REAL.roots.length - (other ? 1 : 0)} petals${other ? ' + 1 remainder' : ''}`) }, s);
      const G = glyph(M, s, cx, cy, R, REAL, { big: true });
      // minute ticks on the clock rim (≤ 12 labels; they also reserve space for the petal labels)
      const placed = [], durMin = REAL.durS / 60, mStep = Math.max(1, Math.ceil(durMin / 12));
      for (let m = mStep; m * 60 < REAL.durS; m += mStep) {
        const a = (-90 + 360 * m * 60 / REAL.durS) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
        M.el('line', { x1: cx + c * R, y1: cy + sn * R, x2: cx + c * (R + 5), y2: cy + sn * (R + 5), stroke: 'var(--m-muted)' }, s);
        const mx = cx + c * (R + 20), my = cy + sn * (R + 20) + 3.5;
        M.el('text', { x: mx, y: my, 'text-anchor': 'middle', class: 'small muted', text: '+' + m + 'm' }, s);
        placed.push({ x0: mx - 11, x1: mx + 11, y0: my - 9, y1: my + 2 });
      }
      M.el('text', { x: cx + 8, y: cy - R - 9, class: 'small muted', text: M.fmt(REAL.t0) + ' start' }, s);
      placed.push({ x0: cx + 4, x1: cx + 92, y0: cy - R - 19, y1: cy - R - 5 });
      // petal labels (≤ PETALS + 1, largest first, collision-avoided) + tooltips
      const labOf = rt => rt.lab || '◆' + rt.sid;
      G.ps.slice().sort((p, q) => q.L - p.L).forEach(p => {
        const txt = labOf(p.rt), w = 6.4 * txt.length;
        let box = null, first = null;
        for (let tries = 0; tries < 10 && !box; tries++) {          // step outward; at each radius try small angular nudges
          for (const off of [0, -7, 7, -14, 14]) {
            const a = (p.deg + off) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), rr = p.L + 8 + tries * 7;
            const anc = c > .25 ? 'start' : c < -.25 ? 'end' : 'middle';
            const x = cx + c * rr, y = cy + sn * rr + 3.5, x0 = anc === 'start' ? x : anc === 'end' ? x - w : x - w / 2;
            const bx = { x0, x1: x0 + w, y0: y - 8, y1: y + 1, x, y, anc };
            if (!first) first = bx;
            if (!placed.some(q => bx.x0 < q.x1 && bx.x1 > q.x0 && bx.y0 < q.y1 && bx.y1 > q.y0)) { box = bx; break; }
          }
        }
        if (!box) return;                                           // no free spot: the tooltip carries it (never overlap text)
        placed.push(box);
        M.el('text', { x: box.x, y: box.y, 'text-anchor': box.anc, class: 'small b', style: 'paint-order:stroke;stroke:var(--m-card);stroke-width:3px;stroke-linejoin:round' + (p.rt.other ? ';fill:var(--m-muted)' : ''), text: txt }, s);
      });
      G.ps.forEach(p => {
        const rt = p.rt;
        const head = rt.other ? `<b>${rt.lab}</b> remainder: ${rt.n} root sessions in ${rt.units} roles not drawn as petals (grey, dashed)<br>median first sample ${M.fmt(rt.onsetT)} (petal angle)<br>`
          : rt.n > 1 ? `<b>${rt.lab}</b> ${M.esc(rt.ma)} · ${rt.n} root sessions` + (rt.convoy ? ` — <b>hand-off chain</b>: one holder at a time, waiters re-parented between them (dashed spine)` : ' with the same role') +
            `<br>SIDs ${rt.sids.slice(0, 8).join(', ')}${rt.n > 8 ? ', …' : ''}<br>first sample ${M.fmt(rt.onsetT)} (petal angle)<br>`
          : `<b>◆${rt.sid}</b> ${M.esc(rt.ma)}<br>first sample ${M.fmt(rt.onsetT)} (petal angle)<br>`;
        M.tip(p.node, head + `≈ ${M.dur(rt.sessS * 1000)} blocked session-time (length) · peak fan-in ${rt.fanIn} ${rt.other ? 'concurrent roots' : 'direct'} (width)<br>` +
          `${M.esc(rt.ev)}${rt.other ? ' (dominant)' : ' on ' + M.esc(rt.obj) + ' (colour)'}` + (rt.idle ? '<br>holder never seen active in ASH → idle-in-transaction <i>suspect</i> (notch)' : '') +
          (rt.mass ? `<br>${rt.relN} waiters gone by ${M.fmt(rt.relT)} (rim tick) — consistent with COMMIT/ROLLBACK/kill, not proof` : ''));
      });
      // callouts: every example is picked from the data (largest petal, a contrasting event, widest, idle, deepest chain)
      const P = (deg, r) => { const a = deg * Math.PI / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
      const onPetal = (p, f, side) => { const a = p.deg * Math.PI / 180, x = p.r0 + (p.L - p.r0) * f, y = side * p.hw * .85; return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]; };
      const call = (side, ty, lines, tgt) => {
        const tx = side < 0 ? 214 : 546;
        lines.forEach((t, n) => M.el('text', { x: tx, y: ty + n * 12.5, 'text-anchor': side < 0 ? 'end' : 'start', class: n ? 'small' : 'small b', text: t }, s));
        const lx = tx + (side < 0 ? 5 : -5), ly = ty - 3.5;
        M.el('path', { d: `M${lx},${ly} L${tgt[0]},${tgt[1]}`, fill: 'none', stroke: 'var(--m-fg)', 'stroke-width': .8, opacity: .55 }, s);
        M.el('circle', { cx: tgt[0], cy: tgt[1], r: 2.4, class: 'ink' }, s);
      };
      const CNAME = { 'enq: TX - row lock contention': 'red', 'enq: TM - contention': 'orange', 'enq: TX - allocate ITL entry': 'purple', 'buffer busy waits': 'maroon',
        'gc buffer busy acquire': 'yellow', 'library cache lock': 'rose', 'library cache pin': 'rose', 'read by other session': 'light blue', 'enq: UL - contention': 'pink' };
      const evShort = ev => M.shortEv(ev).replace(/ waits$/, '').replace(/ contention$/, '');
      const real = G.ps.filter(p => !p.rt.other), byS = real.slice().sort((p, q) => q.rt.sessS - p.rt.sessS);
      const p1 = byS[0], p2 = byS[1], pc = byS.find(p => bucket(p.rt.ev) !== bucket(p1.rt.ev));
      const pw = real.slice().sort((p, q) => q.rt.fanIn - p.rt.fanIn)[0], idleP = byS.filter(p => p.rt.idle);
      const pcv = byS.find(p => p.rt.convoy);
      const rel = REAL.roots.filter(x => x.mass).sort((a, b) => b.relN - a.relN)[0];
      const chainTxt = (() => {                                     // deepest chain at its sample, cycle-guarded
        if (!REAL.deep) return '';
        const m = M.at[REAL.deep.i], out = []; let k = REAL.deep.k; const seen = new Set();
        while (k && !seen.has(k) && out.length < 40) { seen.add(k); out.unshift(M.sessions.get(k).sid); const r = m.get(k); k = r ? r.bk : null; }
        return '◆' + (out.length > 5 ? out.slice(0, 2).join(' → ') + ' → … → ' + out.slice(-2).join(' → ') : out.join(' → '));
      })();
      const ev2 = p => `${evShort(p.rt.ev)}${CNAME[p.rt.ev] ? ' (' + CNAME[p.rt.ev] + ')' : ''}`;
      call(-1, 66, ['Clock: 12 o’clock = episode start,', `clockwise = time; one turn = ${M.dur(REAL.durS * 1000)}.`, 'Petal angle = the root’s first sample.'], P(-90, R));
      if (pcv) call(-1, 122, ['Dashed spine = hand-off chain:', `${pcv.rt.lab} ${pcv.rt.ma}, ${pcv.rt.n} holders,`, 'one at a time → one petal, no ticks.'], onPetal(pcv, .6, 0));
      if (rel) call(-1, 176, ['Rim tick = mass release:', `${labOf(rel)}’s ${rel.relN} waiters gone by ${M.fmt(rel.relT)}`, '(fits COMMIT/ROLLBACK/kill, not proof).'], P(-90 + 360 * rel.relFrac, R * 1.04));
      call(-1, 272, ['Centre disc ∝ √ peak concurrent', `waiters: ${REAL.peak} at ${M.fmt(REAL.peakT)}.`], P(135, G.rDisc * .8));
      call(-1, 340, [`Rings = max chain depth: ${REAL.depth}` + (REAL.depth > RINGS_MAX ? ` (${RINGS_MAX} drawn)` : ''), `(${chainTxt})` + (REAL.cycles ? '; a cycle was' : '.'), REAL.cycles ? 'seen and cut (not counted as depth).' : ''].filter(Boolean),
        P(160, G.rDisc + G.ringGap * Math.min(REAL.depth, RINGS_MAX)));
      if (pc) call(1, 66, [REAL.nUnits !== REAL.nRoots ? 'Petal = one root (×N = same-role group).' : 'Petal = one root blocker.', 'Colour = its waiters’ dominant event:', `${labOf(pc.rt)} ${ev2(pc)}, ${labOf(p1.rt)} ${ev2(p1)}.`], onPetal(pc, .75, 0));
      if (p1) call(1, 150, ['Length ∝ √ blocked session-time:', `${labOf(p1.rt)} ≈ ${M.dur(p1.rt.sessS * 1000)}` + (p2 ? `, ${labOf(p2.rt)} ≈ ${M.dur(p2.rt.sessS * 1000)}.` : '.')], onPetal(p1, .55, 0));
      if (pw) call(1, 238, ['Width ∝ √ peak fan-in:', `${labOf(pw.rt)} held ${pw.rt.fanIn} direct waiters at once.`], onPetal(pw, .45, 1));
      if (idleP.length) call(1, 318, ['Dark notch = holder never seen active', 'in ASH: idle-in-transaction suspect', `(${idleP.slice(0, 3).map(p => labOf(p.rt)).join(', ')}${idleP.length > 3 ? ` +${idleP.length - 3}` : ''}). Absence ≠ proof of idle.`], onPetal(idleP[0], .99, 0));
      else if (other) call(1, 318, ['Grey dashed petal = remainder:', `${other.n} more roots in ${other.units} roles,`, 'summed (hover for totals).'], onPetal(G.ps.find(p => p.rt.other), .6, 0));
      // event legend (≤ 8 events) + the remainder swatch
      const evs = [...new Set(REAL.roots.filter(x => !x.other).map(x => x.ev))].slice(0, 8);
      const items = evs.map(ev => ({ color: M.EV[ev] || '#888', label: M.shortEv(ev) }));
      if (other) items.push({ color: M.MINOR_GREY, label: `+${other.n} more roots` });
      M.el('text', { x: 0, y: HA - 21, class: 'small muted', text: 'colour =' }, s);
      M.legend(s, 46, HA - 22, items.slice(0, 4));
      M.legend(s, 46, HA - 6, items.slice(4));

      // ================= Panel B =================
      const firstDay = REAL.dayMs - 29 * 864e5;
      const startDow = (new Date(firstDay).getUTCDay() + 6) % 7;
      const nWeeks = Math.ceil((startDow + 30) / 7);
      const cw = W / 7, ch = 96, gy0 = 44;
      const yNN = gy0 + nWeeks * ch + 30, yGal = yNN + 196, HB = yGal + 92;
      const b = M.svg(host, W, HB);
      b.style.marginTop = '10px';
      M.el('text', { x: 0, y: 14, class: 'b', text: `B · SIMULATED history: 30 days, ${iso(firstDay)} → ${REAL.date}, one glyph per episode` }, b);
      M.el('rect', { x: W - 150, y: 2, width: 150, height: 16, rx: 3, fill: 'none', stroke: '#d0453a', 'stroke-width': 1.2 }, b);
      M.el('text', { x: W - 75, y: 13.5, 'text-anchor': 'middle', class: 'small b', style: 'fill:#d0453a;letter-spacing:.04em', text: 'SIMULATED HISTORY' }, b);
      DOW.forEach((d, n) => M.el('text', { x: n * cw + cw / 2, y: gy0 - 8, 'text-anchor': 'middle', class: 'small muted', text: d }, b));
      const byDay = new Map();
      HIST.forEach(inc => { if (!byDay.has(inc.date)) byDay.set(inc.date, []); byDay.get(inc.date).push(inc); });
      byDay.set(REAL.date, [REAL]);
      const GR = 24;
      for (let n = 0; n < 30; n++) {
        const t = firstDay + n * 864e5, D = new Date(t), cell = startDow + n, col = cell % 7, row = Math.floor(cell / 7);
        const x = col * cw, y = gy0 + row * ch, isReal = iso(t) === REAL.date;
        M.el('rect', { x: x + 2, y: y + 2, width: cw - 4, height: ch - 4, rx: 6, class: 'soft', stroke: isReal ? 'var(--m-accent)' : 'none', 'stroke-width': isReal ? 2 : 0 }, b);
        const lab = (n === 0 || D.getUTCDate() === 1) ? MON[D.getUTCMonth()] + ' ' + D.getUTCDate() : String(D.getUTCDate());
        M.el('text', { x: x + 8, y: y + 15, class: 'small' + (isReal ? ' b' : ' muted'), text: lab }, b);
        if (isReal) M.el('text', { x: x + cw - 8, y: y + 15, 'text-anchor': 'end', class: 'small b', style: 'fill:var(--m-accent)', text: 'this report' }, b);
        const list = byDay.get(iso(t)) || [];
        if (!list.length) M.el('text', { x: x + cw / 2, y: y + 56, 'text-anchor': 'middle', class: 'small muted', text: '—' }, b);
        list.forEach((inc, j) => {
          const gx = x + cw / 2 + (list.length > 1 ? (j ? 26 : -26) : 0), gy = y + 50;
          const rank = nnRank.get(inc.id);
          const gg = glyph(M, b, gx, gy, GR, inc, { ring: rank ? 'dash' : inc.real ? 'solid' : null });
          M.el('text', { x: gx, y: gy + GR + 13, 'text-anchor': 'middle', class: 'small' + (rank ? ' b' : ' muted'), style: rank ? 'fill:var(--m-accent)' : null, text: (rank ? '#' + rank + ' · ' : '') + hm(inc.startMin) }, b);
          M.tip(gg.g, summaryHtml(M, inc, inc.real ? null : inc.d));
        });
      }

      // nearest neighbours row
      M.el('text', { x: 0, y: yNN, class: 'b', text: 'Nearest past episodes to this report' }, b);
      M.el('text', { x: 232, y: yNN, class: 'small muted', text: `weighted Euclidean distance over 15 features, searched across ${HIST.length} SIMULATED episodes (120 days)` }, b);
      const slot = W / 4, NR = 34, ny = yNN + 58;
      const slotDraw = (inc, n, d) => {
        const sx = n * slot + slot / 2;
        const gg = glyph(M, b, sx, ny, NR, inc, { ring: n ? 'dash' : 'solid' });
        M.tip(gg.g, summaryHtml(M, inc, d));
        const l1 = `${n ? '#' + n + ' · ' : ''}${inc.date} ${DOW[inc.dow]} ${hm(inc.startMin)}`;
        M.el('text', { x: sx, y: ny + NR + 20, 'text-anchor': 'middle', class: 'small b', text: l1 }, b);
        M.el('text', { x: sx, y: ny + NR + 33, 'text-anchor': 'middle', class: 'small', text: n ? FAMILY[inc.family] + ' (sim)' : (M.dataset === 'stress' ? 'this report (stress set)' : 'this report (real)') }, b);
        if (n) {
          let wi = 0, wv = -1; inc.f.forEach((v, i) => { const dd = Math.abs(v - fReal[i]); if (dd > wv) { wv = dd; wi = i; } });
          M.el('text', { x: sx, y: ny + NR + 46, 'text-anchor': 'middle', class: 'small muted', text: `d = ${d.toFixed(2)} · most different: ${FNAMES[wi]}` }, b);
        } else M.el('text', { x: sx, y: ny + NR + 46, 'text-anchor': 'middle', class: 'small muted', text: `${REAL.nRoots} roots · peak ${REAL.peak} · depth ${REAL.depth}` }, b);
      };
      slotDraw(REAL, 0, null);
      M.el('text', { x: slot, y: ny + 5, 'text-anchor': 'middle', style: 'font-size:18px;fill:var(--m-muted)', text: '≈' }, b);
      nn.forEach((inc, n) => slotDraw(inc, n + 1, inc.d));
      const fams = [...new Set(nn.map(x => x.family))];
      const sentence = `Looks like ${nn.length} previous incidents: ${nn.map(x => x.date).join(', ')}` +
        (fams.length === 1 ? ` — all ${FAMILY[fams[0]]} (simulated history).` : ` (${nn.map(x => FAMILY[x.family]).join(' / ')}; simulated history).`);
      M.el('text', { x: 0, y: ny + NR + 72, class: 'b', style: 'font-size:12px', text: sentence }, b);

      // shapes to learn: one exemplar per family (median session-time within the family)
      M.el('text', { x: 0, y: yGal, class: 'b', text: 'Shapes to learn' }, b);
      M.el('text', { x: 104, y: yGal, class: 'small muted', text: 'one exemplar per SIMULATED family; the glyph alone should be enough to recognise the family' }, b);
      const DESC = {
        me: ['one huge notched TX petal +', 'release tick, ringed disc,', 'several minor petals'],
        etl: ['long thin needle near 12', 'o’clock; tiny disc, no tick:', 'few waiters, very long'],
        ddl: ['library-cache + TM petals', 'early, deep rings, release', 'ticks: short, sharp burst'],
        storm: ['daisy of small maroon /', 'yellow petals all round;', 'no notch, no tick']
      };
      ['me', 'etl', 'ddl', 'storm'].forEach((fk, n) => {
        const xs = HIST.filter(x => x.family === fk).sort((p, q) => p.f[0] - q.f[0]);
        const ex = xs[Math.floor(xs.length / 2)]; if (!ex) return;
        const gx = n * slot + 34, gy = yGal + 46;
        const gg = glyph(M, b, gx, gy, 28, ex);
        M.tip(gg.g, summaryHtml(M, ex, ex.d));
        M.el('text', { x: gx + 38, y: gy - 22, class: 'small b', text: FAMILY[fk] }, b);
        DESC[fk].forEach((t, j) => M.el('text', { x: gx + 38, y: gy - 8 + j * 12, class: 'small muted', text: t }, b));
      });
    }
  });
})();
