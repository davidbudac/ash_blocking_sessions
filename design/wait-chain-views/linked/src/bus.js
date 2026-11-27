// Shared selection state for the linked lanes (04) + stable graph (06) prototype.
// Mirrors the report's selection model (selectedT / selectedRoot / searchSids) and adds the
// state the two views exchange. Views call BUS.set(patch, source) and re-render or restyle in
// BUS.on(listener). `source` lets a view ignore its own echo.
//
//   t         selected sample index (never null; defaults to the peak) — report: selectedT
//   chain     isolated chain unit id or null — report: selectedRoot
//   focus     pinned session key (click) — path highlight in both views + detail panel
//   hover     transient { k, i } (hover) — cheap highlight only, never re-layout
//   range     [i0, i1] brushed time range or null (overview / lanes axis brush)
//   compare   second sample index for A/B diff in the graph, or null
//   expanded  Set of ×N group ids the user expanded (shared: expand in one view = both)
//   collapsed Set of chain unit ids drawn as one summary row/node (shared)
//   search    query string; matches = Set of session keys or null — report: searchSids
window.BUS = (function () {
  'use strict';
  const state = { t: 0, chain: null, focus: null, hover: null, range: null, compare: null,
    expanded: new Set(), collapsed: new Set(), search: '', matches: null };
  const ls = [];
  return {
    state,
    set(patch, src) {
      const changed = {};
      const same = (k, a, b) => a === b || (k === 'hover' && a && b && a.k === b.k && a.i === b.i) ||
        (k === 'range' && a && b && a[0] === b[0] && a[1] === b[1]);
      Object.keys(patch).forEach(k => { if (!same(k, state[k], patch[k])) { state[k] = patch[k]; changed[k] = true; } });
      if (Object.keys(changed).length) ls.forEach(fn => { try { fn(changed, src); } catch (e) { console.error('BUS listener', e); } });
    },
    on(fn) { ls.push(fn); },
    // toggle helpers for the two shared sets (always emit, the set object is mutated in place)
    toggle(name, id, src) {
      const s = state[name]; if (s.has(id)) s.delete(id); else s.add(id);
      const ch = {}; ch[name] = true; ls.forEach(fn => { try { fn(ch, src); } catch (e) { console.error('BUS listener', e); } });
    }
  };
})();
