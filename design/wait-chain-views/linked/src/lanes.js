// Linked lanes (idea 04, expanded): today's session lanes with the dependencies drawn and the
// holder evidence filled in. Reads only LX (shared model) + BUS (shared selection).
//
// Rendering: one SVG string per render (innerHTML), so the stress set stays far below the
// 150 ms budget. Everything that changes on hover / focus / chain / search is a class toggle on
// lane groups (`.r`) and connector groups (`.cx`) — never a re-layout. t / compare / range /
// hover line are a tiny overlay repaint. Expanded / collapsed / zoom / width changes re-render.
(function () {
  'use strict';
  const M = window.M, LX = window.LX, BUS = window.BUS, LV = window.LV = window.LV || {};
  if (!M || !LX || !BUS) return;
  const N = M.T.length, STEP = M.STEP, st = BUS.state, esc = M.esc;
  const SEL = '#2980b9', AMBER = '#b9770e', BW = '#e67e22', HL = '#f1c40f';
  const AGE_FULL = 12;                       // samples until the age ramp reaches full colour (≈2 min)
  const MAX_CX = 8, FAN_MAX = 6, MAX_CHAINS = 24, UNSEEN_MIN = LX.TH.IDLE_MIN;
  const LH = 18, HH = 18, BH = 11, HB = 7, AXH = 30, MAX_H = 1000;
  const ACT_TXT = { cpu: 'ON CPU', io: 'waiting on I/O', wait: 'waiting', unknown: 'not seen in ASH (inactive or not sampled)' };
  const END_TXT = {
    released: 'released — holder no longer blocking at the next sample',
    left: 'left while the holder was still blocking — timeout / cancel?',
    acquired: 'acquired — became the holder at the next sample',
    'window-end': 'still waiting at the last sample of the window'
  };

  // ---------- lanes-only CSS (light + dark through the page tokens) ----------
  const css = `
.lnv{position:relative;min-width:0}
.lnv-legend{display:flex;flex-wrap:wrap;gap:3px 14px;font-size:11.5px;color:var(--m-muted);margin:0 0 4px}
.lnv-legend span.it{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.lnv-legend i{display:inline-block;width:13px;height:9px;border-radius:2px}
.lnv-legend b{color:var(--m-fg);font-weight:600}
.lnv-scroll{overflow-y:auto;overscroll-behavior:contain}
.lnv svg{display:block;font-family:var(--m-font);user-select:none;-webkit-user-select:none}
.lnv text{fill:var(--m-fg);font-size:11px}
.lnv text.mu{fill:var(--m-muted)}
.lnv text.sm{font-size:10px}
.lnv text.b{font-weight:600}
.lnv text.mono{font-family:var(--m-mono);font-size:9.5px}
.lnv text.wl{fill:#fff;font-family:var(--m-mono);font-size:9.5px}
.lnv text.halo{paint-order:stroke;stroke:var(--m-card);stroke-width:3px;stroke-linejoin:round}
.lnv .ink{stroke:var(--m-fg);fill:none}
.lnv .inkf{fill:var(--m-fg)}
.lnv .notch{stroke:var(--m-card);fill:none;stroke-width:1.6}
.lnv .grid{stroke:var(--m-line);fill:none}
.lnv .card{fill:var(--m-card);stroke:var(--m-line)}
.lnv .bwo{fill:none;stroke:var(--m-fg);stroke-width:1.6}
.lnv .hold{fill:none;stroke:var(--m-fg);stroke-width:1.1}
.lnv [data-act]{cursor:pointer}
.lnv .r .bg{fill:transparent}
.lnv .r.f-self .bg{fill:${SEL};fill-opacity:.13}
.lnv .r.h-self .bg{fill:var(--m-fg);fill-opacity:.07}
.lnv .mhl{display:none;fill:${HL};fill-opacity:.5}
.lnv .r.m-on .mhl{display:inline}
.lnv-main.has-match :is(.r,.cx,.rx):not(.m-on){opacity:.5}
.lnv-main.has-chain :is(.r,.cx,.rx):not(.c-on){opacity:.2}
.lnv-main.has-focus :is(.r,.cx,.rx):not(.f-on){opacity:.26}
.lnv-main.has-hover :is(.r,.cx,.rx):not(.h-on){opacity:.15}
.lnv-main.has-hover :is(.r,.cx,.rx).h-on{opacity:1}
.lnv-axis{cursor:crosshair}
.lnv .ctl-note{color:var(--m-muted)}
`;
  const styleEl = document.createElement('style'); styleEl.textContent = css; document.head.appendChild(styleEl);

  // ---------- text measurement (canvas: no layout thrash) ----------
  const mctx = document.createElement('canvas').getContext('2d');
  let FONT = 'sans-serif', MONO = 'monospace', lastFont = '';
  function fonts() {
    FONT = getComputedStyle(document.body).fontFamily || FONT;
    MONO = getComputedStyle(document.documentElement).getPropertyValue('--m-mono').trim() || MONO;
  }
  function tw(s, px, bold, mono) {
    const f = (bold ? '600 ' : '400 ') + (px || 11) + 'px ' + (mono ? MONO : FONT);
    if (f !== lastFont) { mctx.font = f; lastFont = f; }
    return mctx.measureText(s).width;
  }
  function fit(s, maxW, px, bold, mono) {
    if (maxW < 10) return '';
    if (tw(s, px, bold, mono) <= maxW) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tw(s.slice(0, m) + '…', px, bold, mono) <= maxW) lo = m; else hi = m - 1; }
    return lo ? s.slice(0, lo) + '…' : '';
  }
  const n1 = v => Math.round(v * 10) / 10;

  // ---------- session facts ----------
  const sess = k => M.sessions.get(k) || { sid: k, ma: '?', inst: 1, blocks: 0 };
  const sidTxt = LX.sidTxt;
  const isBlocker = k => (M.sessions.get(k) || {}).blocks > 0;
  const sqlTxt = id => (M.meta.sqlText && M.meta.sqlText[id]) || '';
  const resTxt = res => String(res || '').split('|').slice(1).join(' ');

  // Bars are wait episodes (LX.waitEpisodes): consecutive runs on one resource; execs > 1 = the SQL
  // was re-executed inside the episode (tick at each run start). LX.waitRuns stays per execution.
  const runsOf = k => LX.waitEpisodes(k);
  const runAt = (k, i) => { const rs = runsOf(k); for (let n = 0; n < rs.length; n++) if (rs[n].f <= i && rs[n].l >= i) return rs[n]; return null; };
  const maxRunCache = new Map();
  const maxRun = k => { if (!maxRunCache.has(k)) maxRunCache.set(k, runsOf(k).reduce((a, r) => Math.max(a, r.l - r.f + 1), 0)); return maxRunCache.get(k); };

  // What a lock holder was doing at sample i (null unless it blocks someone and is not waiting).
  function holdAt(i, k) {
    if (M.at[i].has(k)) return null;
    const ch = M.childrenAt(i, k); if (!ch.length) return null;
    const a = M.activityAt(i, k), ref = M.at[i].get(ch[0]), kind = a ? a.kind : 'unknown', seen = kind !== 'unknown';
    // b* SQL fields only exist when the holder's own ASH row was there (real data); never trust them otherwise
    return { kind, a, ref, n: ch.length, sql: seen ? ref.bSqlId : null, op: seen ? ref.bSqlOp : null, ev: seen ? ref.bEv : null };
  }
  const actText = h => h.kind === 'cpu' ? 'ON CPU' + (h.op ? ' · ' + h.op : '') : h.kind === 'unknown' ? ACT_TXT.unknown : (h.kind === 'io' ? 'waiting on I/O: ' : 'waiting: ') + (h.ev || '?');

  // ---------- time scale over [i0, i1], sample-centred ----------
  function scale(i0, i1, x0, x1) {
    const t0 = M.T[i0] - STEP / 2, t1 = M.T[i1] + STEP / 2, kx = (x1 - x0) / (t1 - t0);
    const xt = t => x0 + (t - t0) * kx;
    const s = i => xt(M.T[i]);
    s.left = i => xt(M.T[i] - STEP / 2); s.right = i => xt(M.T[i] + STEP / 2);
    s.step = STEP * kx; s.xt = xt; s.i0 = i0; s.i1 = i1; s.x0 = x0; s.x1 = x1; s.t0 = t0; s.t1 = t1;
    s.invert = px => {
      const t = t0 + (px - x0) / kx; let lo = i0, hi = i1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (M.T[m] < t) lo = m + 1; else hi = m; }
      if (lo > i0 && Math.abs(M.T[lo - 1] - t) <= Math.abs(M.T[lo] - t)) lo--;
      return lo;
    };
    return s;
  }
  function ticks(x) {
    const span = x.t1 - x.t0, w = x.x1 - x.x0;
    const cand = [10, 20, 30, 60, 120, 300, 600, 900, 1800, 3600].map(s => s * 1000);
    const iv = cand.find(c => w * c / span >= 64) || 3600000;
    const out = [];
    for (let t = Math.ceil(x.t0 / iv) * iv; t <= x.t1; t += iv) out.push(t);
    return { iv, out, fmt: iv >= 60000 ? M.fmtHM : M.fmt };
  }

  // ---------- view settings (presentation only; all selection lives in BUS) ----------
  const opt = { budget: 34, arrows: 'first', order: 'tree', zoom: false };
  let host = null, ctl = null, root = null, legendEl = null, axis = null, scroller = null, main = null, noteEl = null, tipEl = null;
  let V = null;                     // the current render
  const flags = { h: new Set(), hs: new Set(), f: new Set(), fs: new Set(), c: new Set(), m: new Set() };
  const perf = { render: 0, restyle: 0, elements: 0 };

  // ---------- rows ----------
  function ordered(n) {
    const out = [];
    const firstOf = m => m.members.reduce((a, k) => Math.min(a, (LX.info.get(k) || { f: Infinity }).f), Infinity);
    const longOf = m => m.members.reduce((a, k) => Math.max(a, maxRun(k)), 0);
    (function walk(m) {
      out.push(m);
      let cs = m.children.slice();
      if (opt.order === 'arrival') cs.sort((a, b) => firstOf(a) - firstOf(b));
      else if (opt.order === 'longest') cs.sort((a, b) => longOf(b) - longOf(a));
      cs.forEach(walk);
    })(n);
    return out;
  }
  function buildRows() {
    const fr = LX.forest({ expanded: st.expanded, collapsed: st.collapsed, maxChains: MAX_CHAINS });
    const rows = [];
    fr.items.forEach(it => {
      const c = it.c, h = rows.length;
      rows.push({ kind: 'hdr', chain: c, collapsed: it.collapsed, h, members: [] });
      if (it.collapsed) { rows.push({ kind: 'sum', chain: c, h, members: c.members, depth: 0 }); return; }
      const ns = ordered(it.tree), nodeRow = new Map();
      ns.forEach(n => {
        const r = { kind: n.kind, node: n, chain: c, h, k: n.k, members: n.members, depth: n.depth };
        nodeRow.set(n, r); rows.push(r);
      });
      ns.forEach(n => { if (n.parent) nodeRow.get(n).parentRow = nodeRow.get(n.parent); });
      // ×N groups whose module/action repeats under one parent get the short event as a tag
      ns.forEach(n => {
        if (n.kind !== 'group' || n.others) return;
        if (n.parent && n.parent.children.some(o => o !== n && o.kind === 'group' && o.ma === n.ma)) nodeRow.get(n).evTag = M.shortEv(n.ev);
      });
    });
    if (fr.other) {
      const mem = []; fr.other.chains.forEach(c => c.members.forEach(k => mem.push(k)));
      rows.push({ kind: 'other', other: fr.other, members: mem, depth: 0, h: -1 });
    }
    rows.forEach((r, n) => { r.idx = n; });
    return { rows, fr };
  }

  // ---------- render ----------
  function render() {
    const T0 = performance.now();
    fonts();
    const W = Math.max(420, Math.floor(host.clientWidth || 900));
    const L = Math.round(Math.min(250, Math.max(140, W * 0.21))), R = W - 10;
    const dom = opt.zoom && st.range && st.range[1] > st.range[0] ? st.range : [0, N - 1];
    const x = scale(dom[0], dom[1], L, R), i0 = dom[0], i1 = dom[1];
    const { rows, fr } = buildRows();
    let y = 2;
    rows.forEach(r => { r.y = y; r.hh = r.kind === 'hdr' ? HH : LH; y += r.hh; });
    const H = y + 4;
    const tops = rows.map(r => r.y);

    // session key -> rows that show it (highlighting) and -> the row an arrow should point at
    const lanesOf = new Map(), target = new Map();
    const addL = (k, n) => { let a = lanesOf.get(k); if (!a) lanesOf.set(k, a = []); if (a[a.length - 1] !== n) a.push(n); };
    rows.forEach(r => {
      if (r.kind === 'root' || r.kind === 'sess') { addL(r.k, r.idx); if (!target.has(r.k)) target.set(r.k, r); }
      else if (r.kind === 'hub') r.members.forEach(k => { addL(k, r.idx); target.set(k, r); });     // convoy holders: the hub lane wins
      else if (r.kind === 'group' || r.kind === 'sum' || r.kind === 'other') r.members.forEach(k => addL(k, r.idx));
    });
    rows.forEach(r => { if (r.kind === 'group' || r.kind === 'sum' || r.kind === 'other') r.members.forEach(k => { if (!target.has(k) && r.kind === 'group') target.set(k, r); }); });
    const chainRows = new Map();                    // chain id -> row idxs (incl. header)
    rows.forEach(r => { if (!r.chain) return; let a = chainRows.get(r.chain.id); if (!a) chainRows.set(r.chain.id, a = []); a.push(r.idx); });
    const stubOf = k => { const n = fr.nodeOf.get(k); if (!n) return 'other chains'; return n.kind === 'chain' ? 'collapsed' : n.kind === 'other' ? 'other chains' : 'not drawn'; };

    const tips = [];
    const tip = h => { tips.push(h); return tips.length - 1; };
    const sb = [];
    const uid = 'lnv' + (++renderSeq);
    sb.push(`<defs><pattern id="${uid}h" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
      `<rect width="5" height="5" fill="rgba(154,165,177,.22)"/><line x1="0" y1="0" x2="0" y2="5" stroke="#9aa5b1" stroke-width="2"/></pattern>` +
      `<linearGradient id="${uid}a" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${n1(AGE_FULL * x.step)}" y2="0">` +
      `<stop offset="0" style="stop-color:var(--m-card);stop-opacity:.62"/><stop offset="1" style="stop-color:var(--m-card);stop-opacity:0"/></linearGradient></defs>`);
    const HATCH = `url(#${uid}h)`, AGE = `url(#${uid}a)`;
    const actFill = k => k === 'unknown' ? HATCH : M.ACT[k];

    // grid: lane separators + time gridlines (one path each)
    const tk = ticks(x);
    let gd = '';
    rows.forEach(r => { if (r.kind !== 'hdr') gd += `M${L},${r.y + r.hh - 0.5}H${R}`; });
    let gt = '';
    tk.out.forEach(t => { const px = n1(x.xt(t)); gt += `M${px},0V${H}`; });
    sb.push(`<path class="grid" d="${gt}" opacity=".55"/><path class="grid" d="${gd}" opacity=".45"/>`);
    sb.push(`<g class="under"></g>`);

    // ---- rows ----
    const clipF = f => Math.max(f, i0), clipL = l => Math.min(l, i1);
    rows.forEach(r => {
      const yc = r.y + r.hh / 2;
      sb.push(`<g class="r ${r.kind === 'hdr' ? 'hd' : 'ln'}" data-r="${r.idx}"><rect class="bg" x="0" y="${r.y}" width="${W}" height="${r.hh}"/>`);
      if (r.kind === 'hdr') headerRow(r);
      else {
        const ind = Math.min(r.depth || 0, 6) * 9;
        const lab = labelOf(r);
        const avail = L - 8 - ind, txt = fit(lab.text, avail, 11, lab.bold);
        const w = tw(txt, 11, lab.bold);
        sb.push(`<rect class="mhl" x="${ind - 2}" y="${r.y + 2}" width="${n1(w + 4)}" height="${r.hh - 4}" rx="3"/>`);
        const pre = lab.pre && txt.length > lab.preLen + 1;
        sb.push(`<text x="${ind}" y="${n1(yc + 4)}" class="lb${lab.bold ? ' b' : ''}"${lab.style ? ` style="${lab.style}"` : ''}${lab.act ? ` data-act="${lab.act}" data-id="${esc(lab.id)}"` : ''} data-tip="${tip(lab.tip)}">` +
          (pre ? lab.pre + esc(txt.slice(lab.preLen)) : esc(txt)) + `</text>`);
        if (r.kind === 'root' || r.kind === 'sess') sessionBars(r, yc);
        else if (r.kind === 'group') groupBars(r, yc);
        else if (r.kind === 'hub') hubBars(r, yc);
        else if (r.kind === 'sum') sumBars(r, yc);
        else if (r.kind === 'other') otherBars(r, yc);
      }
      sb.push(`</g>`);
    });

    function labelOf(r) {
      const c = r.chain;
      if (r.kind === 'root' || r.kind === 'sess') {
        const s = sess(r.k), o = LX.info.get(r.k);
        const both = r.kind === 'sess' && isBlocker(r.k);
        const glyph = r.kind === 'root' ? '◆ ' : (both ? '↳◆ ' : '↳ ');
        const text = glyph + sidTxt(r.k) + ' ' + (s.anon && r.kind === 'root' ? c.u.ma : s.ma);
        const pre = r.kind === 'root' ? `<tspan style="fill:${c.color}">◆</tspan> ` : (both ? `↳<tspan style="fill:${BW}">◆</tspan> ` : '');
        const runs = runsOf(r.k), hs = M.T.reduce((a, _, i) => a + (holdAt(i, r.k) ? 1 : 0), 0);
        return {
          text, bold: r.kind === 'root', pre, preLen: pre ? glyph.length : 0, act: 'focus', id: r.k,
          tip: `<b>${esc(sidTxt(r.k))}</b> ${esc(s.ma)} <span style="opacity:.75">${esc(s.user || '')}</span><br>` +
            (o ? `waited in ${o.n} sample(s), ${runs.length} wait(s) · mostly on ${esc(sidTxt(o.p))}<br>` : 'never waited in the window<br>') +
            (hs ? `held others in ${hs} sample(s) without waiting itself${both ? ' · also <b style="color:' + BW + '">blocks &amp; waits</b>' : ''}<br>` : '') +
            `<i>click to pin (path highlight in both views)</i>`
        };
      }
      if (r.kind === 'group') {
        const n = r.node, lab = `▸ ×${n.members.length} ${n.others ? 'other waiters' : n.ma}${r.evTag ? ' · ' + r.evTag : ''}`;
        return {
          text: lab, bold: true, style: 'fill:var(--m-accent)', act: 'exp', id: n.id,
          tip: `<b>×${n.members.length} ${esc(n.others ? 'other waiters' : n.ma)}</b>${n.ev ? ' · ' + esc(n.ev) : ''}<br>similar pure waiters under ${esc(r.parentRow && r.parentRow.k ? sidTxt(r.parentRow.k) : 'the holder')} — one lane, height = share waiting<br>` +
            `<span style="opacity:.75">SIDs ${n.members.slice(0, 12).map(k => esc(sidTxt(k))).join(', ')}${n.members.length > 12 ? '…' : ''}</span><br><i>click to expand into ${n.members.length} lanes</i>`
        };
      }
      if (r.kind === 'hub') {
        const u = c.u;
        return {
          text: `⇄ ${u.obj} · ${M.shortEv(u.ev)}`, bold: true, style: `fill:${c.color}`, act: 'chain', id: c.id,
          tip: `<b>Hand-off chain on ${esc(u.obj)}</b><br>${u.roots.length} different holders took turns, ${u.handoffs} holder changes<br>waiters re-parent at every hand-off — one lane for all holders<br><i>click to isolate this chain</i>`
        };
      }
      if (r.kind === 'sum') {
        return {
          text: `▸ ${c.members.length} sessions · peak ${c.peak} waiting`, bold: false, style: 'fill:var(--m-muted)', act: 'col', id: c.id,
          tip: `<b>${esc(c.label)}</b> collapsed into one lane<br>area = sessions waiting per sample (peak ${c.peak}), strip = holder activity<br><i>click to expand</i>`
        };
      }
      const o = r.other;
      return {
        text: `⋯ +${o.chains.length} other chains · ≈${M.dur(o.rows * STEP)}`, bold: true, style: `fill:${M.MINOR_GREY}`,
        tip: `<b>${o.chains.length} smaller chains</b> summed into one lane (only the ${MAX_CHAINS} largest get rows)<br>≈${M.dur(o.rows * STEP)} blocked session-time<br>` +
          o.chains.slice(0, 6).map(c => `${esc(c.label)} · ≈${M.dur(c.sessionMs)}`).join('<br>') + (o.chains.length > 6 ? '<br>…' : '') + '<br><i>search finds sessions in them</i>'
      };
    }

    function headerRow(r) {
      const c = r.chain, y = r.y, by = y + 13;
      const rel = LX.releases(c), nRel = rel.filter(o => o.kind === 'release').length, nAb = rel.length - nRel;
      sb.push(`<line class="grid" x1="0" x2="${W}" y1="${y + 0.5}" y2="${y + 0.5}" stroke-dasharray="2 3"/>`);
      sb.push(`<g data-act="col" data-id="${esc(c.id)}" data-tip="${tip(r.collapsed ? 'expand this chain' : 'collapse this chain into one summary lane')}"><rect x="0" y="${y + 1}" width="13" height="${HH - 2}" fill="transparent"/>` +
        `<text x="1" y="${by}" class="b">${r.collapsed ? '▸' : '▾'}</text></g>`);
      const dur = '≈' + M.dur(c.sessionMs), dw = tw(dur, 10);
      const lab = r.collapsed ? (c.handoff ? '' : '◆ ') + c.label : c.handoff ? `⇄ hand-off · ${c.holders.length} holders` : `chain ${sidTxt(c.holders[0])}`;
      const ctip = tip(chainTip(c, rel));
      sb.push(`<text x="14" y="${by}" class="b" style="fill:${c.color}" data-act="chain" data-id="${esc(c.id)}" data-tip="${ctip}">${esc(fit(lab, L - 14 - dw - 12, 11, true))}</text>`);
      sb.push(`<text x="${L - 6}" y="${by}" text-anchor="end" class="mu sm" data-tip="${ctip}">${dur}</text>`);
      if (c.l < i0 || c.f > i1) { sb.push(`<text x="${L + 4}" y="${by}" class="mu sm">outside the zoomed range</text>`); return; }
      const xs = x.left(clipF(c.f)), xe = x.right(clipL(c.l));
      sb.push(`<line x1="${n1(xs)}" x2="${n1(xe)}" y1="${y + HH - 2.5}" y2="${y + HH - 2.5}" stroke="${c.color}" stroke-width="2" opacity=".45"/>`);
      const startTxt = c.f < i0 ? '◂ began before range' : c.f === 0 ? '▶ already blocking at window start' : '▶ ' + M.fmt(M.T[c.f]);
      const endN = c.per[c.l];
      const endTxt = c.l > i1 ? 'continues after range ▸' : c.l === N - 1 ? `still observed at last sample ◀ ${M.fmt(M.T[c.l])}`
        : endN >= LX.TH.RELEASE_MIN ? `all ${endN} gone by next sample ◀ ${M.fmt(M.T[c.l])}` : `last observed ◀ ${M.fmt(M.T[c.l])}`;
      const ws = tw(startTxt, 10, true), we = tw(endTxt, 10, true), st2 = `fill:${c.color}`;
      const occ = [];
      if (xs + ws + 10 <= xe - we) {
        sb.push(`<text x="${n1(xs)}" y="${by}" class="sm b" style="${st2}" data-tip="${tip(c.f === 0 ? 'first sample of the window: the chain may be older' : 'first observed blocking')}">${esc(startTxt)}</text>`);
        sb.push(`<text x="${n1(xe)}" y="${by}" text-anchor="end" class="sm b" style="${st2}" data-tip="${tip(endTip(c))}">${esc(endTxt)}</text>`);
        occ.push([xs, xs + ws], [xe - we, xe]);
      } else {                                           // short chain: one label clamped inside the plot
        const both = `${c.f === 0 ? '▶ window start' : c.f < i0 ? '◂ before range' : '▶ ' + M.fmt(M.T[c.f])} · ${endTxt}`;
        const txt = fit(both, R - L, 10, true), wb = tw(txt, 10, true), bx = Math.max(L, Math.min(xs, R - wb));
        sb.push(`<text x="${n1(bx)}" y="${by}" class="sm b" style="${st2}" data-tip="${tip(endTip(c))}">${esc(txt)}</text>`);
        occ.push([bx, bx + wb]);
      }
      // holder evidence mini + idle-suspect badge + release counts, in the widest free slot
      const a = c.act, inv = c.involved || 0, MW = 42;
      const nExp = [...st.expanded].filter(id => id.indexOf(c.id + '|') === 0).length;
      const idleTip = `holder not seen in ASH in ${Math.round(100 * (a.unknown || 0) / (inv || 1))}% of ${inv} involved samples — <b>suspect</b> idle in transaction (not proof)`;
      const mk = (t, cls, style, ptip, act) => ({ w: tw(t, 10, /\bb\b/.test(cls)), t, cls, style, tip: ptip, act });
      const variants = [0, 1, 2].map(v => {
        const ps = [];
        if (inv) ps.push({ w: MW, mini: true });
        if (c.idleSuspect) ps.push(mk(v ? '⚠ idle?' : '⚠ idle suspect', 'sm b', `fill:${AMBER}`, idleTip));
        if (nRel && v < 2) ps.push(mk(v ? `${nRel}× release` : `${nRel} mass release${nRel > 1 ? 's' : ''}`, 'sm', `fill:${AMBER}`, relTip(c, rel, 'release')));
        if (nAb && v < 2) ps.push(mk(v ? `${nAb}× abandon` : `${nAb} abandon wave${nAb > 1 ? 's' : ''}`, 'sm', `fill:${AMBER}`, relTip(c, rel, 'abandon')));
        if (nExp && !r.collapsed) ps.push(mk(v ? '⊟' : '⊟ regroup', 'sm', 'fill:var(--m-accent)', `fold the ${nExp} expanded group(s) of this chain back into ×N lanes`, 'regroup'));
        return ps;
      });
      if (!variants[0].length) return;
      occ.sort((p, q) => p[0] - q[0]);
      // slots in order of preference: between the markers, right of the end marker, left of the start marker
      const mid = occ.length === 2 ? [occ[0][1] + 10, occ[1][0] - 10] : null;
      const right = [occ[occ.length - 1][1] + 10, R], left = [L + 4, occ[0][0] - 10];
      let parts = null, px = 0;
      for (let v = 0; v < 3 && !parts; v++) {
        const need = variants[v].reduce((s, p) => s + p.w + 8, -8);
        if (mid && mid[1] - mid[0] >= need) { parts = variants[v]; px = mid[0] + Math.min(24, (mid[1] - mid[0] - need) / 2); }
        else if (right[1] - right[0] >= need) { parts = variants[v]; px = right[0]; }
        else if (left[1] - left[0] >= need) { parts = variants[v]; px = left[1] - need; }
      }
      if (!parts) return;
      parts.forEach(p => {
        if (p.mini) {
          let ax = px; const mtip = tip(`holder evidence over the chain's life (${inv} samples):<br>` + ['cpu', 'io', 'wait', 'unknown'].filter(kk => a[kk]).map(kk => `${ACT_TXT[kk]} ${Math.round(100 * a[kk] / inv)}%`).join('<br>'));
          sb.push(`<g data-tip="${mtip}"><rect x="${n1(px - 1)}" y="${y + 4}" width="${MW + 2}" height="10" fill="transparent"/>`);
          ['cpu', 'io', 'wait', 'unknown'].forEach(kk => { if (!a[kk]) return; const w = MW * a[kk] / inv; sb.push(`<rect x="${n1(ax)}" y="${y + 6}" width="${n1(w)}" height="6" fill="${actFill(kk)}"/>`); ax += w; });
          sb.push(`<rect x="${n1(px)}" y="${y + 6}" width="${MW}" height="6" class="hold" stroke-width=".8"/></g>`);
        } else {
          sb.push(`<text x="${n1(px)}" y="${by}" class="${p.cls}" style="${p.style}"${p.act ? ` data-act="${p.act}" data-id="${esc(c.id)}"` : ''} data-tip="${tip(p.tip)}">${esc(p.t)}</text>`);
        }
        px += p.w + 8;
      });
    }
    function chainTip(c, rel) {
      const inv = c.involved || 1, a = c.act;
      return `<b>${esc(c.label)}</b> · ≈${M.dur(c.sessionMs)} blocked (estimate) · peak ${c.peak}<br>` +
        `${c.handoff ? `hand-off chain: ${c.holders.length} holders took turns on ${esc(c.obj)}` : `root holder ${esc(sidTxt(c.holders[0]))}`} · ${c.members.length} sessions<br>` +
        `${M.fmt(M.T[c.f])}${c.f === 0 ? ' (already at window start)' : ''} → ${M.fmt(M.T[c.l])}${c.l === N - 1 ? ' (still at last sample)' : ''}<br>` +
        `holder: ${['cpu', 'io', 'wait', 'unknown'].filter(k => a[k]).map(k => `${ACT_TXT[k].replace(/ \(.*/, '')} ${Math.round(100 * a[k] / inv)}%`).join(' · ')}` +
        (c.idleSuspect ? `<br><b style="color:${AMBER}">⚠ holder not seen active — idle-in-transaction suspect (not proof)</b>` : '') +
        (rel.length ? `<br>${rel.filter(o => o.kind === 'release').length} mass release(s), ${rel.filter(o => o.kind === 'abandon').length} abandon wave(s)` : '') +
        `<br><i>click to isolate · ▾ collapses</i>`;
    }
    function endTip(c) {
      if (c.l === N - 1) return 'waiters still observed at the last sample of the window';
      const n = c.per[c.l];
      return n >= LX.TH.RELEASE_MIN ? `${n} waiters at ${M.fmt(M.T[c.l])}, none at the next sample — consistent with COMMIT / ROLLBACK / kill (observed, not proven)` : 'last sample with a waiter in this chain';
    }
    function relTip(c, rel, kind) {
      const xs = rel.filter(o => o.kind === kind);
      return (kind === 'release' ? `≥ ${LX.TH.RELEASE_MIN} waiters of one holder gone by the next sample (holder ended its transaction? observed, not proven):<br>`
        : `≥ ${LX.TH.ABANDON_MIN} waiters left while the holder still blocked others (timeout / cancel?):<br>`) +
        xs.slice(0, 6).map(o => `${M.fmt(M.T[o.i])}: ${o.ks.length} of ${esc(sidTxt(o.holder))}`).join('<br>') + (xs.length > 6 ? '<br>…' : '');
    }

    // ---- session lane: waiting runs + holder runs ----
    function sessionBars(r, yc) {
      const k = r.k, top = yc - BH / 2;
      let marks = '', notch = '', execT = '';
      runsOf(k).forEach(run => {
        if (run.l < i0 || run.f > i1) return;
        const f = clipF(run.f), l = clipL(run.l), xl = x.left(f), xr = x.right(l), w = Math.max(1.5, xr - xl - 1);
        sb.push(`<rect x="${n1(xl + 0.5)}" y="${n1(top)}" width="${n1(w)}" height="${BH}" fill="${M.evColor(run.ev)}"/>`);
        const x00 = x.left(run.f);                       // age ramp anchored at the run's real start
        if (f - run.f < AGE_FULL) sb.push(`<rect transform="translate(${n1(x00)},0)" x="${n1(xl + 0.5 - x00)}" y="${n1(top)}" width="${n1(w)}" height="${BH}" fill="${AGE}"/>`);
        // blocks & waits: dark outline where it also blocks others during the wait
        let bf = -1;
        for (let i = f; i <= l + 1; i++) {
          const b = i <= l && M.at[i].has(k) && M.childrenAt(i, k).length > 0;
          if (b && bf < 0) bf = i;
          if (!b && bf >= 0) { sb.push(`<rect class="bwo" x="${n1(x.left(bf) + 0.8)}" y="${n1(top + 0.3)}" width="${n1(Math.max(1, x.right(i - 1) - x.left(bf) - 1.6))}" height="${BH - 0.6}"/>`); bf = -1; }
        }
        run.hops.forEach(hp => { if (hp.i > f && hp.i <= l) notch += `M${n1(x.left(hp.i))},${n1(top)}V${n1(top + BH)}`; });
        if (run.execs > 1) run.runs.forEach((ex, n) => { if (n && ex.f > f && ex.f <= l) execT += `M${n1(x.left(ex.f))},${n1(top - 2)}V${n1(top + 3)}`; });
        // end / open markers
        const xe = n1(xr), yy = yc;
        if (run.l > i1 || run.end === 'window-end') marks += `M${xe + 1.5},${yy - 4}L${xe + 5.5},${yy}L${xe + 1.5},${yy + 4}`;
        else if (run.end === 'released') marks += `M${xe + 1},${yy - 5.5}V${yy + 5.5}M${xe - 3},${yy}H${xe + 1}`;
        else if (run.end === 'left') marks += `M${xe + 1.5},${yy - 3.5}l6,7M${xe + 1.5},${yy + 3.5}l6,-7`;
        else if (run.end === 'acquired') marks += `M${xe + 1},${yy + 4}L${xe + 7},${yy - 3}M${xe + 2.5},${yy - 3}H${xe + 7}V${yy + 1.5}`;
        if (run.f < i0 || run.startOpen) { const xs = n1(xl); marks += `M${xs - 1.5},${yy - 4}L${xs - 5.5},${yy}L${xs - 1.5},${yy + 4}`; }
        // waiter SQL label inside long bars
        const r0 = run.rows[0];
        if (r0.sqlId) {
          const lt = `${r0.sqlOp ? r0.sqlOp + ' ' : ''}${r0.sqlId}`, lw = tw(lt, 9.5, false, true);
          const ramp = Math.max(0, AGE_FULL - (f - run.f)) * x.step, room = w - lw - 8;
          if (room >= 14) sb.push(`<text x="${n1(xl + Math.max(14, Math.min(ramp * 0.6, room)))}" y="${n1(yc + 3.4)}" class="wl">${esc(lt)}</text>`);
        }
      });
      // holder runs: blocking others while not waiting
      const fills = { cpu: '', io: '', wait: '', unknown: '' };
      let outl = '', tick = '', hf = -1, prevSql = null, kind = null, kf = -1;
      const pills = [];
      const flushKind = (to) => { if (kind != null) fills[kind] += `M${n1(x.left(kf))},${n1(yc - HB / 2)}H${n1(x.right(to))}v${HB}H${n1(x.left(kf))}z`; };
      let unseenRun = -1, unseen = [];
      for (let i = i0; i <= i1 + 1; i++) {
        const h = i <= i1 ? holdAt(i, k) : null;
        if (h) {
          if (hf < 0) { hf = i; prevSql = null; }
          if (h.kind !== kind) { flushKind(i - 1); kind = h.kind; kf = i; }
          if (h.sql) { if (prevSql && h.sql !== prevSql) tick += `M${n1(x.left(i))},${n1(yc - HB / 2 - 3)}V${n1(yc + HB / 2 + 3)}`; prevSql = h.sql; }
          if (h.kind === 'unknown') { if (unseenRun < 0) unseenRun = i; } else if (unseenRun >= 0) { unseen.push([unseenRun, i - 1]); unseenRun = -1; }
        }
        if (!h && hf >= 0) {
          flushKind(i - 1); kind = null;
          if (unseenRun >= 0) { unseen.push([unseenRun, i - 1]); unseenRun = -1; }
          outl += `M${n1(x.left(hf))},${n1(yc - HB / 2)}H${n1(x.right(i - 1))}v${HB}H${n1(x.left(hf))}z`;
          pills.push([hf, i - 1]); hf = -1;
        }
      }
      ['cpu', 'io', 'wait', 'unknown'].forEach(kk => { if (fills[kk]) sb.push(`<path d="${fills[kk]}" fill="${actFill(kk)}"${kk === 'unknown' ? '' : ' opacity=".85"'}/>`); });
      if (outl) sb.push(`<path class="hold" d="${outl}"/>`);
      if (tick) sb.push(`<path class="ink" stroke-width="1.4" d="${tick}"/>`);
      pills.forEach(([f, l]) => {
        let ref = null;
        for (let i = l; i >= f && !ref; i--) { const h = holdAt(i, k); if (h && h.sql) ref = h; }
        const txt = ref ? `${ref.op || 'sql'} ${ref.sql}` : 'SQL not observed';
        const pw = tw(txt, 9.5, false, true) + 8, xr = x.right(l), xl = x.left(f), px = Math.max(xl + 22, xr - pw - 4);
        let pillX = null;
        if (px + pw <= xr + 1) { pillX = [px, px + pw]; sb.push(`<rect x="${n1(px)}" y="${n1(yc - 6)}" width="${n1(pw)}" height="12" rx="6" class="card" opacity=".95"/><text x="${n1(px + 4)}" y="${n1(yc + 3.3)}" class="mono${ref ? '' : ' mu'}">${esc(txt)}</text>`); }
        unseen.filter(u => u[0] >= f && u[1] <= l && u[1] - u[0] + 1 >= UNSEEN_MIN).forEach(u => {
          const t = 'unseen ' + M.dur((u[1] - u[0] + 1) * STEP), uw = tw(t, 10), ux0 = x.left(u[0]), ux1 = x.right(u[1]);
          let cx = (ux0 + ux1) / 2 - uw / 2;
          if (pillX && cx + uw > pillX[0] - 4) cx = Math.min(cx, pillX[0] - 6 - uw);
          if (cx >= ux0 + 2 && cx + uw <= ux1 - 2) sb.push(`<text x="${n1(cx)}" y="${n1(yc + 3.5)}" class="sm mu halo">${esc(t)}</text>`);
        });
      });
      if (notch) sb.push(`<path class="notch" d="${notch}"/>`);
      if (execT) sb.push(`<path class="ink" stroke-width="1" opacity=".7" d="${execT}"/>`);
      if (marks) sb.push(`<path class="ink" stroke-width="1.3" d="${marks}"/>`);
    }

    // ---- ×N group: count-height cells (≥30% when anyone waits), colour = dominant event of the sample ----
    function groupBars(r, yc) {
      const ms = r.members, tot = ms.length, by = yc + BH / 2, paths = new Map();
      r.cnt = new Array(N);
      for (let i = i0; i <= i1; i++) {
        let n = 0; const ev = new Map();
        ms.forEach(k => { const w = M.at[i].get(k); if (w) { n++; ev.set(w.ev, (ev.get(w.ev) || 0) + 1); } });
        if (!n) continue;
        let de = null, dn = -1; ev.forEach((v, e) => { if (v > dn) { dn = v; de = e; } });
        r.cnt[i] = { n, ev: de };
        const h = BH * Math.max(0.3, n / tot), col = M.evColor(de);
        paths.set(col, (paths.get(col) || '') + `M${n1(x.left(i) + 0.3)},${n1(by - h)}H${n1(x.right(i) - 0.3)}V${n1(by)}H${n1(x.left(i) + 0.3)}z`);
      }
      paths.forEach((d, col) => sb.push(`<path d="${d}" fill="${col}"/>`));
    }
    // ---- convoy hub: holder band (activity fill, alternating shade per holder, tick per change) ----
    function hubBars(r, yc) {
      const u = r.chain.u, fills = { cpu: '', io: '', wait: '', unknown: '' };
      let alt = '', outl = '', tick = '', seg = 0, prev = null, of = -1;
      for (let i = i0; i <= i1 + 1; i++) {
        const hk = i <= i1 ? u.holderAt[i] : null;
        if (hk) {
          const a = M.activityAt(i, hk), kk = a ? a.kind : 'unknown';
          const rc = `M${n1(x.left(i))},${n1(yc - HB / 2)}H${n1(x.right(i))}v${HB}H${n1(x.left(i))}z`;
          fills[kk] += rc;
          if (prev && hk !== prev) { seg++; tick += `M${n1(x.left(i))},${n1(yc - HB / 2 - 3)}V${n1(yc + HB / 2 + 3)}`; }
          if (seg % 2) alt += rc;
          prev = hk; if (of < 0) of = i;
        } else if (of >= 0) { outl += `M${n1(x.left(of))},${n1(yc - HB / 2)}H${n1(x.right(i - 1))}v${HB}H${n1(x.left(of))}z`; of = -1; }
      }
      ['cpu', 'io', 'wait', 'unknown'].forEach(kk => { if (fills[kk]) sb.push(`<path d="${fills[kk]}" fill="${actFill(kk)}" opacity=".85"/>`); });
      if (alt) sb.push(`<path d="${alt}" style="fill:var(--m-card)" opacity=".38"/>`);
      if (outl) sb.push(`<path class="hold" d="${outl}"/>`);
      if (tick) sb.push(`<path class="ink" stroke-width="1" d="${tick}"/>`);
    }
    // ---- collapsed chain: waiting count as an area + thin holder-activity strip ----
    function sumBars(r, yc) {
      const c = r.chain, by = yc + BH / 2 + 1, mx = Math.max(1, c.peak);
      let d = '';
      for (let i = i0; i <= i1; i++) {
        const v = c.per[i]; if (!v) continue;
        const h = Math.max(1.5, (BH - 1) * v / mx);
        d += `M${n1(x.left(i))},${n1(by - h)}H${n1(x.right(i))}V${n1(by)}H${n1(x.left(i))}z`;
      }
      if (d) sb.push(`<path d="${d}" fill="${M.evColor(c.ev)}" opacity=".85"/>`);
      const fills = { cpu: '', io: '', wait: '', unknown: '' }, sy = r.y + 1.5;
      for (let i = Math.max(i0, c.f); i <= Math.min(i1, c.l); i++) {
        const hk = c.handoff ? c.u.holderAt[i] : c.holders[0]; if (!hk) continue;
        const a = M.activityAt(i, hk); if (!a) continue;
        fills[a.kind] += `M${n1(x.left(i))},${n1(sy)}H${n1(x.right(i))}v3H${n1(x.left(i))}z`;
      }
      ['cpu', 'io', 'wait', 'unknown'].forEach(kk => { if (fills[kk]) sb.push(`<path d="${fills[kk]}" fill="${kk === 'unknown' ? '#9aa5b1' : M.ACT[kk]}"${kk === 'unknown' ? ' opacity=".7"' : ''}/>`); });
      let tk2 = '';
      LX.releases(c).forEach(o => { if (o.i - 1 >= i0 && o.i - 1 <= i1) { const xr = n1(x.right(o.i - 1) + 1); tk2 += `M${xr},${n1(yc - 6)}V${n1(yc + 6)}`; } });
      if (tk2) sb.push(`<path d="${tk2}" stroke="${AMBER}" stroke-width="1.4" fill="none"/>`);
    }
    function otherBars(r, yc) {
      const per = r.other.per, mx = Math.max(1, ...per), by = yc + BH / 2;
      let d = '';
      for (let i = i0; i <= i1; i++) { const v = per[i]; if (!v) continue; const h = Math.max(1.5, BH * v / mx); d += `M${n1(x.left(i) + 0.3)},${n1(by - h)}H${n1(x.right(i) - 0.3)}V${n1(by)}H${n1(x.left(i) + 0.3)}z`; }
      if (d) sb.push(`<path d="${d}" fill="${M.MINOR_GREY}" opacity=".75"/>`);
    }

    // ---- connectors (computed for every mode; drawn per mode) ----
    const cxs = [];
    rows.forEach(r => {
      const own = [];
      const add = (i, tgtKey, tgtRow, kind, why) => {
        if (own.length >= MAX_CX) return;
        if (tgtRow === r) return;
        own.push({ src: r, i, tgtKey, tgt: tgtRow || null, kind, why, stub: tgtRow ? null : stubOf(tgtKey), clipped: !!why && why.f < i0 && i === i0 });
      };
      if (r.kind === 'root' || r.kind === 'sess') {
        const stubbed = new Set();
        runsOf(r.k).forEach(run => {
          if (run.l < i0 || run.f > i1) return;
          const f = clipF(run.f), bk = (M.at[f].get(r.k) || run.rows[0]).bk, tr = target.get(bk);
          if (!tr) { if (stubbed.has(bk)) return; stubbed.add(bk); }
          add(f, bk, tr, 'first', run);
          let prevT = tr;
          run.hops.forEach(hp => {
            if (hp.i <= f || hp.i > clipL(run.l)) return;
            const t2 = target.get(hp.to);
            if (t2 !== prevT) { if (!t2 && stubbed.has(hp.to)) return; if (!t2) stubbed.add(hp.to); add(hp.i, hp.to, t2, 'hop', run); }
            prevT = t2;
          });
        });
      } else if (r.kind === 'group' && r.parentRow) {
        let f = Infinity;
        r.members.forEach(k => { const o = LX.info.get(k); if (o) for (let i = Math.max(o.f, i0); i <= Math.min(o.l, i1); i++) if (M.at[i].has(k)) { f = Math.min(f, i); break; } });
        if (f < Infinity) { add(f, r.parentRow.k || null, r.parentRow, 'first', null); if (own.length) own[own.length - 1].clipped = f === i0 && r.members.some(k => i0 > 0 && M.at[i0 - 1].has(k)); }
      }
      r.cxList = own; own.forEach(c => cxs.push(c));
    });
    // fan-in offsets: shift a start x while it collides with another arrow into the same target
    const usedX = new Map();
    cxs.sort((a, b) => a.i - b.i || a.src.idx - b.src.idx).forEach(c => {
      const key = c.tgt ? c.tgt.idx : 'stub' + c.src.idx, base = x.left(c.i) + 2;
      let a = usedX.get(key); if (!a) usedX.set(key, a = []);
      let n = 0; while (n < FAN_MAX && a.some(v => Math.abs(v - (base + n * 4)) < 3.5)) n++;
      c.x0 = base + n * 4; a.push(c.x0);
    });
    cxs.forEach((c, n) => { c.n = n; });
    function cxSvg(c) {
      const sy = c.src.y + c.src.hh / 2, x0 = n1(c.x0), ttip = c.src.kind === 'group' ? 'group' : 'sess';
      const dash = c.tgt && c.tgt.chain !== c.src.chain;
      const dot = `M${n1(x0 + 3.2)},${n1(sy)}a1.8,1.8 0 1,0 3.6,0a1.8,1.8 0 1,0 -3.6,0`;
      let s = `<g class="cx${c.kind === 'hop' ? ' hop' : ''}" data-cx="${c.n}" data-k="${ttip}">`;
      if (c.tgt) {
        const ty = c.tgt.y + c.tgt.hh / 2, up = ty < sy, half = c.tgt.kind === 'hub' ? HB / 2 + 1 : BH / 2 + 1;
        const yt = n1(up ? ty + half : ty - half), y5 = n1(up ? yt + 5 : yt - 5);
        s += `<path class="ink" stroke-width="1.1" opacity=".85" d="M${n1(x0 + 5)},${n1(sy)}H${x0}V${y5}"${dash ? ' stroke-dasharray="3 2"' : ''}${c.kind === 'hop' ? ' stroke="' + AMBER + '" style="stroke:' + AMBER + '"' : ''}/>`;
        s += `<path class="inkf" opacity=".85" d="M${n1(x0 - 3)},${y5}L${x0},${yt}L${n1(x0 + 3)},${y5}Z${dot}"${c.kind === 'hop' ? ' style="fill:' + AMBER + '"' : ''}/>`;
      } else {
        s += `<path class="ink" stroke-width="1.1" opacity=".85" d="M${n1(x0 + 5)},${n1(sy)}H${x0}V${n1(sy - 6)}"/>`;
        s += `<path class="inkf" opacity=".85" d="M${n1(x0 - 2.5)},${n1(sy - 4.5)}L${x0},${n1(sy - 9)}L${n1(x0 + 2.5)},${n1(sy - 4.5)}Z${dot}"/>`;
        const t = `→ ${c.tgtKey ? sidTxt(c.tgtKey) : '?'} (${c.stub})`;
        s += `<text x="${n1(x0 + 4)}" y="${n1(sy - 3)}" class="sm mu halo" style="font-size:9px">${esc(t)}</text>`;
      }
      return s + `</g>`;
    }
    const cxShown = c => !c.clipped && (opt.arrows === 'first' ? c.kind === 'first' : opt.arrows === 'changes');
    sb.push(`<g class="cxs">${opt.arrows === 'first' || opt.arrows === 'changes' ? cxs.filter(cxShown).map(cxSvg).join('') : ''}</g>`);

    // ---- release braces (expanded chains): amber brace over the lanes whose waiters vanished ----
    const relMarks = [];
    rows.forEach(r => {
      if (r.kind !== 'hdr' || r.collapsed) return;
      const c = r.chain, band = (chainRows.get(c.id) || []).map(n => rows[n]).filter(q => q.kind !== 'hdr');
      if (!band.length) return;
      LX.releases(c).forEach(o => {
        if (o.i - 1 < i0 || o.i - 1 > i1) return;
        const ks = new Set(o.ks), ys = band.filter(q => q.members.some(k => ks.has(k))).map(q => q.y);
        if (!ys.length) return;
        relMarks.push({ o, c, h: r.idx, y0: Math.min(...ys) + 3, y1: Math.max(...ys) + LH - 3, bTop: band[0].y, bBot: band[band.length - 1].y + LH });
      });
    });
    const topRel = new Set(relMarks.filter(m => m.o.kind === 'release').sort((a, b) => b.o.ks.length - a.o.ks.length).slice(0, 3));
    relMarks.forEach(m => {
      const xr = n1(x.right(m.o.i - 1) + 4), y0 = n1(m.y0), y1 = n1(m.y1), rel = m.o.kind === 'release';
      const t = rel ? `${m.o.ks.length} waiters of ${esc(sidTxt(m.o.holder))} not seen at ${M.fmt(M.T[m.o.i])} — gone by the next sample<br><i>consistent with COMMIT / ROLLBACK / kill — observed, not proven</i>`
        : `${m.o.ks.length} waiters of ${esc(sidTxt(m.o.holder))} gone at ${M.fmt(M.T[m.o.i])} while it still blocked others<br><i>timeout / cancel? observed, not proven</i>`;
      const d = y1 - y0 > 16 ? `M${xr},${y0}q5,0 5,7V${n1(y1 - 7)}q0,7 -5,7` : `M${xr},${y0}h4V${y1}h-4`;
      sb.push(`<g class="rx" data-h="${m.h}" data-tip="${tip(t)}"><path d="${d}" fill="none" stroke="${AMBER}" stroke-width="1.4"${rel ? '' : ' stroke-dasharray="3 2" opacity=".75"'}/>` +
        `<rect x="${xr - 2}" y="${y0}" width="10" height="${n1(y1 - y0)}" fill="transparent"/>`);
      if (topRel.has(m)) {
        const lines = m.bBot - m.bTop >= 40 ? [`${m.o.ks.length} gone in one sample`, 'holder ended txn?'] : [`${m.o.ks.length} gone in one sample?`];
        const wmax = Math.max(...lines.map(s => tw(s, 10, true)));
        const right = xr + 10 + wmax <= R, tx = right ? xr + 10 : n1(x.left(m.o.i - 1) - 6);
        const ty = Math.min(Math.max((m.y0 + m.y1) / 2 - lines.length * 6 + 9, m.bTop + 10), m.bBot - lines.length * 12 + 8);
        if (right || m.o.i - 1 !== m.c.l) lines.forEach((s, n) => sb.push(`<text x="${tx}" y="${n1(ty + n * 12)}"${right ? '' : ' text-anchor="end"'} class="sm halo${n ? ' mu' : ' b'}"${n ? '' : ` style="fill:${AMBER}"`}>${esc(s)}</text>`));
      }
      sb.push(`</g>`);
    });
    sb.push(`<g class="over"></g>`);

    // ---- commit DOM ----
    const keepScroll = scroller ? scroller.scrollTop : 0;
    root.style.setProperty('--lnv-w', W + 'px');
    scroller.style.maxHeight = H > MAX_H ? MAX_H + 'px' : '';
    main.setAttribute('width', W); main.setAttribute('height', H); main.setAttribute('viewBox', `0 0 ${W} ${H}`);
    main.innerHTML = sb.join('');
    scroller.scrollTop = keepScroll;
    // axis strip (outside the scroll box, so it stays visible)
    let ax = `<rect x="${L}" y="0" width="${R - L}" height="${AXH}" fill="transparent"/>`;
    ax += `<text x="0" y="12" class="sm mu">${dom[0] > 0 || dom[1] < N - 1 ? `zoomed ${M.fmt(M.T[i0])}–${M.fmt(M.T[i1])}` : 'session · chain'}</text>`;
    ax += `<text x="0" y="25" class="sm mu">drag the time strip → range</text>`;
    ax += `<g class="axu"></g><path class="grid" d="M${L},${AXH - 0.5}H${R}" style="stroke:var(--m-muted)" opacity=".6"/>`;
    tk.out.forEach(t => { const px = n1(x.xt(t)); ax += `<path class="grid" d="M${px},${AXH - 5}V${AXH}" style="stroke:var(--m-muted)"/><text x="${px}" y="${AXH - 9}" text-anchor="middle" class="sm mu">${tk.fmt(t)}</text>`; });
    ax += `<g class="axo"></g>`;
    axis.setAttribute('width', W); axis.setAttribute('height', AXH); axis.setAttribute('viewBox', `0 0 ${W} ${AXH}`);
    axis.innerHTML = ax;

    const els = main.querySelectorAll('g.r');
    rows.forEach((r, n) => { r.el = els[n]; r.cx = []; });
    V = { rows, tops, x, L, R, W, H, lanesOf, chainRows, cxs, tips, fr, under: main.querySelector('g.under'), over: main.querySelector('g.over'), cxLayer: main.querySelector('g.cxs'),
      axu: axis.querySelector('g.axu'), axo: axis.querySelector('g.axo'), cxSvg };
    main.querySelectorAll('g.cx').forEach(g => { const c = cxs[+g.getAttribute('data-cx')]; c.src.cx.push(g); });
    main.querySelectorAll('g.rx').forEach(g => { rows[+g.getAttribute('data-h')].cx.push(g); });
    for (const kk in flags) flags[kk] = new Set();
    main.classList.remove('has-hover', 'has-focus', 'has-chain', 'has-match');
    restyle({ hover: true, focus: true, chain: true, matches: true });
    if (opt.arrows === 'focus') drawFocusArrows();
    paintOverlay();
    perf.render = performance.now() - T0;
    perf.elements = main.getElementsByTagName('*').length + axis.getElementsByTagName('*').length;
    const nSh = fr.items.length, nCol = fr.items.filter(it => it.collapsed).length, nLanes = rows.filter(r => r.kind !== 'hdr').length;
    const stacked = rows.filter(r => r.kind === 'group'), stN = stacked.reduce((a, r) => a + r.members.length, 0);
    noteEl.textContent = `${nSh} of ${LX.chains.length} chains · ${nLanes} lanes${nCol ? ` · ${nCol} collapsed` : ''}` +
      (stN ? ` · ${stN} waiters in ${stacked.length} ×N lanes` : '') + (fr.other ? ` · +${fr.other.chains.length} in “other”` : '') +
      ` · ${Math.round(perf.render)} ms`;
  }
  let renderSeq = 0;

  // ---------- restyle (class toggles only) ----------
  function idxsFor(keys) {
    const out = new Set();
    keys.forEach(k => { const a = V.lanesOf.get(k); if (a) a.forEach(n => { out.add(n); const h = V.rows[n].h; if (h >= 0) out.add(h); }); });
    return out;
  }
  function setFlag(name, cls, idxs) {
    const prev = flags[name];
    prev.forEach(n => { if (!idxs.has(n)) tog(n, cls, false); });
    idxs.forEach(n => { if (!prev.has(n)) tog(n, cls, true); });
    flags[name] = idxs;
  }
  function tog(n, cls, v) { const r = V.rows[n]; if (!r) return; if (r.el) r.el.classList.toggle(cls, v); r.cx.forEach(e => e.classList.toggle(cls, v)); }
  function hoverKeys() {
    const h = st.hover; if (!h || !h.k) return null;
    const keys = new Set([h.k]);
    if (h.i != null && h.i >= 0 && h.i < N) { LX.pathUp(h.i, h.k).forEach(k => keys.add(k)); LX.subtree(h.i, h.k).forEach(k => keys.add(k)); }
    return keys;
  }
  function focusKeys() {
    if (!st.focus) return null;
    const rel = LX.relatives(st.focus), keys = new Set([st.focus]);
    rel.up.forEach(k => keys.add(k)); rel.down.forEach(k => keys.add(k));
    return keys;
  }
  function restyle(ch) {
    if (!V) return;
    const T0 = performance.now();
    if (ch.hover) {
      const keys = hoverKeys();
      setFlag('h', 'h-on', keys ? idxsFor(keys) : new Set());
      setFlag('hs', 'h-self', st.hover && st.hover.k ? new Set(V.lanesOf.get(st.hover.k) || []) : new Set());
      main.classList.toggle('has-hover', !!keys);
    }
    if (ch.focus) {
      const keys = focusKeys();
      setFlag('f', 'f-on', keys ? idxsFor(keys) : new Set());
      setFlag('fs', 'f-self', st.focus ? new Set(V.lanesOf.get(st.focus) || []) : new Set());
      main.classList.toggle('has-focus', !!keys);
    }
    if (ch.chain) {
      const a = st.chain ? V.chainRows.get(st.chain) : null;
      setFlag('c', 'c-on', new Set(a || []));
      main.classList.toggle('has-chain', !!st.chain);
    }
    if (ch.matches) {
      setFlag('m', 'm-on', st.matches ? idxsFor(st.matches) : new Set());
      main.classList.toggle('has-match', !!st.matches);
    }
    perf.restyle = performance.now() - T0;
  }
  // arrows mode "focus": only the hovered (else pinned) session's path
  function drawFocusArrows() {
    if (!V) return;
    V.rows.forEach(r => { r.cx = []; });
    const keys = hoverKeys() || focusKeys();
    if (!keys) { V.cxLayer.innerHTML = ''; return; }
    const idx = idxsFor(keys);
    const pick = V.cxs.filter(c => idx.has(c.src.idx));
    V.cxLayer.innerHTML = pick.slice(0, 400).map(V.cxSvg).join('');
    V.cxLayer.querySelectorAll('g.cx').forEach(g => {
      const c = V.cxs[+g.getAttribute('data-cx')], n = c.src.idx; c.src.cx.push(g);
      [['h', 'h-on'], ['f', 'f-on'], ['c', 'c-on'], ['m', 'm-on']].forEach(([f, cls]) => { if (flags[f].has(n)) g.classList.add(cls); });
    });
  }

  // ---------- overlay: t band, compare, range, hover line ----------
  function paintOverlay() {
    if (!V) return;
    const x = V.x, H = V.H, inD = i => i != null && i >= x.i0 && i <= x.i1;
    let u = '', o = '', au = '', ao = '';
    if (st.range) {
      const a = Math.max(st.range[0], x.i0), b = Math.min(st.range[1], x.i1);
      if (a <= b && !(opt.zoom && a === x.i0 && b === x.i1)) {
        const xa = n1(x.left(a)), w = n1(x.right(b) - x.left(a));
        u += `<rect x="${xa}" y="0" width="${w}" height="${H}" style="fill:var(--m-accent)" opacity=".1"/>`;
        au += `<rect x="${xa}" y="0" width="${w}" height="${AXH}" style="fill:var(--m-accent)" opacity=".22"/>`;
      }
    }
    if (drag && drag.moved) { const a = Math.min(drag.a, drag.b), b = Math.max(drag.a, drag.b); au += `<rect x="${n1(x.left(a))}" y="0" width="${n1(x.right(b) - x.left(a))}" height="${AXH}" style="fill:var(--m-accent)" opacity=".3"/>`; }
    if (inD(st.t)) {
      u += `<rect x="${n1(x.left(st.t))}" y="0" width="${n1(Math.max(2, x.step))}" height="${H}" fill="${SEL}" opacity=".12"/>`;
      o += `<line x1="${n1(x(st.t))}" x2="${n1(x(st.t))}" y1="0" y2="${H}" stroke="${SEL}" stroke-width="1" opacity=".55" pointer-events="none"/>`;
      ao += `<path d="M${n1(x(st.t) - 4.5)},0H${n1(x(st.t) + 4.5)}L${n1(x(st.t))},6Z" fill="${SEL}"/><line x1="${n1(x(st.t))}" x2="${n1(x(st.t))}" y1="0" y2="${AXH}" stroke="${SEL}" stroke-width="1.2"/>`;
    }
    if (inD(st.compare)) {
      o += `<line x1="${n1(x(st.compare))}" x2="${n1(x(st.compare))}" y1="0" y2="${H}" stroke="${AMBER}" stroke-width="1.4" stroke-dasharray="4 3" pointer-events="none"/>`;
      ao += `<line x1="${n1(x(st.compare))}" x2="${n1(x(st.compare))}" y1="0" y2="${AXH}" stroke="${AMBER}" stroke-width="1.4" stroke-dasharray="4 3"/>`;
    }
    if (st.hover && inD(st.hover.i)) {
      o += `<line x1="${n1(x(st.hover.i))}" x2="${n1(x(st.hover.i))}" y1="0" y2="${H}" class="ink" stroke-width="1" stroke-dasharray="2 2" opacity=".35" pointer-events="none"/>`;
    }
    V.under.innerHTML = u; V.over.innerHTML = o; V.axu.innerHTML = au; V.axo.innerHTML = ao;
  }

  // ---------- tooltip ----------
  function showTip(e, html) {
    if (!html) { hideTip(); return; }
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'mtip'; document.body.appendChild(tipEl); }
    tipEl.innerHTML = html; tipEl.style.display = 'block';
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    let lx = e.clientX + 14, ly = e.clientY + 14;
    if (lx + w > innerWidth - 8) lx = e.clientX - w - 14;
    if (ly + h > innerHeight - 8) ly = e.clientY - h - 14;
    tipEl.style.left = lx + 'px'; tipEl.style.top = ly + 'px';
  }
  function hideTip() { if (tipEl) tipEl.style.display = 'none'; }
  const pathTxt = (i, k) => {
    const p = LX.pathUp(i, k).slice(1);
    return p.map((s, n) => (n === p.length - 1 && !M.at[i].has(s) ? '◆' : '') + esc(sidTxt(s))).join(' → ');
  };
  function cellTip(r, i) {
    const tm = `<b>${M.fmt(M.T[i])}</b>`;
    if (r.kind === 'root' || r.kind === 'sess') {
      const k = r.k, s = sess(k), w = M.at[i].get(k), hd = `<b>${esc(sidTxt(k))}</b> ${esc(s.ma)} <span style="opacity:.75">${esc(s.user || '')}</span><br>`;
      if (w) {
        const run = runAt(k, i), age = run ? LX.ageAt(run, i) : { lo: 0, hi: null }, kids = M.childrenAt(i, k).length;
        let h = hd + `${tm} waiting on ${pathTxt(i, k)}<br>${esc(w.ev)}${run ? ' · ' + esc(resTxt(run.res)) : ''}<br>`;
        h += i === (run && run.f) ? 'first sample of this wait' + (run && run.startOpen ? ' — already waiting when the window opened (may be older)' : '') : `age ≥ ${M.dur(age.lo)} (observed)` + (run && run.startOpen ? ', already waiting at window start' : '');
        if (age.hi != null) h += ` · ≤ ${M.dur(age.hi)} since SQL exec start`;
        if (run && run.execs > 1) { const n = run.runs.findIndex(x => x.f <= i && x.l >= i); h += `<br>SQL execution ${n >= 0 ? n + 1 : '?'} of ${run.execs} in this wait episode (re-executed, same resource)`; }
        h += '<br>';
        if (w.sqlId) h += `SQL ${esc(w.sqlOp || '')} <code>${esc(w.sqlId)}</code> <span style="opacity:.75">${esc(sqlTxt(w.sqlId).slice(0, 90))}</span><br>`;
        if (kids) h += `<b style="color:${BW}">blocks &amp; waits</b>: ${kids} session(s) wait on it<br>`;
        if (run) {
          const hp = run.hops.find(x => x.i === i);
          if (hp) h += `blocker changed here: ${esc(sidTxt(hp.from))} → ${esc(sidTxt(hp.to))}<br>`;
          if (i === run.l) h += `<i>${esc(END_TXT[run.end] || '')}</i>`;
        }
        return h;
      }
      const hl = holdAt(i, k);
      if (hl) {
        let f = i; while (f > 0 && holdAt(f - 1, k)) f--;
        return hd + `${tm} holding · ${hl.n} waiting directly, ${M.downAt(i, k)} downstream<br>holder: ${esc(actText(hl))}<br>` +
          (hl.sql ? `SQL ${esc(hl.op || '')} <code>${esc(hl.sql)}</code> <span style="opacity:.75">${esc(sqlTxt(hl.sql).slice(0, 90))}</span>` : 'SQL not observed (holder not in ASH at this sample)') +
          `<br>holding since ${M.fmt(M.T[f])}${f === 0 ? ' (window start — may be older)' : ''}`;
      }
      return hd + `${tm} not waiting, not blocking anyone`;
    }
    if (r.kind === 'group') {
      const c = r.cnt && r.cnt[i], ms = r.members;
      return `${tm} · ${c ? c.n : 0} of ${ms.length} ${esc(r.node.others ? 'other waiters' : r.node.ma)} waiting` + (c ? `<br>${esc(c.ev)}` : '') +
        `<br><span style="opacity:.75">SIDs ${ms.slice(0, 10).map(k => esc(sidTxt(k))).join(', ')}${ms.length > 10 ? '…' : ''}</span><br><i>click to expand into ${ms.length} lanes</i>`;
    }
    if (r.kind === 'hub') {
      const u = r.chain.u, hk = u.holderAt[i];
      if (!hk) return `${tm} no holder observed`;
      const a = M.activityAt(i, hk), q = M.childrenAt(i, hk).length;
      let prev = null; for (let j = i - 1; j >= 0 && !prev; j--) if (u.holderAt[j] && u.holderAt[j] !== hk) prev = u.holderAt[j]; else if (u.holderAt[j] !== hk) break;
      return `${tm} holder <b>${esc(sidTxt(hk))}</b> ${esc(sess(hk).ma)}<br>${esc(a ? (a.kind === 'unknown' ? ACT_TXT.unknown : a.text) : ACT_TXT.unknown)}<br>${q} waiting on it` +
        (i > 0 && u.holderAt[i - 1] && u.holderAt[i - 1] !== hk ? `<br>handed over from ${esc(sidTxt(u.holderAt[i - 1]))} at this sample` : '') +
        `<br><span style="opacity:.75">${u.roots.length} holders · ${u.handoffs} hand-offs in the window</span>`;
    }
    if (r.kind === 'sum') {
      const c = r.chain, hk = c.handoff ? c.u.holderAt[i] : c.holders[0], a = hk ? M.activityAt(i, hk) : null;
      return `${tm} · ${c.per[i]} waiting in this chain` + (a ? `<br>holder ${esc(sidTxt(hk))}: ${esc(a.kind === 'unknown' ? ACT_TXT.unknown : a.text)}` : '') + `<br><i>click to expand the chain</i>`;
    }
    if (r.kind === 'other') return `${tm} · ${r.other.per[i]} waiting in ${r.other.chains.length} other chains`;
    return '';
  }
  function cxTip(c) {
    const src = c.src.kind === 'group' ? `×${c.src.members.length} ${esc(c.src.node.ma)}` : esc(sidTxt(c.src.k));
    const tgt = c.tgt ? (c.tgt.kind === 'hub' ? `the ⇄ hand-off holder` : esc(sidTxt(c.tgtKey || c.tgt.k))) : `${esc(c.tgtKey ? sidTxt(c.tgtKey) : '?')} (${c.stub})`;
    return `${src} waits on ${tgt} from ${M.fmt(M.T[c.i])}` + (c.kind === 'hop' ? ' — blocker changed inside the wait' : ' — first sample of the wait') +
      (c.tgt && c.tgt.chain !== c.src.chain ? '<br><i>dashed: the blocker belongs to another chain</i>' : '') + '<br><i>click to jump there</i>';
  }

  // ---------- events ----------
  function rowAt(y) {
    const t = V.tops; let lo = 0, hi = t.length - 1;
    if (y < t[0]) return null;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t[m] <= y) lo = m; else hi = m - 1; }
    const r = V.rows[lo]; return y <= r.y + r.hh ? r : null;
  }
  const local = (e, el) => { const b = el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  function setHover(h) {
    const c = st.hover;
    if (!h && !c) return;
    if (h && c && h.k === c.k && h.i === c.i) return;
    BUS.set({ hover: h }, 'lanes');
  }
  let mvE = null, mvRaf = 0;
  function onMove() {
    mvRaf = 0; const e = mvE; if (!e || !V) return;
    const p = local(e, main), r = rowAt(p.y), inPlot = p.x >= V.L && p.x <= V.R, i = V.x.invert(Math.max(V.L, Math.min(V.R, p.x)));
    const tEl = e.target.closest ? e.target.closest('[data-tip]') : null, cEl = e.target.closest ? e.target.closest('g.cx') : null;
    if (cEl) { const c = V.cxs[+cEl.getAttribute('data-cx')]; showTip(e, cxTip(c)); setHover(c.src.k ? { k: c.src.k, i: c.i } : null); return; }
    if (tEl) showTip(e, V.tips[+tEl.getAttribute('data-tip')]);
    else if (r && inPlot && r.kind !== 'hdr') showTip(e, cellTip(r, i));
    else hideTip();
    if (!r || r.kind === 'hdr' || r.kind === 'other') { setHover(null); return; }
    const ti = inPlot ? i : st.t;
    let k = null;
    if (r.kind === 'root' || r.kind === 'sess') k = r.k;
    else if (r.kind === 'group') { k = r.members.find(m => M.at[ti].has(m)) || r.members[0]; }
    else if (r.kind === 'hub') k = r.chain.u.holderAt[ti] || null;
    else if (r.kind === 'sum') k = r.chain.handoff ? r.chain.u.holderAt[ti] : r.chain.holders[0];
    setHover(k ? { k, i: ti } : null);
  }
  function onClick(e) {
    if (!V) return;
    const a = e.target.closest ? e.target.closest('[data-act]') : null;
    if (a) {
      const act = a.getAttribute('data-act'), id = a.getAttribute('data-id');
      if (act === 'col') BUS.toggle('collapsed', id, 'lanes');
      else if (act === 'exp') { const g = a.closest('g.r'); toggleGroup(V.rows[+g.getAttribute('data-r')]); }
      else if (act === 'chain') BUS.set({ chain: st.chain === id ? null : id }, 'lanes');
      else if (act === 'focus') BUS.set({ focus: st.focus === id ? null : id }, 'lanes');
      else if (act === 'regroup') BUS.set({ expanded: new Set([...st.expanded].filter(g => g.indexOf(id + '|') !== 0)) }, 'lanes');
      return;
    }
    const cEl = e.target.closest ? e.target.closest('g.cx') : null;
    if (cEl) { const c = V.cxs[+cEl.getAttribute('data-cx')]; BUS.set(c.src.k ? { t: c.i, focus: c.src.k } : { t: c.i }, 'lanes'); return; }
    const p = local(e, main); if (p.x < V.L) return;
    const r = rowAt(p.y), i = V.x.invert(Math.min(V.R, p.x));
    if (e.shiftKey) { BUS.set({ compare: st.compare === i ? null : i }, 'lanes'); return; }
    if (!r || r.kind === 'hdr' || r.kind === 'other') { BUS.set({ t: i }, 'lanes'); return; }
    if (r.kind === 'root' || r.kind === 'sess') {
      if (M.at[i].has(r.k) || M.childrenAt(i, r.k).length) BUS.set({ t: i, focus: r.k }, 'lanes'); else BUS.set({ t: i }, 'lanes');
    } else if (r.kind === 'group') { BUS.set({ t: i }, 'lanes'); toggleGroup(r); }
    else if (r.kind === 'sum') { BUS.set({ t: i }, 'lanes'); BUS.toggle('collapsed', r.chain.id, 'lanes'); }
    else if (r.kind === 'hub') { const hk = r.chain.u.holderAt[i]; BUS.set(hk ? { t: i, focus: hk } : { t: i }, 'lanes'); }
  }
  const toggleGroup = r => BUS.toggle('expanded', r.node.id, 'lanes');
  // time-strip drag → range (live when not zoomed; on release when zoomed, so the domain does not move under the pointer)
  let drag = null;
  function axI(e) { const p = local(e, axis); return V.x.invert(Math.max(V.L, Math.min(V.R, p.x))); }
  function onAxDown(e) { if (e.button || !V) return; const p = local(e, axis); if (p.x < V.L - 4) return; const i = axI(e); drag = { a: i, b: i, moved: false }; axis.setPointerCapture(e.pointerId); e.preventDefault(); }
  function onAxMove(e) {
    if (!V) return;
    if (!drag) { const p = local(e, axis); if (p.x < V.L) { hideTip(); return; } const i = axI(e); showTip(e, `<b>${M.fmt(M.T[i])}</b> · ${M.perSampleWaiters[i]} waiting<br><i>click = select sample · drag = time range · shift+click = compare</i>`); return; }
    const i = axI(e); if (i === drag.b) return;
    drag.b = i; drag.moved = drag.a !== drag.b || drag.moved;
    if (opt.zoom) paintOverlay(); else BUS.set({ range: [Math.min(drag.a, drag.b), Math.max(drag.a, drag.b)] }, 'lanes');
  }
  function onAxUp(e) {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.moved || d.a === d.b) { if (e.shiftKey) BUS.set({ compare: st.compare === d.a ? null : d.a }, 'lanes'); else BUS.set({ t: d.a }, 'lanes'); paintOverlay(); return; }
    if (opt.zoom) BUS.set({ range: [Math.min(d.a, d.b), Math.max(d.a, d.b)] }, 'lanes');
    paintOverlay();
  }

  // ---------- controls + legend ----------
  function buildCtl() {
    ctl.innerHTML =
      `<label>Lane budget <select data-o="budget">${[20, 34, 50].map(v => `<option${v === opt.budget ? ' selected' : ''}>${v}</option>`).join('')}</select></label>` +
      `<label>Arrows <select data-o="arrows"><option value="first">first sample of each wait</option><option value="changes">+ every blocker change</option><option value="focus">hovered / pinned path only</option><option value="off">off</option></select></label>` +
      `<label>Sibling order <select data-o="order"><option value="tree">tree</option><option value="arrival">arrival</option><option value="longest">longest wait</option></select></label>` +
      `<label><input type="checkbox" data-o="zoom"> Zoom to range</label>` +
      `<button type="button" data-o="expand">Expand all</button><button type="button" data-o="collapse">Collapse all</button>` +
      `<span class="ctl-note"></span>`;
    noteEl = ctl.querySelector('.ctl-note');
    const q = s => ctl.querySelector(`[data-o="${s}"]`);
    q('budget').onchange = e => { opt.budget = +e.target.value; BUS.set({ collapsed: LX.defaultCollapsed(opt.budget, MAX_CHAINS) }, 'lanes'); };
    q('arrows').onchange = e => { opt.arrows = e.target.value; render(); };
    q('order').onchange = e => { opt.order = e.target.value; render(); };
    q('zoom').onchange = e => { opt.zoom = e.target.checked; render(); };
    q('expand').onclick = () => BUS.set({ collapsed: new Set() }, 'lanes');
    q('collapse').onclick = () => BUS.set({ expanded: new Set(), collapsed: new Set(LX.chains.slice(0, MAX_CHAINS).map(c => c.id)) }, 'lanes');
  }
  function buildLegend() {
    const sw = (bg, extra) => `<i style="background:${bg};${extra || ''}"></i>`;
    const hatch = 'repeating-linear-gradient(45deg,#9aa5b1 0 2px,rgba(154,165,177,.25) 2px 4px)';
    legendEl.innerHTML =
      `<span class="it">${sw('linear-gradient(90deg,#f2b8c0,#C8001E 70%)')}<b>waiting</b> colour = event, pale → full = observed age 0 → ≥2m</span>` +
      `<span class="it">${sw('#C8001E', 'box-shadow:inset 0 0 0 1.6px var(--m-fg)')}waits &amp; blocks</span>` +
      `<span class="it"><b>holder</b> ${sw(M.ACT.cpu)}CPU ${sw(M.ACT.io)}I/O ${sw(M.ACT.wait)}waiting ${sw(hatch)}not seen in ASH</span>` +
      `<span class="it">↑ waits on (dashed: other chain)</span>` +
      `<span class="it">⊣ released · ✕ left (timeout?) · ↗ acquired · › still waiting · notch = blocker changed · top tick = SQL re-executed</span>` +
      `<span class="it" style="color:${AMBER}">] mass release (observed, not proven)</span>`;
  }

  // ---------- BUS ----------
  function onBus(ch) {
    if (!V) return;
    if (ch.expanded || ch.collapsed || (ch.range && opt.zoom)) { render(); return; }
    if (ch.hover || ch.focus || ch.chain || ch.matches) {
      restyle(ch);
      if (opt.arrows === 'focus' && (ch.hover || ch.focus)) drawFocusArrows();
    }
    if (ch.t || ch.compare || ch.range || ch.hover) paintOverlay();
    if (ch.focus && st.focus) scrollToKey(st.focus);
  }
  function scrollToKey(k) {                    // keep a focused lane visible inside the inner scroll box
    const a = V.lanesOf.get(k); if (!a || !a.length || !scroller.style.maxHeight) return;
    const r = V.rows[a[0]], top = scroller.scrollTop, h = scroller.clientHeight;
    if (r.y < top || r.y + r.hh > top + h) scroller.scrollTop = Math.max(0, r.y - h / 3);
  }

  function mount(h, c) {
    host = h; ctl = c;
    host.textContent = '';
    root = document.createElement('div'); root.className = 'lnv';
    legendEl = document.createElement('div'); legendEl.className = 'lnv-legend';
    const NS = 'http://www.w3.org/2000/svg';
    axis = document.createElementNS(NS, 'svg'); axis.setAttribute('class', 'mk lnv-axis');
    scroller = document.createElement('div'); scroller.className = 'lnv-scroll';
    main = document.createElementNS(NS, 'svg'); main.setAttribute('class', 'mk lnv-main');
    scroller.appendChild(main); root.appendChild(legendEl); root.appendChild(axis); root.appendChild(scroller); host.appendChild(root);
    buildCtl(); buildLegend();
    main.addEventListener('mousemove', e => { mvE = e; if (!mvRaf) mvRaf = requestAnimationFrame(onMove); });
    main.addEventListener('mouseleave', () => { mvE = null; hideTip(); setHover(null); });
    main.addEventListener('click', onClick);
    axis.addEventListener('pointerdown', onAxDown);
    axis.addEventListener('pointermove', onAxMove);
    axis.addEventListener('pointerup', onAxUp);
    axis.addEventListener('pointerleave', () => { if (!drag) hideTip(); });
    BUS.on(onBus);
    let rz = null, lastW = 0;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { const w = host.clientWidth; if (w && w !== lastW) { lastW = w; render(); } }, 120); });
    render(); lastW = host.clientWidth;
  }

  // perf = last render / restyle timings (ms) and element count; _state/_reset are for tests
  LV.lanes = { mount, perf, opt, render: () => render(), _state: () => V, _reset: () => { maxRunCache.clear(); } };
})();
