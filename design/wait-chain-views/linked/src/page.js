// Page shell for the linked prototype: overview strip (time brush), lanes (LV.lanes), stable graph
// (LV.graph), shared detail panel, search, keyboard. Views register on window.LV before this runs.
(function () {
  'use strict';
  const M = window.M, LX = window.LX, BUS = window.BUS, LV = window.LV || {};
  const N = M.T.length, st = BUS.state;
  st.t = M.peakI;
  st.collapsed = LX.defaultCollapsed();
  const $ = id => document.getElementById(id);
  const esc = M.esc;

  // ---------- header controls ----------
  const cur = M.dataset;
  document.querySelectorAll('.dataset a').forEach(a => {
    if (a.getAttribute('data-ds') === cur) a.setAttribute('aria-current', 'true');
    a.addEventListener('click', e => { e.preventDefault(); if (a.getAttribute('data-ds') === cur) return; location.hash = a.getAttribute('data-ds') === 'stress' ? 'stress' : ''; location.reload(); });
  });
  const layoutSel = $('layoutSel');
  const applyLayout = () => { document.body.classList.toggle('side', layoutSel.value === 'side'); window.dispatchEvent(new Event('resize')); };
  layoutSel.onchange = applyLayout;
  const search = $('search'); let sT = null;
  search.oninput = () => { clearTimeout(sT); sT = setTimeout(() => { const m = LX.match(search.value); BUS.set({ search: search.value, matches: m }, 'page'); $('searchNote').textContent = m ? `${m.size} session${m.size === 1 ? '' : 's'}` : ''; }, 150); };
  search.onkeydown = e => {
    if (e.key !== 'Enter' || !st.matches || !st.matches.size) return;
    for (let d = 1; d <= N; d++) { const i = (st.t + d) % N; for (const k of st.matches) if (M.at[i].has(k) || M.childrenAt(i, k).length) { const c = LX.chainOf(k); BUS.set({ t: i, focus: k, chain: c ? c.id : null }, 'page'); return; } }
  };

  // ---------- overview strip: waiting sessions per sample by wait class; brush = range, click = t ----------
  function overview() {
    const host = $('overview'); host.textContent = '';
    const W = 1000, H = 96, L = 210, R = 990, top = 8, bot = 70;
    const s = M.svg(host, W, H), x = M.timeScale(L, R);
    const wcs = [...new Set(M.rows.map(r => r.wc || 'Other'))];
    const per = M.T.map((_, i) => { const m = {}; M.at[i].forEach(r => { const w = r.wc || 'Other'; m[w] = (m[w] || 0) + 1; }); return m; });
    const mx = Math.max(...M.perSampleWaiters), y = v => bot - (bot - top) * v / mx;
    const base = M.T.map(() => 0);
    wcs.sort((a, b) => a < b ? -1 : 1).forEach(w => {
      let d = '';
      M.T.forEach((_, i) => { d += (i ? 'L' : 'M') + x(i) + ',' + y(base[i] + (per[i][w] || 0)); });
      for (let i = N - 1; i >= 0; i--) d += 'L' + x(i) + ',' + y(base[i]);
      M.el('path', { d: d + 'Z', fill: M.WC[w] || M.WC.Other, opacity: .9 }, s);
      M.T.forEach((_, i) => { base[i] += per[i][w] || 0; });
    });
    M.timeAxis(s, x, bot, null);
    M.el('text', { x: 0, y: 18, class: 'small b', text: 'Waiting sessions by wait class' }, s);
    M.el('text', { x: 0, y: 32, class: 'small muted', text: `peak ${mx} · drag to brush a range · click a sample` }, s);
    M.el('text', { x: L - 6, y: top + 8, 'text-anchor': 'end', class: 'tick', text: mx }, s);
    const rangeG = M.el('g', {}, s), cursor = M.el('g', {}, s);
    const hit = M.el('rect', { x: L, y: top, width: R - L, height: bot - top, fill: 'transparent', style: 'cursor:crosshair' }, s);
    const toI = e => { const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return Math.max(0, Math.min(N - 1, x.invert(pt.matrixTransform(s.getScreenCTM().inverse()).x))); };
    let down = null;
    hit.addEventListener('pointerdown', e => { down = toI(e); hit.setPointerCapture(e.pointerId); });
    hit.addEventListener('pointermove', e => { if (down == null) return; const i = toI(e); if (i !== down) BUS.set({ range: [Math.min(i, down), Math.max(i, down)] }, 'overview'); });
    hit.addEventListener('pointerup', e => { const i = toI(e); if (down === i) BUS.set({ t: i }, 'overview'); down = null; });
    M.tip(hit, e => { const i = toI(e); return `<b>${M.fmt(M.T[i])}</b> · ${M.perSampleWaiters[i]} waiting`; });
    function paint() {
      rangeG.textContent = ''; cursor.textContent = '';
      if (st.range && st.range[0] >= 0 && st.range[1] < N) M.el('rect', { x: x.left(st.range[0]), y: top, width: x.right(st.range[1]) - x.left(st.range[0]), height: bot - top, fill: 'var(--m-accent)', opacity: .16 }, rangeG);
      M.el('line', { x1: x(st.t), x2: x(st.t), y1: top - 4, y2: bot, stroke: '#2980b9', 'stroke-width': 1.5 }, cursor);
      if (st.compare != null) M.el('line', { x1: x(st.compare), x2: x(st.compare), y1: top - 4, y2: bot, stroke: '#b9770e', 'stroke-width': 1.5, 'stroke-dasharray': '3 2' }, cursor);
      $('rangeNote').innerHTML = st.range ? `range ${M.fmt(M.T[st.range[0]])}–${M.fmt(M.T[st.range[1]])} · <a href="#" id="clearRange">clear</a>` : '';
      const cr = $('clearRange'); if (cr) cr.onclick = e => { e.preventDefault(); BUS.set({ range: null }, 'page'); };
    }
    paint();
    BUS.on(ch => { if (ch.t || ch.range || ch.compare) paint(); });
  }

  // ---------- detail panel: focus session > isolated chain > selected sample ----------
  const END = { released: 'released (holder no longer blocking next sample)', left: 'left while the holder was still blocking — timeout / cancel?',
    acquired: 'acquired the lock (became the holder next sample)', 'window-end': 'still waiting at window end' };
  function actMix(c) { const a = c.act, n = c.involved || 1; return ['cpu', 'io', 'wait', 'unknown'].filter(k => a[k]).map(k => `<span class="sw" style="background:${k === 'unknown' ? '#9aa5b1' : M.ACT[k]}"></span>${{ cpu: 'CPU', io: 'I/O', wait: 'waiting', unknown: 'not in ASH' }[k]} ${Math.round(100 * a[k] / n)}%`).join(' '); }
  function chainBtn(c) { return c ? `<a href="#" data-chain="${esc(c.id)}">${esc(c.label)}</a>` : '—'; }
  function sidBtn(k) { return `<a href="#" data-focus="${esc(k)}">${esc(LX.sidTxt(k))}</a>`; }
  function detail() {
    const el = $('detail');
    let h = '';
    if (st.focus) {
      const k = st.focus, s = M.sessions.get(k) || {}, c = LX.chainOf(k), runs = LX.waitEpisodes(k);
      const holdS = M.T.map((_, i) => M.childrenAt(i, k).length).filter(n => n > 0);
      h += `<h3>${s.anon ? '◆' : ''} ${esc(LX.sidTxt(k))} · ${esc(s.anon ? 'identity not sampled' : s.ma)} <span class="muted">${esc(s.user || '')}</span>` +
        `<button type="button" data-clear="focus">×</button></h3>`;
      h += `<p>chain ${chainBtn(c)} · ${runs.length ? runs.length + ' wait episode(s)' : 'never waited'} · ${holdS.length ? `held others in ${holdS.length} samples (max ${Math.max(...holdS)})` : 'never held anyone'}</p>`;
      const r = M.at[st.t].get(k);
      if (r) h += `<p><b>${M.fmt(M.T[st.t])}</b>: waiting on ${LX.pathUp(st.t, k).slice(1).map(sidBtn).join(' → ')} · ${esc(r.ev)}</p>`;
      else if (M.childrenAt(st.t, k).length) { const a = M.activityAt(st.t, k); h += `<p><b>${M.fmt(M.T[st.t])}</b>: holding ${LX.subtree(st.t, k).size} session(s) · ${esc(a ? a.text : '')}</p>`; }
      if (runs.length) {
        h += `<table><tr><th>wait</th><th>observed</th><th>on</th><th>event · resource</th><th>end</th></tr>` + runs.slice(0, 8).map(run => {
          const bs = [...new Set(run.rows.map(x => x.bk))];
          const age = LX.ageAt(run, run.l);
          return `<tr><td>${M.fmt(M.T[run.f])}${run.startOpen ? '*' : ''}–${M.fmt(M.T[run.l])}</td><td>≥ ${M.dur(age.lo + M.STEP)}${run.tw ? ` (TIME_WAITED ${M.dur(run.tw / 1000)})` : ''}</td>` +
            `<td>${bs.slice(0, 3).map(sidBtn).join(', ')}${bs.length > 3 ? ` +${bs.length - 3}` : ''}${run.hops.length ? ` · ${run.hops.length} hand-off(s)` : ''}${run.execs > 1 ? ` · ${run.execs} executions (retry?)` : ''}</td>` +
            `<td>${esc(M.shortEv(run.ev))} · ${esc(run.res.replace(/^\w+\|/, ''))}</td><td>${esc(END[run.end])}</td></tr>`;
        }).join('') + (runs.length > 8 ? `<tr><td colspan="5">… ${runs.length - 8} more</td></tr>` : '') + `</table>`;
        if (runs.some(x => x.startOpen)) h += `<p class="muted">* already waiting when the window opened — the wait may be older.</p>`;
      }
      const sqls = [...((LX.info.get(k) || {}).sql || [])].slice(0, 3);
      if (sqls.length) h += sqls.map(id => `<p class="sql"><code>${esc(id)}</code> ${esc(((M.meta.sqlText || {})[id] || '').slice(0, 140))}</p>`).join('');
    } else if (st.chain && LX.chainById.get(st.chain)) {
      const c = LX.chainById.get(st.chain), rel = LX.releases(c);
      const vm = new Map(); c.members.forEach(k => { const s = M.sessions.get(k); vm.set(s.ma, (vm.get(s.ma) || 0) + 1); });
      h += `<h3>${esc(c.label)} <button type="button" data-clear="chain">×</button></h3>`;
      h += `<p>${c.handoff ? `hand-off chain: ${c.holders.length} holders took turns on ${esc(c.obj)}` : `root holder ${sidBtn(c.holders[0])}`} · ${M.fmt(M.T[c.f])}${c.f === 0 ? ' (already at window start)' : ''} → ${M.fmt(M.T[c.l])}${c.l === N - 1 ? ' (still at window end)' : ''} · ≈${M.dur(c.sessionMs)} blocked · peak ${c.peak}</p>`;
      h += `<p>holder evidence: ${actMix(c)}${c.idleSuspect ? ' · <b class="warn">⚠ holder not seen active — idle-in-transaction suspect (not proof)</b>' : ''}</p>`;
      if (rel.length) h += `<p>${rel.slice(0, 6).map(o => `${M.fmt(M.T[o.i])}: ${o.ks.length} waiters of ${sidBtn(o.holder)} ${o.kind === 'release' ? 'gone in one sample (COMMIT/ROLLBACK/kill?)' : 'left while it still blocked others'}`).join('<br>')}</p>`;
      h += `<p>victims: ${[...vm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([m, n]) => `${n}× ${esc(m)}`).join(', ')}</p>`;
    } else {
      const byC = new Map(); M.at[st.t].forEach((r, k) => { const c = LX.chainOf(k); if (c) byC.set(c, (byC.get(c) || 0) + 1); });
      h += `<h3>${M.fmt(M.T[st.t])} · ${M.perSampleWaiters[st.t]} waiting in ${byC.size} chain(s)</h3>`;
      h += `<p>${[...byC.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => `${chainBtn(c)} ${n}`).join(' · ')}${byC.size > 8 ? ' · …' : ''}</p>`;
      h += `<p class="muted">Click a lane, node or chain header to pin it here. ←/→ step samples · Esc clears · / search.</p>`;
    }
    el.innerHTML = h;
    el.querySelectorAll('[data-chain]').forEach(a => a.onclick = e => { e.preventDefault(); BUS.set({ chain: a.dataset.chain, focus: null }, 'detail'); });
    el.querySelectorAll('[data-focus]').forEach(a => a.onclick = e => { e.preventDefault(); BUS.set({ focus: a.dataset.focus }, 'detail'); });
    el.querySelectorAll('[data-clear]').forEach(b => b.onclick = () => { const p = {}; p[b.dataset.clear] = null; BUS.set(p, 'detail'); });
  }
  BUS.on(ch => { if (ch.t || ch.chain || ch.focus) detail(); });

  // ---------- keyboard ----------
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); BUS.set({ t: Math.max(0, Math.min(N - 1, st.t + (e.key === 'ArrowRight' ? 1 : -1))) }, 'keys');
    } else if (e.key === 'Escape') {
      if (st.compare != null) BUS.set({ compare: null }, 'keys'); else if (st.focus) BUS.set({ focus: null }, 'keys');
      else if (st.chain) BUS.set({ chain: null }, 'keys'); else if (st.range) BUS.set({ range: null }, 'keys');
    } else if (e.key === '/') { e.preventDefault(); search.focus(); }
  });

  // ---------- mount ----------
  overview();
  [['lanes', 'lanesHost', 'lanesCtl'], ['graph', 'graphHost', 'graphCtl']].forEach(([name, h, c]) => {
    try { if (LV[name] && LV[name].mount) LV[name].mount($(h), $(c)); else $(h).textContent = `(${name} view not built yet)`; }
    catch (e) { console.error(name, e); $(h).textContent = `${name} failed: ${e.message}`; }
  });
  detail();
})();
