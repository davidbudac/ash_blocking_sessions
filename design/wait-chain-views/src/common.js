// Shared model + SVG helpers for the "wait chains over time" idea mockups.
// Everything is computed from the real demo fixture (window.ASH_ROWS).
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';

  // ---------- colors ----------
  const WC = {
    'CPU': '#4F8A2D', 'Scheduler': '#A0BC4D', 'User I/O': '#1F77B4', 'System I/O': '#16548A',
    'Concurrency': '#8B2C2C', 'Application': '#C8001E', 'Commit': '#E78F37', 'Configuration': '#7E398E',
    'Administrative': '#D63384', 'Network': '#A0522D', 'Cluster': '#D4AC0D', 'Queueing': '#F9E79F', 'Other': '#C0A0C0'
  };
  const EV = {
    'enq: TX - row lock contention': '#C8001E', 'enq: TM - contention': '#E8513A',
    'enq: TX - allocate ITL entry': '#7E398E', 'buffer busy waits': '#8B2C2C',
    'library cache lock': '#B05A5A', 'library cache pin': '#C97B7B',
    'gc buffer busy acquire': '#D4AC0D', 'read by other session': '#85C1E9',
    'db file sequential read': '#1F77B4', 'db file scattered read': '#4A90C7', 'CPU': '#4F8A2D',
    'enq: UL - contention': '#F0606F', 'enq: TX - index contention': '#D35400', 'log file sync': '#E78F37',
    'row cache lock': '#9C4040', 'cursor: pin S wait on X': '#5C1A1A', 'latch: cache buffers chains': '#A84343',
    'gc buffer busy release': '#B7950B', 'gc cr request': '#F1C40F'
  };
  // Categorical identity palette for root blockers (distinct from the wait-class reds).
  const ROOT_PALETTE = ['#2f6db5', '#9a6324', '#2a9d8f', '#8e5bb5', '#c4495f', '#6a8d2f', '#b38a1e', '#4a5a6a', '#d66fa5', '#3fa7c9'];
  // Blocker activity colors (what the lock HOLDER was doing at a sample).
  const ACT = { cpu: '#4F8A2D', io: '#1F77B4', wait: '#C8001E', unknown: '#9aa5b1' };
  const MINOR_GREY = '#8d98a6';
  const shortEv = ev => String(ev || '').replace(/^enq: /, '').replace(/ - contention$/, '').replace(/ contention$/, '').replace(' - ', ' ');

  // ---------- dataset ----------
  // '#stress' in the URL swaps the demo fixture for the synthetic scale-test window (stress.js):
  // ~210 concurrent waiters at peak, 115 roots, depth 5, convoy re-parenting, RAC, a cycle.
  const DATASET = /stress/i.test(location.hash) && typeof window.ASH_STRESS === 'function' ? 'stress' : 'demo';
  if (DATASET === 'stress') { const st = window.ASH_STRESS(); window.ASH_META = st.meta; window.ASH_ROWS = st.rows; }

  // ---------- model ----------
  const rows = (window.ASH_ROWS || []).map(r => Object.assign({}, r));
  const tms = s => Date.parse(s + 'Z');               // fixture times are zone-less; treat as UTC
  const key = (inst, sid) => inst + ':' + sid;
  rows.forEach(r => { r.tm = tms(r.t); r.k = key(r.inst, r.sid); r.bk = key(r.bInst, r.bSid); });
  const T = [...new Set(rows.map(r => r.tm))].sort((a, b) => a - b);
  const STEP = 10000;
  const idx = new Map(T.map((t, i) => [t, i]));
  rows.forEach(r => { r.i = idx.get(r.tm); });

  const at = T.map(() => new Map());                  // sample i -> Map(waiterKey -> row)
  rows.forEach(r => at[r.i].set(r.k, r));
  // Per-sample indexes (built once): children of each blocker, and the first waiter row that
  // references each blocker (carries the holder's b* enrichment for that sample).
  const kids = T.map(() => new Map()), refAt = T.map(() => new Map());
  rows.forEach(r => {
    const m = kids[r.i]; if (!m.has(r.bk)) m.set(r.bk, []); m.get(r.bk).push(r.k);
    if (!refAt[r.i].has(r.bk)) refAt[r.i].set(r.bk, r);
  });
  const parentAt = (i, k) => { const r = at[i].get(k); return r ? r.bk : null; };
  const rootMemo = T.map(() => new Map());
  function rootAt(i, k) {                              // per-sample root, cycle-guarded (cycle → the member reached last)
    const m = rootMemo[i]; if (m.has(k)) return m.get(k);
    let s = k, g = 0; const seen = new Set([k]);
    while (at[i].has(s) && g++ < 60) { const p = at[i].get(s).bk; if (seen.has(p)) break; seen.add(p); s = p; }
    m.set(k, s); return s;
  }
  function childrenAt(i, k) { return kids[i].get(k) || []; }
  const downMemo = T.map(() => new Map());
  function downAt(i, k, seen) {                        // transitive downstream waiter count (memoised per sample)
    if (!seen && downMemo[i].has(k)) return downMemo[i].get(k);
    const top = !seen; seen = seen || new Set([k]); let n = 0;
    for (const c of childrenAt(i, k)) { if (seen.has(c)) continue; seen.add(c); n += 1 + downAt(i, c, seen); }
    if (top) downMemo[i].set(k, n);
    return n;
  }
  function depthAt(i, k) { let d = 0, s = k; while (at[i].has(s) && d < 30) { s = at[i].get(s).bk; d++; } return d; }

  // Session identities (from waiter rows and from blocker enrichment).
  const sessions = new Map();
  function sess(k) { if (!sessions.has(k)) sessions.set(k, { k, sid: +k.split(':')[1], inst: +k.split(':')[0], waits: 0, blocks: 0 }); return sessions.get(k); }
  rows.forEach(r => {
    const w = sess(r.k); w.waits++; w.user = w.user || r.user; w.module = w.module || r.module; w.action = w.action || r.action; w.serial = r.serial;
    const b = sess(r.bk); b.blocks++; b.user = b.user || r.bUser; b.module = b.module || r.bMod; b.action = b.action || r.bAct; b.serial = b.serial || r.bSer;
  });
  // A holder ASH never sampled has no identity in the b* fields (typical for idle-in-transaction).
  sessions.forEach(s => {
    s.anon = !s.module;
    s.ma = s.anon ? '(not sampled)' : s.module + (s.action ? '/' + s.action : '');
    s.label = s.sid + ' · ' + s.ma;
  });

  // What was the lock holder doing at sample i? (evidence from the enriched b* fields
  // or, if the holder is itself a waiter at i, from its own row).
  function activityAt(i, k) {
    const own = at[i].get(k);
    if (own) return { kind: 'wait', ev: own.ev, wc: own.wc, text: 'itself blocked: ' + own.ev };
    const ref = refAt[i].get(k);
    if (!ref) return null;                            // not involved at this sample
    if (ref.bState === 'ON CPU') return { kind: 'cpu', text: 'ON CPU' + (ref.bSqlOp ? ' · ' + ref.bSqlOp : '') };
    if (ref.bState === 'WAITING') {
      const io = /read|write|I\/O/i.test(ref.bEv || '') || /I\/O/.test(ref.bWc || '');
      return { kind: io ? 'io' : 'wait', ev: ref.bEv, text: 'waiting: ' + ref.bEv };
    }
    return { kind: 'unknown', text: 'not in ASH (inactive → idle in transaction?)' };
  }

  // Root blockers = sessions that blocked someone and were never waiting themselves.
  const rootMap = new Map();
  rows.forEach(r => {
    const rk = rootAt(r.i, r.k);
    if (!rootMap.has(rk)) rootMap.set(rk, { k: rk, members: new Set(), per: T.map(() => 0), evs: new Map(), objs: new Map(), samples: 0 });
    const R = rootMap.get(rk); R.members.add(r.k); R.per[r.i]++; R.samples++;
    R.evs.set(r.ev, (R.evs.get(r.ev) || 0) + 1); R.objs.set(r.obj, (R.objs.get(r.obj) || 0) + 1);
  });
  const top = m => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const roots = [...rootMap.values()].map(R => {
    const s = sessions.get(R.k);
    const nz = R.per.map((v, i) => v ? i : -1).filter(i => i >= 0);
    return Object.assign(R, {
      sid: s.sid, user: s.user, anon: s.anon,
      // unidentified holder → label by what its waiters wait on (event · object)
      ma: s.anon ? `[${shortEv(top(R.evs))} · ${top(R.objs)}]` : s.ma,
      label: s.anon ? `${s.sid} · [${shortEv(top(R.evs))} · ${top(R.objs)}]` : s.label, ev: top(R.evs), obj: top(R.objs),
      first: nz[0], last: nz[nz.length - 1], peak: Math.max(...R.per), sessionMs: R.samples * STEP
    });
  }).sort((a, b) => b.samples - a.samples);
  // Resource of a root = dominant resource of its DIRECT waiters (HANDOFF shared block 5).
  // Buffer/gc waits key by object for grouping (hot blocks migrate).
  function resourceKey(r) {
    const ev = r.ev || '';
    if (/^enq: TX - row lock/.test(ev)) return 'TX|' + r.obj + (r.curFile != null ? '|' + r.curFile + '/' + r.curBlock + '/' + r.curRow : '');
    if (/^enq: TX/.test(ev)) return 'TX|' + r.obj + (r.curFile != null ? '|' + r.curFile + '/' + r.curBlock : '');
    if (/^enq: TM/.test(ev)) return 'TM|' + (r.obj || r.p2);
    if (/^enq: UL/.test(ev)) return 'UL|' + r.p2;
    if (/^enq: /.test(ev)) return ev + '|' + r.p2 + '|' + r.p3;
    if (/buffer busy|read by other|^gc /.test(ev)) return 'BLK|' + r.obj;
    if (/^library cache|^cursor: /.test(ev)) return 'LC|' + (r.bObj || r.obj);
    return ev + '|' + r.obj;
  }
  const dres = new Map();
  rows.forEach(r => { const rk = rootAt(r.i, r.k); if (r.bk !== rk) return;
    if (!dres.has(rk)) dres.set(rk, new Map()); const m = dres.get(rk), k = resourceKey(r); m.set(k, (m.get(k) || 0) + 1); });
  // Root groups (HANDOFF shared block 10): ≥ 3 roots on one resource = one group; 1–2 stay single.
  const byRes = new Map();
  roots.forEach(R => { R.res = dres.has(R.k) ? top(dres.get(R.k)) : 'ROOT|' + R.k; if (!byRes.has(R.res)) byRes.set(R.res, []); byRes.get(R.res).push(R); });
  const rootGroups = [];
  byRes.forEach((list, res) => (list.length >= 3 ? [list] : list.map(R => [R])).forEach(members => {
    rootGroups.push({ key: members.length > 1 ? res : members[0].k, res, members, sessionMs: members.reduce((a, R) => a + R.sessionMs, 0) });
  }));
  rootGroups.sort((a, b) => b.sessionMs - a.sessionMs);
  // Identity colours are ranked AFTER grouping, so a 40-holder convoy uses one palette slot;
  // the long tail shares a neutral grey (R.minor).
  rootGroups.forEach((G, n) => { G.rank = n; G.color = n < ROOT_PALETTE.length ? ROOT_PALETTE[n] : MINOR_GREY;
    G.members.forEach(R => { R.group = G; R.color = G.color; R.minor = n >= ROOT_PALETTE.length; }); });
  roots.forEach((R, n) => { R.rank = n; });
  const rootByKey = new Map(roots.map(R => [R.k, R]));

  const perSampleWaiters = T.map((_, i) => at[i].size);
  const peakI = perSampleWaiters.indexOf(Math.max(...perSampleWaiters));

  // ---------- formatting ----------
  const pad = n => String(n).padStart(2, '0');
  const fmt = t => { const d = new Date(t); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()); };
  const fmtHM = t => { const d = new Date(t); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
  const dur = ms => { const s = Math.round(ms / 1000); if (s < 60) return s + 's'; const m = Math.floor(s / 60); if (m < 60) return m + 'm' + (s % 60 ? ' ' + (s % 60) + 's' : ''); return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- SVG helpers ----------
  // el('rect', {x, y, width, height, class, fill}, parent) — `text` key sets textContent.
  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const a in (attrs || {})) {
      if (a === 'text') n.textContent = attrs[a];
      else if (attrs[a] != null) n.setAttribute(a, attrs[a]);
    }
    if (parent) parent.appendChild(n);
    return n;
  }
  // svg(host, w, h): responsive SVG (viewBox w×h, width 100%). Nominal width 760.
  function svg(host, w, h) {
    const s = el('svg', { viewBox: `0 0 ${w} ${h}`, class: 'mk', preserveAspectRatio: 'xMidYMin meet' });
    s.style.width = '100%'; s.style.height = 'auto'; s.style.display = 'block';
    host.appendChild(s); return s;
  }
  const lin = (d0, d1, r0, r1) => v => r0 + (v - d0) * (r1 - r0) / ((d1 - d0) || 1);
  // Time scale over the window, sample-centred: x(i) for sample index, xt(ms) for time.
  function timeScale(x0, x1) {
    const t0 = T[0] - STEP / 2, t1 = T[T.length - 1] + STEP / 2;
    const xt = lin(t0, t1, x0, x1);
    const x = i => xt(T[i]);
    x.t = xt; x.step = xt(t0 + STEP) - xt(t0); x.x0 = x0; x.x1 = x1;
    x.left = i => xt(T[i] - STEP / 2); x.right = i => xt(T[i] + STEP / 2);
    x.invert = px => { const t = t0 + (px - x0) * (t1 - t0) / (x1 - x0); let best = 0; T.forEach((v, j) => { if (Math.abs(v - t) < Math.abs(T[best] - t)) best = j; }); return best; };
    return x;
  }
  // Minute ticks + labels along y (with optional faint gridlines up to gridTop).
  function timeAxis(g, x, y, gridTop) {
    const t0 = T[0] - STEP / 2, t1 = T[T.length - 1] + STEP / 2;
    el('line', { x1: x.x0, x2: x.x1, y1: y, y2: y, class: 'axis' }, g);
    for (let t = Math.ceil(t0 / 60000) * 60000; t <= t1; t += 60000) {
      const px = x.t(t);
      if (gridTop != null) el('line', { x1: px, x2: px, y1: gridTop, y2: y, class: 'grid' }, g);
      el('line', { x1: px, x2: px, y1: y, y2: y + 4, class: 'axis' }, g);
      el('text', { x: px, y: y + 15, class: 'tick', 'text-anchor': 'middle', text: fmtHM(t) }, g);
    }
  }
  // Diagonal-hatch pattern (for "unknown / not in ASH"); returns url(#id).
  let patN = 0;
  function hatch(s, color, bg) {
    const id = 'h' + (++patN);
    const defs = s.querySelector('defs') || el('defs', {}, s);
    const p = el('pattern', { id, width: 5, height: 5, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    if (bg) el('rect', { width: 5, height: 5, fill: bg }, p);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 5, stroke: color, 'stroke-width': 2 }, p);
    return `url(#${id})`;
  }
  // Small legend row: items = [{color|fill, label, outline?}]
  function legend(g, x, y, items) {
    let cx = x;
    items.forEach(it => {
      el('rect', { x: cx, y: y - 8, width: 10, height: 10, rx: 2, fill: it.fill || it.color || 'none', stroke: it.outline || 'none', 'stroke-width': it.outline ? 1.5 : 0 }, g);
      const t = el('text', { x: cx + 14, y: y + 1, class: 'lg', text: it.label }, g);
      cx += 14 + (it.label.length * 5.6) + 14;
    });
    return cx;
  }

  // ---------- tooltip ----------
  let tipEl = null;
  function tip(node, html) {
    node.style.cursor = 'default';
    node.addEventListener('mousemove', e => {
      if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'mtip'; document.body.appendChild(tipEl); }
      tipEl.innerHTML = typeof html === 'function' ? html(e) : html; tipEl.style.display = 'block';
      const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
      let lx = e.clientX + 14, ly = e.clientY + 14;
      if (lx + w > innerWidth - 8) lx = e.clientX - w - 14;
      if (ly + h > innerHeight - 8) ly = e.clientY - h - 14;
      tipEl.style.left = lx + 'px'; tipEl.style.top = ly + 'px';
    });
    node.addEventListener('mouseleave', () => { if (tipEl) tipEl.style.display = 'none'; });
  }

  // ---------- registry + card rendering ----------
  // MOCK.add({ id:'m01', title, question, render(host, M), read:[...], better:[...], cost:[...],
  //            scores:{ value:1-3, effort:1-3, wild:1-3 }, group?, groupNote? })
  const defs = [];
  function dots(n) { return '●●●'.slice(0, n) + '○○○'.slice(0, 3 - n); }
  function renderCards(container, only) {
    let group = null;
    defs.filter(d => !only || only.includes(d.id)).sort((a, b) => a.id < b.id ? -1 : 1).forEach(d => {
      if (d.group && d.group !== group) {           // optional section heading, e.g. group: 'Even wilder'
        group = d.group;
        const h = document.createElement('h2'); h.className = 'group-head'; h.textContent = d.group; container.appendChild(h);
        if (d.groupNote) { const p = document.createElement('p'); p.innerHTML = d.groupNote; container.appendChild(p); }
      }
      const a = document.createElement('article'); a.className = 'idea'; a.id = d.id;
      const sc = d.scores || {};
      a.innerHTML =
        `<header><span class="num">${esc(d.id.replace(/^m/, ''))}</span><h2>${esc(d.title)}</h2>` +
        `<span class="scores"><span title="value to the DBA">value <b>${dots(sc.value || 0)}</b></span>` +
        `<span title="implementation effort">effort <b>${dots(sc.effort || 0)}</b></span>` +
        `<span title="how far from the current design">wild <b>${dots(sc.wild || 0)}</b></span></span></header>` +
        `<p class="q">${d.question}</p><div class="viz"></div>` +
        `<div class="notes">` +
        (d.read ? `<div><h4>How to read it</h4><ul>${d.read.map(x => `<li>${x}</li>`).join('')}</ul></div>` : '') +
        (d.better ? `<div><h4>What it adds</h4><ul>${d.better.map(x => `<li>${x}</li>`).join('')}</ul></div>` : '') +
        (d.cost ? `<div><h4>Costs / caveats</h4><ul>${d.cost.map(x => `<li>${x}</li>`).join('')}</ul></div>` : '') +
        `</div>`;
      container.appendChild(a);
      try { d.render(a.querySelector('.viz'), M); }
      catch (e) { a.querySelector('.viz').textContent = 'render error: ' + e.message; console.error(d.id, e); }
    });
  }

  const M = {
    rows, T, STEP, at, parentAt, rootAt, childrenAt, downAt, depthAt, sessions, activityAt,
    roots, rootByKey, rootGroups, resourceKey, perSampleWaiters, peakI, WC, EV, ROOT_PALETTE, ACT,
    fmt, fmtHM, dur, esc, el, svg, lin, timeScale, timeAxis, hatch, legend, tip,
    evColor: ev => EV[ev] || '#888', meta: window.ASH_META || {},
    // 'enq: TX - row lock contention' -> 'TX row lock'; 'enq: TM - contention' -> 'TM'
    shortEv, dataset: DATASET, MINOR_GREY
  };
  window.M = M;
  window.MOCK = { add: d => defs.push(d), renderCards, defs };
})();
