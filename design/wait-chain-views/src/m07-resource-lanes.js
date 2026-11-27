MOCK.add({
  id: 'm07',
  title: 'Resource lanes — what were they fighting over?',
  question: 'Which row, block, table or library object was the bottleneck, who held it at each moment, how deep was the queue — and what kind of fix does it point to?',
  scores: { value: 3, effort: 2, wild: 2 },
  read: [
    'Lanes are <b>contended resources</b>, not sessions: a TX row (file/block/row), an ITL slot, a TM table lock, a hot buffer, a library-cache handle. They are grouped by object, and the hottest object comes first.',
    'Top band of each lane = <b>current holder</b> (root colour, labelled). A new label appears whenever ownership changes hands. A <b>hand-off chain</b> (≥ 3 holders taking turns) is drawn in two alternating brown shades with one count, not a label per holder.',
    'Below it = <b>queue depth</b> on that resource, coloured by wait event. Lane height grows with the worst queue (√).',
    'The object header gives a share of blocked session-time and a <b>fix hint</b> for the kind of contention.'
  ],
  better: [
    'DBAs fix <i>objects</i> (hot row, missing FK index, INITRANS, hot block, DDL timing), not SIDs. This view answers “what do I change?” directly.',
    'It shows when <b>one transaction holds several rows</b> (one holder band repeated on several lanes of an object), and when many sessions pile on one row (the tallest lane).',
    'Ownership hand-offs, such as a counter row passing from one short transaction to the next, show as the band changing shade at every hand-off. Session lanes can’t show this.'
  ],
  cost: [
    'Needs a resource key per row: <code>curFile/curBlock/curRow</code> for TX row locks, <code>p1/p2</code> (file#/block#) for buffer/gc waits, <code>p1</code> handle for library cache, <code>obj</code> for TM, <code>p2</code> for UL. All of these are already emitted.',
    '<code>CURRENT_OBJ#</code> can be stale (library-cache waiters still show a table), so the object for lib-cache comes from the holder’s current object. ROW_WAIT_* is the waiter’s view only.',
    'At ~200 concurrent: an object shows ≤ 7 lanes. Over that, ≥ 3 lanes with the same kind and holder become one “×N” lane, then the rest fold into “+N other”. Resources seen in ≤ 3 samples with ≤ 3 waiters fold into one “+N short-lived” lane. Whole objects past <b>Max lanes</b> (18, with a 44 px-per-lane height budget) fold into one “+K more objects” lane.',
    'Medium effort: a grouping pass plus a lane renderer similar to today’s, keyed by resource rather than SID.'
  ],
  render(host, M) {
    const W = 760, L = 206, R = 676, NT = M.T.length;
    // ---- scale settings (become report settings / constants) ----
    const LANES_PER_OBJ = 7;                     // incl. the "+N other" lane; an object with ≤ 7 lanes is shown whole
    const BLIP_SAMPLES = 3, BLIP_PEAK = 3;       // seen in ≤ 3 samples with ≤ 3 waiters → short-lived blip
    const GROUP_MIN = 3;                         // ≥ 3 lanes, same kind + same holder(s) → one ×N lane (only when over the cap)
    const CV_HOLDERS = 3, CV_HANDOFFS = 3, CV_MEAN_HOLD = 6;   // hand-off chain: ≥ 3 holders, ≥ 3 hand-offs, mean hold ≤ 6 samples
    const CV = ['#6d5440', '#a88b70'];          // hand-off chain: alternating shades (outside the root palette)
    const LANE_OPTS = [12, 18, 30, Infinity];
    let maxLanes = 18;
    const AREA_PER_LANE = 44;                    // lane-area budget = Max lanes × 44 svg units (hot lanes + headers count); 'all' lifts both

    // ---- resource key per waiter row ----
    function res(r) {
      const ev = r.ev || '';
      if (/^enq: TX - row lock/.test(ev)) return { obj: r.obj, key: `TX row ${r.curFile}/${r.curBlock}/${r.curRow}`, kind: 'row' };
      if (/^enq: TX - allocate ITL/.test(ev)) return { obj: r.obj, key: `ITL block ${r.curFile}/${r.curBlock}`, kind: 'itl' };
      if (/^enq: TM/.test(ev)) return { obj: r.obj, key: 'TM table lock', kind: 'tm' };
      if (/^enq: UL/.test(ev)) return { obj: r.obj, key: `UL lock id ${r.p2}`, kind: 'ul' };
      if (/^library cache/.test(ev)) return { obj: r.bObj || r.obj, key: `lib cache handle …${String(r.p1).slice(-4)}`, kind: 'lib' };
      if (/^gc /.test(ev)) return { obj: r.obj, key: `gc block ${r.p1}/${r.p2}`, kind: 'gc' };
      if (/read by other/.test(ev)) return { obj: r.obj, key: `read-by-other ${r.p1}/${r.p2}`, kind: 'rbo' };
      if (/buffer busy/.test(ev)) return { obj: r.obj, key: `buffer ${r.p1}/${r.p2}`, kind: 'block' };
      return { obj: r.obj, key: M.shortEv(ev), kind: 'other' };
    }
    const HINT = {
      hotrow: 'hot row: dozens serialised on one row → commit sooner / redesign the balance row',
      convoy: 'hand-off chain: short transactions take turns on one row → use a sequence / cache the counter',
      row: 'row locks: holder keeps its transaction open → commit sooner',
      itl: 'ITL shortage → raise INITRANS / PCTFREE on the table',
      tm: 'TM lock: LOCK TABLE / DDL, or unindexed foreign key → index FK columns',
      ul: 'user lock: DBMS_LOCK held by the application → check why the holder keeps it',
      block: 'hot blocks under concurrent DML → hash-partition / reverse-key / ASSM',
      gc: 'cross-instance block ping-pong → service-to-instance affinity',
      rbo: 'same blocks read concurrently by full scans → fix the scans / cache',
      lib: 'DDL / recompile while the package is in use → schedule it off-peak',
      other: ''
    };
    const KIND_LAB = { hotrow: 'hot row', convoy: 'hand-off chain', row: 'row lock', itl: 'ITL', tm: 'table lock', ul: 'user lock', block: 'hot block', gc: 'RAC block', rbo: 'shared scan', lib: 'library cache', other: '' };
    const NOUN = { hotrow: 'TX rows', convoy: 'TX rows', row: 'TX rows', itl: 'ITL blocks', tm: 'TM locks', ul: 'user locks', block: 'buffers', gc: 'gc blocks', rbo: 'blocks', lib: 'lib cache handles', other: 'resources' };

    // ---- lanes = resources; per-sample stats ----
    const lanes = new Map();
    M.rows.forEach(r => {
      const q = res(r), lk = q.obj + '|' + q.key;
      if (!lanes.has(lk)) lanes.set(lk, { type: 'res', lk, obj: q.obj, key: q.key, kind: q.kind, per: M.T.map(() => []) });
      lanes.get(lk).per[r.i].push(r);
    });
    function dominant(rs) {                        // most frequent holder among a sample's rows
      let best = null, bn = 0; const m = new Map();
      rs.forEach(r => { const c = (m.get(r.bk) || 0) + 1; m.set(r.bk, c); if (c > bn) { bn = c; best = r.bk; } });
      return best;
    }
    function stats(ln) {
      ln.rows = 0; ln.n = 0; ln.peak = 0; ln.holders = new Set(); ln.handoffs = 0;
      let prev = null, runs = 0, last = -2;
      ln.holdAt = ln.per.map((rs, i) => {
        if (!rs.length) return null;
        ln.rows += rs.length; ln.n++; ln.peak = Math.max(ln.peak, rs.length);
        rs.forEach(r => ln.holders.add(r.bk));
        const h = dominant(rs);
        if (h !== prev || i !== last + 1) runs++;
        if (prev && h !== prev) ln.handoffs++;
        prev = h; last = i;
        return h;
      });
      ln.ms = ln.rows * M.STEP;
      ln.runs = runs;
      return ln;
    }
    lanes.forEach(ln => {
      stats(ln);
      if (ln.kind === 'row' && ln.peak >= 10) ln.kind = 'hotrow';
      ln.convoy = ln.holders.size >= CV_HOLDERS && ln.handoffs >= CV_HANDOFFS && ln.n / ln.runs <= CV_MEAN_HOLD;
      if (ln.convoy && (ln.kind === 'row' || ln.kind === 'hotrow')) ln.kind = 'convoy';
      ln.blip = ln.n <= BLIP_SAMPLES && ln.peak <= BLIP_PEAK;
    });
    // aggregate lane (×N group, +N other, +K more objects): concatenated per-sample rows
    function merge(type, members, extra) {
      const per = M.T.map((_, i) => [].concat(...members.map(m => m.per[i])));
      const ln = stats(Object.assign({ type, members, per, obj: members[0].obj, kind: members[0].kind, lk: type + ':' + members[0].lk }, extra || {}));
      ln.blips = members.filter(m => m.blip).length;
      return ln;
    }

    // ---- objects, per-object folding ----
    const objs = new Map();
    lanes.forEach(ln => {
      if (!objs.has(ln.obj)) objs.set(ln.obj, { obj: ln.obj, lanes: [], ms: 0 });
      const o = objs.get(ln.obj); o.lanes.push(ln); o.ms += ln.ms;
    });
    const objList = [...objs.values()].sort((a, b) => b.ms - a.ms);
    const stat = { grouped: 0, blips: 0, other: 0 };
    objList.forEach(o => {
      o.lanes.sort((a, b) => b.ms - a.ms);
      let ls = o.lanes.slice(), rest = [];
      if (ls.length > LANES_PER_OBJ) {           // over the cap: same kind + same holder(s) → one ×N lane
        const g = new Map();
        ls.forEach(l => { if (l.convoy) return; const sig = l.kind + '|' + [...l.holders].sort().join(','); if (!g.has(sig)) g.set(sig, []); g.get(sig).push(l); });
        g.forEach(m => { if (m.length < GROUP_MIN) return; ls = ls.filter(l => !m.includes(l)); ls.push(merge('group', m)); stat.grouped += m.length; });
        ls.sort((a, b) => b.ms - a.ms);
      }
      const blips = ls.filter(l => l.blip);      // short-lived blips: one "+N short-lived" lane (≥ 2 of them)
      if (blips.length >= 2) { rest = blips; ls = ls.filter(l => !l.blip); stat.blips += blips.length; }
      if (ls.length > LANES_PER_OBJ - (rest.length ? 1 : 0)) {   // still over: keep the top lanes, fold the rest
        const keep = ls.slice(0, LANES_PER_OBJ - 1); stat.other += ls.length - keep.length;
        rest = rest.concat(ls.slice(LANES_PER_OBJ - 1)); ls = keep;
      }
      if (rest.length === 1) { ls.push(rest[0]); rest = []; }   // a remainder of one is pointless
      if (rest.length) ls.push(merge('rest', rest));
      o.shown = ls;
      o.kinds = [...new Set(o.lanes.map(ln => ln.kind))];
    });
    const totalMs = objList.reduce((n, o) => n + o.ms, 0);
    const hasConvoy = objList.some(o => o.shown.some(ln => ln.convoy));

    // ---- controls + note (the template's #topN / #laneNote) ----
    const ctl = document.createElement('div'); ctl.className = 'mctl'; host.appendChild(ctl);
    ctl.appendChild(document.createTextNode('Max lanes'));
    const sel = document.createElement('select');
    LANE_OPTS.forEach(v => { const op = document.createElement('option'); op.value = v; op.textContent = v === Infinity ? 'all' : v; if (v === maxLanes) op.selected = true; sel.appendChild(op); });
    ctl.appendChild(sel);
    const note = document.createElement('span'); ctl.appendChild(note);
    const box = document.createElement('div'); host.appendChild(box);
    sel.onchange = () => { maxLanes = +sel.value; draw(); };
    const svgPt = (s, e) => { const p = s.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(s.getScreenCTM().inverse()); };

    function draw() {
      while (box.firstChild) box.removeChild(box.firstChild);
      // whole objects, busiest first, until the lane budget is used (always at least one object)
      // whole objects, busiest first, until Max lanes or the lane-area budget is used (always ≥ 1 object)
      const QREF = Math.max(40, ...[].concat(...objList.map(o => o.shown)).map(ln => ln.peak));
      const sizeLane = ln => { ln.aH = Math.round(8 + 38 * Math.sqrt(Math.min(1, ln.peak / QREF))); ln.h = 14 + ln.aH + 8; return ln.h; };
      const shown = [], more = [];
      let used = 0, area = 0;
      objList.forEach(o => {
        const oh = 24 + o.shown.reduce((a, ln) => a + sizeLane(ln), 0);
        const fits = maxLanes === Infinity || (used + o.shown.length <= maxLanes && area + oh <= maxLanes * AREA_PER_LANE);
        if (!more.length && (!shown.length || fits)) { shown.push(o); used += o.shown.length; area += oh; }
        else more.push(o);
      });
      const moreLane = more.length ? merge('more', [].concat(...more.map(o => o.lanes)), { obj: '' }) : null;
      if (moreLane) { moreLane.objs = more; sizeLane(moreLane); }
      const bits = [`${used + (moreLane ? 1 : 0)} lanes for ${lanes.size} resources`];
      if (stat.blips) bits.push(`${stat.blips} short-lived folded`);
      if (stat.grouped) bits.push(`${stat.grouped} grouped as ×N`);
      if (stat.other) bits.push(`${stat.other} in “+N other”`);
      if (more.length) bits.push(`${more.length} object${more.length > 1 ? 's' : ''} in “+${more.length} more”`);
      note.textContent = bits.join(' · ');

      const headH = 24, top = 70;
      const H = top + shown.reduce((n, o) => n + headH + o.shown.reduce((m, ln) => m + ln.h, 0), 0) + (moreLane ? headH + moreLane.h : 0) + 30;
      const s = M.svg(box, W, H);
      const x = M.timeScale(L, R);

      // ---- hot-object share strip ----
      M.el('text', { x: 0, y: 10, class: 'small muted', text: 'share of blocked session-time by object' }, s);
      let sx = 0;
      const segs = shown.map(o => ({ name: o.obj, ms: o.ms }));
      if (more.length) segs.push({ name: `+${more.length} more`, ms: moreLane.ms, more: true });
      segs.forEach((o, n) => {
        const w = o.ms / totalMs * W;
        const op = o.more ? .1 : Math.max(.12, .85 - n * .14);
        const r = M.el('rect', { x: sx, y: 16, width: Math.max(1, w - 1.5), height: 16, rx: 2, class: 'ink', 'fill-opacity': op }, s);
        M.tip(r, `<b>${M.esc(o.name)}</b><br>${M.dur(o.ms)} blocked session-time (${Math.round(o.ms / totalMs * 100)}%)`);
        const lab = `${o.name} ${Math.round(o.ms / totalMs * 100)}%`;
        if (w > lab.length * 5.8 + 8) M.el('text', { x: sx + 5, y: 28, class: 'small b', style: `fill:${op > .45 ? 'var(--m-card)' : 'var(--m-fg)'}`, text: lab }, s);
        sx += w;
      });
      // legend
      const evs = [...new Set(M.rows.map(r => r.ev))];
      let lx = 0, ly = 50;
      M.el('rect', { x: lx, y: ly - 8, width: 22, height: 10, rx: 2, fill: M.roots[0].color }, s);
      M.el('text', { x: lx + 26, y: ly + 1, class: 'lg', text: 'holder (root colour)' }, s);
      lx += 26 + 19 * 6 + 14;
      if (hasConvoy) {
        [0, 1, 2].forEach(k => M.el('rect', { x: lx + k * 8, y: ly - 8, width: 7.4, height: 10, rx: 1, fill: CV[k % 2] }, s));
        M.el('text', { x: lx + 28, y: ly + 1, class: 'lg', text: 'hand-off chain' }, s);
        lx += 28 + 14 * 5.9 + 14;
      }
      evs.forEach(ev => {
        const lab = M.shortEv(ev), w = 14 + lab.length * 5.9 + 12;
        if (lx + w > W) { lx = 0; ly += 14; }
        M.el('rect', { x: lx, y: ly - 8, width: 10, height: 10, rx: 2, fill: M.evColor(ev) }, s);
        M.el('text', { x: lx + 14, y: ly + 1, class: 'lg', text: lab }, s);
        lx += w;
      });

      const g = M.el('g', {}, s);
      M.timeAxis(g, x, H - 24, top);
      let yy = top;
      const header = (title, hint, ms) => {
        M.el('rect', { x: 0, y: yy + 2, width: W, height: headH - 4, rx: 4, class: 'soft' }, g);
        M.el('text', { x: 6, y: yy + 16, class: 'b', text: title }, g);
        M.el('text', { x: L, y: yy + 16, class: 'small muted', text: hint.slice(0, 92) }, g);
        M.el('text', { x: W - 4, y: yy + 16, 'text-anchor': 'end', class: 'small b', text: M.dur(ms) }, g);
        yy += headH;
      };
      shown.forEach(o => {
        const hs = o.kinds.map(k => HINT[k]).filter(Boolean);
        let hint = hs.length ? '→ ' + hs[0].replace(/^[^:]*: /, '') : '';
        if (hs[1] && (hint + ' · ' + hs[1]).length < 90) hint += ' · ' + hs[1];
        else if (hs[1]) hint = '→ ' + hs.map(h => h.split('→').pop().trim()).join(' · ');
        header(o.obj, hint, o.ms);
        o.shown.forEach(ln => { drawLane(g, s, x, ln, yy); yy += ln.h; });
      });
      if (moreLane) {
        header(`+${more.length} more object${more.length > 1 ? 's' : ''}`, more.map(o => o.obj).join(' · '), moreLane.ms);
        drawLane(g, s, x, moreLane, yy); yy += moreLane.h;
      }
    }

    const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    // RAC: prefix the instance only when the same SID number occurs on more than one instance
    const sidInst = new Map();
    M.sessions.forEach(o => { if (!sidInst.has(o.sid)) sidInst.set(o.sid, new Set()); sidInst.get(o.sid).add(o.inst); });
    const sidLab = k => { const o = M.sessions.get(k); return o ? (sidInst.get(o.sid).size > 1 ? o.inst + ':' + o.sid : String(o.sid)) : k; };
    function holderName(i, hk) {
      const rk = M.rootAt(i, hk), Rt = M.rootByKey.get(rk), hs = M.sessions.get(hk);
      return { rk, Rt, text: (rk === hk ? '◆' : '') + sidLab(hk) + ' ' + hs.ma + (rk !== hk ? ` (waits on ◆${sidLab(rk)})` : '') };
    }

    function drawLane(g, s, x, ln, lt) {
      // left labels
      let k1, k2;
      const kl = KIND_LAB[ln.kind] || '';
      if (ln.type === 'res') {
        k1 = ln.key;
        k2 = ln.convoy ? `⇄ ${ln.holders.size} holders · ${ln.handoffs} hand-offs · max ${ln.peak}` : `${kl}${kl ? ' · ' : ''}max ${ln.peak} waiting`;
      }
      else if (ln.type === 'group') { k1 = `×${ln.members.length} ${NOUN[ln.kind] || 'resources'}`; k2 = `${kl} · one holder · max ${ln.peak}`; }
      else if (ln.type === 'rest') {
        const allBlip = ln.blips === ln.members.length, oneKind = ln.members.every(m => NOUN[m.kind] === NOUN[ln.kind]);
        k1 = `+${ln.members.length} ${allBlip ? 'short-lived' : 'other'} ${oneKind ? NOUN[ln.kind] : 'resources'}`;
        k2 = `${allBlip ? `≤ ${BLIP_SAMPLES} samples each · ` : ''}${plural(ln.holders.size, 'holder')} · max ${ln.peak}`;
      } else { k1 = `all ${ln.members.length} resources`; k2 = `${plural(ln.holders.size, 'holder')} · max ${ln.peak} waiting`; }
      M.el('text', { x: 12, y: lt + 11, class: ln.type === 'res' ? 'mono' : 'small b', text: k1 }, g);
      M.el('text', { x: 12, y: lt + 24, class: 'small muted', text: k2 }, g);
      if (ln.type !== 'more') M.el('text', { x: W - 4, y: lt + 11, 'text-anchor': 'end', class: 'small', text: M.dur(ln.ms) }, g);
      M.el('line', { x1: L, x2: R, y1: lt + ln.h - 4, y2: lt + ln.h - 4, class: 'grid' }, g);

      // ---- holder band ----
      const agg = ln.type === 'rest' || ln.type === 'more';
      let run = null, shade = 0, lastHk = null;
      const flush = () => {
        if (!run) return;
        const x0 = x.left(run.i0), x1 = x.right(run.i1), w = x1 - x0;
        if (agg) {                                 // many resources: neutral band, one count label
          M.el('rect', { x: x0 + .3, y: lt, width: w - .6, height: 12, rx: 2, fill: M.MINOR_GREY, 'fill-opacity': .55 }, g);
        } else if (ln.convoy) {                    // hand-off chain: alternating shades, no per-holder labels
          M.el('rect', { x: x0 + .3, y: lt, width: w - .6, height: 12, rx: 1.5, fill: CV[run.shade] }, g);
        } else {
          const h = holderName(run.i0, run.hk);
          M.el('rect', { x: x0 + .3, y: lt, width: w - .6, height: 12, rx: 2, fill: h.Rt ? h.Rt.color : '#888' }, g);
          const fit = Math.floor((w - 6) / 5.4);
          if (fit > 3) M.el('text', { x: x0 + 3, y: lt + 9.5, class: 'small b', style: 'fill:#fff', text: h.text.length > fit ? h.text.slice(0, fit - 1) + '…' : h.text }, g);
        }
        run = null;
      };
      ln.holdAt.forEach((hk, i) => {
        const key = agg ? (hk ? 'any' : null) : hk;
        if (run && (key !== run.hk || i !== run.i1 + 1)) flush();
        if (!key) return;
        if (ln.convoy && lastHk && hk !== lastHk) shade = 1 - shade;
        if (hk) lastHk = hk;
        if (!run) run = { hk: key, i0: i, i1: i, shade }; else run.i1 = i;
      });
      flush();

      // ---- queue depth area, stacked by event; identical consecutive stacks coalesce into one run ----
      const base = lt + 14 + ln.aH;
      const sig = ln.per.map(rs => { const m = new Map(); rs.forEach(r => m.set(r.ev, (m.get(r.ev) || 0) + 1)); return [...m.entries()].sort(); });
      for (let i = 0; i < sig.length; i++) {
        if (!sig[i].length) continue;
        let j = i; const key = JSON.stringify(sig[i]);
        while (j + 1 < sig.length && JSON.stringify(sig[j + 1]) === key) j++;
        let yb = base;
        sig[i].forEach(([ev, c]) => {
          const h = c / ln.peak * ln.aH;
          M.el('rect', { x: x.left(i), y: yb - h, width: x.right(j) - x.left(i), height: h, fill: M.evColor(ev), 'fill-opacity': .85 }, g);
          yb -= h;
        });
        i = j;
      }
      if (ln.peak > 3) {
        const pi = ln.per.findIndex(p => p.length === ln.peak);
        M.el('text', { x: x(pi), y: lt + 26, 'text-anchor': 'middle', class: 'small b', style: 'fill:#fff', text: ln.peak }, g);
      }

      // ---- one hover target per lane (sample found from the pointer x) ----
      const hit = M.el('rect', { x: L, y: lt, width: R - L, height: ln.h - 4, fill: 'transparent' }, g);
      M.tip(hit, e => {
        const i = x.invert(svgPt(s, e).x), rs = ln.per[i];
        if (!rs.length) return `<b>${M.fmt(M.T[i])}</b> · nobody waiting on ${ln.type === 'res' ? M.esc(ln.key) : 'these resources'}`;
        const evs = [...new Set(rs.map(r => r.ev))].map(M.esc).join(', ');
        if (agg) {
          const byRes = new Map(); rs.forEach(r => { const q = res(r), k = q.obj + ' ' + q.key; byRes.set(k, (byRes.get(k) || 0) + 1); });
          const list = [...byRes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, c]) => `${c} · <code>${M.esc(k)}</code>`).join('<br>');
          const hk = new Set(rs.map(r => r.bk)).size;
          return `<b>${M.fmt(M.T[i])}</b> · ${rs.length} waiting on ${byRes.size} resource(s), ${hk} holder(s)<br>${evs}<br>${list}` +
            (byRes.size > 5 ? `<br>… +${byRes.size - 5} more` : '');
        }
        const hk = ln.holdAt[i], hs = M.sessions.get(hk), act = M.activityAt(i, hk);
        const h = holderName(i, hk);
        let cv = '';
        if (ln.convoy) {
          const prev = ln.holdAt.slice(0, i).filter(Boolean).pop();
          cv = `<br>hand-off chain: ${ln.holders.size} holders, ${ln.handoffs} hand-offs` + (prev && prev !== hk ? ' · <b>new holder at this sample</b>' : '');
        }
        const list = rs.slice(0, 6).map(r => `${sidLab(r.k)} ${M.esc(r.module + '/' + r.action)}`).join('<br>');
        return `<b>${M.fmt(M.T[i])}</b> · ${M.esc(ln.obj)} <code>${M.esc(ln.type === 'group' ? `×${ln.members.length} ${NOUN[ln.kind]}` : ln.key)}</code><br>` +
          `holder <b>${M.esc(h.text)}</b> — ${act ? M.esc(act.text) : '?'}${cv}<br>` +
          `queue <b>${rs.length}</b>: ${evs}<br>${list}${rs.length > 6 ? `<br>… +${rs.length - 6} more` : ''}` +
          (hs && hs.anon ? '<br><i>holder never sampled by ASH (no identity)</i>' : '');
      });
    }

    draw();
  }
});
