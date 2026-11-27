# Linked lanes + stable blocking graph (ideas 04 + 06): design hand-off

This is the expanded design for the two ideas chosen from the [20 mockups](../HANDOFF.md):

- [04 Linked Gantt](../HANDOFF.md#04--linked-gantt--todays-lanes-but-the-dependencies-are-drawn):
  today's session lanes, with the dependencies drawn and the lock holder's own activity
  filled in.
- [06 Union graph with edge timelines](../HANDOFF.md#06--union-graph-with-edge-timelines--todays-tree-but-nothing-ever-moves):
  today's blocking tree on a layout that never moves, with one timeline per edge.

Together they replace the report's lanes panel and tree panel. They share one selection
model, so whatever is selected in one view is highlighted in the other.

> **Status: interactive prototype, not implemented in the report.** The prototype draws the
> report's demo fixture or the synthetic stress window (`../src/stress.js`: peak ≈217
> waiting, 60 chains, a 40-holder hand-off convoy, depth 5, RAC, a cycle). Nothing here talks
> to a database. The SQL emitter needs **no changes**: every field used is already in
> `sql/20_emit_html.sql`.

![Whole page, stress dataset](screenshots/page-stress.png)

## Contents

1. [Try it](#try-it)
2. [Why these two, together](#why-these-two-together)
3. [Architecture](#architecture)
4. [Shared state](#shared-state-bus)
5. [Model layer](#model-layer-lx)
6. [View A: linked lanes](#view-a--linked-lanes-04)
7. [View B: stable graph](#view-b--stable-graph-06)
8. [Interaction matrix](#interaction-matrix)
9. [Selection panel](#selection-panel)
10. [Scale and performance](#scale-and-performance)
11. [Wording rules](#wording-rules)
12. [Implementation plan](#implementation-plan-for-assetstemplatehtml)
13. [Tests](#tests)
14. [Decisions](#decisions)

## Try it

| | |
|---|---|
| Page | [`linked-views.html`](linked-views.html): self-contained, open it in a browser |
| Stress dataset | the switch at the top, or `linked-views.html#stress` |
| Layout | `stacked` (as in the report) or `side by side` (lanes about 60%, graph about 40%) |
| Keys | ←/→ step one sample · Esc clears compare → pinned session → chain → range · `/` focuses Find · Enter in Find jumps to the next sample with a match |
| Rebuild | `node linked/src/build.cjs` (`--out x.html` for a copy, `--artifact x.html` for a claude.ai Artifact body) |

Sources, in [`src/`](src/):

| File | Role |
|---|---|
| [`bus.js`](src/bus.js) | Shared selection state (`BUS.state`, `set`, `on`, `toggle`). |
| [`model.js`](src/model.js) | Everything both views derive: chains, trees, collapse, wait episodes, release evidence, paths, search. |
| [`lanes.js`](src/lanes.js) | View A. |
| [`graph.js`](src/graph.js) | View B. |
| [`page.js`](src/page.js) | Overview strip and time brush, selection panel, Find, keyboard, layout switch. |
| [`linked.css`](src/linked.css), [`build.cjs`](src/build.cjs) | Styles and page assembly. |

The page reuses `../src/common.js` (the mockup data model `M`), `../src/data.js` and
`../src/stress.js`.

## Why these two, together

The report's two panels each answer half of the question.

| | Lanes today | Tree today | Linked lanes (04) | Stable graph (06) |
|---|---|---|---|---|
| Who waited, when | yes | no | yes | per-edge timelines |
| Who waited **on whom** | implied by indentation | at one sample | arrows from each wait to its blocker | yes, on a fixed layout |
| What the holder was doing | empty outline | colour only | per-sample CPU / I/O / waiting / not in ASH | ring at t, or share over a range |
| How the structure changed | no | step and re-layout, positions jump | arrow per wait and per hand-off | positions never move; ←/→ only restyles |
| ~200 concurrent, convoys | the lane cap hides whole chains | wide fan-ins wrap | collapse, never hide; ×N groups; convoy hub | same forest: collapsed chain = one node |
| Compare two moments | no | no | no | added and removed edges |

Both views are built from **one forest**: the same chain order, the same ×N groups, the same
convoy hubs and the same collapse state. A row in the lanes and a row in the graph therefore
always mean the same session or group.

## Architecture

```
scoped rows (rebuildScope) ─► model layer (LX) ─► forest(expanded, collapsed)
                                   │                     │
                                   ▼                     ▼
             overview ◄──► BUS (selection) ◄──► lanes view (A)
                               ▲      ▲
                               │      └──► graph view (B)
                               └──────────► selection panel (≈ showSamples)
```

- **Model layer.** Pure functions of the scoped data, cached per scope. It is the "shared
  building blocks" layer of the main HANDOFF made concrete:
  - `forestAt` / per-sample roots;
  - chain units, including convoys (`rootGroups`);
  - `waitRuns` / episodes;
  - `resourceKey`;
  - the shared thresholds.
- **BUS.** The report's existing selection variables (`selectedT`, `selectedRoot`,
  `searchSids`, `expandedGroups`) plus a few new keys, wrapped in one object with
  `set(patch, source)` and listeners.
- **Views.** Each view re-lays out only when the forest or its width changes. Every other
  state change (t, hover, pinned session, chain, range, compare, search) is a cheap
  **restyle**. This is what makes stepping and hovering instant at about 200 concurrent
  sessions.

## Shared state (`BUS`)

| Key | Meaning | In the report today | Written by | Effect |
|---|---|---|---|---|
| `t` | selected sample | `selectedT` | overview click, lanes plot click, graph barcode click, ←/→, ▶ Play, Find + Enter | lanes: blue band; graph: Instant reading at t; panel: sample/session at t |
| `chain` | isolated chain id | `selectedRoot` (window-level `CHAIN` root) | chain header label (lanes), root/hub/collapsed node label (graph), panel links | other chains dimmed in both views |
| `focus` | pinned session | — (new) | click a lane or a node, panel SID links | that session's upstream and downstream relatives (whole window) highlighted in both views; panel shows the session card |
| `hover` | `{k, i}`, transient | — (new) | pointer over a lane cell or a node/barcode | path to the root at sample i plus the subtree below it, highlighted in **both** views; restyle only |
| `range` | `[i0, i1]` | — (the lanes' dataZoom is a view zoom, not a selection) | overview brush, lanes axis-strip brush | lanes: shaded band, optional "Zoom to range"; graph: Range reading |
| `compare` | second sample | — (new) | shift+click in the lanes plot or a graph barcode | graph: Compare reading (added and removed edges); amber dashed line everywhere |
| `expanded` | Set of ×N group ids | `expandedGroups` (tree only) | click a ×N lane or a ×N node | the group becomes single rows in **both** views |
| `collapsed` | Set of chain ids | — (today `#topN` *hides* chains) | ▾/▸ in either view, lane budget, Expand all / Collapse all | a collapsed chain is one summary row in lanes and one node in the graph |
| `search`, `matches` | query and Set of session keys | `searchQuery`, `searchSids` | Find box | matching rows/nodes ringed; others faded |

Rules:

- `set()` emits only real changes. `hover` compares `k`+`i` and `range` compares its two ends.
- Listeners get `(changed, source)`, so a view can skip its own echo.
- Esc clears in order: compare → pinned session → chain → range.
- `rebuildScope()` must reset `expanded` and `collapsed`, because group and chain ids
  depend on scope. It already clears `expandedGroups` today.

## Model layer (`LX`)

Everything below is in [`src/model.js`](src/model.js). Thresholds are named constants:
`RELEASE_MIN=5`, `ABANDON_MIN=3`, `IDLE_MIN=6`, `IDLE_SHARE=0.8`, `GROUP_MIN=3`,
`RUN_GAP=2` samples.

1. **Chain units** (`chainUnits`, carried over unchanged from mockups 04 and 06).
   - A unit is a per-sample root blocker and everything behind it.
   - Roots whose direct waiters queue on the **same resource** are joined with union-find:
     a TX row (`obj|file/block/row`), an ITL block, a TM object, a UL lock id (`p2`), a
     buffer block (`p1/p2`), or a library-cache object (the holder's `bObj`).
   - A group with 3+ holders and ≤ 3 concurrent on average becomes one **hand-off unit**
     (`u.handoff`, `u.holderAt[i]`). That covers a convoy or a rotating hot-block storm.
   - Cycles get a deterministic root: the smallest key in the loop.
2. **Chain membership.** Each session belongs to the chain it spent most samples in; a root
   counts once per sample.
   - `chains` are sorted by blocked session-time.
   - Each chain carries holder evidence `act` (CPU / I/O / waiting / not-in-ASH samples) and
     `idleSuspect` (≥ 6 involved samples and > 80% not in ASH).
3. **Chain tree** (`chainTree(c, expanded)`): a dominant-parent DFS inside the chain.
   - 3+ **pure-waiter leaves** under the same parent with the same module/action and
     dominant event become one **×N group**, with the stable id
     `unit|parent|module/action|event`.
   - Leftover singles next to groups become an "×N other waiters" group (`…|*others`).
   - A hand-off unit gets a **hub** node (all holders) with its waiters below.
   - Expanding a group always yields its members as individual nodes. They are never folded
     back into "other waiters".
4. **Forest** (`forest({expanded, collapsed, maxChains: 24})`):
   - the top 24 chains, each either collapsed (one summary row/node) or a tree;
   - the rest in one `other` bucket;
   - `nodeOf(session)` for highlight lookups.

   **Chains are collapsed, never hidden.** This replaces today's `#topN` "whole chains only,
   the rest hidden" rule.
5. **Default collapse** (`defaultCollapsed(budget=34)`): walking chains by session-time,
   expand while the tree still fits the row budget; collapse the rest. The first chain is
   always expanded.
6. **Wait runs and episodes.**
   - A **run** is consecutive observations of one session (gap ≤ 2 samples) with the same
     `sqlId` + `sqlExec` and the same resource.
   - A blocker change inside a run is a **hop** (hand-off / re-parent), not a new wait.
   - A row carrying `TIME_WAITED` closes the run, because ASH fills it only on a wait's last
     sample.
   - An **episode** merges consecutive runs on the same resource (a retry loop or
     re-executed statement). `execs` is the number of runs inside it.
   - Views draw episodes. The run list is kept for per-execution detail.
   - **End reasons**, judged at the next sample:
     - `released`: the holder no longer blocks anyone;
     - `left`: the holder still blocks others (timeout or cancel?);
     - `acquired`: this session now blocks waiters on the same resource (hand-off);
     - `window-end`.
   - `ageAt(ep, i)` gives the **observed** age (a lower bound) and, when `sqlExec` is known,
     the exec-start bound (an upper estimate).
7. **Release evidence** (`releases(c)`):
   - `release`: ≥ 5 waiters of one holder gone in one sample **and** the holder blocks
     nobody next sample;
   - `abandon`: ≥ 3 gone while the holder still blocks others.
8. **Paths:**
   - `pathUp(i, k)` and `subtree(i, k)` give per-sample paths, used for hover;
   - `relatives(k)` gives window-level ancestors and descendants, used for the pinned session.
9. **Search** (`match(q)`): case-insensitive substring over SID, user, module/action and
   every SQL_ID the session ran or held. This is the same scope as `computeSearch()`.

In the report, build these from the scoped `data` next to `buildChain()`, cache them per
scope, and clear them in `rebuildScope()`. Keys must be the report's instance + SID + serial
keys (`waiterKey()` / `blockerKey()`). The prototype uses `inst:sid` because the mockup model
does.

## View A — Linked lanes (04)

![Linked lanes, pinned session in the 3-level cascade (stress)](screenshots/focus-lanes-stress.png)

**Rows,** in forest order:

- **Chain header row.**
  - ▾/▸ collapses or expands the chain.
  - Label: click isolates the chain, click again releases it.
  - ≈ blocked session-time.
  - ▶ onset and ◀ end markers on the axis, worded "already blocking at window start" or
    "still observed at last sample" for open ends.
  - A holder-evidence mini bar (CPU / I/O / waiting / not-in-ASH share).
  - A ⚠ idle-suspect badge, plus counts of mass releases and abandon waves.
- **Collapsed chain:** the header plus **one summary lane**: waiting count over time as a
  small area in the dominant event colour, with a thin holder-activity strip.
- **"+K other chains":** one summary lane.
- **Expanded chain:** a depth-first flatten of the tree, indented by depth (◆ root,
  ↳ waiters).
  - A **×N lane** draws count-height cells. Click it to expand; the members appear as their
    own lanes, in both views.
  - **Hub lane (convoy):** the holder band in alternating shades per holder, a tick at every
    holder change, and the holder at that sample in the tooltip. Below it, one ×N lane for
    the re-parenting queue.

**Waiting bars** (one per wait episode):

- Fill is the event colour (`oemColorForKey`), ramping from pale to full over the
  **observed age** (full at about 2 min, `AGE_FULL = 12` samples). Long waits read darker
  without a second chart.
- End markers:
  - `⊣` released;
  - `✕` left while the holder still blocked (timeout/cancel?);
  - `↗` acquired (became the holder);
  - `›` / `‹` the wait runs past the window's end or start.
- A notch marks a blocker change (hop); a top tick marks a SQL re-execution
  (`execs > 1`).
- A session that waits and blocks at once gets a dark outline, as in the report.

**Holder bars** (blocking others and not waiting):

- A thin outlined bar filled per sample with holder activity: CPU green, I/O blue,
  waiting red, hatched = not in ASH.
- A SQL pill (`bSqlId`) and a tick where it changes.
- `unseen Nm` on not-in-ASH stretches of ≥ 6 samples.

**Connectors** (setting "Arrows"):

- `first sample of each wait` (default): an elbow arrow from the start of each episode to
  the blocker's lane.
- `every change`: also one amber arrow at every hop.
- `focus path only`.
- `off`.
- Fan-in offsets cap at 6 and then share x.
- Arrows into another chain are dashed.
- A stub `→ sid (collapsed)` / `(other chains)` is drawn when the target has no lane.

**Release callouts:** an amber brace plus "N gone in one sample · holder ended txn?" for
the biggest release per chain (top 3).

**Controls:**

- Lane budget (20 / 34 / 50): re-computes the default collapse.
- Arrows.
- Sibling order:
  - tree;
  - arrival (FIFO: reveals queue order);
  - longest wait.
- Zoom to range.
- Expand all / Collapse all.

**Rendering:**

- One SVG string per layout (`innerHTML`).
- Hover, focus, chain and search are class toggles on lane groups (`.r`) and connector
  groups (`.cx`).
- t, compare, range and the hover line repaint a small overlay.
- The axis strip is sticky inside a 1000 px scroll box.

## View B — Stable graph (06)

![Stable graph, Compare reading: 08:04:50 → 08:06:40 (demo)](screenshots/compare-graph-demo.png)

**Layout.** Computed only when the forest, the depth cap or the width changes.

- Chains are stacked in forest order (the same order as the lanes), each a block with a
  ▾/▸ toggle.
- Layered left → right by depth with tidy-tree rows.
- Depth columns are capped at 3 or 5; the rest folds into a `… +N deeper` node.
- Below about 1080 px the root label moves to a header line above its block, so waiter
  labels stay readable side by side.
- Collapsed chains and "+more" are one row: a sparkline plus the count at t.

**Edge timelines.** Every non-root row owns a barcode in one shared time column: one cell
per sample (binned to ≥ 2 px), coloured by event.

- ×N rows show the share of members waiting.
- An arrow head at an edge marks an open window start/end.
- The time header shows the t cursor (blue), compare (amber dashed) and range shading.

**Readings.** Mode `auto` picks compare > range > instant from the BUS state:

| Reading | When | Edges | Glyphs |
|---|---|---|---|
| **Instant** | default | waiting **at t**: solid, event colour; others ghosted (dashed, faint) | root ring = holder activity **at t**; group badge = waiting at t of N; hub shows the holder at t; "not blocking at this sample" fades the chain |
| **Range** | `range` set | stroke width ∝ share of range samples the edge was seen | badges = ≈ session-time in range; peak in range |
| **Compare** | `compare` set | earlier vs later sample: **new** green, **gone** grey dashed, unchanged neutral | header: "+a new / −b gone edges, holders changed: … · gone ≠ proof of release" |

A waiter seen at t on a blocker **other than its tree parent** (a re-parent outside a
convoy hub) gets a dashed amber link to the actual blocker and hollow cells.

**Glyphs:**

- Root/hub circle area ∝ √ chain session-time, with a holder-activity ring.
- ⚠ idle suspect.
- Hub `⇄` with the holder count.
- Group: stacked cards with ×N.
- Session: small circle; orange `#e67e22` = blocks & waits, as in today's tree.
- Find matches get the report's `#f1c40f` ring.

**Controls:**

- Mode (auto / instant / range / compare).
- Depth columns (3 / 5).
- Ghost inactive edges.
- ▶ Play: steps t at 2 samples/s, stops when off-screen, no animation under
  `prefers-reduced-motion`.

**Rendering:**

- One SVG per layout.
- Restyle for t, hover, focus, chain, search, range and compare takes ≤ 1 ms.
- Positions are verified identical after 30 steps, a compare and a range.
- Above about 900 px it uses an inner scroll box under a separate time-axis header.

![Range reading with the convoy chain isolated (stress)](screenshots/range-chain-stress.png)

## Interaction matrix

| Gesture | BUS change | Lanes | Graph | Selection panel |
|---|---|---|---|---|
| Click overview / lanes plot / barcode cell | `t` | blue band moves | Instant reading at t (restyle) | sample summary, or the pinned session at t |
| ←/→, ▶ Play | `t` | same | same; positions never move | same |
| Shift+click lanes plot / barcode | `compare` | amber dashed line | Compare reading | — |
| Drag overview or lanes axis strip | `range` | shaded band; optional zoom | Range reading | — |
| Hover lane cell / node / barcode | `hover {k,i}` | path to root + subtree at i highlighted | same path highlighted | — |
| Click lane / node | `focus` | relatives (whole window) highlighted | same | session card |
| Click chain label / root node label | `chain` | other chains dimmed | other chains dimmed | chain card |
| Click ×N lane / ×N node | `expanded` | members become lanes | members become rows | — |
| ▾/▸ in either view, lane budget, Expand/Collapse all | `collapsed` | chain = header + summary lane | chain = one node | — |
| Find (Enter = next sample with a match) | `search`, `matches` (+ `t`, `focus`, `chain` on Enter) | labels marked, others dim | rings, others fade | — |
| Esc | clears compare → focus → chain → range | | | |

![Expanding a ×20 group in one view expands it in both (demo)](screenshots/expanded-group-demo.png)

## Selection panel

The panel shows the first of: pinned session > isolated chain > selected sample. In the
report this is `showSamples()` plus two new cards.

- **Session card:**
  - identity, or "identity not sampled" for an unidentified holder;
  - its chain;
  - wait episodes and how often it held others;
  - at t, its path to the root (or how many it holds and its activity);
  - **an episode table**: start–end (`*` = already waiting at window start), observed
    ≥ duration, the `TIME_WAITED` when present, blockers (+ hand-offs), executions
    ("retry?"), event · resource, and the end reason in hedged wording;
  - SQL_IDs with their text.
- **Chain card:**
  - root holder, or "hand-off chain: N holders took turns on `obj`";
  - first → last observation with open-end wording;
  - ≈ session-time, peak;
  - holder evidence mix and the idle suspect;
  - release and abandon evidence with times;
  - top victim modules.
- **Sample card:** waiting count and chains at t. Keep today's forest/table/"SQL to look at
  this sample" box from `showSamples()` under it.

![Pinned session: graph and selection panel (stress)](screenshots/focus-graph-detail-stress.png)

## Scale and performance

Measured in headless Chrome on the stress window: peak 217 waiting, 60 chains, a 40-holder
convoy, 8.5k rows.

| | First render | Re-render (forest change) | Restyle (t / hover / focus) | SVG elements |
|---|---|---|---|---|
| Lanes | ~37 ms (includes model warm-up) | 7–22 ms | < 3 ms including style recalc | ~900 default · 1.4k Expand all · 1.7k with a ×72 group open |
| Graph | 14–16 ms | similar | ≤ 1 ms | ~1,050 (depth 3) · ~1,900 (depth 5) |

The demo fixture renders identically in structure to the earlier mockups. Caps, all
settings:

- 24 chains, then "other";
- lane budget 34 rows;
- ×N at 3+ similar pure waiters;
- graph depth 3 (or 5);
- 8 connector runs per lane;
- fan-in offsets ≤ 6.

Nothing is dropped silently. Hidden detail is always behind a "+K", ▸ or ×N affordance.

![Side-by-side layout (stress)](screenshots/side-by-side-stress.png)

## Wording rules

These are the same rules as the main HANDOFF, as they apply here:

- Holder activity: "not seen in ASH (inactive or not sampled)", never "idle".
  "⚠ idle suspect" is only a badge with a tooltip.
- Ends:
  - "gone by next sample", "released — holder no longer blocking at the next sample";
  - "left while the holder was still blocking — timeout / cancel?";
  - "acquired — became the holder";
  - never "committed".
- Ages are observed lower bounds ("≥ 3m 10s"). The exec-start bound is labelled as such.
  `TIME_WAITED` is quoted only from the row that carries it.
- Session-time is "≈" (a sample-weight estimate, `blockedMs()` in the report).
- Compare: "gone ≠ proof of release".
- Unidentified holders read "◆ 1316 [UL · APP.PRICE_LIST]" (event · object of its waiters),
  not a made-up module.

## Implementation plan (for `assets/template.html`)

Each step ships on its own, keeps the report working, and keeps the application script
Node 12 compatible.

1. **Model layer and BUS.** *(Done: `linkedModel()`, `SEL`, `window.ASH_LINKED`. The
   template keeps times as sample ms, and `selectedRoot` is now the linked chain id.)*
   - Add `forestAt`, the chain units (convoy rule), membership, chain tree/forest with
     collapse, wait runs/episodes, releases and relatives next to `buildChain()`, cached
     and cleared in `rebuildScope()`.
   - Wrap `selectedT` / `selectedRoot` / `searchSids` / `expandedGroups` in a `BUS`, keeping
     `applySelection()` as the entry point (it becomes `BUS.set({t, chain})`).
   - Test the model with the harness (below).
2. **Lanes, minimum viable 04** *(done, together with steps 3–6)*. In the existing panel:
   - collapse instead of hide (`#topN` becomes the lane budget);
   - wait episodes with end markers;
   - holder bars filled with activity;
   - connectors in `first` mode.

   Render as plain SVG (decision 1).
3. **Graph, minimum viable 06.** Add the stable layout from the forest as the tree panel's
   default mode, in Instant reading only, with barcodes.
   - Keep `#treePrev` / `#treeNext` / `#treePlay` and the panel's ←/→ handler. They now
     restyle only.
   - `#treeGroup` becomes the shared `expanded` set.
   - Keep full screen.
   - Keep today's per-sample `renderTreePanel()` as a "classic tree" mode, with
     `#treeOrient` / `#treeWrap`, for one release (decision 2).
4. **Cross-view highlighting:** `hover`, `focus`, `chain` and `matches` restyles in both
   views.
5. **Readings and brush:**
   - an overview brush → `range`, which also zooms the lanes (decision 3), and the Range
     reading;
   - shift+click → `compare`, and the Compare reading.
6. **Selection panel:** session and chain cards above today's `showSamples()` content;
   `incidentBrief()` quotes the chain card (release/abandon evidence, holder mix).

## Tests

- **Model (headless harness).** Port `../src/stress.js` into `tests/fixtures.cjs`, or add a
  smaller deterministic generator. Assert:
  - the convoy becomes one hand-off unit (40 holders) whose waiters re-parent, with hops
    counted;
  - expanding a group yields exactly its members, and "others" is untouched;
  - `defaultCollapsed(34)` keeps the first chain expanded and collapses (never drops) the
    rest;
  - episode end reasons on a hand-crafted queue: released, left, acquired, window-end;
  - `releases()` thresholds at 4/5 and 2/3;
  - a cycle gets a deterministic root and walks terminate;
  - RAC keys stay distinct.
- **Selection.**
  - `BUS.set` emits only real changes (hover/range de-dupe).
  - Esc order.
  - `rebuildScope()` clears `expanded` / `collapsed`.
  - The `applySelection()` compatibility wrapper.
- **Views (harness with DOM stubs, or `tests/browser-smoke.cjs`).**
  - Stepping t 30 times leaves graph node positions unchanged.
  - Expanding a group in one view changes the other.
  - Hover from the lanes highlights the same session in the graph.
  - Compare summary counts match a direct edge-set diff.
  - At the stress scale, first render < 150 ms and restyle < 16 ms (browser smoke, with
    tolerance).
- **Browser checks:**
  - stacked and side-by-side layouts at 1360 / 900 / 760 px;
  - dark mode;
  - no horizontal page overflow;
  - sticky axes inside the scroll boxes.
- **Demos:** regenerate both curated demos with `./scripts/regenerate-demos.sh`; they must
  stay byte-identical.

## Implementation status

On branch `feature/linked-lanes-graph`, steps 1–6 are implemented in `assets/template.html`;
CLAUDE.md, "Template architecture" items 4–9, has the details. Tests are in
`tests/linked.test.cjs`, `tests/lanes-view.test.cjs` and `tests/graph-view.test.cjs`.
Differences from the prototype:

- **Wait boundaries.** Waits and episodes end on a gap of more than 2 cadences of
  *elapsed time*, not sample index, so sparse observations never merge.
  - If nothing blocked in between, the earlier wait counts as `released`.
  - If the session is waiting again at the next sample (a new execution or another
    resource), the end reason is `rewait`, not `left`.
- **Small convoys.** A convoy with 6 or fewer holders also lists the holders as lanes under
  the hub, so a few incarnations of one SID that took turns on a row stay visible. The
  graph shows the hub.
- **Chain card evidence.** Mass releases are listed first, largest first. Abandon waves are
  summarised in one line.
- **Classic tree.** Expanding or regrouping announces itself on `SEL`, so the lanes follow
  immediately.

## Decisions

Decided on 2026-11-27 (product owner):

1. **Rendering: plain SVG for both views.**
   - Lanes and graph are SVG components, as in the prototype. ECharts stays for the
     overview strip only.
   - The lanes implement their own wheel zoom/pan, and the harness gets minimal SVG DOM
     stubs.
2. **Classic tree stays as a fallback for one release.**
   - The stable graph is the default.
   - A "classic tree" mode keeps today's per-sample `renderTreePanel()` with
     `#treeOrient` / `#treeWrap`.
   - Remove it in the release after.
3. **Brushing selects a range and zooms the lanes.** Dragging the overview sets `range`,
   which also gives the graph's Range reading, **and** zooms the lanes to it. Esc or "clear"
   restores the whole window. The prototype's separate "Zoom to range" checkbox goes away.
4. **Waiters that switch blocker stay in one chain.**
   - Each waiter is listed under the chain it spent most samples in; no duplicate rows.
   - At a sample, the graph draws the actual other blocker as a dashed amber link and the
     lanes draw a hop arrow.
5. **Defaults are fixed and adjustable per view.**
   - Lane budget 34, 24 chains, ×N at 3, depth 3, age ramp full at 2 min, connectors
     `first`.
   - Controls change them for the current page only. Nothing persists between reports (no
     `localStorage`).
