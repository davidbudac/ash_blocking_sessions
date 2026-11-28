(function () {
  'use strict';
  // ---- chain units (shared by m04/m05/m06; keep the copies identical) ----
  // A unit is one blocking "chain" at window level: a per-sample root blocker and everything
  // that waits behind it. Roots that rotate on the same resource (≥ 3 distinct holders, ≤ 3 at
  // once on average — a FIFO handoff / convoy, or a buffer-busy storm) become ONE handoff unit.
  // Cycles get a deterministic root (smallest key in the loop). Units are sorted by session-time.
  function chainUnits(M) {
    const N = M.T.length, at = M.at, rows = M.rows;
    const canon = M.T.map(() => new Map());
    function croot(i, k) {
      const m = canon[i]; if (m.has(k)) return m.get(k);
      let r = M.rootAt(i, k);
      if (at[i].has(r)) {                               // r is itself waiting → a cycle; pick its smallest key
        const cyc = [r]; let s = at[i].get(r).bk, g = 0;
        while (s !== r && at[i].has(s) && g++ < 60) { cyc.push(s); s = at[i].get(s).bk; }
        r = cyc.sort()[0];
      }
      m.set(k, r); return r;
    }
    function resKey(r) {                                // the contended resource of a direct waiter
      const ev = r.ev || '';
      if (/^enq: TX - row lock/.test(ev)) return r.curBlock != null && r.curRow != null ? `TX|${r.obj}|${r.curFile}/${r.curBlock}/${r.curRow}` : null;
      if (/^enq: TX - allocate ITL/.test(ev)) return r.curBlock != null ? `ITL|${r.obj}|${r.curFile}/${r.curBlock}` : null;
      if (/^enq: TM/.test(ev)) return `TM|${r.p2 != null ? r.p2 : r.obj}`;
      if (/^enq: UL/.test(ev)) return r.p2 != null ? `UL|${r.p2}` : null;
      if (/buffer busy|read by other/.test(ev)) return r.p1 != null ? `BB|${r.obj}|${r.p1}/${r.p2}` : null;
      if (/^library cache/.test(ev)) return `LC|${r.bObj || r.obj}`;
      return null;
    }
    const par = new Map();
    const find = x => { let y = x; while (par.get(y) !== y) y = par.get(y); par.set(x, y); return y; };
    const add = x => { if (!par.has(x)) par.set(x, x); };
    const uni = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) par.set(ra, rb); };
    const cr = rows.map(r => croot(r.i, r.k));
    const hold = M.T.map(() => new Map());              // i -> Map(rootKey -> waiters behind it)
    rows.forEach((r, n) => {
      const k = cr[n]; add('S:' + k); hold[r.i].set(k, (hold[r.i].get(k) || 0) + 1);
      if (r.bk === k) { const x = resKey(r); if (x) uni('S:' + k, 'X:' + x); }
    });
    const comp = new Map();
    par.forEach((_, x) => { if (x[0] === 'S') { const c = find(x); if (!comp.has(c)) comp.set(c, []); comp.get(c).push(x.slice(2)); } });
    const unitOfRoot = new Map(), units = [];
    const mk = (ks, handoff) => { const u = { id: (handoff ? 'H:' : '') + ks.slice().sort()[0], handoff, roots: ks, per: new Array(N).fill(0), holderAt: new Array(N).fill(null), rows: 0, evs: new Map(), objs: new Map() }; ks.forEach(k => unitOfRoot.set(k, u)); units.push(u); };
    comp.forEach(ks => {
      let handoff = false;
      if (ks.length >= 3) {
        const set = new Set(ks); let act = 0, conc = 0;
        hold.forEach(m => { let c = 0; m.forEach((_, k) => { if (set.has(k)) c++; }); if (c) { act++; conc += c; } });
        handoff = conc / act <= 3;
      }
      if (handoff) mk(ks, true); else ks.forEach(k => mk([k], false));
    });
    const unitOf = rows.map((r, n) => unitOfRoot.get(cr[n]));
    rows.forEach((r, n) => {
      const u = unitOf[n]; u.per[r.i]++; u.rows++;
      u.evs.set(r.ev, (u.evs.get(r.ev) || 0) + 1);
      if (r.bk === cr[n]) u.objs.set(r.obj, (u.objs.get(r.obj) || 0) + 1);
    });
    const topOf = m => m.size ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : '';
    units.forEach(u => {
      const set = new Set(u.roots);
      hold.forEach((m, i) => { let best = null, bn = 0; m.forEach((c, k) => { if (set.has(k) && c > bn) { bn = c; best = k; } }); u.holderAt[i] = best; });
      const nz = u.per.map((v, i) => v ? i : -1).filter(i => i >= 0);
      u.first = nz[0]; u.last = nz[nz.length - 1]; u.peak = Math.max(...u.per); u.sessionMs = u.rows * M.STEP;
      u.ev = topOf(u.evs); u.obj = topOf(u.objs) || topOf(u.evs);
      const Rs = u.roots.map(k => M.rootByKey.get(k)).filter(Boolean).sort((a, b) => a.rank - b.rank);
      if (u.handoff) {
        let h = 0, prev = null; u.holderAt.forEach(k => { if (k && prev && k !== prev) h++; if (k) prev = k; });
        u.handoffs = h; u.color = Rs[0] && !Rs[0].minor ? Rs[0].color : M.MINOR_GREY; u.minor = !(Rs[0] && !Rs[0].minor);
        u.sid = '⇄'; u.ma = `handoff · ${u.obj}`; u.label = `⇄ ${u.obj} · ${u.roots.length} holders`;
      } else {
        const k = u.roots[0], s = M.sessions.get(k), R0 = M.rootByKey.get(k);
        u.R = R0; u.color = R0 ? R0.color : M.MINOR_GREY; u.minor = R0 ? R0.minor : true;
        u.sid = s.sid; u.ma = R0 ? R0.ma : s.ma; u.label = (s.inst > 1 ? s.inst + ':' : '') + s.sid + ' · ' + u.ma;
      }
    });
    units.sort((a, b) => b.rows - a.rows || (a.id < b.id ? -1 : 1));
    units.forEach((u, n) => { u.rank = n; });
    return { units, unitOfRoot, croot, unitOf, rootOfRow: cr, resKey };
  }
  // ---- keyframe model (unit level) ----
  // Per sample, each chain unit has a waiter set and a parent map. A change is scored per unit:
  // appear/vanish = 3·sig + n/4 (sig = min(1, rows/12): a 1–3-sample blip weighs little),
  // persistent = (|ΔW| + moved) / 4 — for a handoff unit only |Δn|/4 (re-parenting is not a change).
  function filmModel(M, U, K) {
    const N = M.T.length;
    const UA = M.T.map(() => new Map());
    M.rows.forEach((r, n) => { const u = U.unitOf[n]; let o = UA[r.i].get(u); if (!o) UA[r.i].set(u, o = { ws: new Set(), par: new Map() }); o.ws.add(r.k); o.par.set(r.k, r.bk); });
    const sig = u => Math.min(1, u.rows / 12);
    function diffUnit(u, a, b) {
      const nA = a ? a.ws.size : 0, nB = b ? b.ws.size : 0;
      if (!nB) return { st: 'new', imp: 3 * sig(u) + nA / 4, nA, nB, d: nA, moved: 0 };
      if (!nA) return { st: 'gone', imp: 3 * sig(u) + nB / 4, nA, nB, d: -nB, moved: 0 };
      let d = 0, moved = 0;
      if (u.handoff) d = Math.abs(nA - nB);
      else { a.ws.forEach(k => { if (!b.ws.has(k)) d++; else if (a.par.get(k) !== b.par.get(k)) moved++; }); b.ws.forEach(k => { if (!a.ws.has(k)) d++; }); }
      return { st: 'same', imp: (d + moved) / 4, nA, nB, d: nA - nB, moved };
    }
    const EMPTY = new Map();
    function score(j, p) {
      const a = UA[j], b = p < 0 ? EMPTY : UA[p]; let s = 0;
      a.forEach((o, u) => { s += diffUnit(u, o, b.get(u)).imp; });
      b.forEach((o, u) => { if (!a.has(u)) s += diffUnit(u, null, o).imp; });
      return s;
    }
    const raw = M.T.map((_, i) => i ? score(i, i - 1) : score(0, -1));
    const changes = []; raw.forEach((v, i) => { if (i === 0 || v > 0) changes.push(i); });
    // greedy merge: drop the candidate whose change (vs the previous kept one) is smallest; only its right
    // neighbour's loss changes. Only the first candidate is protected (a trailing blip must not take a frame).
    const keys = changes.slice(), loss = keys.map((c, j) => j ? score(c, keys[j - 1]) : Infinity);
    while (keys.length > K) {
      let best = -1, bs = Infinity;
      for (let j = 1; j < keys.length; j++) if (loss[j] < bs) { bs = loss[j]; best = j; }
      if (best < 0) break;
      keys.splice(best, 1); loss.splice(best, 1);
      if (best < keys.length) loss[best] = score(keys[best], keys[best - 1]);
    }
    return { UA, sig, diffUnit, score, raw, changes, keys };
  }
  MOCK.add({
    id: 'm05',
    title: 'Keyframe filmstrip — the incident as a comic strip of topology changes',
    question: 'How did the blocking structure evolve — without stepping through 40 (or 700) samples one by one?',
    scores: { value: 3, effort: 2, wild: 2 },
    read: [
      'Each frame is the blocking forest at one <b>keyframe</b>: a sample where the topology changed (chain appeared or vanished, queue grew or shrank). Quiet samples are skipped; minor changes are merged into the next frame.',
      'Diff against the previous frame: <span style="color:#1e8449"><b>green</b></span> = new session/edge, <span style="color:#8795a3">dashed grey</span> = gone since the last frame, neutral = unchanged. ×N nodes are similar waiters (same blocker + module/action + event); +k/−k is their change. ⇄ = a handoff chain (holders rotating on one resource) drawn as one hub.',
      'Captions are generated: the one or two biggest changes, in words.',
      'The strip underneath shows where the keyframes sit on the waiting-sessions curve; the small bars are the change score of every sample.'
    ],
    better: [
      'Today’s tree answers “what at 08:06:40?”; this answers “what <i>happened</i>?” — onset, cascade, peak, mass release — in one glance.',
      'Doubles as the skeleton for an exported incident brief (each frame = one paragraph).',
      'Scales: a 2-hour window still yields ~8–12 frames; clicking a frame would jump today’s tree there.'
    ],
    cost: [
      'Keyframe choice is a heuristic (greedy merge of the least important changes, chain appear/vanish weighted by size and duration) — it must say which changes were merged.',
      'Relies on sampled topology: a 3-second lock between two 10s samples is invisible; “gone” means not observed, not proven released.',
      'At ~200 concurrent: scoring is per chain <i>unit</i> (a convoy’s holder rotation is not a change, a 1–3-sample blip weighs ≤ 1/3 of a real chain); each frame draws at most 3 changed chains × 5 rows (×N groups, “+k more”, depth ≤ 3) and folds the rest into “+k more chains changed” — frames stay ≤ ~300 px tall.'
    ],
    render(host, M) {
      const U = chainUnits(M), N = M.T.length;
      const ctl = document.createElement('div'); ctl.className = 'mctl';
      ctl.innerHTML = `<label>Frames <select>${[6, 8, 10, 12].map(v => `<option${v === 8 ? ' selected' : ''}>${v}</option>`).join('')}</select></label><span class="ro"></span>`;
      host.appendChild(ctl);
      const box = document.createElement('div'); host.appendChild(box);
      const sel = ctl.querySelector('select'), note = ctl.querySelector('.ro');
      const sidTxt = k => { const s = M.sessions.get(k); return (s.inst > 1 ? s.inst + ':' : '') + s.sid; };
      const modOf = k => { const s = M.sessions.get(k); return s.anon ? '(not sampled)' : (s.module || '?'); };
      const uname = u => u.handoff ? `⇄ ${u.obj}` : `${sidTxt(u.roots[0])} ${u.R && u.R.anon ? u.ma : modOf(u.roots[0])}`;
      const W = 760, COLS = 4, GAP = 10, FW = (W - GAP * (COLS - 1)) / COLS;
      const GREEN = '#1e8449', GONE = '#8795a3', NEUT = '#5d7184';
      const TREES_MAX = 3, ROWS_MAX = 5, DEPTH_MAX = 3;
      const ROW = 11, HDR = 12, CGAP = 5, CAP = 60, X0 = 10;

      function draw(K) {
        box.textContent = '';
        const F = filmModel(M, U, K), keys = F.keys;

        // ---- frame model: per changed unit, a mini tree of the union prev ∪ cur ----
        function groupLeaves(ch, k, pc, pp) {
          const groups = new Map();
          ch.forEach(c => {
            const g = M.sessions.get(c).ma + '|' + (evOf.get(c) || '');
            if (!groups.has(g)) groups.set(g, { mod: modOf(c), members: [], cur: 0, prev: 0 });
            const gq = groups.get(g); gq.members.push(c);
            if (k == null ? pc.has(c) : pc.get(c) === k) gq.cur++;
            if (k == null ? pp.has(c) : pp.get(c) === k) gq.prev++;
          });
          const out = [...groups.values()];
          // two ×N groups with the same module label: tell them apart by action, else by event (singles show their SID)
          const multi = out.filter(gq => gq.members.length > 1), dup = new Map();
          multi.forEach(gq => dup.set(gq.mod, (dup.get(gq.mod) || []).concat(gq)));
          out.forEach(gq => { gq.status = gq.cur && !gq.prev ? 'new' : (!gq.cur && gq.prev ? 'gone' : 'same'); });
          dup.forEach(gs => {
            if (gs.length < 2) return;
            const acts = new Set(gs.map(gq => M.sessions.get(gq.members[0]).action));
            gs.forEach(gq => { gq.mod += ' · ' + (acts.size === gs.length ? M.sessions.get(gq.members[0]).action : M.shortEv(evOf.get(gq.members[0])).replace(/^library cache /, 'lib ')); });
          });
          return out;
        }
        // dominant event per waiter (window level; for ×N grouping)
        const evOf = new Map(); { const c = new Map(); M.rows.forEach(r => { let m = c.get(r.k); if (!m) c.set(r.k, m = new Map()); m.set(r.ev, (m.get(r.ev) || 0) + 1); });
          c.forEach((m, k) => evOf.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0])); }
        const changedNode = nd => nd.status !== 'same' || nd.moved || (!nd.inner && nd.cur !== nd.prev) || (nd.kids || []).some(changedNode);
        const sizeOf = nd => nd.more ? nd.waiters : (nd.inner ? 1 + (nd.kids || []).reduce((a, c) => a + sizeOf(c), 0) + (nd.deeper || 0) : Math.max(nd.cur, nd.prev));
        function prune(nd, budget) {                   // keep a tree within `budget` leaf rows; overflow → one "+k more" leaf
          if (!nd.kids || !nd.kids.length) return 1;
          nd.kids.sort((a, b) => (changedNode(b) ? 1 : 0) - (changedNode(a) ? 1 : 0) || sizeOf(b) - sizeOf(a));
          let used = 0; const keep = []; let rest = null;
          for (let n = 0; n < nd.kids.length; n++) {
            const left = budget - used - (n < nd.kids.length - 1 ? 1 : 0);
            if (left <= 0) { rest = nd.kids.slice(n); break; }
            used += prune(nd.kids[n], left); keep.push(nd.kids[n]);
          }
          if (rest) { keep.push({ more: true, n: rest.length, waiters: rest.reduce((a, c) => a + sizeOf(c), 0), status: 'same', depth: nd.depth + 1 }); used++; }
          nd.kids = keep; return Math.max(1, used);
        }
        function unitTree(it, txt) {
          const u = it.u, pc = it.A ? it.A.par : new Map(), pp = it.B ? it.B.par : new Map();
          if (u.handoff) {
            const all = new Set([...pc.keys(), ...pp.keys()]);
            const t = { hub: true, inner: true, status: it.st, depth: 0, kids: [] };
            groupLeaves([...all], null, pc, pp).forEach(gq => { gq.depth = 1; t.kids.push(gq); });
            return t;
          }
          const par = new Map([...pp, ...pc]);
          const inC = new Set([...pc.keys(), ...pc.values()]), inP = new Set([...pp.keys(), ...pp.values()]);
          const st = k => inC.has(k) && !inP.has(k) ? 'new' : (!inC.has(k) && inP.has(k) ? 'gone' : 'same');
          const kids = new Map(); par.forEach((b, w) => { if (!kids.has(b)) kids.set(b, []); kids.get(b).push(w); });
          const seen = new Set();
          function desc(k) { let n = 0; const q = [k]; while (q.length) { (kids.get(q.pop()) || []).forEach(c => { if (!seen.has(c)) { seen.add(c); n++; q.push(c); } }); } return n; }
          function build(k, depth) {
            seen.add(k);
            const node = { k, inner: true, status: st(k), kids: [], depth, moved: pc.has(k) && pp.has(k) && pc.get(k) !== pp.get(k) };
            const ch = (kids.get(k) || []).filter(c => !seen.has(c));
            if (depth >= DEPTH_MAX && ch.length) { node.deeper = desc(k); return node; }
            ch.forEach(c => seen.add(c));
            const inner = ch.filter(c => kids.has(c)), leaves = ch.filter(c => !kids.has(c));
            groupLeaves(leaves, k, pc, pp).forEach(gq => {
              gq.depth = depth + 1; node.kids.push(gq);
              const d = gq.cur - gq.prev;
              if (d >= 3 && gq.prev) txt.push({ w: d / 2, t: `+${d} ${gq.mod} queue behind ${sidTxt(k)}` });
              if (d <= -3 && gq.cur) txt.push({ w: -d / 2, t: `−${-d} ${gq.mod} left ${sidTxt(k)}’s queue` });
            });
            inner.forEach(c => node.kids.push(build(c, depth + 1)));
            return node;
          }
          const t = build(u.roots[0], 0);
          const orphans = [...par.keys()].filter(k => !seen.has(k));          // cycle members / re-parented elsewhere
          if (orphans.length) groupLeaves(orphans, null, pc, pp).forEach(gq => { gq.depth = 1; t.kids.push(gq); });
          return t;
        }
        function frame(cur, prev, n) {
          const a = F.UA[cur], b = prev < 0 ? new Map() : F.UA[prev];
          const items = [];
          new Set([...a.keys(), ...b.keys()]).forEach(u => items.push(Object.assign({ u, A: a.get(u), B: b.get(u) }, F.diffUnit(u, a.get(u), b.get(u)))));
          const changed = items.filter(it => it.imp > 0).sort((x, y) => y.imp - x.imp || x.u.rank - y.u.rank);
          const same = items.filter(it => it.imp === 0).sort((x, y) => x.u.rank - y.u.rank);
          const txt = [];
          changed.forEach(it => {
            const u = it.u, s = F.sig(u), real = s >= .5 || Math.max(it.nA, it.nB) >= 3;
            const sub = [];
            it.tree = unitTree(it, sub);
            if (real) txt.push(...sub);
            // weights: a chain appearing/vanishing = its size + 10·sig; growth/shrink of a chain = |Δn|; one ×N group = |Δ|/2
            if (it.st === 'same' && real && Math.abs(it.d) >= 3) txt.push({ w: Math.abs(it.d), t: `${it.d > 0 ? '+' : '−'}${Math.abs(it.d)} waiting behind ${uname(u)} (now ${it.nA})` });
            if (it.st === 'new' && real) txt.push({ w: 10 * s + it.nA, t: u.handoff ? `▶ ⇄ handoff on ${u.obj} starts (${it.nA} queued)` : `▶ ${uname(u)} starts blocking ${it.nA}` });
            if (it.st === 'gone' && real) {
              const nl = cur ? u.per[cur - 1] : 0;
              txt.push({ w: 10 * s + Math.max(it.nB, nl), t: nl >= 5 ? `◀ all ${nl} behind ${uname(u)} gone in one sample` : `◀ ${uname(u)} no longer observed` });
            }
            if (it.st === 'same' && it.moved >= 3) txt.push({ w: it.moved, t: `↻ ${it.moved} waiters behind ${uname(u)} changed blocker` });
            if (u.handoff && it.st === 'same') { let h = 0; for (let i = prev + 1; i <= cur; i++) if (i > 0 && u.holderAt[i] && u.holderAt[i - 1] && u.holderAt[i] !== u.holderAt[i - 1]) h++; it.handoffs = h; }
          });
          txt.sort((x, y) => y.w - x.w);
          const pk = prev < 0 ? new Set() : new Set(M.at[prev].keys());
          const joined = [...M.at[cur].keys()].filter(k => !pk.has(k)).length, left = [...pk].filter(k => !M.at[cur].has(k)).length;
          return { i: cur, n, trees: changed.slice(0, TREES_MAX), more: changed.slice(TREES_MAX), same, txt, joined, left, a };
        }
        const frames = keys.map((ki, n) => frame(ki, n ? keys[n - 1] : -1, n));

        // ---- layout (tree rows capped, depth capped) ----
        frames.forEach(f => {
          let y = CAP;
          f.trees.forEach(it => {
            const t = it.tree; prune(t, ROWS_MAX);
            it.hy = y + 8; y += HDR;
            let cur = y;
            (function lay(nd, first) {
              // an inner node sits on its first child's row with its SID above → reserve 7px, unless the
              // row above already did (first child of an inner node below depth 1)
              if (nd.inner && nd.depth > 0 && !(first && nd.depth > 1)) cur += 7;
              if (nd.kids && nd.kids.length) {
                nd.kids.forEach((c, j) => lay(c, j === 0));
                nd.y = nd.depth > 0 ? nd.kids[0].y : (nd.kids[0].y + nd.kids[nd.kids.length - 1].y) / 2;
              } else { nd.y = cur + 4; cur += ROW; }
            })(t, true);
            const deep = (function dd(nd) { return (nd.kids || []).reduce((m, c) => Math.max(m, 1 + dd(c)), 0); })(t);
            it.dx = deep <= 2 ? 44 : 30;
            y = Math.max(cur, y + ROW) + CGAP;
          });
          if (f.more.length) { f.moreY = y + 6; y += 13; }
          f.sameY = y + 6;
          if (f.same.length) y += 8 + 12 * Math.min(2, Math.ceil(Math.min(f.same.length, 9) / 4));
          f.h = y + 4;
        });
        const rows = Math.ceil(frames.length / COLS);
        const rowH = []; for (let r = 0; r < rows; r++) rowH.push(Math.max(...frames.slice(r * COLS, r * COLS + COLS).map(f => f.h)));
        const stripTop = rowH.reduce((a, b) => a + b, 0) + GAP * rows + 8;
        const H = stripTop + 80;
        const s = M.svg(box, W, H);
        const fitEl = (el, px) => {
          const full = el.textContent; let w = el.getComputedTextLength ? el.getComputedTextLength() : 0;
          if (!w) { const n = Math.floor(px / 5.3); if (full.length > n) el.textContent = full.slice(0, Math.max(1, n - 1)) + '…'; return el.textContent !== full; }
          if (w <= px) return false;
          let n = Math.floor(full.length * px / w);
          do { el.textContent = full.slice(0, Math.max(1, n - 1)) + '…'; n--; } while (n > 2 && el.getComputedTextLength() > px);
          return true;
        };
        const colorOf = st => st === 'new' ? GREEN : (st === 'gone' ? GONE : NEUT);
        let oy = 0;
        frames.forEach((f, n) => {
          const col = n % COLS, r = Math.floor(n / COLS);
          if (col === 0 && r > 0) oy += rowH[r - 1] + GAP;
          const g = M.el('g', { transform: `translate(${col * (FW + GAP)},${oy})` }, s);
          const bg = M.el('rect', { x: .5, y: .5, width: FW - 1, height: rowH[r] - 1, rx: 7, class: 'card' }, g);
          // caption
          M.el('circle', { cx: 13, cy: 13, r: 8, fill: '#2c5f86' }, g);
          M.el('text', { x: 13, y: 16.5, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: n + 1 }, g);
          M.el('text', { x: 26, y: 17, class: 'b', text: M.fmt(M.T[f.i]) }, g);
          M.el('text', { x: FW - 8, y: 17, 'text-anchor': 'end', class: 'small b', style: `fill:${GREEN}`, text: f.joined ? `+${f.joined}` : '' }, g);
          M.el('text', { x: FW - 8 - (f.joined ? String(f.joined).length * 6 + 12 : 0), y: 17, 'text-anchor': 'end', class: 'small b', style: `fill:${GONE}`, text: f.left ? `−${f.left}` : '' }, g);
          // captions: the biggest change may wrap to two lines; then the second, then "… +N more"
          const wrap = t => { const mx = Math.floor((FW - 16) / 5.4); if (t.length <= mx) return [t]; let c = t.lastIndexOf(' ', mx); if (c < mx * .5) c = mx; return [t.slice(0, c), t.slice(c).trim()]; };
          let lines = [], shown = 0;
          if (n === 0) {
            const top = [...f.a.entries()].sort((p, q) => q[1].ws.size - p[1].ws.size).map(e => e[0]);
            const names = top.slice(0, 2).map(u => uname(u)).join(', ') + (top.length > 2 ? ` +${top.length - 2}` : '');
            lines = f.i === 0 ? [{ t: '▶ already blocking at window start', b: 1 }, { t: names }] : [{ t: `▶ onset: ${names}`, b: 1 }];
            shown = f.txt.length;
          } else if (!f.txt.length) lines = [{ t: 'no structural change' }];
          else {
            lines = wrap(f.txt[0].t).map(t => ({ t, b: 1 })); shown = 1;
            if (lines.length < 2 && f.txt[1]) { lines.push({ t: f.txt[1].t }); shown = 2; }
          }
          if (f.txt.length > shown) lines.push({ t: `… +${f.txt.length - shown} more change(s)`, m: 1 });
          lines.slice(0, 3).forEach((ln, j) => fitEl(M.el('text', { x: 9, y: 30 + j * 11, class: ln.m ? 'small muted' : 'small', style: ln.b ? 'font-weight:600' : null, text: ln.t }, g), FW - 16));
          M.el('line', { x1: 6, x2: FW - 6, y1: CAP - 4, y2: CAP - 4, class: 'grid' }, g);
          if (f.more.length) {
            const w = f.more.reduce((a, it) => a + Math.max(it.nA, it.nB), 0);
            const t = M.el('text', { x: 6, y: f.moreY + 4, class: 'small muted', text: `+${f.more.length} more chain${f.more.length > 1 ? 's' : ''} changed (${w} waiters)` }, g);
            fitEl(t, FW - 12);
          }
          if (f.same.length) {
            M.el('text', { x: 6, y: f.sameY + 6, class: 'small muted', text: 'unchanged:' }, g);
            let cx = 60, cyy = f.sameY + 6, line = 0;
            const show = f.same.slice(0, 8);
            show.forEach((it, m) => {
              const lab = it.u.handoff ? '⇄' + it.u.obj.replace(/^.*\./, '') : '◆' + sidTxt(it.u.roots[0]), w = lab.length * 6 + 5;
              if (cx + w > FW - 4) { cx = 60; cyy += 12; line++; }
              if (line > 1) return;
              M.el('text', { x: cx, y: cyy, class: 'small b', style: `fill:${it.u.color}`, text: lab }, g);
              cx += w;
            });
            if (f.same.length > show.length && line <= 1) M.el('text', { x: Math.min(cx, FW - 26), y: cyy, class: 'small muted', text: `+${f.same.length - show.length}` }, g);
          }

          f.trees.forEach(it => {
            const t = it.tree, u = it.u, DX = it.dx;
            const hc = it.st === 'gone' ? GONE : (it.st === 'new' ? GREEN : u.color);
            const suffix = it.st === 'gone' ? '  gone' : (it.st === 'new' ? '  NEW' : (it.handoffs ? `  ${it.handoffs} handoffs` : ''));
            const ht = M.el('text', { x: 6, y: it.hy, class: 'small b', style: `fill:${hc}`, text: (u.handoff ? '' : '◆ ') + uname(u) + (u.handoff ? ' handoff' : '') }, g);
            fitEl(ht, FW - 12 - suffix.length * 5.2);
            if (suffix) M.el('tspan', { style: it.handoffs && it.st === 'same' ? 'font-weight:400;fill:var(--m-muted)' : null, text: suffix }, ht);
            (function drawNode(nd) {
              const nx = X0 + nd.depth * DX;
              (nd.kids || []).forEach(c => {
                const cx = X0 + c.depth * DX, cst = c.status;
                M.el('path', { d: `M${nx},${nd.y} C${nx + DX * .55},${nd.y} ${cx - DX * .55},${c.y} ${cx - 4},${c.y}`, fill: 'none',
                  stroke: colorOf(cst), 'stroke-width': cst === 'new' ? 1.6 : 1, 'stroke-dasharray': cst === 'gone' || c.more ? '2.5 2' : null, opacity: cst === 'same' ? .55 : 1 }, g);
                drawNode(c);
              });
              const st = nd.status, col = colorOf(st);
              if (nd.more) {
                const tm = M.el('text', { x: nx - 2, y: nd.y + 3.3, class: 'small muted', text: `+${nd.n} more · ${nd.waiters} waiting` }, g);
                fitEl(tm, FW - nx - 4);
              } else if (nd.hub) {
                M.el('rect', { x: nx - 4.5, y: nd.y - 4.5, width: 9, height: 9, rx: 2, fill: st === 'gone' ? 'none' : (st === 'same' ? u.color : col), stroke: st === 'gone' ? GONE : (st === 'new' ? GREEN : 'none'), 'stroke-width': 1.4, 'stroke-dasharray': st === 'gone' ? '2 1.5' : null }, g);
              } else if (nd.inner) {
                const isRoot = nd.depth === 0;
                const ncol = nd.moved ? '#b9770e' : col;
                const fill = st === 'gone' ? 'none' : (isRoot && st === 'same' ? u.color : ncol);
                M.el('circle', { cx: nx, cy: nd.y, r: isRoot ? 4.5 : 3.6, fill, stroke: st === 'gone' ? GONE : (st === 'new' ? GREEN : 'none'), 'stroke-width': 1.4, 'stroke-dasharray': st === 'gone' ? '2 1.5' : null }, g);
                const lc = `fill:${st === 'same' && !nd.moved ? 'var(--m-fg)' : ncol}`;
                if (!isRoot) M.el('text', { x: nx - 3, y: nd.y - 5.5, class: 'small', style: lc, text: sidTxt(nd.k) }, g);
                if (nd.deeper) fitEl(M.el('text', { x: nx + 7, y: nd.y + 3.3, class: 'small muted', text: `⋯ +${nd.deeper} deeper` }, g), FW - nx - 10);   // depth cap
              } else {
                const n2 = Math.max(nd.cur, nd.prev);
                if (n2 >= 2) {   // stacked-cards symbol
                  M.el('rect', { x: nx - 1, y: nd.y - 5.5, width: 8, height: 7, rx: 1.5, fill: st === 'gone' ? 'none' : col, opacity: .45, stroke: st === 'gone' ? GONE : 'none', 'stroke-dasharray': st === 'gone' ? '2 1.5' : null }, g);
                  M.el('rect', { x: nx - 3.5, y: nd.y - 3.5, width: 8, height: 7, rx: 1.5, fill: st === 'gone' ? 'var(--m-card)' : col, stroke: st === 'gone' ? GONE : 'var(--m-card)', 'stroke-width': 1, 'stroke-dasharray': st === 'gone' ? '2 1.5' : null }, g);
                } else {
                  M.el('circle', { cx: nx, cy: nd.y, r: 3, fill: st === 'gone' ? 'none' : col, stroke: st === 'gone' ? GONE : 'none', 'stroke-dasharray': st === 'gone' ? '2 1.5' : null }, g);
                }
                const d = nd.cur - nd.prev;
                const base = n2 >= 2 ? `×${st === 'gone' ? nd.prev : nd.cur} ${nd.mod}` : `${sidTxt(nd.members[0])} ${nd.mod}`;
                const dTxt = st === 'same' && d ? (d > 0 ? '+' : '−') + Math.abs(d) : '';
                const tx = M.el('text', { x: nx + 8, y: nd.y + 3.3, class: 'small', style: `fill:${st === 'same' ? 'var(--m-fg)' : col}`, text: base }, g);
                fitEl(tx, FW - nx - 14 - (dTxt ? dTxt.length * 5.5 + 3 : 0));
                if (dTxt) M.el('tspan', { dx: 3, style: `fill:${d > 0 ? GREEN : GONE};font-weight:600`, text: dTxt }, tx);
              }
            })(t);
          });
          const merged = F.changes.filter(c => c <= f.i && (!n || c > keys[n - 1])).length;
          M.tip(bg, () => `<b>Frame ${n + 1} · ${M.fmt(M.T[f.i])}</b> (${M.at[f.i].size} waiting)<br>` +
            `vs ${n ? 'frame ' + n + ' at ' + M.fmt(M.T[keys[n - 1]]) : 'window start'}: <b style="color:${GREEN}">+${f.joined}</b> joined, <b>−${f.left}</b> gone<br>` +
            f.txt.slice(0, 6).map(o => M.esc(o.t)).join('<br>') +
            (f.more.length ? `<br>+${f.more.length} smaller chain change(s) not drawn` : '') +
            `<br><span style="opacity:.7">${merged} raw change sample(s) merged here</span>`);
        });

        // ---- keyframe strip: waiting curve, per-sample change score, keyframe markers ----
        const L = 20, Rr = W - 10, sy = stripTop + 52, sh = 24;
        const x = M.timeScale(L, Rr);
        const g2 = M.el('g', {}, s);
        const mx = Math.max(...M.perSampleWaiters);
        let d = `M${x.left(0)},${sy}`;
        M.T.forEach((_, i) => { const yy = sy - sh * M.perSampleWaiters[i] / mx; d += ` L${x.left(i)},${yy} L${x.right(i)},${yy}`; });
        d += ` L${x.right(N - 1)},${sy} Z`;
        M.el('path', { d, style: 'fill:var(--m-accent)', opacity: .18 }, g2);
        M.el('text', { x: L, y: stripTop + 4, class: 'small muted', text: `waiting sessions · bars = change score per sample · ${F.changes.length} samples with a topology change → ${keys.length} keyframes` }, g2);
        const rmax = Math.max(...F.raw.slice(1), 1);
        F.raw.forEach((v, i) => { if (i && v > 0) M.el('rect', { x: x.left(i) + .5, y: sy - 1 - 9 * Math.sqrt(v / rmax), width: Math.max(.8, x.step - 1), height: 9 * Math.sqrt(v / rmax) + 1, style: 'fill:var(--m-accent)', opacity: .55 }, g2); });
        keys.forEach((k, n) => {
          M.el('line', { x1: x(k), x2: x(k), y1: sy - sh - 4, y2: sy, style: 'stroke:var(--m-accent)', 'stroke-width': 1.4 }, g2);
          M.el('circle', { cx: x(k), cy: sy - sh - 9, r: 6.5, fill: '#2c5f86' }, g2);
          M.el('text', { x: x(k), y: sy - sh - 5.8, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff;font-size:9px', text: n + 1 }, g2);
        });
        M.timeAxis(g2, x, sy);
        note.textContent = `${U.units.length} chain units (${U.units.filter(u => u.handoff).length} handoff) · ${F.changes.length} change samples → ${keys.length} frames`;
      }
      sel.addEventListener('change', () => draw(+sel.value));
      draw(+sel.value);
    }
  });
})();
