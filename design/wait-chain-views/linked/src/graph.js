// 06 · Stable blocking graph — the report's blocking tree on a layout that never moves.
//
// Layout comes from LX.forest() (same chains, ×N groups and convoy hubs as the lanes view) and is
// recomputed ONLY when the forest changes (expanded / collapsed / depth cap) or the width changes.
// t, hover, focus, range, compare, chain isolation and search only restyle existing elements, so
// stepping ←/→ or playing reads as change on fixed positions.
//
// Three readings (Mode: auto picks compare > range > instant from BUS state):
//   instant  edges live at BUS.t solid + event colour, the rest ghosted; glyphs show state at t
//   range    edge width ∝ share of samples the edge was seen in BUS.range; badges = totals in range
//   compare  edge sets at the earlier vs the later of (t, compare): new (green) / gone (grey dashed)
// Every non-root node owns a row; its edge timeline (barcode) sits in a time column on the right.
(function () {
  'use strict';
  const M = window.M, LX = window.LX, BUS = window.BUS;
  if (!M || !LX || !BUS) return;
  const N = M.T.length, STEP = M.STEP, st = BUS.state, esc = M.esc, sid = LX.sidTxt;
  const C_SEL = '#2980b9', C_CMP = '#b9770e', C_BOTH = '#e67e22', C_MATCH = '#f1c40f', C_ADD = '#2e9e57', C_GONE = '#9aa5b1';
  const ACTK = ['cpu', 'io', 'wait', 'unknown'];
  const ACT_TXT = { cpu: 'ON CPU', io: 'on I/O', wait: 'itself waiting', unknown: 'not seen in ASH' };
  const ROW = 18, CROW = 22, HROW = 17, GAP = 10, GAP2 = 3, TOP = 10, RMAX = 15, MAXCHAINS = 24, SEC_MAX = 20;
  const opt = { mode: 'auto', depth: 3, ghost: true };
  const perf = { model: 0, render: 0, restyle: 0, restyleMax: 0, restyles: 0, elements: 0 };

  // ---------- text measurement (canvas: no layout thrash) ----------
  const ctx2 = document.createElement('canvas').getContext('2d');
  let FAM = 'sans-serif';
  const wcache = new Map();
  const FN = () => '11px ' + FAM, FB = () => '600 11px ' + FAM, FS = () => '9.5px ' + FAM;
  function tw(s, f) {
    const key = f + '\u0001' + s; let w = wcache.get(key);
    if (w === undefined) { ctx2.font = f; w = ctx2.measureText(s).width; if (wcache.size > 30000) wcache.clear(); wcache.set(key, w); }
    return w;
  }
  function fit(s, px, f) {
    s = String(s == null ? '' : s); if (px < 12) return '';
    if (tw(s, f) <= px) return s;
    let lo = 0, hi = s.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tw(s.slice(0, m) + '…', f) <= px) lo = m; else hi = m - 1; }
    return lo > 0 ? s.slice(0, lo).replace(/\s+$/, '') + '…' : '';
  }

  // ---------- small helpers ----------
  const el = M.el;
  const dom = m => { let b = null, bn = -1; m.forEach((v, k) => { if (v > bn) { bn = v; b = k; } }); return b; };
  const cumOf = arr => { const c = new Float64Array(N + 1); for (let i = 0; i < N; i++) c[i + 1] = c[i] + arr[i]; return c; };
  const cumOn = arr => { const c = new Uint32Array(N + 1); for (let i = 0; i < N; i++) c[i + 1] = c[i] + (arr[i] > 0 ? 1 : 0); return c; };
  const dur = ms => M.dur(ms);
  const fmt = i => M.fmt(M.T[i]);
  // cached attribute/style setters: restyle touches only what changed
  function sa(e, k, v) { const c = e._a || (e._a = {}); if (c[k] !== v) { c[k] = v; if (v == null) e.removeAttribute(k); else e.setAttribute(k, v); } }
  function ss(e, k, v) { const c = e._s || (e._s = {}); if (c[k] !== v) { c[k] = v; e.style[k] = v == null ? '' : v; } }
  function stx(e, v) { if (e._t !== v) { e._t = v; e.textContent = v; } }
  function nearestI(tm) {
    let lo = 0, hi = N - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (M.T[m] < tm) lo = m + 1; else hi = m; }
    if (lo > 0 && Math.abs(M.T[lo - 1] - tm) <= Math.abs(M.T[lo] - tm)) lo--;
    return lo;
  }
  function holderAt(c, i) { return c.u.handoff ? c.u.holderAt[i] : c.u.roots[0]; }
  function resText(r) { const x = LX.resOf(r) || ''; return x.replace(/^\w+\|/, '').replace(/\|/g, ' '); }

  // ---------- model: forest -> view nodes + per-node series (independent of width and t) ----------
  const liveCache = new Map(), actCache = new Map();
  let MD = null;
  function buildModel() {
    const t0 = performance.now();
    const F = LX.forest({ expanded: st.expanded, collapsed: st.collapsed, maxChains: MAXCHAINS });
    const nodes = [], blocks = [], cap = opt.depth;
    const mk = o => { o.n = nodes.length; if (!o.children) o.children = []; nodes.push(o); return o; };
    function conv(n, parent, b) {
      const vn = mk({ kind: n.kind, id: n.id, k: n.k, members: n.members, depth: n.depth, parent, ma: n.ma, ev: n.ev, others: !!n.others, b, c: b.c });
      if (n.kind === 'sess') { const s = M.sessions.get(n.k); vn.both = !!(s && s.blocks > 0); }
      if (n.depth >= cap && n.children.length) {                 // depth cap: the rest of the branch folds into "+N deeper"
        const deep = [], q = n.children.slice();
        while (q.length) { const x = q.shift(); deep.push(x); x.children.forEach(y => q.push(y)); }
        const mem = new Set(); deep.forEach(x => x.members.forEach(k => mem.add(k)));
        vn.children.push(mk({ kind: 'fold', id: n.id + '|deeper', members: [...mem], depth: n.depth + 1, parent: vn, b, c: b.c, deep }));
      } else n.children.forEach(ch => vn.children.push(conv(ch, vn, b)));
      return vn;
    }
    F.items.forEach(it => {
      const b = { c: it.c, id: it.c.id, collapsed: it.collapsed };
      b.root = it.collapsed ? mk({ kind: 'chain', id: 'chain:' + it.c.id, members: it.c.members, depth: 0, parent: null, b, c: it.c })
        : conv(it.tree, null, b);
      blocks.push(b);
    });
    if (F.other) {
      const b = { c: null, id: 'other', collapsed: true, other: F.other };
      const mem = []; F.other.chains.forEach(c => c.members.forEach(k => mem.push(k)));
      b.root = mk({ kind: 'other', id: 'other', members: mem, depth: 0, parent: null, b, c: null });
      blocks.push(b);
    }
    // key -> node that represents the session on screen (a hub only keeps holders nobody else draws)
    const keyNode = new Map();
    nodes.forEach(vn => vn.members.forEach(k => { if (vn.kind === 'hub' || vn.kind === 'root') { if (!keyNode.has(k)) keyNode.set(k, vn); } else keyNode.set(k, vn); }));
    nodes.forEach(vn => { if (vn.kind === 'root') keyNode.set(vn.k, vn); });
    const maxRows = Math.max(1, ...blocks.filter(b => b.c).map(b => b.c.rows));
    nodes.forEach(vn => {
      if (vn.depth === 0) {
        vn.per = vn.kind === 'other' ? F.other.per : vn.c.per;
        vn.perCum = cumOf(vn.per); vn.perOn = cumOn(vn.per);
        vn.perMax = Math.max(1, ...vn.per);
        if (vn.c) {
          vn.rr = 5 + (RMAX - 5) * Math.sqrt(vn.c.rows / maxRows);
          let A = actCache.get(vn.c.id);
          if (!A) {
            const act = new Uint8Array(N);
            for (let i = 0; i < N; i++) { const hk = holderAt(vn.c, i); if (!hk) continue; const a = M.activityAt(i, hk); if (a) act[i] = 1 + ACTK.indexOf(a.kind); }
            A = { act, cum: ACTK.map((_, j) => { const c = new Uint32Array(N + 1); for (let i = 0; i < N; i++) c[i + 1] = c[i] + (act[i] === j + 1 ? 1 : 0); return c; }) };
            actCache.set(vn.c.id, A);
          }
          vn.act = A.act; vn.actCum = A.cum;
        } else vn.rr = 6;
        return;
      }
      const p = vn.parent, ck = vn.kind + '|' + vn.id + '|' + p.id + '|' + vn.members.length;
      let L = liveCache.get(ck);
      if (!L) {
        const hub = p.kind === 'hub' ? new Set(p.members) : null, pk = p.k, fold = vn.kind === 'fold', mem = vn.members;
        const live = new Uint16Array(N), other = new Uint16Array(N), evAt = new Array(N).fill(null);
        for (let i = 0; i < N; i++) {
          const at = M.at[i]; let e1 = null, em = null;
          for (let j = 0; j < mem.length; j++) {
            const r = at.get(mem[j]); if (!r) continue;
            if (fold || (hub ? hub.has(r.bk) : r.bk === pk)) {
              live[i]++;
              if (e1 === null) e1 = r.ev;
              else if (em || r.ev !== e1) { if (!em) { em = new Map(); em.set(e1, live[i] - 1); } em.set(r.ev, (em.get(r.ev) || 0) + 1); }
            } else other[i]++;
          }
          evAt[i] = em ? dom(em) : e1;
        }
        L = { live, other, evAt, cum: cumOf(live), on: cumOn(live) };
        L.f = -1; L.l = -1; for (let i = 0; i < N; i++) if (live[i]) { if (L.f < 0) L.f = i; L.l = i; }
        liveCache.set(ck, L);
      }
      Object.assign(vn, { live: L.live, other: L.other, evAt: L.evAt, cum: L.cum, on: L.on, fi: L.f, li: L.l });
      vn.r = vn.kind === 'group' ? 5 : 4;
    });
    // ×N labels: append the short event only when two sibling groups share a module/action
    nodes.forEach(vn => {
      const gs = vn.children.filter(ch => ch.kind === 'group' && !ch.others);
      gs.forEach(g => { if (gs.some(h => h !== g && h.ma === g.ma)) g.tag = M.shortEv(g.ev); });
    });
    perf.model = performance.now() - t0;
    return { F, nodes, blocks, keyNode, maxD: Math.max(1, ...nodes.map(vn => vn.depth)) };
  }

  // ---------- mount / DOM skeleton ----------
  let host, ctlEl, V = null, noteEl, legEl, headBox, box, tipEl, roEl, playBtn, modeSel, depthSel, ghostCb;
  function injectCss() {
    if (document.getElementById('g6-css')) return;
    const s = document.createElement('style'); s.id = 'g6-css';
    s.textContent = `
.g6-note{font-size:12px;color:var(--m-muted);margin:2px 0 4px;min-height:1.45em;line-height:1.45}
.g6-note b{color:var(--m-fg);font-weight:600}.g6-note a{color:var(--m-accent)}
.g6-note .add{color:${C_ADD};font-weight:600}.g6-note .gone{color:var(--m-muted);font-weight:600}
.g6-legend{display:flex;flex-wrap:wrap;gap:2px 12px;font-size:11.5px;color:var(--m-muted);margin:0 0 6px;align-items:center}
.g6-legend span{white-space:nowrap}
.g6-legend i{display:inline-block;vertical-align:-1px;margin-right:4px}
.g6-box{position:relative}
.g6-box.scroll{max-height:900px;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
.g6-ro{font-variant-numeric:tabular-nums;color:var(--m-fg)}
.g6-hint{color:var(--m-muted)}
svg.g6{display:block;user-select:none;-webkit-user-select:none}
svg.g6 [data-r]{cursor:pointer}
svg.g6 [data-r=bar],svg.g6 [data-r=time]{cursor:crosshair}
svg.g6 .np{pointer-events:none}
svg.g6 text.cnt{font-size:9.5px;font-variant-numeric:tabular-nums}
svg.g6 .ring-base{stroke:var(--m-muted);stroke-dasharray:1.5 2.5;fill:none}
@media (prefers-reduced-motion: no-preference){svg.g6 .tr{transition:opacity .16s ease,stroke-width .16s ease}}
`;
    document.head.appendChild(s);
  }

  function mount(h, c) {
    host = h; ctlEl = c; injectCss();
    FAM = getComputedStyle(document.body).fontFamily || FAM;
    ctlEl.innerHTML =
      `<label>Mode <select data-g="mode"><option value="auto">auto</option><option value="instant">instant</option><option value="range">range</option><option value="compare">compare</option></select></label>` +
      `<label>Depth columns <select data-g="depth"><option value="3">3</option><option value="5">5</option></select></label>` +
      `<label><input type="checkbox" data-g="ghost" checked> ghost inactive edges</label>` +
      `<button type="button" data-g="play" aria-pressed="false">▶ Play</button>` +
      `<span class="g6-ro" aria-live="polite"></span><span class="g6-hint">click a sample: select · shift-click: compare</span>`;
    modeSel = ctlEl.querySelector('[data-g=mode]'); depthSel = ctlEl.querySelector('[data-g=depth]');
    ghostCb = ctlEl.querySelector('[data-g=ghost]'); playBtn = ctlEl.querySelector('[data-g=play]'); roEl = ctlEl.querySelector('.g6-ro');
    modeSel.onchange = () => { opt.mode = modeSel.value; restyle(); };
    depthSel.onchange = () => { opt.depth = +depthSel.value; MD = null; render(); };
    ghostCb.onchange = () => { opt.ghost = ghostCb.checked; restyle(); };
    playBtn.onclick = () => { if (timer) stopPlay(); else startPlay(); };
    host.textContent = '';
    noteEl = document.createElement('div'); noteEl.className = 'g6-note'; host.appendChild(noteEl);
    legEl = document.createElement('div'); legEl.className = 'g6-legend'; host.appendChild(legEl);
    headBox = document.createElement('div'); host.appendChild(headBox);
    box = document.createElement('div'); box.className = 'g6-box'; host.appendChild(box);
    tipEl = document.createElement('div'); tipEl.className = 'mtip'; document.body.appendChild(tipEl);
    noteEl.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (!a) return; e.preventDefault(); const p = {}; p[a.getAttribute('data-act')] = null; BUS.set(p, 'graph'); });
    render();
    BUS.on(ch => {
      if (ch.expanded || ch.collapsed) { MD = null; render(); return; }
      if (ch.t || ch.hover || ch.focus || ch.range || ch.compare || ch.chain || ch.matches || ch.search) restyle();
    });
    let rT = null;
    window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { if (V && Math.abs(host.clientWidth - V.hostW) > 1) render(); }, 120); });
    if (typeof IntersectionObserver === 'function') new IntersectionObserver(es => { if (!es[0].isIntersecting) stopPlay(); }).observe(host);
  }

  // ---------- play ----------
  let timer = null;
  function startPlay() {
    if (st.t >= N - 1) BUS.set({ t: 0 }, 'graph');
    playBtn.textContent = '❚❚ Pause'; playBtn.setAttribute('aria-pressed', 'true');
    timer = setInterval(() => { if (st.t >= N - 1) { stopPlay(); return; } BUS.set({ t: st.t + 1 }, 'graph'); }, 500);
  }
  function stopPlay() { if (!timer) return; clearInterval(timer); timer = null; playBtn.textContent = '▶ Play'; playBtn.setAttribute('aria-pressed', 'false'); }

  // ---------- render: layout (positions) + static elements; ends with restyle() ----------
  function render() {
    const t0 = performance.now();
    if (!MD) MD = buildModel();
    const md = MD, scrollTop = box.scrollTop;
    // Below ~1080px the root labels move from the left of the root node into a header line above
    // each expanded chain (and right of the node for collapsed rows), so waiter labels keep room.
    const hdr = host.clientWidth < 1080;
    // rows -> y. Short blocks are padded so a big root's activity ring never spills into a neighbour.
    let y = TOP, prevC = false;
    md.blocks.forEach((b, bi) => {
      if (bi) y += b.collapsed && prevC ? GAP2 : GAP;
      b.y0 = y;
      const rt = b.root, hub = rt.kind === 'hub' || (rt.kind === 'chain' && rt.c && rt.c.handoff);
      if (b.collapsed) { rt.rd = Math.min(rt.rr, 8.5); rt.y = y + CROW / 2; y += CROW; }
      else {
        if (hdr) { b.hy = y; y += HROW; }
        rt.rd = rt.rr;
        let nr = 0; (function cnt(vn) { if (vn.depth) nr++; vn.children.forEach(cnt); })(rt);
        nr = Math.max(1, nr);
        const ring = hub ? rt.rd * 1.3 + 3 : rt.rd + 3.5, pad = Math.max(0, (2 * ring + 6 - nr * ROW) / 2);
        const rows = [];
        (function lay(vn) { if (vn.depth) { vn.y = y + pad + rows.length * ROW + ROW / 2; rows.push(vn.y); } vn.children.forEach(lay); })(rt);
        if (!rows.length) rows.push(y + pad + ROW / 2);
        rt.y = (rows[0] + rows[rows.length - 1]) / 2;
        y += nr * ROW + 2 * pad;
      }
      b.y1 = y; prevC = b.collapsed;
    });
    const H = Math.ceil(y + 10);
    box.classList.toggle('scroll', H > 900);
    box.textContent = ''; headBox.textContent = '';
    const hostW = host.clientWidth, W = Math.max(300, Math.floor(box.clientWidth || hostW));
    // columns (depend on width only)
    const narrow = W < 700;
    let treeW = Math.round(Math.max(270, Math.min(660, W * (narrow ? 0.6 : hdr ? 0.46 : 0.48))));
    treeW = Math.min(treeW, W - 140);
    const RX = hdr ? 16 + Math.ceil(RMAX * 1.3 + 3) : Math.round(Math.max(88, Math.min(250, treeW * 0.38)));
    const X1 = RX + RMAX + (narrow ? 18 : 26);
    const DX = Math.max(16, Math.min(32, (treeW - X1 - 150) / Math.max(1, md.maxD - 1)));
    const colX = d => d === 0 ? RX : X1 + (d - 1) * DX;
    const BADGE = narrow ? 34 : 46, TX0 = treeW + 12, TX1 = W - 4;
    const xs = M.timeScale(TX0, TX1), bin = xs.step < 2 ? Math.ceil(2 / xs.step) : 1;
    const g = { W, H, hostW, treeW, RX, X1, DX, colX, BADGE, TX0, TX1, xs, bin, narrow, hdr };

    // ----- header: column titles, minute ticks, t / compare markers (outside the scroll box) -----
    const hs = el('svg', { width: W, height: 34, viewBox: `0 0 ${W} 34`, class: 'mk g6' }, headBox);
    if (!hdr) el('text', { x: RX - RMAX - 6, y: 25, 'text-anchor': 'end', class: 'small muted', text: 'root holder' }, hs);
    const wl = fit(hdr ? 'root · waiters by depth →' : 'waiters by depth →', treeW - (hdr ? 14 : X1), FS());
    el('text', { x: hdr ? 14 : X1 - 4, y: 25, class: 'small muted', text: wl }, hs);
    const title = bin > 1 ? `edge timelines · 1 cell = ${bin} samples` : 'edge timelines · 1 cell per sample';
    const tx = hdr ? 14 : X1 - 4;
    el('text', { x: treeW - 16, y: 25, 'text-anchor': 'end', class: 'small muted', text: fit(title, treeW - 16 - tx - tw(wl, FS()) - 12, FS()) }, hs);
    el('line', { x1: TX0, x2: TX1, y1: 31, y2: 31, class: 'axis' }, hs);
    const tk = ticks(xs);
    tk.forEach(t => { const px = xs.t(t); el('line', { x1: px, x2: px, y1: 31, y2: 34, class: 'axis' }, hs); el('text', { x: px, y: 25, 'text-anchor': 'middle', class: 'tick', text: M.fmtHM(t) }, hs); });
    const hCur = el('g', { class: 'np' }, hs);
    g.hT = el('path', { fill: C_SEL }, hCur); g.hTl = el('text', { y: 10, 'text-anchor': 'middle', class: 'small b', style: `fill:${C_SEL}` }, hCur);
    g.hC = el('path', { fill: C_CMP }, hCur); g.hCl = el('text', { y: 10, 'text-anchor': 'middle', class: 'small b', style: `fill:${C_CMP}` }, hCur);

    // ----- body -----
    const s = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'mk g6' }, box);
    g.svg = s; g.hatch = M.hatch(s, M.ACT.unknown, null);
    const gBack = el('g', {}, s);
    el('rect', { x: TX0, y: 0, width: TX1 - TX0, height: H, fill: 'transparent', 'data-r': 'time' }, gBack);
    tk.forEach(t => { const px = xs.t(t); el('line', { x1: px, x2: px, y1: 0, y2: H, class: 'grid np', opacity: .55 }, gBack); });
    g.rangeR = el('rect', { y: 0, height: H, class: 'np', style: 'fill:var(--m-accent)', opacity: 0 }, gBack);
    md.blocks.forEach((b, bi) => {
      if (bi) el('line', { x1: 0, x2: W, y1: b.y0 - (b.collapsed && md.blocks[bi - 1].collapsed ? GAP2 : GAP) / 2, y2: b.y0 - (b.collapsed && md.blocks[bi - 1].collapsed ? GAP2 : GAP) / 2, class: 'grid np', opacity: b.collapsed && md.blocks[bi - 1].collapsed ? .45 : 1 }, gBack);
    });
    const gBlocks = el('g', {}, s);
    g.gSec = el('g', { class: 'np' }, s);
    const gCur = el('g', { class: 'np' }, s);
    g.tBand = el('rect', { y: 0, height: H, width: Math.max(2, xs.step), fill: C_SEL, opacity: .14 }, gCur);
    g.tLine = el('line', { y1: 0, y2: H, stroke: C_SEL, 'stroke-width': 1, opacity: .7 }, gCur);
    g.cLine = el('line', { y1: 0, y2: H, stroke: C_CMP, 'stroke-width': 1.4, 'stroke-dasharray': '4 3' }, gCur);
    g.hLine = el('line', { y1: 0, y2: H, style: 'stroke:var(--m-fg)', 'stroke-width': 1, opacity: 0 }, gCur);

    md.blocks.forEach(b => {
      const gb = el('g', { class: 'tr' }, gBlocks);
      b.g = gb;
      b.gGhost = el('g', {}, gb); b.gLive = el('g', {}, gb);
      const gBars = el('g', {}, gb), gNodes = el('g', {}, gb);
      (function walk(vn) { drawNode(vn, g, gBars, gNodes, b); vn.children.forEach(walk); })(b.root);
    });

    V = g;
    if (scrollTop) box.scrollTop = scrollTop;
    legend();
    perf.elements = s.getElementsByTagName('*').length + hs.getElementsByTagName('*').length;
    wire(s);
    restyle();
    perf.render = performance.now() - t0;
  }

  function ticks(xs) {
    const t0 = M.T[0] - STEP / 2, t1 = M.T[N - 1] + STEP / 2, ppm = (xs.x1 - xs.x0) / Math.max(1e-9, (t1 - t0) / 60000);
    const mins = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480].find(m => m * ppm >= 44) || 720, stp = mins * 60000, out = [];
    for (let t = Math.ceil(t0 / stp) * stp; t <= t1; t += stp) out.push(t);
    return out;
  }

  // one node: edge (parent -> it), barcode row, glyph, labels
  function drawNode(vn, g, gBars, gNodes, b) {
    const x = g.colX(vn.depth), y = vn.y;
    vn.x = x;
    if (vn.depth === 0) { drawRoot(vn, g, gBars, gNodes, b); return; }
    const p = vn.parent, r = vn.r;
    // edge
    let d;
    if (p.depth === 0) {
      const sx = p.x + (p.kind === 'hub' ? p.rd * .9 + 1 : p.rd + 1), ex = x - r - 3, mx = sx + (ex - sx) * .5;
      d = `M${sx.toFixed(1)},${p.y}C${mx.toFixed(1)},${p.y} ${mx.toFixed(1)},${y} ${ex.toFixed(1)},${y}`;
    } else {
      const px = p.x, pr = p.kind === 'group' ? 5 : (p.r || 4);
      d = `M${px},${p.y + pr + 1}V${y - 5}Q${px},${y} ${px + 5},${y}H${(x - r - 3).toFixed(1)}`;
    }
    vn.eEdge = el('path', { d, fill: 'none', 'stroke-linecap': 'round', class: 'tr np' }, b.gGhost);
    vn.eLayer = 0;
    // barcode row
    const bg = el('g', { 'data-r': 'bar', 'data-n': vn.n, class: 'tr' }, gBars);
    el('rect', { x: g.TX0, y: y - ROW / 2, width: g.TX1 - g.TX0, height: ROW, fill: 'transparent' }, bg);
    el('line', { x1: g.TX0, x2: g.TX1, y1: y + 5.5, y2: y + 5.5, class: 'grid' }, bg);
    barcode(bg, vn, y, g);
    vn.eBar = bg;
    // glyph + label + badge
    const ng = el('g', { 'data-r': 'node', 'data-n': vn.n, class: 'tr' }, gNodes);
    el('rect', { x: x - 9, y: y - ROW / 2, width: g.treeW - x + 9, height: ROW, fill: 'transparent' }, ng);
    const col = vn.c ? vn.c.color : M.MINOR_GREY;
    let lx = x + r + 5, lab, font = FN();
    if (vn.kind === 'group') {
      [[4, -4], [2, -2]].forEach(([dx, dy]) => el('rect', { x: x - 5 + dx, y: y - 3.5 + dy, width: 10, height: 7, rx: 1.5, style: `fill:var(--m-card);stroke:${col}`, 'stroke-width': 1, opacity: .75 }, ng));
      el('rect', { x: x - 5, y: y - 3.5, width: 10, height: 7, rx: 1.5, style: `fill:var(--m-card);stroke:${col}`, 'stroke-width': 1.6 }, ng);
      lx = x + 13; font = FB();
      lab = `×${vn.members.length} ${vn.others ? 'other waiters' : vn.ma}${vn.tag ? ' · ' + vn.tag : ''}`;
    } else if (vn.kind === 'fold') {
      el('circle', { cx: x, cy: y, r: 4, style: `fill:var(--m-card);stroke:${col}`, 'stroke-width': 1.4, 'stroke-dasharray': '1.6 1.4' }, ng);
      lab = `⋯ +${vn.members.length} deeper`; font = FB();
    } else {
      if (vn.both) el('circle', { cx: x, cy: y, r: 4.5, fill: C_BOTH }, ng);
      else el('circle', { cx: x, cy: y, r: 3.6, style: `fill:var(--m-card);stroke:${col}`, 'stroke-width': 1.8 }, ng);
      const s = M.sessions.get(vn.k) || {};
      lab = `${sid(vn.k)} ${s.anon ? '(not sampled)' : s.ma}${vn.both && vn.children.length ? ' (blocks & waits)' : ''}`;
      if (vn.both) font = FB();
    }
    vn.full = lab;
    vn.eSel = el('circle', { cx: vn.kind === 'group' ? x + 1 : x, cy: vn.kind === 'group' ? y - 1 : y, r: vn.kind === 'group' ? 9 : 7.5, fill: 'none', opacity: 0, class: 'np' }, ng);
    el('text', { x: lx, y: y + 3.8, class: font === FB() ? 'b' : '', text: fit(lab, g.treeW - g.BADGE - 6 - lx, font) }, ng);
    vn.eBadge = el('text', { x: g.treeW - 1, y: y + 3.5, 'text-anchor': 'end', class: 'cnt muted' }, ng);
    vn.eNode = ng;
  }

  function drawRoot(vn, g, gBars, gNodes, b) {
    const x = vn.x, y = vn.y, c = vn.c;
    const compact = vn.kind === 'chain' || vn.kind === 'other';
    const rr = vn.rd;
    const col = c ? c.color : M.MINOR_GREY;
    const hub = vn.kind === 'hub' || (vn.kind === 'chain' && c.handoff);
    const ringR = c ? (hub ? rr * 1.3 + 3 : rr + 3.5) : rr;
    // barcode row of a collapsed chain / the remainder: sparkline of waiting sessions per sample
    if (compact) {
      const bg = el('g', { 'data-r': 'bar', 'data-n': vn.n, class: 'tr' }, gBars);
      el('rect', { x: g.TX0, y: y - CROW / 2, width: g.TX1 - g.TX0, height: CROW, fill: 'transparent' }, bg);
      const base = y + 7, hgt = 15, mx = Math.max(10, vn.perMax);   // floor: a 2-session blip should not look like a peak
      let dd = `M${g.xs.left(0).toFixed(1)},${base}`;
      for (let i = 0; i < N; i++) { const yy = (base - hgt * vn.per[i] / mx).toFixed(1); dd += `L${g.xs.left(i).toFixed(1)},${yy}L${g.xs.right(i).toFixed(1)},${yy}`; }
      dd += `L${g.xs.right(N - 1).toFixed(1)},${base}Z`;
      el('line', { x1: g.TX0, x2: g.TX1, y1: base, y2: base, class: 'grid' }, bg);
      el('path', { d: dd, fill: col, 'fill-opacity': .38, stroke: col, 'stroke-width': .8, 'stroke-linejoin': 'round' }, bg);
      vn.eBar = bg;
    }
    // glyph
    const ng = el('g', { 'data-r': 'node', 'data-n': vn.n, class: 'tr' }, gNodes);
    el('rect', { x: x - rr - 5, y: y - rr - 5, width: 2 * rr + 10, height: 2 * rr + 10, fill: 'transparent' }, ng);
    if (c) {   // holder-activity ring: 4 dash segments on one circle (cpu, io, waiting, not seen)
      const C = 2 * Math.PI * ringR;
      vn.ringC = C;
      vn.ringBase = el('circle', { cx: x, cy: y, r: ringR, class: 'ring-base', 'stroke-width': 1 }, ng);
      vn.ring = ACTK.map(k => el('circle', { cx: x, cy: y, r: ringR, fill: 'none', stroke: k === 'unknown' ? g.hatch : M.ACT[k], 'stroke-width': 3.2, 'stroke-dasharray': `0 ${C}`, transform: `rotate(-90 ${x} ${y})` }, ng));
      vn.eSel = el('circle', { cx: x, cy: y, r: ringR + 3.5, fill: 'none', opacity: 0, class: 'np' }, ng);
    } else vn.eSel = el('circle', { cx: x, cy: y, r: rr + 5, fill: 'none', opacity: 0, class: 'np' }, ng);
    if (hub) {
      const h = rr * .9;
      el('rect', { x: x - h, y: y - h, width: 2 * h, height: 2 * h, rx: 3, fill: col, style: 'stroke:var(--m-card)', 'stroke-width': 1.2 }, ng);
      if (rr >= 7) el('text', { x, y: y + 3.6, 'text-anchor': 'middle', class: 'small b np', style: 'fill:#fff', text: '⇄' }, ng);
    } else el('circle', { cx: x, cy: y, r: rr, fill: col, style: 'stroke:var(--m-card)', 'stroke-width': 1.5 }, ng);
    vn.eNode = ng;
    // labels: l1 static identity, l2 dynamic (state at t / totals in range / compare). Three placements:
    //   wide       right-aligned, left of the root node (two lines)
    //   hdr, tree  one header line above the chain block: l1 left, l2 right-aligned
    //   hdr, row   collapsed row / remainder: two lines right of the node
    let l1;
    if (!c) l1 = `+${vn.b.other.chains.length} more chain${vn.b.other.chains.length > 1 ? 's' : ''}`;
    else if (hub) l1 = `⇄ ${c.u.obj} · ${c.holders.length} holders`;
    else l1 = `◆ ${sid(c.holders[0])} ${c.u.ma}`;
    vn.full = l1;
    const lg = el('g', { 'data-r': c ? 'lab' : 'node', 'data-n': vn.n, class: 'tr' }, gNodes);
    let x1, y1, a1, x2, y2, a2, w1, w2, ty;
    if (!g.hdr) {
      const xr = x - ringR - 5, xl = c ? 15 : 4;
      el('rect', { x: xl, y: y - 11, width: Math.max(0, xr - xl + 2), height: 23, fill: 'transparent' }, lg);
      x1 = x2 = xr; y1 = y - 1; y2 = y + 10; a1 = a2 = 'end'; w1 = w2 = xr - xl; ty = y + 2;
    } else if (!compact) {
      const hy = b.hy, xl = 15;
      el('rect', { x: xl, y: hy, width: g.treeW - xl, height: HROW, fill: 'transparent' }, lg);
      w2 = Math.min(170, Math.round(g.treeW * .4));
      x1 = xl; y1 = hy + 12; a1 = 'start'; w1 = g.treeW - xl - w2 - 10;
      x2 = g.treeW - 1; y2 = hy + 12; a2 = 'end'; ty = hy + 12;
    } else {
      const xl = x + ringR + 5;
      el('rect', { x: xl - 2, y: y - 11, width: g.treeW - xl + 2, height: 23, fill: 'transparent' }, lg);
      x1 = x2 = xl; y1 = y - 1; y2 = y + 10; a1 = a2 = 'start'; w1 = w2 = g.treeW - xl - 2; ty = y + 2;
    }
    const t1 = el('text', { x: x1, y: y1, 'text-anchor': a1, class: 'b' }, lg);
    if (c && c.idleSuspect) {
      const w = tw('⚠ ', FB());
      el('tspan', { style: `fill:${C_CMP}`, text: '⚠ ' }, t1);
      el('tspan', { text: fit(l1, w1 - w, FB()) }, t1);
    } else t1.textContent = fit(l1, w1, FB());
    if (!c) t1.setAttribute('style', `fill:${M.MINOR_GREY}`);
    vn.eL2 = el('text', { x: x2, y: y2, 'text-anchor': a2, class: 'small muted' }, lg);
    vn.l2w = w2;
    vn.eLab = lg;
    if (c) {   // ▾ / ▸ collapse affordance
      const tg = el('g', { 'data-r': 'tog', 'data-n': vn.n }, gNodes);
      el('rect', { x: 0, y: ty - 12, width: 14, height: 16, fill: 'transparent' }, tg);
      el('text', { x: 2, y: ty, class: 'muted', text: compact ? '▸' : '▾' }, tg);
    }
  }

  // barcode: one cell per sample (bins of ≥ 2px), equal consecutive cells coalesce into one rect.
  // single session: full-height cell; ×N / fold: height ∝ share of members waiting (4 levels).
  // hollow cell: waiting at that sample, but on a different blocker (re-parenting evidence).
  function barcode(gEl, vn, y, g) {
    const bin = g.bin, nb = Math.ceil(N / bin), n = vn.members.length || 1, multi = n > 1;
    const runs = []; let cur = null;
    for (let b = 0; b < nb; b++) {
      let fr = 0, oth = 0; const evs = new Map();
      for (let i = b * bin; i < Math.min(N, (b + 1) * bin); i++) {
        const v = vn.live[i];
        if (v) { fr = Math.max(fr, v / n); evs.set(vn.evAt[i], (evs.get(vn.evAt[i]) || 0) + v); }
        if (vn.other[i]) oth = 1;
      }
      let cell = null;
      if (fr) { const q = multi ? Math.ceil(4 * fr) : 4, ev = dom(evs); cell = { key: q + '|' + ev, q, ev }; }
      else if (oth) cell = { key: 'o', o: 1 };
      if (cell && cur && cur.key === cell.key && cur.l === b - 1) cur.l = b;
      else { if (cur) runs.push(cur); cur = cell ? Object.assign({ f: b, l: b }, cell) : null; }
    }
    if (cur) runs.push(cur);
    runs.forEach(rn => {
      const x0 = g.xs.left(rn.f * bin), x1 = g.xs.right(Math.min(N - 1, (rn.l + 1) * bin - 1));
      if (rn.o) el('rect', { x: (x0 + .6).toFixed(1), y: y - 2, width: Math.max(1, x1 - x0 - 1.2).toFixed(1), height: 7, fill: 'none', style: 'stroke:var(--m-muted)', 'stroke-width': .9 }, gEl);
      else { const h = 2.5 + 8.5 * rn.q / 4; el('rect', { x: (x0 + .3).toFixed(1), y: (y + 5.5 - h).toFixed(1), width: Math.max(1, x1 - x0 - .6).toFixed(1), height: h.toFixed(1), fill: M.evColor(rn.ev) }, gEl); }
    });
    // window-edge caps: already waiting on this edge at the first sample / still at the last
    if (vn.live[0]) el('path', { d: `M${g.TX0 - 1},${y - 4}l-5,4l5,4z`, style: 'fill:var(--m-muted)' }, gEl);
    if (vn.live[N - 1]) el('path', { d: `M${g.TX1 + 1},${y - 4}l4,4l-4,4z`, style: 'fill:var(--m-muted)' }, gEl);
  }

  function legend() {
    const md = MD, evs = new Map();
    md.nodes.forEach(vn => { if (vn.depth && vn.cum) for (let i = 0; i < N; i++) if (vn.live[i]) evs.set(vn.evAt[i], (evs.get(vn.evAt[i]) || 0) + vn.live[i]); });
    const top = [...evs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    const sw = c => `<i style="width:10px;height:10px;border-radius:2px;background:${c}"></i>`;
    const shown = md.blocks.filter(b => b.c), coll = shown.filter(b => b.collapsed).length, rows = md.nodes.filter(vn => vn.depth).length;
    const other = md.F.other;
    legEl.innerHTML =
      `<span><b style="color:var(--m-fg)">${shown.length}</b> of ${LX.chains.length} chains · ${rows} rows${coll ? ` · ${coll} collapsed (▸)` : ''}${other ? ` · ${other.chains.length} in “+more”` : ''}</span>` +
      top.map(([e, _]) => `<span>${sw(M.evColor(e))}${esc(M.shortEv(e))}</span>`).join('') +
      `<span>holder ring: ${ACTK.map(k => `<i style="width:9px;height:9px;border-radius:50%;background:${k === 'unknown' ? 'repeating-linear-gradient(45deg,#9aa5b1 0 2px,transparent 2px 4px)' : M.ACT[k]}"></i>${{ cpu: 'CPU', io: 'I/O', wait: 'waiting', unknown: 'not seen in ASH' }[k]}`).join(' ')}</span>` +
      `<span><i style="width:9px;height:9px;border-radius:50%;background:${C_BOTH}"></i>blocks &amp; waits</span>` +
      `<span><i style="width:10px;height:7px;border:1.5px solid var(--m-muted);border-radius:2px;box-shadow:2px -2px 0 -0.5px var(--m-muted)"></i>×N similar waiters</span>` +
      `<span><i style="width:10px;height:6px;border:1px solid var(--m-muted)"></i>waiting on another blocker</span>`;
  }

  // ---------- selection sets (restyle inputs) ----------
  let hovCache = { key: null, set: null }, focCache = { k: null, set: null }, matCache = { m: null, set: null };
  function nodesOfKeys(keys) { const out = new Set(); keys.forEach(k => { const vn = MD.keyNode.get(k); if (vn) out.add(vn); }); return out; }
  function hoverSet() {
    const h = st.hover; if (!h || h.k == null || h.i == null) return null;
    const key = h.k + '@' + h.i;
    if (hovCache.key === key && hovCache.md === MD) return hovCache.set;
    const keys = new Set(LX.pathUp(h.i, h.k)); LX.subtree(h.i, h.k).forEach(k => keys.add(k));
    const set = nodesOfKeys(keys);
    hovCache = { key, set, md: MD }; return set;
  }
  function focusSet() {
    const k = st.focus; if (!k) return null;
    if (focCache.k === k && focCache.md === MD) return focCache.set;
    const rel = LX.relatives(k), keys = new Set([k]); rel.up.forEach(x => keys.add(x)); rel.down.forEach(x => keys.add(x));
    const set = nodesOfKeys(keys);
    focCache = { k, set, md: MD }; return set;
  }
  function matchSet() {
    const m = st.matches; if (!m) return null;
    if (matCache.m === m && matCache.md === MD) return matCache.set;
    const set = new Set(MD.nodes.filter(vn => vn.members.some(k => m.has(k))));
    matCache = { m, set, md: MD }; return set;
  }
  function effMode() {
    const m = opt.mode;
    if (m === 'instant') return 'instant';
    if (m === 'compare') return st.compare != null ? 'compare' : 'instant';
    if (m === 'range') return st.range ? 'range' : 'instant';
    return st.compare != null ? 'compare' : st.range ? 'range' : 'instant';
  }
  function rangeEv(vn, a, b) {
    const m = new Map(); for (let i = a; i <= b; i++) if (vn.live[i]) m.set(vn.evAt[i], (m.get(vn.evAt[i]) || 0) + vn.live[i]);
    return dom(m);
  }

  // ---------- restyle: everything that depends on t / hover / focus / range / compare / chain / search ----------
  function restyle() {
    if (!V || !MD) return;
    const t0 = performance.now();
    const md = MD, g = V, nodes = md.nodes, mode = effMode(), T = st.t;
    const A = mode === 'compare' ? Math.min(T, st.compare) : T, B = mode === 'compare' ? Math.max(T, st.compare) : T;
    const R = mode === 'range' ? [Math.max(0, Math.min(N - 1, st.range[0])), 0] : null;
    if (R) R[1] = Math.max(R[0], Math.min(N - 1, st.range[1]));
    const hov = hoverSet(), foc = st.focus ? focusSet() : null, mat = st.matches ? matchSet() : null, hi = hov ? st.hover.i : -1;
    // 1. edge state per non-root node
    for (let j = 0; j < nodes.length; j++) {
      const vn = nodes[j]; vn.inv = false;
      if (!vn.depth) continue;
      let on = false, color = null, w = 2, op = 1, dash = null;
      if (mode === 'instant') {
        const v = vn.live[T]; on = v > 0;
        if (on) { color = M.evColor(vn.evAt[T]); w = vn.members.length > 1 ? 1.5 + 2.5 * Math.sqrt(v / vn.members.length) : 2; }
      } else if (mode === 'range') {
        const cnt = vn.on[R[1] + 1] - vn.on[R[0]], share = cnt / (R[1] - R[0] + 1); on = cnt > 0;
        if (on) { color = M.evColor(rangeEv(vn, R[0], R[1])); w = .8 + 5 * share; op = .45 + .55 * share; }
      } else {
        const a = vn.live[A] > 0, b = vn.live[B] > 0; on = a || b;
        if (a && b) { color = 'var(--m-fg)'; w = 1.5; op = .5; } else if (b) { color = C_ADD; w = 2.6; } else if (a) { color = C_GONE; w = 1.7; dash = '4 3'; }
      }
      vn.eon = on; vn.ec = color; vn.ew = w; vn.eo = op; vn.ed = dash;
    }
    // 2. involvement, bottom-up (pre-order reversed = children first)
    for (let j = nodes.length - 1; j >= 0; j--) {
      const vn = nodes[j];
      if (vn.kind === 'chain' || vn.kind === 'other') {
        vn.inv = mode === 'instant' ? vn.per[T] > 0 : mode === 'range' ? vn.perCum[R[1] + 1] - vn.perCum[R[0]] > 0 : vn.per[A] > 0 || vn.per[B] > 0;
      } else if (vn.depth && (vn.eon || (mode === 'instant' && vn.other[T] > 0))) vn.inv = true;
      if (vn.inv && vn.parent) vn.parent.inv = true;
    }
    const sec = mode === 'instant' ? secPairs(T) : [];
    sec.forEach(o => { let x = o.bn; while (x && !x.inv) { x.inv = true; x = x.parent; } });
    // 3. emphasis: hover path > (focus relatives × search matches); chain isolation dims whole blocks
    for (let j = 0; j < nodes.length; j++) {
      const vn = nodes[j];
      vn.f = hov ? (hov.has(vn) ? 1 : .22) : (foc && !foc.has(vn) ? .3 : 1) * (mat && !mat.has(vn) ? .28 : 1);
    }
    const chainVisible = st.chain && md.blocks.some(b => b.id === st.chain);
    md.blocks.forEach(b => ss(b.g, 'opacity', st.chain ? (b.id === st.chain || (!chainVisible && b.other) ? '1' : '0.22') : '1'));
    const focusNode = st.focus ? md.keyNode.get(st.focus) : null;
    // 4. apply
    const ghostOp = opt.ghost ? .42 : 0, idleOp = opt.ghost ? .42 : .16;
    for (let j = 0; j < nodes.length; j++) {
      const vn = nodes[j];
      if (vn.eEdge) {
        let on = vn.eon, color = vn.ec, w = vn.ew, op = vn.eo, dash = vn.ed;
        const onPath = hov && hov.has(vn) && hov.has(vn.parent);
        if (onPath && vn.live[hi] > 0) { on = true; color = M.evColor(vn.evAt[hi]); w = 2.6; op = 1; dash = null; }
        if (!on) { color = 'var(--m-muted)'; w = 1; op = ghostOp; dash = '2 3'; }
        const ef = hov ? (onPath ? 1 : .12) : Math.min(vn.f, vn.parent.f);
        ss(vn.eEdge, 'stroke', color); sa(vn.eEdge, 'stroke-width', w.toFixed(2)); sa(vn.eEdge, 'opacity', (op * ef).toFixed(3)); ss(vn.eEdge, 'strokeDasharray', dash);
        const layer = on ? 1 : 0;
        if (vn.eLayer !== layer) { (layer ? vn.b.gLive : vn.b.gGhost).appendChild(vn.eEdge); vn.eLayer = layer; }
      }
      const nop = (vn.inv ? 1 : idleOp) * vn.f;
      sa(vn.eNode, 'opacity', nop.toFixed(3));
      if (vn.eLab) sa(vn.eLab, 'opacity', Math.max(nop, .5 * vn.f).toFixed(3));
      if (vn.eBar) sa(vn.eBar, 'opacity', Math.max(.25, vn.f).toFixed(3));
      // selection ring: pinned focus (blue) wins over search match (yellow, as in the report)
      if (vn.eSel) {
        if (focusNode === vn) { ss(vn.eSel, 'stroke', C_SEL); sa(vn.eSel, 'stroke-width', '2.4'); sa(vn.eSel, 'opacity', '1'); }
        else if (mat && mat.has(vn)) { ss(vn.eSel, 'stroke', C_MATCH); sa(vn.eSel, 'stroke-width', '3'); sa(vn.eSel, 'opacity', '1'); }
        else sa(vn.eSel, 'opacity', '0');
      }
      if (vn.depth) badge(vn, mode, T, A, B, R);
      else rootState(vn, mode, T, A, B, R);
    }
    // 5. re-parented at t: dashed amber link from the blocker actually waited on (instant only, ≤ 20)
    drawSecondary(sec, hov);
    // 6. cursors + header + texts
    const xs = g.xs;
    sa(g.tBand, 'x', xs.left(T).toFixed(1)); sa(g.tBand, 'width', Math.max(2, xs.step).toFixed(1));
    sa(g.tLine, 'x1', xs(T).toFixed(1)); sa(g.tLine, 'x2', xs(T).toFixed(1));
    sa(g.hT, 'd', `M${xs(T).toFixed(1)},31l-4,-6h8z`); sa(g.hTl, 'x', clampX(xs(T), 26)); stx(g.hTl, fmt(T));
    const hasC = st.compare != null;
    sa(g.cLine, 'opacity', hasC ? '1' : '0'); sa(g.hC, 'opacity', hasC ? '1' : '0'); sa(g.hCl, 'opacity', hasC ? '1' : '0');
    if (hasC) {
      const cx = xs(st.compare).toFixed(1);
      sa(g.cLine, 'x1', cx); sa(g.cLine, 'x2', cx); sa(g.hC, 'd', `M${cx},31l-4,-6h8z`);
      const near = Math.abs(xs(st.compare) - xs(T)) < 56;
      sa(g.hCl, 'x', clampX(xs(st.compare), 26)); sa(g.hCl, 'y', near ? '20' : '10'); stx(g.hCl, fmt(st.compare));
    }
    if (st.range) {
      const r0 = Math.max(0, Math.min(N - 1, st.range[0])), r1 = Math.max(r0, Math.min(N - 1, st.range[1]));
      sa(g.rangeR, 'x', xs.left(r0).toFixed(1)); sa(g.rangeR, 'width', (xs.right(r1) - xs.left(r0)).toFixed(1)); sa(g.rangeR, 'opacity', mode === 'range' ? '.13' : '.07');
    }
    else sa(g.rangeR, 'opacity', '0');
    if (st.hover && st.hover.i != null) { const hx = xs(st.hover.i).toFixed(1); sa(g.hLine, 'x1', hx); sa(g.hLine, 'x2', hx); sa(g.hLine, 'opacity', '.35'); }
    else sa(g.hLine, 'opacity', '0');
    texts(mode, T, A, B, R);
    const dt = performance.now() - t0;
    perf.restyle = dt; perf.restyles++; if (perf.restyles > 1) perf.restyleMax = Math.max(perf.restyleMax, dt);
  }
  const clampX = (x, half) => Math.max(V.TX0 + half, Math.min(V.TX1 - half, x)).toFixed(1);

  function badge(vn, mode, T, A, B, R) {
    let txt = '', strong = false;
    const n = vn.members.length;
    if (mode === 'range') { const tot = vn.cum[R[1] + 1] - vn.cum[R[0]]; txt = tot ? '≈' + dur(tot * STEP) : ''; strong = !!tot; }
    else if (mode === 'compare') { if (n > 1 || vn.kind === 'fold') { txt = vn.live[A] + '→' + vn.live[B]; strong = vn.live[A] !== vn.live[B]; } }
    else if (n > 1 || vn.kind === 'fold') { txt = vn.live[T] + '/' + n; strong = vn.live[T] > 0; }
    else if (vn.both) { const h = M.childrenAt(T, vn.k).length; if (h) { txt = 'holds ' + LX.subtree(T, vn.k).size; strong = true; } }
    stx(vn.eBadge, txt); sa(vn.eBadge, 'class', strong ? 'cnt' : 'cnt muted');
  }

  function rootState(vn, mode, T, A, B, R) {
    const c = vn.c;
    let l2 = '';
    if (!c) {   // remainder
      l2 = mode === 'range' ? `≈${dur((vn.perCum[R[1] + 1] - vn.perCum[R[0]]) * STEP)} in range` : mode === 'compare' ? `${vn.per[A]} → ${vn.per[B]} waiting` : `${vn.per[T]} waiting now · ≈${dur(vn.b.other.rows * STEP)} total`;
    } else {
      const hk = holderAt(c, T);
      if (mode === 'range') {
        let pk = 0; for (let i = R[0]; i <= R[1]; i++) pk = Math.max(pk, vn.per[i]);
        const tot = vn.perCum[R[1] + 1] - vn.perCum[R[0]];
        l2 = tot ? `≈${dur(tot * STEP)} in range · peak ${pk}` : 'nothing blocked in range';
      } else if (mode === 'compare') {
        if (c.handoff) { const ha = holderAt(c, A), hb = holderAt(c, B); l2 = `${vn.per[A]} → ${vn.per[B]} waiting` + (ha !== hb ? ` · holder ${ha ? sid(ha) : '–'} → ${hb ? sid(hb) : '–'}` : ''); }
        else l2 = `${vn.per[A]} → ${vn.per[B]} waiting`;
      } else {
        const n = vn.per[T], a = vn.act[T];
        if (!n && !a) l2 = vn.kind === 'chain' ? `${c.members.length} sessions · not blocking now` : 'not blocking at this sample';
        else {
          const act = a ? ACT_TXT[ACTK[a - 1]] : '';
          l2 = (c.handoff && hk ? `holder ${sid(hk)} · ` : '') + `${n} waiting` + (act ? ' · ' + act : '');
        }
      }
      // ring: activity at t (instant / compare) or the share over the range
      let shares = null;
      if (mode === 'range') {
        const tot = ACTK.reduce((s, _, j) => s + vn.actCum[j][R[1] + 1] - vn.actCum[j][R[0]], 0);
        if (tot) { shares = {}; ACTK.forEach((k, j) => { shares[k] = (vn.actCum[j][R[1] + 1] - vn.actCum[j][R[0]]) / tot; }); }
      } else { const a = vn.act[T]; if (a) { shares = {}; shares[ACTK[a - 1]] = 1; } }
      setRing(vn, shares);
    }
    if (vn.eL2._full !== l2) { vn.eL2._full = l2; stx(vn.eL2, fit(l2, vn.l2w, FS())); }
  }
  function setRing(vn, shares) {
    const C = vn.ringC; let off = 0;
    ACTK.forEach((k, j) => {
      const e = vn.ring[j], s = shares ? shares[k] || 0 : 0;
      if (s <= 0) { sa(e, 'stroke-dasharray', `0 ${C.toFixed(1)}`); return; }
      sa(e, 'stroke-dasharray', `${(s * C).toFixed(2)} ${C.toFixed(1)}`); sa(e, 'stroke-dashoffset', (-off * C).toFixed(2)); off += s;
    });
    sa(vn.ringBase, 'opacity', shares ? '0' : '.6');
  }

  // waiters seen at T on a drawn blocker other than their tree parent (outside convoy hubs), ≤ SEC_MAX
  function secPairs(T) {
    const out = [], seen = new Set();
    for (const vn of MD.nodes) {
      if (out.length >= SEC_MAX) break;
      if (!vn.depth || !vn.other || !vn.other[T] || vn.parent.kind === 'hub' || vn.kind === 'fold') continue;
      const by = new Map();
      vn.members.forEach(k => { const r = M.at[T].get(k); if (r && r.bk !== vn.parent.k) { const bn = MD.keyNode.get(r.bk); if (bn && bn !== vn && bn !== vn.parent && bn.kind !== 'other') by.set(bn, (by.get(bn) || 0) + 1); } });
      by.forEach((cnt, bn) => { const key = bn.n + '>' + vn.n; if (out.length < SEC_MAX && !seen.has(key)) { seen.add(key); out.push({ bn, vn, cnt }); } });
    }
    return out;
  }
  function drawSecondary(sec, hov) {
    const gS = V.gSec; gS.textContent = '';
    sec.forEach(({ bn, vn }) => {
      const x0 = bn.x + (bn.depth ? 5 : bn.rd + 2), x1 = vn.x - (vn.r || 4) - 2, bend = Math.max(30, Math.abs(vn.y - bn.y) * .35);
      const op = hov ? (hov.has(vn) && hov.has(bn) ? .95 : .15) : Math.min(vn.f, bn.f) * .9;
      el('path', { d: `M${x0.toFixed(1)},${bn.y}C${(x0 + bend).toFixed(1)},${bn.y} ${(x1 - bend).toFixed(1)},${vn.y} ${x1.toFixed(1)},${vn.y}`, fill: 'none', stroke: C_CMP, 'stroke-width': 1.3, 'stroke-dasharray': '3 2.5', opacity: op.toFixed(2) }, gS);
    });
  }

  function texts(mode, T, A, B, R) {
    const md = MD;
    const live = md.blocks.filter(b => b.c && b.c.per[T] > 0).length;
    const oth = md.F.other ? md.F.other.per[T] : 0;
    stx(roEl, `${fmt(T)} · ${M.perSampleWaiters[T]} waiting · ${live} of ${md.blocks.filter(b => b.c).length} chains live` + (oth ? ` (+${oth} in “+more”)` : ''));
    let h = '';
    const fall = opt.mode !== 'auto' && opt.mode !== mode;
    if (fall) h += `<span>${opt.mode === 'range' ? 'Range needs a brushed range (drag in the overview)' : 'Compare needs a second sample (shift-click a sample)'} — showing the instant. </span>`;
    if (mode === 'instant') {
      h += `<b>Instant</b> ${fmt(T)} — solid edges were waiting at this sample (colour = event); dashed = seen at other samples only. Positions never move: step with ←/→ or ▶.`;
    } else if (mode === 'range') {
      let tot = 0; for (let i = R[0]; i <= R[1]; i++) tot += M.perSampleWaiters[i];
      h += `<b>Range</b> ${fmt(R[0])}–${fmt(R[1])} (${R[1] - R[0] + 1} samples, ≈${dur(tot * STEP)} blocked session-time, sample estimate) — edge width = share of samples the edge was seen; badges = totals in range. <a href="#" data-act="range">clear range</a>`;
    } else {
      h += compareSummary(A, B);
    }
    if (noteEl._h !== h) { noteEl._h = h; noteEl.innerHTML = h; }
  }

  function compareSummary(A, B) {
    const ea = new Set(), eb = new Set();
    M.at[A].forEach((r, k) => ea.add(k + '>' + r.bk)); M.at[B].forEach((r, k) => eb.add(k + '>' + r.bk));
    let add = 0, gone = 0, same = 0; eb.forEach(e => { if (ea.has(e)) same++; else add++; }); ea.forEach(e => { if (!eb.has(e)) gone++; });
    const ch = [];
    MD.blocks.forEach(b => {
      const c = b.c; if (!c) return;
      if (c.handoff) { const ha = holderAt(c, A), hb = holderAt(c, B); if (ha !== hb) ch.push(`⇄ ${esc(c.u.obj)} ${ha ? esc(sid(ha)) : '–'} → ${hb ? esc(sid(hb)) : '–'}`); }
      else { const rk = c.holders[0], a = M.childrenAt(A, rk).length > 0, b2 = M.childrenAt(B, rk).length > 0; if (a !== b2) ch.push(`◆${esc(sid(rk))} ${b2 ? 'started' : 'no longer seen'} blocking`); }
    });
    const k = V && V.narrow ? 2 : 4;
    return `<b>Compare</b> ${fmt(A)} → ${fmt(B)}: <span class="add">+${add} new</span> / <span class="gone">−${gone} gone</span> waiter→blocker edges, ${same} unchanged` +
      ` · holders changed: ${ch.length ? ch.slice(0, k).join(', ') + (ch.length > k ? ` +${ch.length - k} more` : '') : 'none'}` +
      ` · gone ≠ proof of release · <a href="#" data-act="compare">clear</a>`;
  }

  // ---------- events: one delegated listener set per body SVG ----------
  let lastHover = null;
  function setHover(h) {
    const key = h ? h.k + '@' + h.i : null;
    if (key === lastHover) return; lastHover = key;
    BUS.set({ hover: h }, 'graph');
  }
  function xToI(e) {
    const rc = V.svg.getBoundingClientRect(), x = (e.clientX - rc.left) * (V.W / rc.width);
    const xs = V.xs, t0 = M.T[0] - STEP / 2, t1 = M.T[N - 1] + STEP / 2;
    return nearestI(t0 + (x - xs.x0) * (t1 - t0) / (xs.x1 - xs.x0));
  }
  function repKey(vn, i) {
    if (vn.k) return vn.k;
    if (vn.c && (vn.kind === 'hub' || vn.kind === 'chain')) return holderAt(vn.c, i) || null;
    if (vn.kind === 'other') return null;
    for (const k of vn.members) { const r = M.at[i].get(k); if (r && (!vn.parent || r.bk === vn.parent.k || vn.parent.kind === 'hub')) return k; }
    for (const k of vn.members) if (M.at[i].has(k)) return k;
    return vn.members[0] || null;
  }
  function wire(s) {
    s.addEventListener('mousedown', e => { if (e.shiftKey) e.preventDefault(); });
    s.addEventListener('mousemove', e => {
      const tg = e.target.closest ? e.target.closest('[data-r]') : null;
      if (!tg) { hideTip(); setHover(null); return; }
      const role = tg.getAttribute('data-r'), vn = MD.nodes[+tg.getAttribute('data-n')];
      if (role === 'time') { const i = xToI(e); showTip(e, `<b>${fmt(i)}</b> · ${M.perSampleWaiters[i]} waiting<br><span style="opacity:.8">click: select sample · shift-click: compare</span>`); setHover(null); return; }
      if (!vn) { hideTip(); return; }
      if (role === 'bar') { const i = xToI(e); showTip(e, barTip(vn, i)); const k = repKey(vn, i); setHover(k ? { k, i } : null); return; }
      if (role === 'tog') { showTip(e, vn.kind === 'chain' ? 'Expand this chain into its tree' : 'Collapse this chain to one row'); return; }
      showTip(e, nodeTip(vn, role));
      const k = repKey(vn, st.t); setHover(k ? { k, i: st.t } : null);
    });
    s.addEventListener('mouseleave', () => { hideTip(); setHover(null); });
    s.addEventListener('click', e => {
      const tg = e.target.closest ? e.target.closest('[data-r]') : null; if (!tg) return;
      const role = tg.getAttribute('data-r'), vn = MD.nodes[+tg.getAttribute('data-n')];
      if (role === 'bar' || role === 'time') {
        const i = xToI(e);
        if (e.shiftKey) BUS.set({ compare: st.compare === i ? null : i }, 'graph'); else BUS.set({ t: i }, 'graph');
        return;
      }
      if (!vn) return;
      hideTip();
      if (role === 'tog') { BUS.toggle('collapsed', vn.c.id, 'graph'); return; }
      if (role === 'lab') { BUS.set({ chain: st.chain === vn.c.id ? null : vn.c.id }, 'graph'); return; }
      if (vn.kind === 'group') BUS.toggle('expanded', vn.id, 'graph');
      else if (vn.kind === 'fold') { if (opt.depth < 5) { opt.depth = 5; depthSel.value = '5'; MD = null; render(); } }
      else if (vn.kind === 'sess' || vn.kind === 'root') BUS.set({ focus: st.focus === vn.k ? null : vn.k }, 'graph');
      else if (vn.c) BUS.set({ chain: st.chain === vn.c.id ? null : vn.c.id }, 'graph');
    });
  }
  function showTip(e, html) {
    if (tipEl._h !== html) { tipEl._h = html; tipEl.innerHTML = html; }
    tipEl.style.display = 'block';
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    let lx = e.clientX + 14, ly = e.clientY + 14;
    if (lx + w > innerWidth - 8) lx = e.clientX - w - 14;
    if (ly + h > innerHeight - 8) ly = e.clientY - h - 14;
    tipEl.style.left = Math.max(4, lx) + 'px'; tipEl.style.top = Math.max(4, ly) + 'px';
  }
  function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

  // ---------- tooltips ----------
  function who(vn) {
    if (vn.kind === 'hub') return `the ⇄ ${esc(vn.c.u.obj)} holders (convoy)`;
    if (vn.kind === 'root' || vn.kind === 'sess') { const s = M.sessions.get(vn.k) || {}; return `${esc(sid(vn.k))} ${esc(s.anon ? '(not sampled)' : s.ma)}`; }
    return esc(vn.full || vn.id);
  }
  const pathTxt = (i, k) => LX.pathUp(i, k).map(x => esc(sid(x))).join(' → ');
  function barTip(vn, i) {
    if (vn.kind === 'chain' || vn.kind === 'other') {
      let h = `<b>${fmt(i)}</b> · ${esc(vn.full)}<br>${vn.per[i]} waiting at this sample (peak ${vn.perMax})`;
      if (vn.kind === 'other') h += `<br>${vn.b.other.chains.length} chains beyond the ${MAXCHAINS} busiest, summed`;
      else { const hk = holderAt(vn.c, i), a = hk ? M.activityAt(i, hk) : null; if (hk && vn.per[i]) h += `<br>holder ${esc(sid(hk))}: ${esc(a ? (a.kind === 'unknown' ? 'not seen in ASH' : a.text) : '')}`; }
      return h + `<br><span style="opacity:.8">click: select sample · shift-click: compare</span>`;
    }
    const n = vn.members.length, p = vn.parent;
    const head = vn.kind === 'fold' ? `${n} deeper session(s) below ${who(p)}` : `${esc(vn.kind === 'group' ? '×' + n + ' ' + (vn.others ? 'other waiters' : vn.ma) : vn.full)} → ${who(p)}`;
    let h = `<b>${fmt(i)}</b><br>${head}<br>`;
    const v = vn.live[i];
    if (v) {
      h += `${n > 1 ? `${v} of ${n} waiting` : 'waiting'}${vn.kind === 'fold' ? '' : ' on it'} · ${esc(vn.evAt[i] || '')}`;
      const k = vn.members.find(x => { const r = M.at[i].get(x); return r && (vn.kind === 'fold' || p.kind === 'hub' || r.bk === p.k); });
      const r = k ? M.at[i].get(k) : null;
      if (r) { const rt = resText(r); if (rt) h += `<br>resource ${esc(rt)}`; if (p.kind === 'hub' || vn.kind === 'fold') h += `<br>path ${pathTxt(i, k)}`; }
    } else h += 'not observed on this edge at this sample';
    if (vn.other[i]) h += `<br><span style="color:${C_CMP}">${vn.other[i]} waiting on another blocker</span>`;
    if (vn.fi >= 0) {
      const seen = vn.on[N];
      h += `<br>seen ${fmt(vn.fi)} – ${fmt(vn.li)} (${seen} sample${seen === 1 ? '' : 's'}) · ≈${dur(vn.cum[N] * STEP)} blocked (sample estimate)`;
      if (vn.fi === 0) h += '<br>already waiting when the window opened';
      if (vn.li === N - 1) h += '<br>still observed at the last sample';
    }
    return h + `<br><span style="opacity:.8">gaps = not observed blocked in that sample · click: select · shift-click: compare</span>`;
  }
  function nodeTip(vn, role) {
    const T = st.t, c = vn.c;
    if (vn.kind === 'other') {
      const o = vn.b.other;
      return `<b>+${o.chains.length} more chains</b> beyond the ${MAXCHAINS} busiest · ≈${dur(o.rows * STEP)} blocked<br>` +
        o.chains.slice(0, 6).map(x => `${esc(x.label)} · ≈${dur(x.sessionMs)}`).join('<br>') + (o.chains.length > 6 ? '<br>…' : '') +
        `<br>at ${fmt(T)}: ${vn.per[T]} waiting in them`;
    }
    if (vn.kind === 'root' || vn.kind === 'hub' || vn.kind === 'chain') {
      const hk = holderAt(c, T), a = hk ? M.activityAt(T, hk) : null;
      const n = c.involved || 1, mix = ACTK.filter(k => c.act[k]).map(k => `${{ cpu: 'CPU', io: 'I/O', wait: 'waiting', unknown: 'not seen in ASH' }[k]} ${Math.round(100 * c.act[k] / n)}%`).join(' · ');
      let h;
      if (c.handoff) h = `<b>⇄ convoy on ${esc(c.u.obj)}</b>${vn.kind === 'chain' ? ' (collapsed)' : ''}<br>${c.holders.length} holders took turns (${c.u.handoffs} holder changes); waiters re-parent at each hand-off — drawn as one hub`;
      else { const s = M.sessions.get(c.holders[0]) || {}; h = `<b>◆ ${esc(sid(c.holders[0]))} · ${esc(c.u.ma)}</b> ${esc(s.user || '')}${vn.kind === 'chain' ? ' (collapsed)' : ''}<br>root holder of ${c.members.length - 1} session(s)`; }
      h += `<br>≈${dur(c.sessionMs)} blocked session-time (sample estimate) · peak ${c.peak} · ${fmt(c.f)}${c.f === 0 ? ' (at window start)' : ''} → ${fmt(c.l)}${c.l === N - 1 ? ' (still at window end)' : ''}`;
      h += `<br>at ${fmt(T)}: ` + (c.per[T] ? `${c.per[T]} waiting` + (hk ? ` · holder ${esc(sid(hk))} ${esc(a ? (a.kind === 'unknown' ? 'not seen in ASH' : a.text) : '')}` : '') : 'nothing waiting in this chain');
      if (mix) h += `<br>holder evidence over the chain: ${mix}`;
      if (c.idleSuspect) h += `<br><span style="color:${C_CMP}">⚠ holder not seen active in most samples — idle-in-transaction suspect (not proof)</span>`;
      h += `<br><span style="opacity:.8">${role === 'lab' ? 'click: isolate this chain (again: show all)' : vn.kind === 'root' ? 'click: pin this session · click the label: isolate chain' : 'click: isolate this chain'}${vn.kind === 'chain' ? ' · ▸ expands it' : ''}</span>`;
      return h;
    }
    if (vn.kind === 'group') {
      const live = vn.live[T];
      return `<b>×${vn.members.length} ${esc(vn.others ? 'other waiters' : vn.ma)}</b>${vn.ev ? ' · ' + esc(vn.ev) : ''}<br>similar waiters on ${who(vn.parent)}` +
        `<br>at ${fmt(T)}: ${live} of ${vn.members.length} waiting on it${vn.other[T] ? `, ${vn.other[T]} on another blocker` : ''}` +
        `<br>≈${dur(vn.cum[N] * STEP)} blocked on this edge (sample estimate)` +
        `<br>SIDs ${vn.members.slice(0, 12).map(k => esc(sid(k))).join(', ')}${vn.members.length > 12 ? ' …' : ''}<br><span style="opacity:.8">Click to expand into ${vn.members.length} sessions</span>`;
    }
    if (vn.kind === 'fold') {
      return `<b>⋯ ${vn.members.length} deeper session(s)</b> below ${who(vn.parent)}<br>` +
        vn.deep.slice(0, 10).map(x => esc(x.kind === 'group' ? `×${x.members.length} ${x.ma}` : sid(x.k) + ' ' + (x.ma || ''))).join('<br>') + (vn.deep.length > 10 ? '<br>…' : '') +
        `<br>at ${fmt(T)}: ${vn.live[T]} of them waiting` + (opt.depth < 5 ? `<br><span style="opacity:.8">Click to show 5 depth columns</span>` : '');
    }
    // single session
    const k = vn.k, s = M.sessions.get(k) || {}, o = LX.info.get(k) || {};
    let h = `<b>${esc(sid(k))} · ${esc(s.anon ? '(not sampled)' : s.ma)}</b> ${esc(s.user || '')}<br>${vn.both ? 'blocks &amp; waits' : 'waiter'} · chain ${esc(c ? c.label : '')}`;
    const r = M.at[T].get(k);
    if (r) h += `<br>at ${fmt(T)}: waiting on ${esc(sid(r.bk))} · ${esc(r.ev)}${r.bk !== (vn.parent.k || '') && vn.parent.kind !== 'hub' ? ' <span style="color:' + C_CMP + '">(not its usual blocker)</span>' : ''}<br>path ${pathTxt(T, k)}`;
    const held = M.childrenAt(T, k).length;
    if (held) { const a = M.activityAt(T, k); h += `<br>at ${fmt(T)}: holding ${LX.subtree(T, k).size} session(s)${a && !r ? ' · ' + esc(a.kind === 'unknown' ? 'not seen in ASH' : a.text) : ''}`; }
    if (!r && !held) h += `<br>at ${fmt(T)}: not blocked and not blocking at this sample`;
    const eps = LX.waitEpisodes ? LX.waitEpisodes(k) : [];
    const cur = eps.find(e => e.f <= T && T <= e.l);
    if (cur && r) h += `<br>in this wait since ${fmt(cur.f)}${cur.startOpen ? ' (already at window start)' : ''} · observed ≥ ${dur((T - cur.f + 1) * STEP)}`;
    if (eps.length) {
      const lg = eps.reduce((a, e) => (e.l - e.f > a.l - a.f ? e : a), eps[0]);
      h += `<br>${eps.length} wait episode${eps.length > 1 ? 's' : ''} · longest observed ≥ ${dur((lg.l - lg.f + 1) * STEP)} (${fmt(lg.f)} – ${fmt(lg.l)})`;
    }
    if (o.n) h += `<br>waited in ${o.n} sample(s) · ≈${dur(o.n * STEP)} (sample estimate)`;
    return h + `<br><span style="opacity:.8">click: pin this session</span>`;
  }

  window.LV = window.LV || {};
  window.LV.graph = { mount, _perf: perf, _opt: opt, _model: () => MD, _view: () => V };
})();
