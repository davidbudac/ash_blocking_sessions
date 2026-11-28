MOCK.add({
  id: 'm03',
  title: 'Wait-age sawtooth — every wait is a ramp, every release a cliff',
  question: 'How long had each session been stuck, did the queue drain in order or all at once, and which waits blew through the application timeout?',
  scores: { value: 3, effort: 2, wild: 2 },
  read: [
    'One line per <b>individual wait</b>. It rises 1 s per second while the same wait continues, then drops to zero when it ends. Colour = root blocker (a convoy of holders on one row is one colour).',
    '<b>Fanned parallel ramps</b> = sessions arriving one after another behind the same holder (the arrival rate is the gap between ramps).',
    'A <b>vertical cliff</b> where many ramps end together = the holder committed, rolled back or was killed. <b>✕</b> = the waiter left while the holder was still blocking, which suggests a client timeout or cancel.',
    'A <b>comb of short teeth</b> = many waits each under 10 s (a retry loop, <code>WAIT n</code> or rotating holders), not one long hang. Dashed line = app timeout. Right: waits by age.'
  ],
  better: [
    'The lanes show <i>that</i> a session waited. This shows <i>how long it had been waiting at each moment</i>, which is what users experience.',
    'Release patterns become visible at a glance: mass release (COMMIT/ROLLBACK/kill), FIFO trickle (staircase), abandonment (✕) and retry storms (comb).',
    'SLA framing: “40 waits exceeded the 30 s app timeout” is a number the app team and the incident report can use.'
  ],
  cost: [
    'Age has to be <b>derived</b>. <code>TIME_WAITED</code> is only filled in on the <b>last</b> sample of a wait, so a wait = consecutive observations of one waiter with the same SQL execution (<code>sql_id</code> + <code>sql_exec_start</code>) on the same resource. Age = time since the first observation (a lower bound, “≥”); when the last row carries <code>tw</code> the start is back-filled exactly. A holder change on the same row is a handoff, not a new wait.',
    'Ramps start at first observation (±10 s), so short waits between samples are invisible. Medium effort: a per-waiter run pass plus one custom series. The timeout should be a user setting.',
    '<b>At ~200 concurrent</b> (more than 600 waits): individual ramps only for one chain (default the top one; pick another in the menu), every other top chain as its <i>oldest-wait</i> line, the rest as one grey line; y switches to √ when the oldest wait passes 5 min.'
  ],
  render(host, M) {
    const W = 760, L = 44, R = 590, RAMP_CAP = 600, LONG = 20, TOPN = 10;
    const MASS = 5, ABANDON = 3;                 // shared thresholds: mass release / abandonment
    // ---- root groups (local copy; same code in m02/m03/m09) ----
    // Per-sample roots folded by the resource their direct waiters contend for, so a convoy /
    // handoff (holders rotating on one row, block or lock id) is ONE group, not 40 roots.
    function rootGroups(M, topN) {
      const resKey = r => {
        const ev = r.ev || '';
        if (/^enq: TX - row lock/.test(ev)) return 'TX|' + r.obj + (r.curFile != null ? '|' + r.curFile + '/' + r.curBlock + '/' + r.curRow : '');
        if (/^enq: TX/.test(ev)) return 'TX|' + r.obj + (r.curFile != null ? '|' + r.curFile + '/' + r.curBlock : '');
        if (/^enq: TM/.test(ev)) return 'TM|' + (r.obj || r.p2);
        if (/^enq: UL/.test(ev)) return 'UL|' + r.p2;
        if (/^enq: /.test(ev)) return ev + '|' + r.p2 + '|' + r.p3;
        if (/buffer busy|read by other|^gc /.test(ev)) return 'BLK|' + r.obj;   // hot blocks migrate: key by object
        if (/^library cache|^cursor: /.test(ev)) return 'LC|' + (r.bObj || r.obj);
        return ev + '|' + r.obj;
      };
      // RAC: SIDs on the window's first instance print bare, others as inst:sid.
      const inst0 = Math.min(...M.rows.map(r => r.inst));
      const sidOf = k => +k.split(':')[0] === inst0 ? k.split(':')[1] : k;
      const dres = new Map();                        // root -> Map(resource -> direct-waiter rows)
      M.rows.forEach(r => {
        const rk = M.rootAt(r.i, r.k); if (r.bk !== rk) return;
        if (!dres.has(rk)) dres.set(rk, new Map());
        const m = dres.get(rk), rs = resKey(r); m.set(rs, (m.get(rs) || 0) + 1);
      });
      const top1 = m => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const byRes = new Map();
      M.roots.forEach(R => { R._res = dres.has(R.k) ? top1(dres.get(R.k)) : 'ROOT|' + R.k; if (!byRes.has(R._res)) byRes.set(R._res, []); byRes.get(R._res).push(R); });
      const groups = [], groupOf = new Map();
      byRes.forEach((rs, res) => {
        // ≥ 3 roots on one resource = one group (a convoy/handoff or a storm); 1–2 stay named culprits.
        (rs.length >= 3 ? [rs] : rs.map(R => [R])).forEach(list => {
          const per = M.T.map(() => 0), hold = M.T.map(() => 0), evs = new Map(), objs = new Map();
          let samples = 0;
          list.forEach(R => {
            R.per.forEach((v, i) => { per[i] += v; if (v) hold[i]++; });
            samples += R.samples;
            R.evs.forEach((v, e) => evs.set(e, (evs.get(e) || 0) + v));
            R.objs.forEach((v, o) => objs.set(o, (objs.get(o) || 0) + v));
          });
          const nz = per.map((v, i) => v ? i : -1).filter(i => i >= 0);
          const G = { key: list.length > 1 ? 'res:' + res : list[0].k, res, roots: list, per, hold, samples, sessionMs: samples * M.STEP,
            first: nz[0], last: nz[nz.length - 1], peak: Math.max(...per), maxHold: Math.max(...hold), ev: top1(evs), obj: top1(objs),
            rank0: Math.min(...list.map(R => R.rank)) };
          const R0 = list[0], n = list.length;
          G.kind = n === 1 ? 'single' : (G.maxHold <= 2 ? 'convoy' : 'multi');
          if (G.kind === 'single') {
            G.label = `◆${sidOf(R0.k)} ${R0.ma}`;
            G.short = `◆${sidOf(R0.k)} ${R0.anon ? R0.ma : (M.sessions.get(R0.k).module || R0.ma)}`;
          } else if (G.kind === 'convoy') {
            G.label = `⇄ convoy on ${G.obj} · ${n} holders`; G.short = `⇄ convoy ${G.obj} (${n})`;
          } else {
            G.label = `${n} holders · ${M.shortEv(G.ev)} on ${G.obj}`; G.short = `${n} holders ${G.obj}`;
          }
          G.tag = G.kind === 'single' ? '◆' + sidOf(R0.k) : G.kind === 'convoy' ? '⇄ convoy' : n + ' holders';
          groups.push(G); list.forEach(R => groupOf.set(R.k, G));
        });
      });
      groups.sort((a, b) => b.samples - a.samples || a.rank0 - b.rank0);
      const N = Math.min(topN, groups.length);
      groups.forEach((G, n) => { G.rank = n; G.minor = n >= N; G.color = n < Math.min(N, M.ROOT_PALETTE.length) ? M.ROOT_PALETTE[n] : M.MINOR_GREY; });
      const rest = groups.slice(N);
      return { groups, shown: groups.slice(0, N), rest, groupOf, sidOf, resKey,
        restRoots: rest.reduce((s, G) => s + G.roots.length, 0), restMs: rest.reduce((s, G) => s + G.sessionMs, 0),
        groupAt: (i, k) => groupOf.get(M.rootAt(i, k)) };
    }
    const RG = rootGroups(M, TOPN);
    const gapAfter = i => i + 1 < M.T.length && M.T[i + 1] - M.T[i] > 1.5 * M.STEP;
    const tag = G => G ? G.tag : '?';

    // ---- wait runs: consecutive observations of one wait ----
    // Same waiter, same sql_id + sql_exec_start, same event and resource, no gap > 1.5 × cadence.
    // TIME_WAITED (tw) is only on the last sample of a wait, so a row with tw closes the wait, unless the
    // next row's tw implies the same start (± half a cadence) or the holder changed (handoff on the same
    // resource: the wait is re-queued on the next holder, the user-visible stall goes on).
    const by = new Map();
    M.rows.forEach(r => { if (!by.has(r.k)) by.set(r.k, []); by.get(r.k).push(r); });
    const runs = [];
    const twMs = r => r.tw > 0 ? r.tw / 1000 : null, impliedStart = r => M.T[r.i] - twMs(r);
    by.forEach((rs, k) => {
      rs.sort((a, b) => a.i - b.i);
      let cur = null, prev = null;
      const open = r => { cur = { k, res: RG.resKey(r), sqlId: r.sqlId, exec: r.sqlExec, ev: r.ev, rows: [], hand: 0, sid: r.sid, mod: (r.module || '?') + '/' + (r.action || '') }; runs.push(cur); };
      rs.forEach(r => {
        const same = cur && r.i === prev.i + 1 && !gapAfter(prev.i) && r.sqlId === cur.sqlId && r.sqlExec === cur.exec && r.ev === cur.ev && RG.resKey(r) === cur.res;
        if (!same) open(r);
        else if (twMs(prev) != null) {
          if (twMs(r) != null && Math.abs(impliedStart(r) - impliedStart(prev)) <= M.STEP / 2) { /* same wait, tw on every row */ }
          else if (r.bk !== prev.bk) cur.hand++;                       // completed because the holder changed: handoff
          else open(r);                                                // completed; this is a new wait
        } else if (r.bk !== prev.bk) cur.hand++;
        // a fix-up shorter than the run so far: this wait began inside the run, earlier rows were another wait
        if (twMs(r) != null && !cur.hand && cur.rows.length && impliedStart(r) > M.T[cur.rows[0].i] + M.STEP / 2) {
          const keep = cur.rows.filter(q => M.T[q.i] >= impliedStart(r) - M.STEP / 2);
          cur.rows = cur.rows.filter(q => !keep.includes(q));
          const head = cur; open(r); cur.rows = keep; head.endNew = true;
        }
        cur.rows.push(r); prev = r;
      });
    });
    runs.forEach(e => {
      const f = e.rows[0], l = e.rows[e.rows.length - 1];
      e.first = f.i; e.last = l.i;
      // exact start from the first fix-up row in the run (it ends the first wait segment); else a lower bound
      const fx = e.rows.find(r => twMs(r) != null);
      e.exact = !!fx && impliedStart(fx) <= M.T[f.i] + M.STEP / 2;
      e.start = e.exact ? Math.min(impliedStart(fx), M.T[f.i]) : M.T[f.i];
      e.pts = e.rows.map(r => ({ i: r.i, age: (M.T[r.i] - e.start) / 1000 }));
      e.max = e.pts[e.pts.length - 1].age;
      const gc = new Map(); e.rows.forEach(r => { const G = RG.groupAt(r.i, r.k); gc.set(G, (gc.get(G) || 0) + 1); });
      e.G = [...gc.entries()].sort((a, b) => b[1] - a[1])[0][0];
      e.color = e.G ? e.G.color : M.MINOR_GREY;
      e.bk = l.bk;
      const nx = e.last + 1;
      if (e.endNew) e.end = 'new';
      else if (e.last === M.T.length - 1) e.end = 'window';
      else if (gapAfter(e.last)) e.end = 'gap';
      else if (M.at[nx].has(e.k)) e.end = 'new';                           // observed again: another execution / resource
      else if (M.childrenAt(nx, e.k).length) e.end = 'acquired';           // it now holds the lock (convoy staircase)
      else if (/^enq: /.test(e.ev) && M.childrenAt(nx, e.bk).length) e.end = 'abandon';   // holder still blocking
      else e.end = 'release';
    });
    const shownKeys = new Set(RG.shown.map(G => G.key));
    const isShown = G => G && shownKeys.has(G.key);

    // ---- controls ----
    const ctl = document.createElement('div'); ctl.className = 'mctl';
    ctl.innerHTML = '<label for="m03focus">ramps for</label><select id="m03focus"></select>' +
      '<label for="m03sla">app timeout</label><select id="m03sla"><option>10</option><option selected>30</option><option>60</option><option>120</option></select><span>s</span><span class="m03note"></span>';
    host.appendChild(ctl);
    const selF = ctl.querySelector('#m03focus'), selS = ctl.querySelector('#m03sla'), note = ctl.querySelector('.m03note');
    const allOk = runs.length <= RAMP_CAP;
    selF.innerHTML = (allOk ? `<option value="*">all ${runs.length} waits</option>` : '') +
      RG.shown.map(G => { const n = runs.filter(e => e.G === G).length; return `<option value="${M.esc(G.key)}">${M.esc(G.label.length > 40 ? G.label.slice(0, 39) + '…' : G.label)} (${n})</option>`; }).join('');
    selF.value = allOk ? '*' : RG.shown[0].key;
    const box = document.createElement('div'); host.appendChild(box);
    selF.onchange = draw; selS.onchange = draw;
    draw();

    function draw() {
      box.innerHTML = '';
      const SLA = +selS.value, focus = selF.value;
      const rampOf = e => focus === '*' || (e.G && e.G.key === focus);
      const ramps = runs.filter(rampOf);
      const focusG = focus === '*' ? null : RG.shown.find(G => G.key === focus);
      const envGroups = focus === '*' ? [] : RG.shown.filter(G => G !== focusG);
      // ramp budget inside one group: longest first, the tail is counted, not drawn
      const drawn = ramps.slice().sort((a, b) => b.max - a.max).slice(0, RAMP_CAP);
      const hiddenRamps = ramps.length - drawn.length;

      // per-sample ages of waits in progress, per group (for the oldest-wait lines + tooltips)
      const ageAt = M.T.map(() => new Map());       // i -> Map(groupKey|'rest' -> [ages])
      runs.forEach(e => e.pts.forEach(p => {
        const gk = isShown(e.G) ? e.G.key : 'rest', m = ageAt[p.i];
        if (!m.has(gk)) m.set(gk, []); m.get(gk).push(p.age);
      }));
      const maxAge = Math.max(...runs.map(e => e.max));
      const sqrtMode = maxAge > 300;
      const PH = sqrtMode ? 300 : 254;

      // ---- legend (measured) ----
      const s = M.svg(box, W, 600);
      const lg = M.el('g', {}, s);
      let cx = L, cy = 12;
      const item = (fill, label, dash) => {
        const sw = dash ? M.el('line', { x1: cx, x2: cx + 12, y1: cy - 3, y2: cy - 3, stroke: fill, 'stroke-width': 2, 'stroke-dasharray': dash }, lg)
          : M.el('rect', { x: cx, y: cy - 8, width: 10, height: 10, rx: 2, fill }, lg);
        const t = M.el('text', { x: cx + 15, y: cy + 1, class: 'lg', text: label }, lg);
        const w = 15 + t.getComputedTextLength() + 12;
        if (cx + w > W - 4 && cx > L) {
          cx = L; cy += 15;
          if (dash) { sw.setAttribute('x1', cx); sw.setAttribute('x2', cx + 12); sw.setAttribute('y1', cy - 3); sw.setAttribute('y2', cy - 3); } else { sw.setAttribute('x', cx); sw.setAttribute('y', cy - 8); }
          t.setAttribute('x', cx + 15); t.setAttribute('y', cy + 1);
        }
        cx += w; return t;
      };
      RG.shown.forEach(G => {
        const t = item(G.color, G.short.length > 28 ? G.short.slice(0, 27) + '…' : G.short);
        const n = runs.filter(e => e.G === G), ab = n.filter(e => e.end === 'abandon').length;
        M.tip(t, `<b>${M.esc(G.label)}</b><br>${n.length} waits · ${n.filter(e => e.max > SLA).length} over ${SLA}s · oldest ${M.dur(Math.max(...n.map(e => e.max)) * 1000)}` +
          (ab ? `<br>✕ ${ab} left while the holder was still blocking` : ''));
      });
      if (RG.rest.length) item(M.MINOR_GREY, `+${RG.restRoots} more roots`, envGroups.length ? '4 3' : null);

      const top = cy + 38, bot = top + PH, H = bot + 28;
      s.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const x = M.timeScale(L, R);
      let yMax, ticks;
      if (sqrtMode) {
        yMax = [600, 900, 1200, 1800, 2700, 3600, 7200, 14400].find(v => v >= maxAge * 1.04) || Math.ceil(maxAge / 3600) * 3600;
        ticks = [0, 10, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 14400].filter(v => v <= yMax);
      } else {
        yMax = Math.ceil((maxAge + 8) / 30) * 30;
        ticks = []; for (let v = 0; v <= yMax; v += yMax > 240 ? 60 : 30) ticks.push(v);
      }
      const y = sqrtMode ? v => bot - (bot - top) * Math.sqrt(Math.max(0, v) / yMax) : M.lin(0, yMax, bot, top);
      const lab = v => v ? (v % 60 ? v + 's' : (v / 60) + 'm') : '0';
      const dur = sec => sec > 0 && sec < 1 ? '<1s' : M.dur(sec * 1000);
      const halo = 'paint-order:stroke;stroke:var(--m-card);stroke-width:3px;stroke-linejoin:round';
      const boxes = [];
      const free = b => b.x0 >= 0 && b.x1 <= W && !boxes.some(o => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
      const text = (xx, yy, t, cls, anchor, style) => M.el('text', { x: xx, y: yy, 'text-anchor': anchor || 'start', class: cls, style: halo + (style ? ';' + style : ''), text: t }, s);
      const tryText = (xx, yy, lines, anchor, extra) => {      // multi-line label, kept only if its box is free
        const w = Math.max(...lines.map(t => t.length)) * 5.3, x0 = anchor === 'end' ? xx - w : anchor === 'middle' ? xx - w / 2 : xx;
        const bb = { x0, x1: x0 + w, y0: yy - 10, y1: yy + (lines.length - 1) * 12 + 3 };
        if (!free(bb)) return false;
        boxes.push(bb); lines.forEach((t, n) => text(xx, yy + n * 12, t, n ? 'small muted' : 'small b', anchor, extra)); return true;
      };

      // ---- axes ----
      const g = M.el('g', {}, s);
      ticks.forEach(v => {
        M.el('line', { x1: L, x2: R, y1: y(v), y2: y(v), class: 'grid' }, g);
        M.el('text', { x: L - 5, y: y(v) + 3, 'text-anchor': 'end', class: 'tick', text: lab(v) }, g);
      });
      M.el('text', { x: L - 36, y: top - 8, class: 'small muted', text: 'age of current wait' + (sqrtMode ? ' (√ scale)' : '') }, g);
      M.timeAxis(g, x, bot);
      boxes.push({ x0: 0, x1: 200, y0: top - 20, y1: top - 4 });

      // ---- ramps (one per wait of the focus chain, or all when they fit) ----
      const rampsG = M.el('g', {}, s);
      const ptsPath = e => {
        const p0 = e.pts[0];
        const segs = [[e.start, 0]];
        const steps = sqrtMode ? 4 : 1;               // under √ the run-up is a curve: add a few points
        for (let q = 1; q <= steps; q++) segs.push([e.start + (M.T[p0.i] - e.start) * q / steps, p0.age * q / steps]);
        e.pts.slice(1).forEach((p, n) => { const a = e.pts[n]; if (sqrtMode) segs.push([(M.T[a.i] + M.T[p.i]) / 2, (a.age + p.age) / 2]); segs.push([M.T[p.i], p.age]); });
        let d = segs.map((q, n) => (n ? 'L' : 'M') + x.t(q[0]).toFixed(1) + ',' + y(q[1]).toFixed(1)).join(' ');
        if (e.end !== 'window') d += ` L${x(e.last).toFixed(1)},${y(0).toFixed(1)}`;
        return d;
      };
      const whyTxt = { release: 'ended when the holder released (holder not seen blocking at the next sample)', abandon: 'left while the holder was still blocking → timeout / cancel?',
        new: 'followed by a new execution (retry)', acquired: 'got the lock: it is the holder at the next sample (handoff)', window: 'still waiting at window end', gap: 'observations stop (sample gap)' };
      drawn.slice().forEach(e => {
        const long = e.max > LONG;
        const path = M.el('path', { d: ptsPath(e), fill: e.color, 'fill-opacity': long ? .025 : .25, stroke: e.color, 'stroke-width': long ? 1.1 : .9, 'stroke-opacity': .9 }, rampsG);
        const lastP = e.pts[e.pts.length - 1], ex = x(lastP.i);
        if (e.end === 'abandon') M.el('path', { d: `M${ex - 3},${y(lastP.age) - 3} l6,6 m0,-6 l-6,6`, stroke: e.color, 'stroke-width': 1.6 }, rampsG);
        if (e.max > SLA) {
          const cross = e.pts.find(p => p.age >= SLA);
          if (cross) M.el('circle', { cx: x.t(M.T[cross.i] - (cross.age - SLA) * 1000), cy: y(SLA), r: 1.8, fill: e.color }, rampsG);
        }
        path.addEventListener('mouseenter', () => { path.setAttribute('stroke-width', 3); path.setAttribute('fill-opacity', .18); });
        path.addEventListener('mouseleave', () => { path.setAttribute('stroke-width', long ? 1.1 : .9); path.setAttribute('fill-opacity', long ? .025 : .25); });
        M.tip(path, `<b>SID ${RG.sidOf(e.k)}</b> ${M.esc(e.mod)}<br>${M.esc(e.ev)} · chain ${M.esc(e.G ? e.G.label : '?')}<br>` +
          `first seen ${M.fmt(M.T[e.first])}, last seen ${M.fmt(M.T[e.last])}${e.hand ? ` · ${e.hand} holder handoff(s)` : ''}<br>` +
          (e.exact ? `age <b>${M.dur(e.max * 1000)}</b> (TIME_WAITED on the last sample)` : `age <b>≥ ${M.dur(e.max * 1000)}</b> (lower bound: no TIME_WAITED)`) + `<br>${whyTxt[e.end]}`);
      });

      // ---- oldest-wait lines for the other top chains + one grey line for the rest ----
      const envG = M.el('g', {}, s);
      const envLines = envGroups.map(G => ({ key: G.key, G, color: G.color, label: G.short }));
      if (focus !== '*' && RG.rest.length) envLines.push({ key: 'rest', G: null, color: M.MINOR_GREY, label: `+${RG.restRoots} more roots`, dash: '4 3' });
      const q = (a, p) => { const b = a.slice().sort((u, v) => u - v); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
      envLines.forEach(ln => {
        let d = '', prev = -2, peak = null;
        M.T.forEach((_, i) => {
          const a = ageAt[i].get(ln.key); if (!a) return;
          const mx = Math.max(...a);
          d += (i === prev + 1 && !gapAfter(prev) ? ' L' : ' M') + `${x(i).toFixed(1)},${y(mx).toFixed(1)}`;
          if (!peak || mx > peak.mx) peak = { i, mx };
          prev = i;
        });
        if (!d) return;
        ln.peak = peak;
        M.el('path', { d, fill: 'none', stroke: ln.color, 'stroke-width': 1.4, 'stroke-dasharray': ln.dash || null, 'stroke-linejoin': 'round', opacity: .9 }, envG);
        const hit = M.el('path', { d, fill: 'none', stroke: 'transparent', 'stroke-width': 8 }, envG);
        M.tip(hit, ev => {
          const pt = s.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
          const i = x.invert(pt.matrixTransform(s.getScreenCTM().inverse()).x), a = ageAt[i].get(ln.key) || [];
          if (!a.length) return `<b>${M.esc(ln.G ? ln.G.label : ln.label)}</b><br>no waits in progress at ${M.fmt(M.T[i])}`;
          return `<b>${M.esc(ln.G ? ln.G.label : ln.label)}</b> · ${M.fmt(M.T[i])}<br>${a.length} waiting · median age ${M.dur(q(a, .5) * 1000)} · p90 ${M.dur(q(a, .9) * 1000)}<br>` +
            `oldest <b>${M.dur(Math.max(...a) * 1000)}</b> · ${a.filter(v => v > SLA).length} over ${SLA}s<br><span style="opacity:.7">line = age of the oldest wait in progress; pick the chain under “ramps for” to see every wait</span>`;
        });
      });

      // ---- timeout line ----
      const over = runs.filter(e => e.max > SLA);
      M.el('line', { x1: L, x2: R, y1: y(SLA), y2: y(SLA), stroke: '#b9770e', 'stroke-width': 1.3, 'stroke-dasharray': '5 3' }, s);
      const slaTxt = `app timeout ${SLA}s: ${over.length} of ${runs.length} waits exceeded`;
      text(L + 4, y(SLA) - 4, slaTxt, 'small b', 'start', 'fill:#b9770e');
      boxes.push({ x0: L, x1: L + 8 + slaTxt.length * 5.2, y0: y(SLA) - 14, y1: y(SLA) });

      // ---- annotations (detectors with the shared thresholds) ----
      // mass release: ≥ MASS waits behind one holder end with reason "release" in the same sample
      // (chains that are a comb of sub-sample waits are excluded: their waits end all the time)
      const combKeys = new Set(RG.shown.filter(G => { const es = runs.filter(e => e.G === G); return es.length > 20 && es.every(e => e.max < M.STEP / 1000); }).map(G => G.key));
      const rel = new Map();
      runs.forEach(e => { if (e.end === 'release' && isShown(e.G) && !combKeys.has(e.G.key)) { const kk = e.bk + '|' + e.last; if (!rel.has(kk)) rel.set(kk, { G: e.G, i: e.last, es: [] }); rel.get(kk).es.push(e); } });
      const cliffs = [...rel.values()].filter(c => c.es.length >= MASS).sort((a, b) => b.es.length - a.es.length).slice(0, 6);
      const ann = M.el('g', {}, s);
      cliffs.forEach((c, n) => {
        const xx = x(c.i) + 1.5, yTop = y(Math.max(...c.es.map(e => e.max)));
        M.el('line', { x1: xx, x2: xx, y1: yTop, y2: bot, stroke: 'var(--m-fg)', 'stroke-width': n < 3 ? 2.2 : 1.2, opacity: n < 3 ? .75 : .45 }, ann);
        if (n < 3) {
          const ev0 = c.es[0].ev, why = /^enq: /.test(ev0) ? 'COMMIT/ROLLBACK/kill?' : /^library cache|^cursor/.test(ev0) ? 'DDL / compile done?' : 'holder released';
          const lines = [`${c.es.length} released at once`, `${tag(c.G)} ${why}`, `${M.fmt(M.T[c.i])}–${M.fmt(M.T[c.i] + M.STEP).slice(3)}`];
          if (!tryText(xx + 5, yTop + 6, lines, 'start')) tryText(xx - 5, yTop + 6, lines, 'end') || tryText(xx + 5, Math.min(bot - 30, yTop + 40), lines.slice(0, 2), 'start') ||
            tryText(xx, yTop - 4, [`${c.es.length}`], 'middle');
        } else tryText(xx, yTop - 4, [`${c.es.length}`], 'middle');
      });
      // abandonment per chain: ≥ ABANDON waits left while the holder was still blocking
      RG.shown.forEach(G => {
        const ab = runs.filter(e => e.G === G && e.end === 'abandon');
        if (ab.length < ABANDON || !(focus === '*' || focus === G.key)) return;
        const cnt = new Map(); ab.forEach(e => cnt.set(e.last, (cnt.get(e.last) || 0) + 1));
        const iMode = [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
        const med = q(ab.map(e => e.max), .5);
        const yy = y(Math.max(...ab.filter(e => e.last === iMode).map(e => e.max))) - 8;
        const lines = [`✕ ${ab.length} left while ${tag(G)} still held`, `median age at exit ${M.dur(med * 1000)} · client timeout / cancel?`];
        tryText(x(iMode) - 6, yy, lines, 'end') || tryText(x(iMode) + 6, yy, lines, 'start') || tryText(x(iMode) - 6, yy - 30, lines, 'end');
      });
      // arrival bracket for the focus chain (or the top chain when all ramps are drawn)
      const big = focusG || RG.shown[0];
      const bigEps = runs.filter(e => e.G === big && e.max > SLA);
      if (bigEps.length > 5) {
        const f0 = Math.min(...bigEps.map(e => e.first)), f1 = Math.max(...bigEps.map(e => e.first));
        const yy = y(0) - 14;
        M.el('path', { d: `M${x(f0)},${yy} L${x(f0)},${yy - 5} L${x(f1)},${yy - 5} L${x(f1)},${yy}`, fill: 'none', class: 'stroke-ink', 'stroke-width': 1, opacity: .7 }, ann);
        const t = `${bigEps.length} arrivals over ${M.dur(M.T[f1] - M.T[f0])}`;
        if (free({ x0: (x(f0) + x(f1)) / 2 - t.length * 2.7, x1: (x(f0) + x(f1)) / 2 + t.length * 2.7, y0: yy - 19, y1: yy - 6 })) text((x(f0) + x(f1)) / 2, yy - 9, t, 'small', 'middle');
      }
      // comb: chains with > 20 waits, all shorter than one sample — one label for all of them
      const combs = RG.shown.map(G => ({ G, es: runs.filter(e => e.G === G) })).filter(c => c.es.length > 20 && c.es.every(e => e.max < M.STEP / 1000));
      if (combs.length) {
        const es = [].concat(...combs.map(c => c.es)), newShare = es.filter(e => e.end === 'new').length / es.length;
        const holders = combs.reduce((n, c) => n + c.G.roots.length, 0);
        const head = `comb: ${es.length} waits < 10 s · ${combs.length > 3 ? combs.length + ' chains' : combs.length > 1 ? combs.map(c => c.G.tag).join(', ') : combs[0].G.short}`;
        const why = newShare >= .5 ? ['new exec every sample →', 'retry loop / WAIT n,'] : holders > 1 ? [`${holders} holders rotating →`, 'short holds (hot block?),'] : ['one holder,', 'short holds,'];
        const tall = [head].concat(why, ['not one long hang ↓']), wide = [head, why.join(' ') + ' not one long hang ↓'];
        // block whose bottom sits just above an age level, lowest level first (near the teeth);
        // a narrow 4-line block at the right edge first, else a wide 2-line block anywhere free
        const cand = [];
        [SLA * 1.6, 60, 96, 150, 200, 300].filter(v => v < yMax * .9).forEach(v => {
          const base = Math.min(y(v), y(SLA) - 15);
          cand.push([R - 2, base - 40, 'end', tall], [R - 2, base - 16, 'end', wide]);
          for (let cx2 = L + 6; cx2 < R - 200; cx2 += 60) cand.push([cx2, base - 16, 'start', wide]);
        });
        cand.some(([cx2, cy2, an, lines]) => tryText(cx2, cy2, lines, an));
      }
      // label the oldest-wait lines at their peak (largest chain first, only where free)
      envLines.forEach(ln => {
        if (!ln.peak) return;
        const t = `${ln.label} ${dur(ln.peak.mx)}`, px = x(ln.peak.i), py = y(ln.peak.mx) - 4;
        for (const [dx, dy, an] of [[0, 0, 'middle'], [4, 10, 'start'], [-4, 10, 'end'], [0, -10, 'middle']]) {
          const w = t.length * 5.2, x0 = an === 'end' ? px + dx - w : an === 'middle' ? px + dx - w / 2 : px + dx;
          const bb = { x0, x1: x0 + w, y0: py + dy - 9, y1: py + dy + 2 };
          if (bb.x1 <= R + 30 && free(bb)) { boxes.push(bb); text(px + dx, py + dy, t, 'small', an, `fill:${ln.color === M.MINOR_GREY ? 'var(--m-muted)' : ln.color};font-weight:600`); break; }
        }
      });

      // ---- right: waits by max age (stacked by chain colour) ----
      const HX = 630, HW = W - HX - 26;
      const hb = M.el('g', {}, s);
      M.el('text', { x: HX, y: top - 8, class: 'small muted', text: 'waits by max age (√)' }, hb);
      const buckets = [['< 10s', 0, 10], ['10–30s', 10, 30], ['30–60s', 30, 60], ['1–2m', 60, 120], ['2–5m', 120, 300], ['> 5m', 300, 1e9]];
      if (!sqrtMode) { buckets[4] = ['2–3m', 120, 180]; buckets[5] = ['> 3m', 180, 1e9]; }
      const counts = buckets.map(b => runs.filter(e => e.max >= b[1] && e.max < b[2]));
      const maxC = Math.max(1, ...counts.map(c => c.length)), sq = v => Math.sqrt(v / maxC);
      const bh = (bot - top) / buckets.length;
      buckets.forEach((b, n) => {
        const yy = top + n * bh + 4;
        M.el('text', { x: HX, y: yy + 10, class: 'small', text: b[0] }, hb);
        let ox = HX + 46;
        const per = new Map(); counts[n].forEach(e => per.set(e.color, (per.get(e.color) || 0) + 1));
        [...per.entries()].sort((a, b2) => (a[0] === M.MINOR_GREY) - (b2[0] === M.MINOR_GREY)).forEach(([c, v]) => {
          const w = Math.max(1.5, sq(counts[n].length) * (HW - 46) * v / counts[n].length);
          M.el('rect', { x: ox, y: yy + 2, width: w, height: bh - 12, fill: c, 'fill-opacity': .85 }, hb);
          ox += w;
        });
        M.el('text', { x: ox + 3, y: yy + 11, class: 'small b', text: counts[n].length }, hb);
        if (b[1] >= SLA) M.el('rect', { x: HX - 4, y: yy + 2, width: 2, height: bh - 12, fill: '#b9770e' }, hb);
      });

      const exact = runs.filter(e => e.exact).length;
      note.textContent = `${runs.length} waits from ${M.rows.length} rows · ${exact} with TIME_WAITED on the last sample, ${runs.length - exact} lower bounds (≥)` +
        (focus === '*' ? '' : ` · ramps: ${drawn.length}${hiddenRamps ? ` (+${hiddenRamps} shortest not drawn)` : ''}, other chains as oldest-wait lines`);
    }
  }
});
