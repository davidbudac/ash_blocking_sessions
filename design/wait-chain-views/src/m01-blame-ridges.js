MOCK.add({
  id: 'm01',
  title: 'Blame ridges — one ridge per root blocker, with a “what was the holder doing” ribbon',
  question: 'Who caused the pain, when did each problem start and end, how many sessions did it hold hostage — and was the lock holder actually doing anything?',
  scores: { value: 3, effort: 1, wild: 1 },
  read: [
    'One row per <b>root blocker</b>, or per group of interchangeable holders. Rows are ordered by onset, so the page reads top→bottom like the incident unfolded; the “sort” control switches to impact.',
    'Ridge height = sessions held hostage downstream at each sample. It is √-scaled, so a 150-session pile-up and a 2-session one both stay visible. The peak count is printed above each ridge.',
    'The ribbon under each ridge is the <b>holder’s own activity</b>: <span style="color:#4F8A2D">■ ON CPU</span>, <span style="color:#1F77B4">■ I/O</span>, <span style="color:#C8001E">■ waiting</span>; hatched = never sampled, the classic idle-in-transaction suspect. In a group row the cell is split by holder share.',
    '<b>At scale (dozens typical, ~200 max):</b> three or more root sessions on the <i>same resource</i> are merged into one row. That resource is the same row, ITL block, table, lock id or library object, or the same object for buffer/gc waits. A hand-off convoy becomes “×40 · convoy”, with ticks where the lock changed hands. It is called a convoy only when waiters are seen re-parenting from one holder to the next. Only the top 12 rows by session-time are drawn; the rest are summed into one grey “+K more” row.'
  ],
  better: [
    'The current lanes show <i>victims</i>; this shows <i>culprits</i>. On the stress set, 474 waiting sessions and 115 root sessions fit in 13 rows, so a 2-hour window stays one screen.',
    'Turns the outlined “holding a lock” bar into evidence: “the payroll holder held ~150 sessions for 7 minutes and was seen on CPU in 4 samples” is the root-cause sentence a DBA needs.',
    'Auto-flag (⚠) when holders are unseen for most of their blocking life.'
  ],
  cost: [
    'Cheap: per-sample roots, the existing <code>b*</code> enrichment and one ECharts custom series.',
    'Mid-chain blockers are folded into their root (the 3-level cascade inside the hot-row pile-up). Clicking a ridge would expand into today’s lanes for that chain.',
    'Rows can mix holders from different modules when they took turns on the same resource. The row then says “+1”, and the tooltip lists the holders.'
  ],
  render(host, M) {
    const TOP_N = 12, IDLE_MIN = 6, IDLE_SHARE = 0.8;
    const W = 760, pitch = 48, ridgeH = 50, L = 196, R = 652;

    // ---- group root sessions that hold the same resource (shared rule: ≥ 3 roots on one resource) ----
    // Resource = what the root's DIRECT waiters wait on: TX row file/block/row, ITL block, TM object,
    // UL lock id, library-cache object (holder's bObj), buffer/gc/read-by-other keyed by object
    // (hot blocks migrate). 1–2 roots on a resource stay individually named culprits.
    const resKey = r => {
      const ev = r.ev || '';
      if (/^enq: TX - row lock/.test(ev)) return 'TX|' + r.obj + (r.curFile != null ? '|' + r.curFile + '/' + r.curBlock + '/' + r.curRow : '');
      if (/^enq: TX/.test(ev)) return 'TX|' + r.obj + (r.curFile != null ? '|' + r.curFile + '/' + r.curBlock : '');
      if (/^enq: TM/.test(ev)) return 'TM|' + (r.obj || r.p2);
      if (/^enq: UL/.test(ev)) return 'UL|' + r.p2;
      if (/^enq: /.test(ev)) return ev + '|' + r.p2 + '|' + r.p3;
      if (/buffer busy|read by other|^gc /.test(ev)) return 'BLK|' + r.obj;
      if (/^library cache|^cursor: /.test(ev)) return 'LC|' + (r.bObj || r.obj);
      return ev + '|' + r.obj;
    };
    const dres = new Map();
    M.rows.forEach(r => {
      const rk = M.rootAt(r.i, r.k); if (r.bk !== rk) return;
      if (!dres.has(rk)) dres.set(rk, new Map());
      const m = dres.get(rk), k = resKey(r); m.set(k, (m.get(k) || 0) + 1);
    });
    const byRes = new Map();
    M.roots.forEach(Rt => {
      const res = dres.has(Rt.k) ? [...dres.get(Rt.k).entries()].sort((a, b) => b[1] - a[1])[0][0] : 'ROOT|' + Rt.k;
      if (!byRes.has(res)) byRes.set(res, []); byRes.get(res).push(Rt);
    });
    const gmap = new Map();
    byRes.forEach((list, res) => (list.length >= 3 ? [list] : list.map(Rt => [Rt])).forEach(members => {
      const key = members.length > 1 ? res : members[0].k;
      const named = members.filter(Rt => !Rt.anon), mas = new Map();
      named.forEach(Rt => mas.set(Rt.ma, (mas.get(Rt.ma) || 0) + Rt.sessionMs));
      const ma = mas.size ? [...mas.entries()].sort((a, b) => b[1] - a[1])[0][0] + (mas.size > 1 ? ' +' + (mas.size - 1) : '') : members[0].ma;
      const G = { key, res, members, per: M.T.map(() => 0), holdersAt: M.T.map(() => []), sessionMs: 0,
        anon: !named.length, ma, ev: members[0].ev, obj: members[0].obj, user: members[0].user };
      members.forEach(Rt => { G.sessionMs += Rt.sessionMs; Rt.per.forEach((v, i) => { if (v > 0) { G.per[i] += v; G.holdersAt[i].push(Rt); } }); });
      gmap.set(key, G);
    }));
    let groups = [...gmap.values()];
    groups.forEach(G => {
      const nz = G.per.map((v, i) => v ? i : -1).filter(i => i >= 0);
      G.first = nz[0]; G.last = nz[nz.length - 1]; G.peak = Math.max(...G.per);
      G.maxConc = Math.max(...G.holdersAt.map(h => h.length));
      // hand-off evidence: a waiter blocked by one holder of the group is blocked by another one next sample
      G.handoffs = 0;
      for (let i = G.first + 1; i <= G.last; i++) {
        const cur = new Set(G.holdersAt[i].map(r => r.k)), prev = new Set(G.holdersAt[i - 1].map(r => r.k));
        if (!cur.size || !prev.size) continue;
        for (const r of M.at[i].values()) {
          if (!cur.has(r.bk)) continue;
          const p = M.at[i - 1].get(r.k);
          if (p && prev.has(p.bk) && p.bk !== r.bk) { G.handoffs++; break; }
        }
      }
    });
    groups.sort((a, b) => b.sessionMs - a.sessionMs);
    const shown = groups.slice(0, TOP_N), rest = groups.slice(TOP_N);
    shown.forEach((G, n) => { G.color = n < M.ROOT_PALETTE.length ? M.ROOT_PALETTE[n] : M.MINOR_GREY; });
    let other = null;
    if (rest.length) {
      other = { other: true, members: [].concat(...rest.map(g => g.members)), per: M.T.map((_, i) => rest.reduce((s, g) => s + g.per[i], 0)),
        sessionMs: rest.reduce((s, g) => s + g.sessionMs, 0), color: M.MINOR_GREY, groups: rest };
      const nz = other.per.map((v, i) => v ? i : -1).filter(i => i >= 0);
      other.first = nz[0]; other.last = nz[nz.length - 1]; other.peak = Math.max(...other.per);
    }

    // ---- controls ----
    const ctl = document.createElement('div'); ctl.className = 'mctl';
    ctl.innerHTML = `<label for="m01sort">sort</label><select id="m01sort"><option value="onset">by onset (story order)</option><option value="impact">by session-time</option></select>` +
      `<span>${M.roots.length} root sessions → ${groups.length} rows (≥ 3 holders on one resource merged) · top ${shown.length} drawn${rest.length ? ` · ${rest.length} more summed in the last row` : ''}</span>`;
    host.appendChild(ctl);
    const box = document.createElement('div'); host.appendChild(box);
    const sel = ctl.querySelector('select');
    sel.onchange = () => draw(sel.value);
    draw('onset');

    function draw(order) {
      box.innerHTML = '';
      const rows = shown.slice().sort(order === 'onset' ? (a, b) => a.first - b.first || b.sessionMs - a.sessionMs : (a, b) => b.sessionMs - a.sessionMs);
      if (other) rows.push(other);
      const top = 34, H = top + rows.length * pitch + 34;
      const s = M.svg(box, W, H);
      const x = M.timeScale(L, R);
      const unkFill = M.hatch(s, '#9aa5b1', 'rgba(154,165,177,.18)');
      const maxPeak = Math.max(...rows.map(r => r.peak));
      const hOf = c => c > 0 ? Math.max(5, Math.sqrt(c / maxPeak) * ridgeH) : 0;
      const maxMs = Math.max(...rows.map(r => r.sessionMs));
      M.legend(s, L, 14, [
        { color: M.ACT.cpu, label: 'holder ON CPU' }, { color: M.ACT.io, label: 'on I/O' },
        { color: M.ACT.wait, label: 'waiting' }, { fill: unkFill, outline: '#9aa5b1', label: 'not in ASH' }
      ]);
      M.el('text', { x: W - 2, y: 14, 'text-anchor': 'end', class: 'lg', text: 'blocked session-time' }, s);
      const g = M.el('g', {}, s);
      M.timeAxis(g, x, H - 26, top - 6);
      const px = x(M.peakI);
      M.el('line', { x1: px, x2: px, y1: top - 8, y2: H - 26, stroke: 'var(--m-fg)', 'stroke-dasharray': '3 3', opacity: .45 }, g);
      M.el('text', { x: px + 4, y: top - 10, class: 'small muted', text: `peak ${M.perSampleWaiters[M.peakI]} waiting` }, g);

      rows.forEach((G, n) => {
        const base = top + n * pitch + 32;
        const row = M.el('g', {}, g);
        const nH = G.members.length;
        // label
        let l1, l2;
        if (G.other) {
          l1 = G.groups.length === nH ? `+${nH} more roots` : `+${G.groups.length} more rows · ${nH} holders`;
          const names = [...new Set(G.groups.map(q => q.anon ? '[' + M.shortEv(q.ev) + ']' : q.ma.split('/')[0]))];
          l2 = 'summed: ' + names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '');
        } else if (nH === 1) {
          const Rt = G.members[0];
          l1 = `◆ ${Rt.inst === 2 ? '2:' : ''}${Rt.sid} ${G.anon ? '(holder not sampled)' : G.ma}`;
          l2 = `${G.anon ? '' : (G.user || '?') + ' · '}${M.shortEv(G.ev)} · ${G.obj}`;
        } else {
          // convoy = one holder at a time and waiters observed re-parenting from holder to holder
          const kind = G.maxConc === 1 ? (G.handoffs >= 2 ? 'convoy' : `${nH} separate`) : `≤${G.maxConc} at once${G.handoffs >= 2 ? ', rotating' : ''}`;
          l1 = `◆ ×${nH} ${G.anon ? 'holders not sampled' : G.ma}`;
          l2 = `${M.shortEv(G.ev)} · ${G.obj} · ${kind}`;
        }
        const t1 = M.el('text', { x: 0, y: base - 14, class: 'b', text: trunc(l1, 33) }, row);
        const t2 = M.el('text', { x: 0, y: base - 1, class: 'small muted', text: trunc(l2, 46) }, row);
        M.tip(t1, () => labelTip(G)); M.tip(t2, () => labelTip(G));
        M.el('line', { x1: L, x2: R, y1: base, y2: base, class: 'grid' }, row);
        // ridge
        let d = '';
        for (let i = G.first; i <= G.last; i++) {
          const y = base - hOf(G.per[i]);
          d += (i === G.first ? `M${x.left(i)},${base} L${x.left(i)},${y} ` : '') + `L${x(i)},${y} `;
        }
        d += `L${x.right(G.last)},${base - hOf(G.per[G.last])} L${x.right(G.last)},${base} Z`;
        M.el('path', { d, fill: G.color, 'fill-opacity': G.other ? .55 : .78, stroke: 'var(--m-card)', 'stroke-width': 1.1 }, row);
        const pi = G.per.indexOf(G.peak);
        M.el('text', { x: x(pi), y: base - hOf(G.peak) - 3, 'text-anchor': 'middle', class: 'small b', text: G.peak }, row);
        // holder activity ribbon (only where the group is actually root-blocking)
        if (!G.other) {
          let unk = 0, tot = 0;
          for (let i = G.first; i <= G.last; i++) {
            const hs = G.holdersAt[i]; if (!hs.length) continue;
            const kinds = { cpu: 0, io: 0, wait: 0, unknown: 0 };
            hs.forEach(Rt => { const a = M.activityAt(i, Rt.k); const k = a ? a.kind : 'unknown'; kinds[k]++; tot++; if (k === 'unknown') unk++; });
            let yy = base + 2;
            ['cpu', 'io', 'wait', 'unknown'].forEach(k => {
              if (!kinds[k]) return; const hh = 7 * kinds[k] / hs.length;
              M.el('rect', { x: x.left(i) + .3, y: yy, width: Math.max(.6, x.step - .6), height: hh, fill: k === 'unknown' ? unkFill : M.ACT[k] }, row);
              yy += hh;
            });
            // hand-off tick: the set of holders changed since the previous involved sample
            if (nH > 1 && i > G.first && G.holdersAt[i - 1].length && !sameSet(hs, G.holdersAt[i - 1])) {
              M.el('line', { x1: x.left(i), x2: x.left(i), y1: base + 10, y2: base + 14, class: 'stroke-ink', 'stroke-width': .8, opacity: .55 }, row);
            }
          }
          if (tot >= IDLE_MIN && unk / tot > IDLE_SHARE) {
            const tx = Math.min(x.right(G.last) + 4, R - 70);
            M.el('text', { x: tx, y: base + 9, class: 'small b', style: 'fill:#b9770e', text: '⚠ idle-in-txn?' }, row);
          }
        }
        // bill
        const bw = Math.max(2, (W - 664 - 44) * G.sessionMs / maxMs);
        M.el('rect', { x: 664, y: base - 12, width: bw, height: 10, rx: 2, fill: G.color, 'fill-opacity': .85 }, row);
        M.el('text', { x: 664 + bw + 4, y: base - 3, class: 'small', text: M.dur(G.sessionMs) }, row);
        // hover per sample
        for (let i = G.first; i <= G.last; i++) {
          const hit = M.el('rect', { x: x.left(i), y: base - ridgeH, width: x.step, height: ridgeH + 14, fill: 'transparent' }, row);
          M.tip(hit, () => sampleTip(G, i));
        }
      });
    }

    function sameSet(a, b) { if (a.length !== b.length) return false; const s = new Set(a.map(r => r.k)); return b.every(r => s.has(r.k)); }
    function trunc(t, n) { return t.length > n ? t.slice(0, n - 1) + '…' : t; }
    function labelTip(G) {
      if (G.other) return `<b>${G.groups.length} more groups</b> (${G.members.length} holders), ≈${M.dur(G.sessionMs)}<br>` +
        G.groups.slice(0, 8).map(q => `${M.esc(q.anon ? '[not sampled] ' + M.shortEv(q.ev) + ' · ' + q.obj : q.ma)} ×${q.members.length} · ${M.dur(q.sessionMs)}`).join('<br>') + (G.groups.length > 8 ? '<br>…' : '');
      const hs = G.members.slice().sort((a, b) => b.sessionMs - a.sessionMs);
      return `<b>${M.esc(G.anon ? 'holder(s) not sampled in ASH' : G.ma)}</b> · ${M.esc(M.shortEv(G.ev))} · ${M.esc(G.obj)}<br>` +
        `${hs.length} holder session(s), ≤${G.maxConc} at once` + (G.handoffs ? `, ${G.handoffs} observed hand-offs (waiters re-parented)` : '') + ` · ≈${M.dur(G.sessionMs)}<br>` +
        hs.slice(0, 6).map(r => `◆${r.sid} · ${M.dur(r.sessionMs)}`).join(', ') + (hs.length > 6 ? `, … +${hs.length - 6}` : '');
    }
    function sampleTip(G, i) {
      const mods = new Map(); let direct = 0;
      const set = new Set((G.other ? G.members : G.holdersAt[i]).map(r => r.k));
      M.at[i].forEach(r => { if (set.has(M.rootAt(i, r.k))) { const k = r.module + '/' + r.action; mods.set(k, (mods.get(k) || 0) + 1); if (set.has(r.bk)) direct++; } });
      const ml = [...mods.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4).map(([k, v]) => `${v}× ${M.esc(k)}`).join('<br>');
      let holder = '';
      if (!G.other) {
        const hs = G.holdersAt[i];
        holder = hs.length === 1 ? `holder ◆${hs[0].sid}: ${M.esc((M.activityAt(i, hs[0].k) || { text: 'not involved' }).text)}`
          : `${hs.length} holders at this sample`;
      }
      return `<b>${M.fmt(M.T[i])}</b> · ${M.esc(G.other ? 'other groups' : (G.anon ? '[not sampled] ' + M.shortEv(G.ev) : G.ma))}<br>` +
        `holding <b>${G.per[i]}</b> session(s) (${direct} direct)` + (holder ? `<br>${holder}` : '') + (ml ? `<br><span style="opacity:.75">victims:</span><br>${ml}` : '');
    }
  }
});
