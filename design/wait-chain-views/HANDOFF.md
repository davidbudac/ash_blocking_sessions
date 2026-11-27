# Wait-chain views — design hand-off

Twenty mockups of different ways to show **blocking chains over time** in the ASH
Blocking Sessions report, with an implementation spec for each.

> **Status: exploration.** Nothing here has been implemented in the report.
> The mockups are throwaway prototypes that draw the real demo fixture
> (`scripts/demo-fixture`) with hand-written SVG/canvas. They are not production
> code. Each spec says what to reuse from `assets/template.html` and which mockup
> shortcuts not to copy.

## How to use this folder

| Path | What it is |
|---|---|
| [`wait-chain-views.html`](wait-chain-views.html) | All mockups in one self-contained page. Open it in a browser; it is interactive (hover, sliders, play) and has light/dark themes. The dataset switch at the top (or `#stress` in the URL) re-renders every mockup with the scale-test dataset. |
| [`screenshots/`](screenshots/) | Two PNGs per mockup, as embedded below: `mNN.png` (demo fixture) and `mNN-stress.png` (stress dataset). |
| [`src/stress.js`](src/stress.js) | Deterministic synthetic scale-test window (see *Scale target*). |
| [`linked/`](linked/) | **Expanded 04 + 06:** an integrated prototype (`linked-views.html`) with its own [hand-off](linked/HANDOFF.md). |
| [`src/`](src/) | Mockup sources: `common.js` (data model + SVG helpers), `style.css`, `intro.html`, one `mNN-*.js` per idea. |
| `src/data.js` | Generated from `scripts/demo-fixture` by `node src/make-data.cjs`. |
| `src/build.cjs` | `node src/build.cjs` rebuilds `wait-chain-views.html`. `--mods m01,m04 --out x.html` builds a subset. `--artifact x.html` builds a claude.ai Artifact body. |
| `src/shot.sh` | Headless-Chrome screenshot helper: `src/shot.sh <html> <png> [width] [height]`. |

Mockups have no runtime dependencies. Node is only needed to rebuild the page.

## Why: what the current view can't say

The report today has three views:
- An **overview strip**: waiting sessions per sample, by wait class.
- A **lane Gantt**: one lane per *session*, grouped by window-level dominant root;
  filled means waiting, outlined means holding.
- A **blocking tree**: the forest at *one* selected sample, stepped with ← / →.

What that leaves out:

1. **Victims, not culprits.** One lane per waiter means 57 lanes for 7 minutes in
   the demo, and hundreds for a 2-hour window. The cause (a handful of root
   blockers) is the smallest thing on screen.
2. **Structure over time is split.** The lanes freeze each session to one parent;
   the tree shows one instant. To see the topology evolve you step through samples.
3. **The holder is an empty outline.** Idle-in-transaction, busy on CPU and stuck on
   I/O all look identical, although the `b*` enrichment already tells them apart.
4. **Missing axes.** There is no resource axis (row, block, object), no queue
   dynamics (wait age, release pattern), no narrative, and no recurrence across
   days.

## Ideas at a glance

Scores are 1–3: **value** to a DBA explaining the incident, **effort** to build in
the current template, and **wild** (how far from today's design).

| # | Idea | Answers | value | effort | wild |
|---|---|---|---|---|---|
| | **Core ideas** | | | | |
| 01 | [Blame ridges](#01--blame-ridges) | Who caused the pain, when did each problem start and end, how many sessions did it hold hostage — and was the lock … | ●●● | ●○○ | ●○○ |
| 02 | [Blocking flame chart](#02--blocking-flame-chart-strata-over-time) | How big did each chain get, how deep did it cascade, and when did the shape change — in one picture instead of one … | ●●○ | ●●● | ●●○ |
| 03 | [Wait-age sawtooth](#03--wait-age-sawtooth) | How long had each session been stuck, did the queue drain in order or all at once, and which waits blew through the … | ●●● | ●●○ | ●●○ |
| 04 | [Linked Gantt](#04--linked-gantt--todays-lanes-but-the-dependencies-are-drawn) | Who waited on whom, from exactly when — and what was each lock holder doing while it held everyone up? | ●●● | ●●○ | ●○○ |
| 05 | [Keyframe filmstrip](#05--keyframe-filmstrip--the-incident-as-a-comic-strip-of-topology-changes) | How did the blocking structure evolve — without stepping through 40 (or 700) samples one by one? | ●●● | ●●○ | ●●○ |
| 06 | [Union graph with edge timelines](#06--union-graph-with-edge-timelines--todays-tree-but-nothing-ever-moves) | Which blocking relationships existed at all in this window, how long did each one last — and which were live at a … | ●●● | ●●● | ●●○ |
| 07 | [Resource lanes](#07--resource-lanes--what-were-they-fighting-over) | Which row, block, table or library object was the bottleneck, who held it at each moment, how deep was the queue — and … | ●●● | ●●○ | ●●○ |
| 08 | [Impact heatmap + horizon rows](#08--impact-heatmap--horizon-rows) | Over a long window with hundreds of sessions, which blockers mattered, when, and do the same ones keep coming back? | ●●● | ●●○ | ●○○ |
| 09 | [Damage race](#09--damage-race-cumulative-cost-per-root-with-what-if-kill) | Which blocker is doing the most damage right now, how fast is the bill growing, and what would killing it earlier have … | ●●○ | ●○○ | ●●○ |
| 10 | [Blame flow](#10--blame-flow--who-starved-whom-sankey-with-a-time-brush) | Which application held the lock, on what, and which business functions and services paid for it — over the whole … | ●●● | ●●○ | ●●○ |
| 11 | [Incident storyline](#11--incident-storyline--the-timeline-narrates-itself) | What happened, in what order? Give me the five-sentence story for the incident ticket, with each sentence pinned to … | ●●● | ●●○ | ●●○ |
| 12 | [Space-time cube](#12--space-time-cube--the-whole-incident-as-one-sculpture) | What did the incident look like as a single object: which chains were long-lived pillars, which were short bursts, and … | ●○○ | ●●● | ●●● |
| | **Even wilder** | | | | |
| 13 | [Gravity well replay](#13--gravity-well-replay--lock-holders-as-masses-waiters-in-orbit) | Which session was the centre of gravity of the incident, how fast did it pull sessions in, and what was it doing while … | ●●○ | ●●● | ●●● |
| 14 | [git log --graph for locks](#14--git-log---graph-for-locks--the-incident-as-a-commit-history) | What changed, in what order, and who “authored” each change? Can I read the incident the way I read a branch history, … | ●●○ | ●●● | ●●● |
| 15 | [Topology recurrence plot](#15--topology-recurrence-plot--time--time-similarity-of-the-blocking-graph) | Is the blocking structure stable, changing in phases or cycling, and when does an earlier configuration come back? | ●●○ | ●●○ | ●●● |
| 16 | [Recurrence spiral](#16--recurrence-spiral--has-this-happened-before-at-this-time-of-day) | Is this morning’s blocking a one-off, or does it come back every night, every weekday or every Monday at the same … | ●●● | ●●● | ●●● |
| 17 | [Hear the incident](#17--hear-the-incident--the-blocking-window-as-a-score-you-can-play) | Can you hear a pile-up building, and hear which holder is silently causing it, without looking at a chart? | ●○○ | ●●○ | ●●● |
| 18 | [Kill simulator](#18--kill-simulator-an-incident-flight-simulator-for-what-if-we-had-killed-it) | If we had killed this holder at that moment, how much waiting would it really have saved? Or would the rollback and … | ●●○ | ●●● | ●●● |
| 19 | [Metro map of the incident](#19--metro-map-of-the-incident--chains-as-transit-lines) | Can I put the whole incident on one slide for people who will never open the Gantt: which tables were congested, which … | ●●○ | ●●● | ●●● |
| 20 | [Incident fingerprints](#20--incident-fingerprints-one-glyph-per-episode-so-a-recurring-incident-looks-familiar) | Have we seen this incident before? Which past episodes have the same shape, and what does a normal bad day look like? | ●●○ | ●●● | ●●● |

## Recommended path

Ordered by value per effort. Each step ships on its own and keeps the existing
lanes and tree working.

1. **Foundations and quick wins.**
   - Shared building blocks 1–3, 7, 8, 10 (below).
   - **01 Blame ridges** as a new panel under the overview. This is the biggest gain
     for the least work.
   - **04 Linked Gantt**: holder-activity fill in the outlined bars and dependency
     connectors in today's lanes.
   - **11 Storyline**: phase bands on the overview, plus an event list in Key
     findings and the incident brief.
2. **Root-cause depth.**
   - Building blocks 4–6.
   - **07 Resource lanes** as a "by resource" mode of the lanes panel.
   - **03 Wait-age sawtooth**: queue dynamics and the timeout count.
   - **05 Keyframe filmstrip** above the tree. Clicking a frame jumps the tree there.
3. **Long windows and communication.**
   - **08 Impact heatmap**: the automatic overview when lanes would exceed the cap.
   - **10 Blame flow** Sankey with a time brush.
   - **09 Damage race**, with the what-if hidden behind a disclosure.
   - Optional modes: **02 Flame chart** (alternative overview) and **06 Union graph**
     (a "fixed layout" mode of the tree).
4. **Recurrence (needs the opt-in history query).**
   - **16 Recurrence spiral** and **20 Incident fingerprints**.
   - **15 Recurrence plot** also works on a single long window without history.
5. **Presentation and training.** Behind a "presentation mode", or not shipped:
   - **19 Metro map** and **14 Git graph** as post-mortem summaries.
   - **18 Kill simulator** for runbook rehearsal.
   - **13 Gravity well** and **12 Space-time cube** as replays.
   - **17 Sonification** as an experiment for ambient monitoring.

## Scale target

The report must stay readable with **dozens of concurrent waiting sessions typically,
and up to a couple of hundred**. The demo fixture (peak 56 waiting, 9 roots) is too
small to prove that, so every mockup is also checked against a stress dataset
(`src/stress.js`, URL `#stress`). It is deterministic and synthetic:

- 15 minutes, 90 samples, 8.5k rows.
- Peak **214** concurrent waiters, median 66; 474 distinct waiters.
- **115** root sessions (max 14 at once); 33 module/actions.
- An idle holder on a hot row with ~150 waiters, including a 3-level cascade inside it.
- A 40-session FIFO hand-off **convoy**, where waiters re-parent at every hand-off.
- A DDL library-cache storm.
- TM, ITL and UL waits; a buffer-busy storm with rotating holders.
- RAC gc waits.
- A depth-5 chain open at both window edges.
- 48 noise blips and a 2-session cycle.
- Holders never sampled carry no `b*` identity, and `TIME_WAITED` is set only on the
  last sample of a wait, as in real ASH.

Each spec has a **Scale** subsection and a second screenshot rendered from this
dataset. The rules shared by all of them:

1. **No unbounded per-session marks, rows or labels.** Pure waiters sharing
   (blocker, module/action, event) collapse into one ×N group: the template's
   `laneStacks()` / `groupKey()` rule, 3+ members, expanded on demand.
2. **Top-N plus an explicit remainder.** Roots, rows, lines, petals and lanes are
   capped by a setting (defaults 10–15, by blocked session-time). The rest is always
   shown as one aggregate ("+K more · ≈X"), never silently dropped. Identity colours
   go to the top 10 only; the tail is neutral grey.
3. **A convoy is one thing.**
   - When holders rotate on the same resource and waiters are seen re-parenting
     from one holder to the next, show one "convoy" row/line/node with hand-off
     ticks, not one row per short-lived holder.
   - Group root sessions by **role**: module/action (or "not sampled") + dominant
     event + object.
   - Call it a convoy only with re-parenting evidence. Otherwise it is
     "N separate" or "≤k at once".
4. **Labels.** Draw only what fits, largest first, with collision avoidance;
   truncate with a tooltip. Never overlap text.
5. **Size budget.**
   - Readable at 1100 px and 760 px.
   - Under 300 ms to render the stress set.
   - Under ~6k SVG elements; use canvas or aggregated cells for dense layers.
   - Charts grow with content up to ~900 px, then cap with "show more" or an
     internal scroll.
6. **Data-driven annotations only.** Detectors use the shared thresholds (building
   block 7). Presets are computed, never hard-coded to fixture SIDs or times.
7. **Robustness.** Handle cycles, depth 5+, RAC keys, missing identity, chains open at
   both edges, and missing `TIME_WAITED`.
8. **Animation and audio.** Cap particles and voices and aggregate the tail. Pause
   when off-screen. Respect `prefers-reduced-motion`.

## Shared rules for every implementation

These apply to all specs below; the specs don't repeat them.

- **Keys.** Mockups key sessions by `inst:sid`. The report keys by instance + SID +
  serial (`waiterKey()`, `blockerKey()`), resolves missing blocker serials only from
  unique evidence at the same instant, and keeps unresolved ones sample-local
  (`…,?@<t>`). Keep that. Never bridge SID reuse.
- **Scale.** Meet the *Scale target* above. Add a stress fixture to the harness that
  mirrors `src/stress.js` (or port the generator) and assert caps and timings.
- **Session-time.** Use `sampleWeightMs()` / `blockedMs()` (row weights), not
  rows × 10 s, and label it as an estimate ("≈").
- **Cadence.** Use `SAMPLE_MS` (bounded explicit cadence). Never infer cadence from
  gaps between blocking rows; a gap may simply mean "no blocking".
- **Evidence wording.**
  - Observed in consecutive samples does not mean continuous.
  - Absent from ASH means "not seen active", which can suggest idle-in-transaction
    but is not proof.
  - Released in one sample is *consistent with* COMMIT/ROLLBACK/kill.
  - `TIME_WAITED` is only filled on the last sample of a wait.
  - Follow the existing summary's tone (`renderSummary()`, `rootCauseHint()`).
- **Holder activity.** Classify with `blockerActivity()` precedence: ON CPU wins over
  a stale event, then `WAITING`/event (I/O when `bWc` is User/System I/O), then
  `bObserved` = observed but activity unknown, then not seen. The fixture has no
  `bObserved`, so mockups merge the last two classes.
- **Scope and selection.**
  - Every new view rebuilds from the scoped `data` in `rebuildScope()`, so waiter
    filters and the episode selection apply.
  - Each view feeds the shared selection model (`applySelection(t, root)`:
    `selectedT` + `selectedRoot`) instead of keeping private selection state.
  - Each reacts to it without resetting the user's zoom (merge-mode `setOption`, as
    `refreshLanesSelection()` does).
  - Each honours `searchSids` highlighting.
- **Colours.**
  - Wait class/event colours come from `OEM_WAIT_CLASS` / `OEM_WAIT_EVENT` /
    `oemColorForKey()`.
  - Root identity colours come from a categorical palette that avoids the OEM reds.
  - Holder activity uses the OEM CPU green, I/O blue, Application red and a hatched
    grey for "not seen".
  - Canvas code can't resolve CSS variables, so pass literals or computed values.
- **Code.** The application script stays Node 12 syntax compatible (no optional
  chaining). The report stays self-contained (ECharts is already embedded; no new
  runtime libraries) and read-only against the database. New SQL output must follow
  the stdout marker/chunk protocol (`PACKAGING.md`, CLAUDE.md "stdout protocol").
- **Tests.**
  - Each feature adds harness tests (`tests/report-harness.cjs`,
    `tests/*.test.cjs`) and fixtures in `tests/fixtures.cjs`.
  - Regenerate both demos with `./scripts/regenerate-demos.sh`. They must stay
    byte-identical.
  - Do a real-browser check for layout.

- **Identity of a holder ASH never sampled.** The `b*` identity fields (`bUser`,
  `bMod`, `bAct`, `bProg`, …) come from the blocker's own ASH row in the same sample.
  If the holder was never sampled in the window, which is typical for
  idle-in-transaction, those fields are absent. Label it by SID/serial plus the
  waiters' event and object (`◆600 · TX row lock · APP.GL_BALANCE`). Fall back to
  `identityFor()` only if it was seen at some other sample. The demo fixture
  carries `bMod`/`bAct` even for never-sampled holders, so mockup labels such as
  "600 MONTH_END/CLOSE_PERIOD" are more informative than real data will be.

## Shared building blocks

Several specs need the same derived structures. Build them once, next to
`buildChain()`, cache them per scope, and clear them in `rebuildScope()`.

1. **`forestAt(t)`**: per-sample blocking forest. It returns
   `{ parentOf, childrenOf, roots, rootOf(k), depthOf(k), downstream(k) }` built from
   the scoped rows at `t` with a cycle guard; a cycle gets a deterministic
   representative, the smallest key, flagged `cycle`. It is computed lazily and
   memoised by `t`.
   - `renderTreePanel()` already builds this graph inline for `selectedT`. Factor it
     out and have the tree use it too.
   - Used by: 01, 02, 05, 06, 10, 11, 13, 14, 15, 18, 19, 20.
2. **`rootAtT(t, waiterKey)`**: per-sample root via `forestAt(t)`.
   **Attribution rule:** blocked session-time is charged to the root *at that
   sample*. `CHAIN` (window-level dominant parent) stays the key for grouping,
   labels and chain isolation (`selectedRoot`, `applySelection()`).
   - The two differ only when a waiter re-parents. To make all totals agree,
     switch `renderSummary()`'s "Biggest root cause … ≈ duration" to per-sample
     totals in the same change that introduces `rootAtT`.
   - Add a re-parenting fixture to `tests/fixtures.cjs` that pins the difference.
3. **`holderActivityAt(t, blockerKey)`**: what the holder was doing. Returns
   `cpu | io | wait | observed | unseen` plus text.
   - If the holder is itself a waiter at `t`, use its own row.
   - Otherwise use any waiter row at `t` that references it, with the
     `blockerActivity()` precedence: ON CPU, then WAITING/event (I/O when `bWc` is
     User/System I/O), then `bObserved`, then not seen.
   - Used by: 01, 04, 11, 13, 17, 20, and the summary text.
4. **`waitRuns()`**: per waiter, maximal runs of observations with the same
   resource, the same `sqlId` + `sqlExec`, and gaps no larger than `episodeGapMs`.
   - A change of blocker on the same resource is a **hand-off**, not a new wait
     (compare unresolved serials by `inst:sid`).
   - A row with `TIME_WAITED` closes the run. Each run holds `{ start, last, rows, lastTw }`, and
   its wait age at `t` is derived as in spec 03.
   - The name is deliberately not "episodes": `makeEpisodes()` already means
     incident-level bursts.
   - Used by: 03, 04, 05, 11, 14, 17, 18.
5. **`resourceKey(row, purpose)`**: the contended resource per event family:
   TX row `obj|file/block/row`, ITL `obj|file/block`, TM object, UL lock id
   (`p2`), library cache with the holder's `bObj`.
   - For buffer busy / gc / read by other: key by `file#/block#` (`p1`/`p2`) when
     drawing resource lanes (07), but by **object** when grouping roots, because hot
     blocks migrate.
   - Used by: 07, 10, 18, 19.
6. **`storyEvents()`**: the detectors from spec 11 (new root, fan-in jump, cascade,
   peak, mass release, abandonment, holder unseen, still blocking at the end), each
   `{ t, kind, severity, rootKey, sessions, text }`.
   - Used by: 05 (captions), 14 (commit messages), 19 (stations), 11 itself, and
     `incidentBrief()`.
7. **One set of thresholds**, defined once as named constants:
   - Mass release: ≥ 5 waiters of one holder gone in one sample.
   - Abandonment: ≥ 3 gone while the holder is still blocking.
   - Idle suspect: ≥ 6 involved samples and > 80% unseen.
   - Fan-in jump: Δ ≥ 10 within 30 s.

   Spec 03 used 4/4; these values win.
8. **Root identity colour.** A categorical palette that avoids the OEM reds,
   assigned stably by `strHash(rootKey)` with linear probing among the visible
   roots. Colours then don't reshuffle when the scope changes. Wait-class/event
   colours keep using `oemColorForKey()`.
9. **Unknown blocker serials.** For display and diffs, group the sample-local
   `…,?@t` keys as `inst:sid,?` ("serial unknown"). Never merge them with a
   resolved key for the same SID.
10. **`rootGroups(scope, topN)`**: groups root sessions that hold the **same
    resource**. A root's resource is the dominant `resourceKey()` of its direct
    waiters. When 3 or more roots share a resource they form one group; 1–2 stay
    named culprits.
    - Each group carries `holdersAt[t]`, the hand-off count (waiters re-parenting
      from one member to another between consecutive samples) and its kind:
      - `convoy`: one holder at a time and at least 2 hand-offs;
      - `N separate`;
      - `≤k at once` (`, rotating` with hand-offs).
    - It returns the top-N by blocked session-time plus one remainder aggregate.
      Rank and colour **after** grouping, so a convoy's holders don't use up
      palette slots.
    - Used by: 01, 02, 06, 07, 08, 09, 10, 13, 14, 17, 18, 19, 20.
    - The mockups each carry a local copy with slightly different thresholds. Specs
      07/08 also require ≥ 3 hand-offs and mean hold ≤ 6 samples for their "⇄ chain"
      rows. The implementation should use this one definition everywhere.
11. **Optional multi-day history** (specs 16, 20, maybe 15): a new, opt-in
    aggregated query carried as an extra member of the meta JSON. It keeps the
    stdout marker/chunk protocol unchanged and the report read-only. It is the only
    proposed SQL addition besides the optional `SEQ#`/`SQL_EXEC_ID` columns from
    spec 03. All of these are unvalidated: there is no Oracle instance on the dev
    machine, so validate on the DB host with `demo/run_seed.sh` + `run_report.sh`.


---

# Specs

# Core ideas

## 01 · Blame ridges

![01 · Blame ridges](screenshots/m01.png)

![01 · Blame ridges with the stress dataset (≈210 concurrent)](screenshots/m01-stress.png)

**Question it answers.** Who caused the pain, when each problem started and ended,
how many sessions each culprit held up at every moment, and whether the lock holder
was doing anything.

**Verdict.** value ●●● · effort ●○○ · wild ●○○. Ship it as a new panel between the
activity overview and the lanes. It is the cheapest view with the biggest gain: it
turns a victim-centric chart into a culprit-centric one.

**Mockup source.** [`src/m01-blame-ridges.js`](src/m01-blame-ridges.js)

### What it shows
- **One row per root blocker, or per role group of root blockers** (see *Scale*).
  Rows are ordered by onset (first sample in which they blocked anyone), with ties
  broken by session-time descending, so the page reads top to bottom in the order the
  incident unfolded. A `sort` control switches to session-time order.
- **Ridge** (filled area, root identity colour, 78% opacity, 1.2px card-coloured
  outline): x = time, sample-centred. Height at sample `t` = number of waiters whose
  per-instant root at `t` is this root (transitive downstream count). The height is
  √-scaled against the largest peak in the window, `h = max(6, √(n / maxPeak) · 54px)`
  when `n > 0`. A 40-session pile-up and a 2-session chain therefore both stay
  visible. Ridges may overlap the row above (joy-plot style). The peak count is
  printed above each ridge's highest point.
- **Holder activity ribbon** (7px strip under the baseline): one cell per sample in
  which the root is involved, coloured by what the holder was doing at that sample:
  - ON CPU `#4F8A2D`
  - waiting on I/O `#1F77B4`
  - waiting on anything else `#C8001E`
  - not seen in ASH: grey diagonal hatch
- **Idle flag**: `⚠ idle-in-txn?` is printed after the ribbon when the holder was
  unseen in more than 80% of its involved samples and was involved in at least 6
  samples. Make both thresholds constants.
- **Bill column** (right): a horizontal bar plus label of estimated blocked
  session-time per root, with bar length relative to the largest root.
- **Global peak marker**: a dashed vertical line at the sample with the most waiters,
  labelled `peak N waiting`.
- **Labels** (left):
  - Single holder: line 1 `◆ SID module/action`; line 2
    `user · short event · object` (dominant waiter event and object of that root's
    waiters; `shortEv()` turns `enq: TX - row lock contention` into `TX row lock`).
  - Group (3+ holders on one resource): line 1 `◆ ×N module/action`; line 2 `event · object · kind`, where kind is
    `convoy`, `N separate` or `≤k at once[, rotating]` (rules under *Scale*).
  - Unidentified holders (never sampled, so no `b*` identity) read
    `(holder not sampled)` / `×N holders not sampled`.
  - Labels truncate with `…`; the full text and the member list are in a tooltip.
- **Hover**: one invisible hit rect per (root, sample). The tooltip shows time, root,
  `holding N (D direct)`, the holder's activity text, and the top 4 victim
  module/action groups with counts.

### Data and derivation
- **Fields:** `t`, `inst`, `sid`, `serial`, `bInst`, `bSid`, `bSer`, `ev`, `obj`,
  `module`, `action`, `user`, `bUser`, `bMod`, `bAct`, `bState`, `bEv`, `bWc`,
  `bObserved`. No SQL change is needed.
- **Per-sample forest.** For each sample `t`, map each waiter key to its blocker key
  using rows at `t`. A blocker that is not itself a waiter at `t` is a root at `t`.
  Walk parents to find each waiter's per-instant root, with a cycle guard. Downstream
  count of root `R` at `t` = number of waiters at `t` whose root is `R`.
- **Rows.** A row is the union over time of per-instant roots. A session that is a
  root only some of the time (for example when its own blocker disappears) gets a row
  for just those samples. Do **not** use `CHAIN.rootOf()` (window-level dominant
  parent) for the y-values. That would misattribute samples whenever a waiter
  re-parents. Keep `CHAIN` for the row labels' "chain" wording and for click isolation.
- **Holder activity at `t`.** If the holder is itself a waiter at `t`, take its own
  row (`ev`/`wc`), which means "waiting"; for a root blocker that only happens in a
  cycle. Otherwise take any waiter row at `t` that references it and classify with
  the same precedence as `blockerActivity()`:
  - `bState === 'ON CPU'` gives CPU.
  - `bState === 'WAITING'` (or `bEv` present) gives I/O when `bWc` is
    `User I/O`/`System I/O`, else waiting.
  - `bObserved` without state gives "observed, activity unknown". Draw it as
    lighter grey, unhatched; the mockup's fixture has no `bObserved`, so it doesn't
    distinguish this case.
  - Otherwise "not seen in ASH" (hatched).
- **Session-time per root:** `blockedMs()` over the rows attributed to that root.
  The mockup uses rows × 10 s; use the real row weights.
- **Evidence wording:**
  - Tooltip and flag say "not seen active in ASH", never "idle".
  - The flag text ends with `?`. The card/legend explains that ASH samples only
    active sessions, so an unsampled holder was not on CPU or in a non-idle wait at
    those instants. That is consistent with an idle-in-transaction session, but it
    is not proof.
  - Session-time is labelled "≈".

### Integration into `assets/template.html`
- New `<section id="ridgesPanel">` after the activity overview section, containing
  `#chart-ridges` (height = `rows × 50 + 60`, capped, then vertical scroll) and a
  short footnote.
- **Rendering:** one ECharts `custom` series on a time x-axis that is shared/synced
  with the lanes' dataZoom, the same way `renderOverview()` syncs with
  `lanesChart`. Each data item is one root; its `renderItem` returns a `group`
  containing the ridge `polygon` (points via `api.coord`), ribbon `rect`s, and peak
  `text`. A second transparent custom series with one item per (root, sample)
  supplies tooltips and clicks. Left labels go on a category y-axis with rich text;
  the bill goes in a right-hand y-axis label or a separate DOM column.
- **Scope:** rebuild in `rebuildScope()` from the scoped `data`. Filters change the
  waiter set, so ridges shrink accordingly. With an episode selected, only that
  episode's samples count.
- **Selection:**
  - Clicking a ridge cell calls `applySelection(snapT(t), chainKeyFor(root))`, where
    `chainKeyFor` maps to the `CHAIN` root used by lanes/tree isolation. Usually it is
    the same key; if the per-instant root differs from the window-level `CHAIN` root,
    use `CHAIN.rootOf(root)`.
  - `selectedT` draws a vertical band (same style as `lanesMarkers()`).
  - `selectedRoot` dims other rows (opacity 0.25) in a merge-mode `setOption`
    (no zoom reset), as `refreshLanesSelection()` does.
- **Search:** rows whose root, or any of whose waiters, are in `searchSids` get a
  highlighted label (reuse the `hit`/`miss` rich styles from `lanesYFormatter()`).
- **Identity toggles:** run root labels through `decorateSidLabel()`.
- **Colour:** root identity colours come from a categorical palette (not the OEM
  wait colours) so they never clash with the red Application class. Event colour
  stays in the lanes.
- **Summary/brief:** `renderSummary()` and `incidentBrief()` can quote the same
  computed facts: top root, session-time, holder-activity mix, idle flag.
- **Keys:** use `waiterKey()`/`blockerKey()`. Unresolved blocker serials produce
  sample-local keys (`?@t`). For display, group those into one row per
  `inst:sid` flagged "serial unresolved", but never merge them with a resolved key
  for the same SID.
- Keep the code Node 12 syntax compatible.
- **Scale:** see *Scale* below (role groups, `#ridgesTop` default 12 plus a remainder
  row). At the 100k-row guard this is one pass plus a memoised parent walk.

### Scale (dozens typical, ~200 max)

Verified on the stress dataset: peak 214 waiting, 474 waiters, 115 root sessions, a
40-session hand-off convoy, a 14-holder buffer-busy storm and 48 noise blips. It draws
13 rows in about 15 ms and about 3.5k SVG elements.

- **Resource groups.** Each root's resource is the dominant `resourceKey()` of its
  *direct* waiters (shared building block 5): TX row `obj|file/block/row`, ITL
  `obj|file/block`, TM object, UL lock id, library cache holder `bObj`, and
  buffer/gc/read-by-other by **object**, because hot blocks migrate. When **3 or more**
  root sessions share a resource they become one row; 1–2 stay individually named
  culprits.
  - On the stress set: the 40 `ORDERS_API/NEXT_ORDER_ID` holders of the counter row,
    the 14 rotating `INGEST/WRITE_EVENT` holders of `APP.EVENTS`, and 3 DW scans on
    `DW.FACT_SALES`.
  - Line 1 shows the dominant member module/action (`+k` if several), or
    `holders not sampled` when none was identified.
- **Kind label.**
  - `convoy`: at most one holder at any sample **and** at least 2 observed hand-offs,
    where a waiter blocked by one member at `t−1` is blocked by another member at
    `t` (waiters re-parent).
  - `N separate`: at most one holder at a time and no re-parenting (unrelated blips).
  - `≤k at once`: concurrent holders, with `, rotating` when hand-offs were seen.
  - Hand-offs are drawn as small ticks under the ribbon wherever the holder set
    changed.
- **Ribbon for groups:** each sample cell is split vertically by the share of holders
  in each activity class.
- **Top-N + remainder.** Draw the top `#ridgesTop` groups by blocked session-time
  (default 12). Sum the rest into one grey `+K more groups · M holders` row with a
  tooltip listing the largest of them. Nothing is dropped silently.
- **Colour:** the top 10 groups get categorical colours; the remainder and any
  overflow use the neutral grey.
- **Height** is `rows × 48 + 70` px (≈ 700 px at the cap). No internal scroll is
  needed.
- **Performance:** per-sample roots are memoised (`forestAt(t)`), and each group keeps
  `holdersAt[t]`. The work is linear in rows; hand-off detection is one pass over
  waiters per sample.
- **Remainder label:** `+K more roots` when the summed rows are single holders,
  otherwise `+K more rows · N holders`. The second line lists up to 3 distinct
  modules.
- **Risk:** a resource group can mix holders from different modules that took turns
  on the same row. The label shows `+k` and the tooltip lists the holders. Grouping
  never claims they are one session.

### Edge cases
- **Cycles** (A waits on B, B waits on A at the same `t`): no root exists. Pick a
  deterministic representative (smallest key), label the row `cycle: A ↔ B`, and
  colour its ribbon "waiting".
- **Root re-parenting:** a session can be a root, then a mid-chain waiter, then a
  root again. Its row has gaps in the middle period; that is correct.
- **Single-sample window or one root:** still render; the √ scale degenerates to
  full height.
- **Chains alive at the window start or end:** open-ended ridges touch the window
  edge. Label "already blocking at window start" or "still blocking at window end"
  in the tooltip.
- **RAC:** roots on different instances are different rows. Show the instance in the
  label (`2:400`).
- **Mixed row weights:** heights use counts (sessions); the bill uses weights.
- **Empty scope:** hide the panel body and show "No blocking in the current scope".

### Tests
- **Harness unit tests:**
  - Two roots with different onsets give rows ordered by onset.
  - Per-sample values equal the transitive waiter counts.
  - A 3-level chain counts the leaf under the top root.
  - Holder activity mapping covers all five classes, including `bObserved`-only.
  - The idle flag fires at the threshold (6 involved samples, more than 80% unseen)
    and not below it.
  - A cycle fixture renders the `cycle:` row without throwing.
  - Unresolved serials group by `inst:sid`.
  - Clicking a ridge cell calls `applySelection` with the snapped time and the chain
    root, and lanes dim out-of-chain lanes.
  - `rebuildScope()` with a module filter shrinks the counts.
- **Fixtures (`tests/fixtures.cjs`):** add `rootsOnsetOrder`, `cycleAtSample`,
  `holderActivityMix`, and `handoffConvoy` (three holders on one row with waiters
  re-parenting) to assert one `convoy` row with 2 hand-off ticks. Also add
  `separateBlips` (same role, no re-parenting), asserting the label `N separate`, not
  convoy. The remainder row must sum exactly the groups beyond the cap.
- **Browser:** labels don't collide at 390px width, the ridge overlap reads well,
  and the zoom stays synced with the lanes.

### Mockup notes
- The mockup uses the real fixture. It keys sessions by `inst:sid` (no serial) and
  computes session-time as rows × 10 s; replace both.
- Mid-chain blockers (271) are folded into their root's ridge on purpose. A possible
  extension is a small "depth" tick strip or click-to-expand into that chain's lanes.
- Open question: whether ridge height should switch to linear when `maxPeak ≤ 5`,
  where √ exaggerates small differences.

---

## 02 · Blocking flame chart (strata over time)

![02 · Blocking flame chart](screenshots/m02.png)

![02 · Blocking flame chart with the stress dataset (≈210 concurrent)](screenshots/m02-stress.png)

**Question it answers.** How big did each chain get, how deep did it cascade, and when did its shape change? All in one picture instead of one lane per session plus stepping through the tree.

**Verdict.** value ●●○ · effort ●●● · wild ●●○. Optional second timeline view ("Strata") behind a toggle in the lanes section. Not the default. Best for showing depth, cascades and mass release. Effort rose with the scale work: two render modes plus a resource-keyed root grouping.

**Mockup source.** [`src/m02-flame-chart.js`](src/m02-flame-chart.js)

### What it shows
- **Axes.** x = time (sample-centred: each sample `t` spans `t ± SAMPLE_MS/2`, minute ticks). y = session count, linear; the tick step is the first of 5/10/20/25/50/100/… that gives ≤ 7 ticks.
- **One column per sample** shows that instant's whole blocking forest; height = sessions involved (holders + waiters).
- **Chain blocks** (one per *root group*, see Scale) are stacked bottom→top: earliest first observation first, ties by session-time (descending). 2 px gap between blocks. Roots outside the top N form one grey **remainder band** on top of every column.
- **Strata inside a block**, from the bottom: layer 0 = the holder(s), layer 1 = direct waiters, layer 2+ = deeper waiters.
- **Two render modes**, chosen by the height of one session `u`:
  - **Per-session cells** (`u ≥ 3 px` and ≤ 1500 coalesced runs). Within a layer, sessions are sorted by first-seen sample, then key; a session keeps its slot while it waits, so a steady wait is a horizontal band and joiners stack on top. Runs = same session, same layer and slot, consecutive samples.
  - **×N slices** (otherwise). Each layer is split into slices of pure waiters sharing (blocker, module/action, event), the template's `groupKey()` rule; at depth 1 the blocker is "the holder", so convoy waiters stay one slice through handoffs. Slices with < 3 concurrent members fold into "other"; waiters that also block form a dark top slice. Each (group, depth, slice) is ONE step-area path over time, with a thin card-colour top edge as separator.
- **Colour = chain identity** (10-colour categorical palette by session-time rank; remainder `MINOR_GREY` at 55% opacity), shaded by depth: depth 0 mixes with black at 35%, depth ≥ 1 with white at `min(0.62, (depth−1)·0.30)`. Waiters that also block: a 1.4 px dark top edge (cells) or the depth colour mixed 45% with black (slices).
- **Handoff ticks.** For multi-holder groups, a 6 px ink tick at the block bottom wherever the holder set changed vs the previous sample.
- **Labels** (largest block first, only where they fit, never overlapping): the longest run of ≥ 6 samples whose common vertical extent is ≥ 28 px gets `label` / `fan-in N · event on obj`, shortened through `label → short → tag` variants until it fits, else dropped. In slice mode up to 6 slice labels `×N module/action · event` (≥ 11 px, ≥ 4 samples), same rules.
- **Headroom strip** (30 px above the plot) holds the callouts so they never sit on marks:
  - *Cliff* (mass release): see Data. The largest gets `cliff: −N waiters of ◆sid in one sample` / `⇒ mass release: holder COMMIT / ROLLBACK / killed?` (wording per event family); the next three a `−N` tag where free; dashed lines down to the axis.
  - *Cascade*: the deepest stratum observed (earliest sample), `D+1 strata = a cascade` plus its path (`a → b → … → y → z` when > 5 hops). Placed in empty plot space above the stack next to the point, else in the headroom.
- **Legend.** Visible chains in stack order (clickable), `+K more roots · ≈ X (grey, on top)`, strata key, handoff tick key.
- **Interactions.** Hover a cell: time, path root → … → session, identity, event or holder activity, downstream count, run length. Hover a slice: `×N module/action · event behind …`, an example path, chain size at that sample. Click a block or legend entry → focus that chain alone (bigger `u`, often per-session cells); click again → all. Controls: `chains` top 6/10/15, `show` all or one chain.

### Data and derivation
- **Fields used:** `t`, `inst`, `sid`, `serial`, `bInst`, `bSid`, `bSer` (via `waiterKey()`/`blockerKey()`), `ev`, `obj`, `p2`, `curFile/curBlock/curRow`, `bObj` (resource key), `module`, `action`, `user`, `bState`/`bEv`/`bObserved` (holder activity) and the b-side identity. **No change to `sql/20_emit_html.sql`.**
- **Algorithm, per scope** (recompute in `rebuildScope()`):
  1. Per sample: `forestAt(t)` (shared block 1) → root and depth per waiter, cycle-guarded (visited set; a cycle gets the smallest key as root and a `cycle` flag).
  2. `rootGroups()` (see Scale) → group per root; rank groups by session-time; top N visible.
  3. Per column: entries per visible group = its holders at `t` (layer 0) + its waiters by depth; remainder count.
  4. `PH = clamp(360, 2·maxUnits, 520)` px; `u = min_t (PH − 2px·blocksPresent_t) / units_t`.
  5. Mode: per-session if `u ≥ 3` and coalesced runs ≤ 1500, else slices.
  6. Runs and slices **break at `allTs[i] − allTs[i−1] > episodeGapMs`**.
  7. **Cliff detector** (shared mass-release threshold): at sample `i`, count waiters of ONE holder at `i−1` that are not waiting at all at `i` (re-parented waiters do not count). Candidate if ≥ `max(5, 25% of the chain's peak)`. Suppress across gaps and at the window end. Wording: enqueue → "holder COMMIT / ROLLBACK / killed?", library cache / cursor → "DDL / compile finished?", else "holder released?".
- **Evidence wording.** Heights are **sampled session counts**, not durations (don't scale by `sampleWeightMs()`). A band means "seen waiting at every sample in this run". The cliff stays a question; ASH shows the waiters vanished, not why. Root activity uses `blockerActivity()` wording ("not observed / unknown", never "idle"). `TIME_WAITED` is not used.

### Integration into `assets/template.html`
- **Placement.** A view toggle in the "Session timeline" header: `<select id="timelineView">` Lanes (default) / Strata. `<div id="chart-strata">` next to `#chart-lanes`, height `PH + 120` px; controls `#strataTop` (6/10/15, default 10) and `#strataFocus`. Footnote variant for strata.
- **Rendering.** One ECharts custom series on a time x-axis and a value y-axis in session units:
  - cells: data = coalesced runs `[t0−SAMPLE_MS/2, t1+SAMPLE_MS/2, slotBottom, depth, key, groupKey, isBlocker]`, `renderItem` = rect + optional top edge;
  - slices: data = one item per (group, depth, slice) with its per-sample `[t, y0, y1]` points, `renderItem` = a `polygon` (step area) + `polyline` top edge;
  - a second small custom series for handoff ticks; graphic elements (or `markLine` + rich text) for the headroom callouts.
  - Wire the overview slider like `lanesChart` (`dataZoom` sync in `renderOverview()`).
- **Selection.** Click an item → `applySelection(snapT(t), CHAIN.rootOf(key))` (slices: use the slice's first member). Empty plot (zr click, like `laneClickWired`) → `applySelection(snapT(t), null)`. Isolation stays window-level `CHAIN.rootOf()`. Focus (`#strataFocus`) is a local view setting, independent of `selectedRoot`. Merge-mode refresh (like `refreshLanesSelection()`): focus band from `lanesMarkers()`, out-of-chain items at 0.25 opacity.
- **Search.** Items containing a key in `searchSids` get a `#f1c40f` stroke; others dim (rule of `laneHit()`; a slice matches if any member does).
- **Identity.** Labels/tooltips via `decorateSidLabel(key)` and `identityFor(key)`; unidentified holders use `[event · object]`.
- **Colour.** Dedicated group→colour map (shared with 03/09; shared block 8), not `colorMapFor()`. `#colorBy` does not apply; say so in the footnote.
- **Scope.** `rebuildScope()` invalidates the strata cache (with `_laneStacks`); add the chart to the empty-scope clear list; re-render after `renderLanes()`.
- **Incident brief.** Optional "max depth observed" and "largest mass release (N waiters of one holder)" lines; both are aggregates, safe in the redacted form.
- **Reuse:** `allTs`, `snapT()`, `SAMPLE_MS`, `episodeGapMs`, `waiterKey()`/`blockerKey()`, `CHAIN`, `groupKey()`, `blockerActivity()`, `identityFor()`, `decorateSidLabel()`, `fmtTs()`, `escapeHtml()`. Keys: template keys (`inst:sid,serial`). Node 12 syntax.

### Scale (dozens typical, ~200 max)
Verified on `#stress` (peak 214 waiting, 115 roots, 40-holder convoy, depth 5, cycle): 61 groups, top 10 drawn + a 51-root remainder band, slice mode (`u` = 1.9 px), **~50 ms, ~180 SVG elements**; demo unchanged in look (per-session cells, ~40 ms, ~270 elements). Focus on the 150-waiter chain: slices at 2.7 px; focus on the 14-holder buffer-busy storm: per-session cells with handoff ticks. Also checked at 760 px and in dark mode.
- **Root groups** (`rootGroups()`, cache per scope; shared with 03 and 09). For each per-sample root, the dominant *resource key* of its direct waiters' rows:
  - TX row lock: `obj + curFile/curBlock/curRow`; other TX (ITL, index): `obj + file/block`; TM: `obj` (or `p2`); UL: lock id `p2`; other enqueues: `ev + p2 + p3`;
  - buffer busy / read by other session / gc*: `obj` only (hot blocks migrate during an insert storm);
  - library cache / cursor: holder object `bObj` (else `obj`); otherwise `ev + obj`.
  - **≥ 3 roots on one key → one group**; 1–2 stay separately named culprits. Kind: `convoy` when ≤ 2 holders at any sample (label `⇄ convoy on OBJ · N holders`), else `N holders · event on OBJ`. A single-root group is labelled `◆sid module/action` or `◆sid [event · object]` when the holder was never sampled.
  - Holders of a convoy share one block; their waiters re-parent inside it (no run breaks at depth 1 in slice mode); holder changes are ticks, never new colours or rows.
- **Top-N + remainder.** Default 10 groups by session-time (setting 6/10/15); everything else is one grey band on top with a tooltip listing the largest hidden chains at that sample. Legend says `+K more roots · ≈ X`.
- **Per-session vs ×N.** Per-session cells only when `u ≥ 3 px` and runs ≤ 1500; otherwise ×N slices (≥ 3 concurrent members, else "other"). Expansion is on demand: focus a chain.
- **Labels.** Largest first, fit-or-shorten-or-drop, box collision check; callouts in the headroom; no text ever overlaps text.
- **Budget.** Slice mode is O(groups × depth × slices) paths (tens to ~150), independent of session count; build cost is one pass over rows per scope. At 720+ samples, bucket columns to plot pixels (max per bucket) before building runs/slices; at the 100k-row guard, slice mode stays a few hundred paths.

### Edge cases
- **SID reuse.** A new serial is a new key with its own `firstSeen`. Show the serial in the tooltip whenever two keys share `inst:sid`.
- **Unknown blocker serial.** `blockerKey()` is sample-local (`inst:sid,?@t`). For root identity, grouping, colour and stack order use the address `inst:sid,?` labelled "serial unknown"; never merge it with a known-serial key. Keep raw keys for the per-sample parent walk.
- **Cycles.** Visited-set walk; dashed outline on the cell and "cycle observed" in the tooltip.
- **Re-parenting.** Per-instant by design. Across different groups the waiter moves block and its run breaks; inside a convoy group it stays in the same slice.
- **RAC.** Keys carry the instance; the mockup prints bare SIDs for the first instance and `inst:sid` otherwise (`◆2:400`). Cross-instance holders are ordinary roots.
- **Sparse cadence.** Break runs/slices at gaps > `episodeGapMs`; no cliff across a gap.
- **Mixed row weights.** Heights stay session counts; weight in the tooltip only.
- **Window edges.** A block at the first sample = "already blocking when the window opened"; no cliff at the last sample.
- **Holder never sampled.** No b* identity: label by `[event · object]`.
- **Empty scope** clears the chart. **Single sample:** one column, x padded by `SAMPLE_MS/2`.

### Tests
- Harness: `strata()` returning `charts['chart-strata']._last.series`; `change('timelineView', 'strata')`.
- **`fixtures.fanIn`:** units 7 + 2 per sample, `maxUnits = 9`, per-session mode; the run for `1:20,200` spans all 3 samples; root cells sit below waiter cells.
- **`cascade3`** (A←B←C, C only at the 2nd sample): depth-2 cell only there; B's run `isBlocker`; cascade path `A → B → C`.
- **Convoy fixture** (3+ holders rotating on one `curFile/curBlock/curRow`, waiters re-parenting): one group, kind `convoy`, handoff ticks at every holder change, no run break for depth-1 waiters in slice mode.
- **Scale fixture** (≥ 150 waiters, 20+ roots): slice mode chosen; ≤ 10 visible groups + one remainder item; total heights per column equal the row count.
- **Cliff:** 6 waiters of one holder vanish → one cliff; 6 waiters re-parent to another holder → none.
- **Gap fixture** (samples 0, 10, 100 s): runs split, no cliff at the gap. **Unknown serial:** one root identity "serial unknown". **Cycle:** terminates, flagged.
- **Selection/search/empty scope** as for the lanes. **Browser:** no page errors on demo and stress; no horizontal overflow at 390 px; slider zoom stays in sync with the overview.

### Mockup notes
- **Data.** Real demo fixture rows, or the synthetic `#stress` window. Nothing else simulated.
- **Shortcuts that must not be copied:** `M.rootAt` per-sample walks with the mockup's memo; `inst:sid` keys; UTC time parsing; legend and label widths measured with `getComputedTextLength()` (use ECharts text metrics); the stacked SVG paths (use a custom series); the root-group code is copied into 02/03/09 — build it once.
- **Mockup constants:** `PH` 360–520, `GAP = 2`, `CELL_MIN = 3` px, `MAX_RUNS = 1500`, headroom 30 px, block label ≥ 28 px × 6 samples, slice label ≥ 11 px × 4 samples (max 6), cliff `max(5, 25% of peak)` per holder, top-N 10.
- **Open questions:**
  - Stack chains by onset (mockup) or by impact? Onset reads as a story, but blocks jump when a big chain appears.
  - Should the resource-keyed grouping replace or complement m01's role grouping (module/action + event + object)? Use one key across all views.
  - Should a later phase allow `#colorBy` for waiter cells?

---

## 03 · Wait-age sawtooth

![03 · Wait-age sawtooth](screenshots/m03.png)

![03 · Wait-age sawtooth with the stress dataset (≈210 concurrent)](screenshots/m03-stress.png)

**Question it answers.** How long had each waiter been stuck at every moment? Did the queue drain in order or all at once, and which waits exceeded the application timeout?

**Verdict.** value ●●● · effort ●●○ · wild ●●○. Ship as an optional "Wait age" panel under the lanes with a shared time axis. Derive wait runs first; adding `SEQ#` to the emitter would make it exact.

**Mockup source.** [`src/m03-wait-age-sawtooth.js`](src/m03-wait-age-sawtooth.js)

### What it shows
- **Axes.** x = time, the lanes' sample-centred scale, minute ticks. y = age of the current wait:
  - **linear** while the oldest wait is ≤ 5 min: `yMax = ceil((maxAge + 8) / 30) · 30`, ticks every 30 s (60 s above 4 min);
  - **√** beyond that (`y ∝ √(age / yMax)`, `yMax` from 10/15/20/30/45/60 min/2 h/4 h), ticks 0, 10 s, 30 s, 1, 2, 5, 10, 15, 20, 30 min….
- **One ramp per wait run** (one wait of one waiter, see Data): from the start `(start, 0)` up through every observed `(t_i, age_i)`, then a vertical drop to 0 at the last observation (no drop when still waiting at the window end). Under √ the run-up gets a few intermediate points so it curves correctly. Waits > 20 s: 1.1 px stroke, fill 0.025; shorter: 0.9 px, fill 0.25; longest drawn first.
- **Colour** = chain identity (root group, shared with 02/09): 10-colour palette by session-time rank, `MINOR_GREY` for the rest.
- **Which waits are ramps.** All of them when there are ≤ 600 runs (`ramps for: all N waits`, the demo). Otherwise only the waits of ONE chain (`ramps for` select; default the top chain); every other top chain is drawn as its **oldest-wait line** (max age of its waits in progress, per sample, 1.4 px) and all remaining roots as one grey dashed oldest-wait line. Within the chosen chain at most 600 ramps (longest first; the note says how many short ones were not drawn).
- **Timeout line.** Dashed amber at `#waTimeout` (default 30 s; 10/30/60/120), `app timeout Ns: X of Y waits exceeded`; a 1.8 px dot where a drawn ramp crosses it.
- **✕** at the end of every drawn *abandoned* wait.
- **Auto-annotations** (shared thresholds; text never overlaps text — box check, alternative positions, else skipped; card-colour halo over marks):
  - *Mass release:* ≥ 5 waits behind ONE holder end with reason `release` in the same sample (comb chains excluded). Thick ink line from the oldest of them to the axis; the largest three get `N released at once` / `◆sid COMMIT/ROLLBACK/kill?` (library cache: `DDL / compile done?`) / `hh:mm:ss–mm:ss`, else just `N`. At most 6 lines.
  - *Abandonment (per chain, whole window):* ≥ 3 waits with reason `abandon` → `✕ N left while ◆sid still held` / `median age at exit X · client timeout / cancel?`, anchored at the sample with most exits. Only for chains whose ramps are drawn.
  - *Arrival bracket:* for the ramp chain (or the top chain), when > 5 of its waits exceed the timeout: bracket over their first observations, `N arrivals over D`.
  - *Comb:* chains with > 20 waits, all shorter than one cadence, get ONE combined label `comb: N waits < 10 s · <chains>`: "new exec every sample → retry loop / WAIT n" when ≥ 50% end with `new`, else "K holders rotating → short holds (hot block?)", "not one long hang". Placed low, near the teeth, where free.
  - Oldest-wait lines are labelled `label · max age` at their peak where free (`<1s` for sub-second).
- **Right panel, "waits by max age (√)":** buckets <10 s, 10–30 s, 30–60 s, 1–2 m, 2–3 m (2–5 m under √), > 3 m (> 5 m); bar length `√(count/maxCount)`, split by chain colour (grey last); amber tick for buckets ≥ timeout.
- **Hover.** A ramp thickens (3 px): SID, module/action, event, chain, first/last seen, handoffs, age (`exact` from TIME_WAITED or `≥` lower bound), end reason. An oldest-wait line: at the sample under the cursor, `n waiting · median · p90 · oldest · n over timeout`. Legend entries: waits, over-timeout, oldest, abandons per chain.
- **Proposed click** → `applySelection(snapT(t_last), CHAIN.rootOf(waiterKey))`.

### Data and derivation
- **Fields used:** `t` (`_tms`), `inst/sid/serial`, `bInst/bSid/bSer` (via `_bSer`), `ev`, `obj`, `p2`, `curFile/curBlock/curRow`, `bObj` (resource key), `module/action`, `sqlId`, `sqlExec` (= `SQL_EXEC_START`), `tw` (= `TIME_WAITED` µs; the emitter writes `NULLIF(w.time_waited, 0)`, so absent means 0).
- **`sql/20_emit_html.sql`:** works without changes. Recommended: `'seq' VALUE w.seq#` (same `SEQ#` in consecutive samples = provably the same wait) and `'sqlExecId' VALUE w.sql_exec_id`. Confirm both exist in `DBA_HIST_ACTIVE_SESS_HISTORY` on the oldest supported version.
- **ASH facts.** `TIME_WAITED` is 0 on in-progress samples and fixed up only on the **last** sample of a wait; DBA_HIST keeps ~1 in 10 samples, so the fix-up row is often missing.
- **Wait runs** (`waitRuns()`, shared block 4 — note the handoff rule below):
  1. Group rows by `waiterKey(d)`, sort by `_tms`.
  2. Continue the current run only if: next sample with no gap > `1.5 × SAMPLE_MS`, same `sqlId`, `sqlExec` (and `sqlExecId`/`seq` when emitted), same `ev` and same **resource key** (as 02's `rootGroups()`).
  3. A row with `tw` **closes** its wait. The next row continues the run only if its own `tw` implies the same start (± `SAMPLE_MS/2`; fixtures with `tw` on every row) or the holder changed (a **handoff** on the same resource: the waiter re-queues on the next holder, the user-visible stall continues; count it in `hand`). Otherwise it starts a new run.
  4. A holder change without `tw` on the same resource is a handoff too (convoy); compare unresolved serials by address `inst:sid`.
  5. If a `tw` row implies a start later than the run's first observation + `SAMPLE_MS/2` (and no handoff yet), split: earlier rows were a previous wait (end `new`, lower bound).
- **Age.** Exact start = `t − tw` of the run's first `tw` row (when consistent with the first observation); then `age_i = (t_i − start)/1000` for every point, across handoffs. Otherwise lower bound `age_i = (t_i − t_first)/1000`, labelled "≥"; `t − sqlExec` is the upper bound (tooltip; a faint band in production).
- **End reason** (`t_next` = next `allTs` value): `window` (last sample in scope), `gap` (next sample > 1.5 × cadence away), `new` (same waiter observed at `t_next` in another run), `acquired` (it holds the lock at `t_next`: convoy staircase), `abandon` (enqueue wait and the last holder still has waiters at `t_next`), else `release`.
- **Constants.** `LONG = 20 s`, `RAMP_CAP = 600`, `MASS = 5` per holder, `ABANDON = 3` per chain, comb > 20 waits all < `SAMPLE_MS`, arrival bracket > 5 waits over the timeout, √ switch at 5 min. Settings: timeout, ramp chain, colour mode.
- **Evidence wording.** Lower-bound ages carry "≥". Release: "not observed waiting at the next sample; holder no longer observed blocking — consistent with COMMIT/ROLLBACK/kill". Abandon: "left while the holder was still observed blocking — statement timeout, cancel or rollback to savepoint?". Comb: "repeated short waits — consistent with a retry loop / `WAIT n` / short holds". Waits shorter than the cadence are invisible. Ages are elapsed wait time, **not** session-time; never sum them.

### Integration into `assets/template.html`
- **Placement.** Collapsible `<section id="waitAgePanel">` below the lanes: `#chart-waitage`, `#waTimeout` (seconds), `#waRamps` (all / chain), `#waColor` (follow `#colorBy` / chain).
- **x-axis zoom** synced with `lanesChart` like `renderOverview()` (guarded `dataZoom` echo).
- **Scope.** `renderWaitAge()` from `rebuildScope()` and `renderAll()`; cache `_waitRuns` and `rootGroups()` per scope, reset with `_laneStacks = null`.
- **Selection.** Focus line at `selectedT` (as `lanesMarkers()`). When `selectedRoot` is set and the panel is in "all" mode, dim waits whose `CHAIN.rootOf(waiterKey)` differs; in chain mode, `applySelection()` with a root also switches `#waRamps` to that root's group. Merge-mode `setOption`, like `refreshLanesSelection()`, so zoom is kept.
- **Search.** Dim waits whose waiter is not in `searchSids` (`computeSearch()`); oldest-wait lines of chains with a match get a `#f1c40f` halo.
- **Identity and colour.** Tooltips via `identityFor()` / `decorateSidLabel()`. Default colour = chain identity (shared map with 02/09); option "follow `#colorBy`" uses `colorKey(d)` of the run's last row + `oemColorForKey()`.
- **Incident brief.** "Waits ≥ timeout: X of Y (N lower-bound ages)" and one line per mass release / abandonment. Redacted: counts only.
- **Reuse:** `allTs`, `snapT()`, `SAMPLE_MS`, `waiterKey()`/`blockerKey()`, `CHAIN.rootOf`, `blockerActivity()`, `enqInfo()` (enqueue gating), `sqlForSample()`.
- **Rendering.** ECharts custom series (`renderItem` = polyline + drop) for ramps; a `line` series per oldest-wait line; `markLine` for the timeout; second grid with a stacked `bar` for the histogram; y-axis `type: 'value'` with a √ transform done in data (store √age, format ticks back) since ECharts has no sqrt axis.
- **Node 12 syntax only**; template keys, never `inst:sid`.

### Scale (dozens typical, ~200 max)
Verified on `#stress` (826 waits, peak 214 concurrent, 115 roots, 40-holder convoy, a 14-holder buffer-busy comb, a 15-min open chain): ramps for the top chain (176), 9 oldest-wait lines + grey rest, √ y-axis (oldest wait 14 m 55 s), **~45 ms, ~570 SVG elements**. Demo unchanged in look (all 461 ramps, linear, ~30 ms, ~600 elements). Also checked: ramps for the convoy (79 waits, staircase, no abandonment), 760 px and dark mode; every control option runs without errors.
- **Ramps cap.** All waits as ramps only while ≤ 600 runs; else one chain's ramps (≤ 600, longest first) and the rest aggregated. Nothing is dropped silently: the note line states drawn/not-drawn counts, the histogram and the timeout count always cover every wait.
- **Aggregation.** Per chain and sample: ages of waits in progress → oldest (line), median, p90, count, count over timeout (tooltip). The oldest-wait line keeps the sawtooth insights: a release is a cliff, a comb hugs the axis, a convoy climbs as a staircase.
- **Top-N + remainder.** Top 10 chains by session-time get colours/lines; the rest is one grey dashed line `+K more roots`.
- **Convoys / handoffs.** One chain (resource-keyed root group); a holder change on the same resource continues the waiter's run (stall age), and a waiter that becomes the holder ends with `acquired`, not `abandon`.
- **Detectors** follow the shared thresholds (mass release ≥ 5 of one holder in one sample; abandonment ≥ 3 while the holder still blocks) and skip comb chains, so rotating short holds do not produce dozens of "released" labels.
- **Labels.** Text boxes are collision-checked; alternative anchors; otherwise skipped (the tooltip has it). √ scale keeps 10 s – 15 min legible on one axis.
- **Budget.** Runs ≤ rows (100k guard); one pass. Above ~5k drawn teeth, draw sub-cadence waits as one aggregated per-sample tick count instead of individual teeth.

### Edge cases
- **SID reuse:** the serial is part of the key; each incarnation has its own runs.
- **Unknown blocker serial (`?@t`):** compare holders by address; never split a run on it.
- **RAC:** waiter keys include the instance; cross-instance holders are fine.
- **Re-parenting across resources** (a waiter moves to a different row/lock): new run.
- **Sparse cadence:** never bridge gaps > 1.5 × `SAMPLE_MS`; end reason `gap`. Mixed row weights do not affect ages.
- **Window start:** a run first seen at the first sample in scope, within one cadence of `meta.beginTime`, gets an open start marker ("began before window").
- **Window end:** reason `window`, no drop line.
- **`tw` missing on most rows:** lower bounds, "≥"; the note line counts exact vs lower-bound waits.
- **Single sample:** dots, or teeth when `tw` is present. **Empty scope:** clear, "No matching waiter rows".

### Tests
- **Fixtures** (`waitAge` in `tests/fixtures.cjs`, built with `row()`):
  - observations at 0/10/20/30 s, `tw` = 37 s only on the last → one run, start −7 s, max 37 s, exact;
  - same without `tw` → one run, lower bound 30 s;
  - 0/10/40 s → two runs (gap);
  - `sqlExec` change, and separately a change of resource → split;
  - holder change on the same row (convoy) → one run with `hand = 1`; a waiter that becomes the holder → `acquired`;
  - `tw` on every row consistent with one start → one run; `tw` rows implying different starts → one run per row (comb);
  - unknown `bSer` in the middle row → no split;
  - 5 waiters of one holder end together, holder gone next → one mass release; 3 leave while the holder still blocks → abandonment;
  - a scale fixture with > 600 runs → chain mode, oldest-wait lines for the other chains.
- **Harness assertions:** run count and end reasons from `charts['chart-waitage']._last`; the timeout label "X of Y" updates after `change('waTimeout', '60')`; `change('waRamps', key)` switches ramps; a click moves `#sampleSel` and isolates the chain; a filter change shrinks the run set; search dims non-matches.
- **Browser:** zoom sync with the lanes, tooltip placement, no horizontal overflow at 390 px, √ axis ticks readable.

### Mockup notes
- **Data.** Demo rows are real fixture rows, but the demo's `tw` is synthetic and on every row (SID 600 ramps 8 → 178 s; other chains 1–9 s with `tw` implying a new start each sample → the comb). `#stress` follows real semantics: `tw` only on the last sample of a wait.
- **Shortcuts not to copy:** continuity by `M.T` index adjacency (`M.T` only holds samples with blocking; the mockup checks gaps against `STEP`); per-sample roots from `M.rootAt`; the root-group code duplicated in 02/03/09; `inst:sid` keys; UTC parsing; label widths from character counts; SVG instead of ECharts.
- **Open questions:**
  - Is `SEQ#` available in DBA_HIST on every supported version?
  - Handoff = continue the stall (mockup) or restart the ramp (closer to Oracle's own TIME_WAITED)? Offer both?
  - Default timeout; should the comb be collapsed by default; should "all ramps" stay available above the cap with a warning?

---

## 04 · Linked Gantt — today's lanes, but the dependencies are drawn

> **Expanded:** this idea was developed further, together with 06, into an integrated prototype with its own hand-off: [linked/HANDOFF.md](linked/HANDOFF.md) and [linked/linked-views.html](linked/linked-views.html).

![04 · Linked Gantt](screenshots/m04.png)
![04 · Linked Gantt with the stress dataset (≈210 concurrent)](screenshots/m04-stress.png)

**Question it answers.** Who waited on whom, from exactly when, and what was each lock holder doing while it held everyone up?

**Verdict.** value ●●● · effort ●●○ · wild ●○○ — Ship as an upgrade to the existing lanes chart
(`#chart-lanes`). Connectors and holder fill should be on by default, each behind its own toggle.

**Mockup source.** [`src/m04-linked-gantt.js`](src/m04-linked-gantt.js)

### What it shows
- The lanes are today's: one per session, grouped by chain. The root comes first (`◆`) and `↳` indent
  shows depth. ×N stacked lanes are drawn as bottom-anchored cells, with height ∝ members waiting / members.
  x is linear time with sample-centred cells. Chains are ordered by blocked session-time and cut by a
  **Max lanes** select (20 / 30 / 40 / 60, default 30; whole chains only). On the demo all 9 chains fit (28 lanes).
- **Waiting runs:** full-height bar, filled with the event colour (`OEM_WAIT_EVENT` family). If the session
  also blocks someone during the run ("blocks & waits"), the bar gets a dark stroke (`#1f2a36`, 1.6px). This matches today's `both` style.
- **Holder runs** (the session blocks but does not wait): a thinner bar (height = bar − 4px) with a dark
  outline over the run. Each sample inside is filled by holder activity:
  CPU `#4F8A2D`, I/O `#1F77B4`, other wait `#C8001E`, not in ASH = grey diagonal hatch. This replaces today's empty outline.
- **Holder SQL pill:** a rounded card-coloured label inside the holder bar showing `<bSqlOp|sql> <bSqlId>`.
  It is right-aligned at the run end (`x = max(runStart+30, runEnd−width−6)`) so it never covers the arrowheads at the run start.
- **Waiter SQL label:** `<sqlOp> <sqlId>` in white monospace inside a waiting bar, 22px after the start.
  It is drawn only when the run is > 130px wide.
- **Dependency connectors:** an elbow from each waiter lane (or ×N lane) at its first waiting sample
  up to the blocker lane, with the arrowhead touching the bottom edge of the blocker's bar.
  Path: dot at `(x0+5, laneY)` → left to `x0` → vertical to `blockerY + barH/2 + 1`, where
  `x0 = left(firstSample) + 2 + siblingIndex·5px`. `siblingIndex` is the lane's position among lanes
  with the same parent and depth, so fan-in arrows fan out instead of stacking.
- **Last-seen tick `⊣`:** a 12px vertical bar plus a 4px stub at `right(lastSample)+1` on the waiter lane.
  It is drawn only if the last sample is not the window's last sample.
- **Chain header row** (above each chain), in the chain colour, using the wording rules below:
  - left: `chain <sid> · ≈<dur> blocked` (handoff chains: `⇄ handoff · <n> holders · ≈<dur>`);
  - `▶ hh:mm:ss` at the chain's first observation, or `▶ already blocking at window start`;
  - right-aligned at its last observation: `all N gone by next sample ◀ hh:mm:ss` (N ≥ 5),
    `last observed ◀ …`, or `still observed at last sample ◀ …`.
  - When the two texts would collide (short chain), they merge into one label clamped inside the plot.
- **Release callout (detector):** per visible chain, the largest one-sample drop of one holder's waiters
  (≥ 5 waiters waiting on the same holder at t−1 and not waiting at all at t, the shared mass-release
  threshold); top 3 overall. An amber brace spans the lanes holding those waiters; the text
  ("N waiters gone / in one sample / → holder ended txn?", 1–3 lines by available height) stays inside
  the chain's rows, right of the brace or on a card to its left. If there is no room on the right and the
  release is the chain's last sample, only the brace is drawn (the header already says it).
- **Focus band:** the same `selectedT` band as today, shown at the peak sample.
- **Legend:** waiting (colour = event); holder CPU / I/O / waiting / not in ASH; "waits on" arrow; ⊣ last seen;
  plus a "⇄ handoff lane" line when one is visible. Arrowheads are explicit triangles (up or down), not SVG markers.
- **Handoff lane** (`⇄ <object> · <event>`): one lane for a convoy, see Scale. Holder-activity fill per
  sample, an outline over held spans, and a 1px tick at every holder change.
- **Remainder row** `⋯ +K chains hidden · ≈<dur>`: grey bottom-anchored cells ∝ waiters in hidden chains per sample.
- **Hover** on a waiting bar shows session, interval, event, "and blocking others" and SQL.
  On a holder box: interval, holder activity, bSqlId plus SQL text. Stack, handoff and remainder lanes
  have one hit area each; the sample comes from the mouse x ("n of N waiting" + first 10 SIDs; holder,
  activity, queue length and "handed over from"; waiters in hidden chains).

### Data and derivation
- Fields: `t, inst, sid, serial, bInst, bSid, bSer` (via `waiterKey()`/`blockerKey()`), `ev, wc, sqlId,
  sqlOp, sqlExec, bState, bEv, bWc, bObserved, bSqlId, bSqlOp, module, action`, plus row weights. **No `sql/20_emit_html.sql` changes.**
- **Holder activity class per (blocker key, sample).** Take every waiter row at that sample whose
  `blockerKey()` is that key, and classify with the same precedence as `blockerActivity()`:
  - any `bState = 'ON CPU'` → `cpu`;
  - else `bState = 'WAITING'` (or `bEv` with no state) and `bWc` in (`User I/O`, `System I/O`) → `io`;
  - else waiting → `wait`, coloured by `oemColorForKey(bEv)`, falling back to `OEM_WAIT_CLASS[bWc]`;
  - else `bObserved` → `seen-unknown` (solid light grey);
  - else → `unseen` (hatched). The mockup classifies I/O with a regex on the event name and ignores `bObserved`. Do not copy either.
- **Run splitting.** Today's state key is `${w}|${both}|${dom}`. Holder-only cells (w = 0) additionally
  append the activity class, so a run only coalesces equal activity. Waiting cells keep today's key;
  `both` is already part of it. The gap tolerance stays `SAMPLE_MS * 1.05`.
- **Connector edges.** For each rendered waiter lane, walk its samples in time order and build *edge-runs*:
  maximal sequences with the same per-sample blocker key. A run breaks when the blocker changes or when
  consecutive observations are more than `2 × SAMPLE_MS` apart.
  - Each edge-run produces one connector at its first sample and one `⊣` at its last sample. The `⊣` is
    omitted when the last sample is the last sample in `allTs`.
  - For a ×N lane: one connector at the earliest member's first sample to the stack's `parent`, and `⊣` at the latest member's last sample.
  - The mockup builds edge-runs per sample, keyed by the *target lane* (gap ≤ 2 samples), so moves
    between holders that share one handoff lane do not add connectors.
- **Sibling offset:** 5px × index among connectors that share (target row, depth). Cap the offset index
  at 6. Above 6, draw a comb instead: one trunk at the first start x, plus 3px stubs into each waiter row.
- **Chain end text.** Let `tL` be the last sample with any waiter in the chain, and `nx` the next sample in `allTs`.
  - If there is no `nx`: "still observed at last sample". The mockup's "still blocking at window end" is too strong.
  - If `nx − tL ≤ SAMPLE_MS·1.05` and waiters(tL) ≥ 5: "all N waiters gone by next sample".
  - Otherwise: "last observed".
  - If the chain's first sample equals `allTs[0]`, the onset label must read "already blocking at window start", not a bare time.
- **Session-time** in the header uses `blockedMs()` over the chain's waiter rows. It is an estimate; keep the "≈".
- **Wording rules:**
  - Holder hatch: "not in ASH (inactive or not sampled)". Never "idle".
  - The mass-release brace is an inference. Phrase it as a question ("holder ended its transaction?") and add "observed, not proven" to the tooltip.
  - `⊣` means "last observed", not "released".
  - `TIME_WAITED` is not used.
- **SQL-change ticks:**
  - waiter lane: when `sqlId` differs between consecutive observed samples, draw a solid 6px tick;
    when only `sqlExec` (`sql_exec_start`) differs, draw a hollow tick (new execution of the same SQL);
  - holder lane: the same, using `bSqlId`/`bSqlExec`. The fixture has no changes, so the mockup only shows labels.

### Integration into `assets/template.html`
- **Placement:** inside `renderLanes()`. Add two checkboxes next to `#laneStack`: `#laneLinks` ("Links",
  default on) and `#laneHolder` ("Holder activity", default on). Both trigger a full `renderLanes()`.
- **Chain header rows:** today `layoutLanes()` pushes a separator (`isSeparator`) only *between* chains.
  Push a header entry before every chain instead:
  `yMeta {isSeparator: true, chainHeader: root}`, label `chain <root> · ≈<dur>`, via `lanesYFormatter()`'s `sep` style. Markers are drawn on that row.
- **Series:** keep series 0 (cells).
  - **Holder fill:** extend its `renderItem` for `!r.filled` runs. Draw a thinner rect with the activity
    fill, with the outline stroke still from the run's `colorKey` colour, so `#colorBy` keeps meaning.
    For the hatch, use an ECharts pattern fill `{ image: hatchCanvas, repeat: 'repeat' }` built once from a 5×5 canvas, and verify it in a browser.
  - **Series 1 (custom, links):** one item per connector: `[waiterRow, targetRow, tFirst, tLast, laneKey]`. Its `renderItem` returns a `group` with a
    `polyline`, an arrow `polygon`, a `circle` dot and the `⊣` polyline. Use `api.coord` and clip to `params.coordSys`.
  - **Series 2 (custom, chain markers):** ▶/◀ text on the header rows, plus the brace for qualifying mass releases.
- **Selection/search:** dim exactly like series 0. Reuse its rule
  `(selectedRoot != null && CHAIN.rootOf(...) !== selectedRoot) || (searchSids !== null && !laneHit(...))` → opacity 0.22.
  - `refreshLanesSelection()` must re-send the data of series 1 and 2, not just series 0, so dimming updates without resetting zoom.
  - Click on a connector → `applySelection(snapT(tFirst), CHAIN.rootOf(waiterKey))`.
- **Reuse:**
  - structure: `CHAIN.parentOf` / `CHAIN.sidInfo` / `CHAIN.groups` / `CHAIN.rootOf`, `laneStacks()` (stack `parent`, `members`);
  - layout and run data: `layoutLanes()`'s `sidToRow` / `stackRow`, `lanesYMeta`, `lanesSeriesData`;
  - helpers: `blockerActivity()`, `colorKey()`, `colorMapFor()`, `oemColorForKey()`, `SAMPLE_MS`,
    `blockedMs()`, `sqlSnip()` for tooltips, `identityFor()` / `decorateSidLabel()` (labels unchanged).
- **"×N other waiters":** the mockup stacks leftover singles under a blocker that already has a stack.
  That concept does not exist in `laneStacks()`. Treat it as an optional follow-up; do not add it silently.
- **Incident brief:** optionally add one line per chain to `incidentBrief()`: first/last observed and the
  end text above. Omit it when `redact` is set.
- **Rendering:** stay in ECharts custom series. It shares the grid, zoom and click plumbing that `#chart-lanes` already has.
- **Lane cap:** reuse `layoutLanes()`'s rule (whole chains, busiest first, skip a chain that does not
  fit and keep trying smaller ones). Add the remainder row (series-0 cells with a `hidden` flag) and
  extend `#laneNote` with the largest hidden chain.
- **Keys:** use `waiterKey()` / `blockerKey()` (instance + SID + serial). The mockup keys by `inst:sid`.
- **Syntax:** Node 12 compatible (no optional chaining or `??`).
- **Scale:** see the next section.

### Scale (dozens typical, ~200 max)
- **Chain units, not raw roots.** Group rows by their per-sample root (cycle → smallest key of the loop).
  Per-sample roots whose direct waiters contend for the same resource (`resourceKey()`: TX row
  file/block/row, ITL file/block, TM object, UL lock id, buffer/gc `p1/p2` + object, library cache
  `bObj`) are linked with union-find. A component with ≥ 3 distinct holders and ≤ 3 holders at once
  on average is one **handoff chain** (convoy, buffer-busy storm). TX without a row id never merges.
  A session belongs to the unit it spent most samples in (as waiter, or as root), so a waiter that
  re-parents at every handoff stays in that group.
- **Handoff chain = 2 lanes:** the `⇄` holder lane (activity fill, outline, holder-change ticks; tooltip
  names the holder) plus one ×N lane per (module/action, event) of its members. Members are stacked even
  though each held the lock at some point; never one lane or colour per short-lived holder. One
  connector per stack lane to the handoff lane; connector edge-runs are keyed by *target lane*, so
  re-parenting inside the convoy adds no arrows.
- **Stacking:** pure waiters (never a blocker) that are leaves with the same parent, module/action and
  dominant event, ≥ 3 → one ×N lane (template `groupKey()` rule; label adds the short event only when
  two stacks under one parent share a module/action). Leftover singles under a stacked parent become
  one "×N other waiters" lane when there are > 2 (optional, see below).
- **Cap and remainder:** Max lanes default 30 (template: `#topN`, 40). The busiest chain always shows.
  Hidden chains collapse into one remainder row whose cells are the per-sample count of their waiters;
  the note names the count, ≈ session-time and the largest hidden chain ("largest 977 DDL_ADMIN, 10 lanes").
- **Connectors:** only between rendered lanes; a dashed arrow crosses into another visible chain;
  a target hidden by the cap gets a stub `→ <sid> (hidden)` once per lane; ≤ 8 edge-runs per lane;
  fan-in offsets capped at 6 (then trunks share x).
- **Labels:** measured truncation (`getComputedTextLength`, full text in the tooltip) for lane labels,
  chain headers and pills; pills only when they fit inside the holder run; RAC sessions show `inst:sid`.
- **Budget:** cells and holder fills are coalesced runs; stack/handoff/remainder lanes use one hit
  rect each. Above the default cap the chart scrolls inside a 980px box.
- **Verified (Chrome, `#stress`, 1100px):** 6 of 60 chains shown — HOT_ACCT (root + 6 stacks + the
  W\* → ×24 → X\* → ×6 cascade), the 40-holder ID_COUNTER convoy (2 lanes, 44 holder-change ticks),
  NIGHTLY_BATCH depth 5, the 14-holder APP.EVENTS buffer-busy storm (2 lanes), UL, TM — 31 lanes,
  263 waiters in 12 ×N lanes, +54 chains in the remainder (≈2h 27m). ≈ 800 SVG elements, ≈ 50 ms,
  ≈ 950px tall; 60 lanes → ≈ 1,100 elements. Demo: unchanged look, now all 9 chains (300 elements).
  Also checked at 760px and in dark mode.

### Edge cases
- **SID reuse:** distinct serials are distinct lanes. A connector targets the incarnation from that sample's `blockerKey()`.
- **Unknown blocker serial** (`?@t` sample-local key): target the lane for that key if one is rendered.
  Otherwise end the connector in an open stub labelled `SID n (serial unknown)`.
  Never route it to a known incarnation (same rule as the existing serial tests).
- **RAC:** keys carry the instance, and connectors may join lanes of different instances (the fixture has
  `1:410 → 2:400`). Label stubs with `inst:sid`.
- **Re-parenting:** each edge-run gets its own connector. If the target lane belongs to another chain
  (another `CHAIN.rootOf`), draw it dashed. If the target is hidden by the lane cap, draw a stub with `→ <sid> (hidden)`.
- **Cycles:** `CHAIN` breaks cycles for depth, so a connector may point downwards. Allow it, and draw the arrow on whichever end is the blocker.
- **Sparse/irregular cadence:** runs already break at `SAMPLE_MS·1.05`. A new connector appears only after
  a gap > `2·SAMPLE_MS`, so one missed sample doesn't add an arrow.
- **Chains alive at window start/end:** use the onset/end wording above.
- **Empty scope / single sample:** no connectors. Runs have a 2px minimum width, as today.

### Tests
- **`tests/report.test.cjs`:**
  - `lanes()` → `charts['chart-lanes']._last.series[1].data` has one item per non-root lane, with
    `targetRow` = the row of `CHAIN.parentOf(waiter)`, using `fixtures.fanIn`.
  - `fixtures.changing` (sid 20 moves 10 → 30) yields two connector items with different targets.
- **Unknown serial:** a fixture whose blocker has no serial must not produce a connector to the known incarnation's row.
- **Holder fill:** with a fixture where the same blocker is `bState: 'ON CPU'` at t0, has no b* fields at
  t10 and has `bObserved: 1` without state at t20, assert three holder runs with classes `cpu` / `unseen` / `seen-unknown`.
- **Chain end text:** add `fixtures.massRelease`: 6 waiters at 0–20s, all gone at 30s while another chain
  continues to 40s. Expect "all 6 waiters gone by next sample". `fanIn` (ends at the last sample) → "still observed at last sample".
- **Selection:** after `background(t)` / lane click, `series[1]` items for other chains carry the dim flag, and the zoom option is untouched.
- **Browser (`tests/browser-smoke.cjs`):** connectors visible, and no label/pill overlap with the lane
  labels at 1440px. At 390px there is no horizontal page overflow. Do a manual check of the hatch pattern rendering.

### Mockup notes
- All bars, connectors, activities and SQL IDs come from the data. Chain choice, order, the cap and the
  release callouts are computed (no hard-coded SIDs); the demo now shows all 9 chains.
- **Parent:** the mockup's lane tree uses the waiter's *dominant* blocker (most samples), like
  `CHAIN.parentOf`; chain membership uses the per-sample chain units above. A member whose dominant
  parent lies outside its chain hangs under the root (its connector still points at the real target).
- **Holder classification:** the mockup's activity source (`M.activityAt`) ignores `bObserved` and uses a
  regex for I/O. In the fixture, `bSqlId` is present even when the holder was not sampled. Real data has
  no `bSqlId` then, so the pill must read "SQL not observed".
- **Stack cells:** minimum height is 3px in the mockup versus today's 30%. Keep today's rule.
- **Text:** the mockup measures SVG text; in ECharts use measured `rich` styles and `overflow: 'truncate'`.
- **Shared helper:** the chain-unit / handoff detection is copied verbatim into m04, m05 and m06
  (`chainUnits()`); in the template it belongs next to `buildChain()` as one cached structure.
- **Bug fixed during this hand-off:** waiting runs did not split when "blocks & waits" started mid-run,
  so 271 lost its dark outline. The run key now includes the blocking flag.
- **Open questions:**
  - comb vs per-lane offsets for very large simultaneous fan-ins;
  - whether a chain too big for the cap should be shown truncated (first N lanes + "+k lanes") rather than
    skipped, as `layoutLanes()` does today (the stress DDL storm, 10 lanes, is skipped while smaller chains show);
  - whether holder activity should override `#colorBy` on holder bars, or only fill inside the colour-coded outline (recommended: fill inside).

---

## 05 · Keyframe filmstrip — the incident as a comic strip of topology changes

![05 · Keyframe filmstrip](screenshots/m05.png)
![05 · Keyframe filmstrip with the stress dataset (≈210 concurrent)](screenshots/m05-stress.png)

**Question it answers.** How did the blocking structure change over the window: onset, cascade, peak,
mass release? It answers this without stepping through 40 (or 700) samples one at a time.

**Verdict.** value ●●● · effort ●●○ · wild ●●○ — Ship as a new "What happened" strip between the
overview and the lanes. Clicking a frame drives the existing selection.

**Mockup source.** [`src/m05-keyframe-filmstrip.js`](src/m05-keyframe-filmstrip.js)

### What it shows
- **Frames:** K small multiples (a `Frames` select 6 / 8 / 10 / 12, default 8), 4 per row (each 182.5 viewBox px wide with a 10px gap).
  Each frame is the blocking forest at one **keyframe** sample, diffed against the previous keyframe. Frame 1 is diffed against the empty state.
- **Frame caption** (60px band):
  - a numbered disc, the time, and `+joined` (green) / `−left` (grey) waiter counts;
  - the biggest change (may wrap to two lines), else the top two, then `… +N more change(s)`; measured truncation.
- **Changed chains:** the 3 most important changed chains are drawn as mini tidy trees, left→right; the
  rest are one muted line `+k more chains changed (n waiters)`. Layout is depth × 44px (× 30px when a tree
  is 3 deep), leaf rows 11px, a 12px header row per chain, a 5px gap. An inner (blocks & waits) node sits
  on its first child's row with its SID *above* it (7px reserved), so SIDs never collide with leaf labels.
- **Unchanged chains** collapse to `unchanged: ◆287 ◆49 …` (≤ 8 tokens, ≤ 2 lines, then `+k`), which keeps the frames short and the eye on change.
- **Diff encoding:**
  - **new:** green `#1e8449`, solid, edge 1.6px;
  - **gone:** grey `#8795a3`, dashed `2.5 2`, hollow node;
  - **unchanged:** neutral `#5d7184`, edges at 0.55 opacity.
  - **Root headers:** `◆ <sid> <module>`, coloured by the root's colour; green with `NEW` when new, grey with `gone` when gone.
- **Grouped leaves** (≥ 2 sibling waiters with the same parent, module/action and dominant event) are drawn
  as a stacked-cards symbol labelled `×N MODULE` (plus the action, or else the short event, only when two
  groups share a module). When the count changed, a bold `+k` (green) or `−k` (grey) follows.
  Single leaves are circles labelled `<sid> <module>`. Inner nodes (blocks & waits) have their SID below.
- **Track** under the frames:
  - a step area of waiting sessions per sample (normalised to the max);
  - a small bar at **every** sample, height ∝ √(change score vs the previous sample);
  - numbered markers at the keyframes;
  - a minute axis. The caption reads "23 samples with a topology change → 8 keyframes".
- **Hover on a frame:** time, number waiting, `+joined / −left` versus the previous frame, up to 6 change
  sentences, and "n raw change sample(s) merged here". There is no click in the mockup.

### Data and derivation
- Fields: `t, inst, sid, serial, bInst, bSid, bSer` (via `waiterKey()`/`blockerKey()`), `ev`,
  `module/action` (via `identityFor()`). **No `sql/20_emit_html.sql` changes.**
- **Per-sample state** for `t` in `allTs`:
  - `P_t`: waiter → blocker. If a waiter has several blockers in one sample, take the most frequent, as `renderTreePanel()` does.
  - `E_t`: the set of edges `w>b`.
  - `R_t`: the set of instant roots (follow `P_t` from each waiter with a cycle guard).
  - **Edge identity for diffing** must follow `makeEpisodes()`. If either side's serial is unknown, compare
    the blocker by address `bInst:bSid`, not by the sample-local `?@t` key. Otherwise every sample looks like a change.
- **Change score** is computed per **chain unit** (see Scale), not per raw root/edge. For each unit u
  present at j or p (n = its waiters, W = its waiter set):
  - appears or vanishes: `3·sig(u) + n/4`, with `sig(u) = min(1, rows(u)/12)` (a 1–3-sample blip weighs little);
  - present in both: `(|W_j Δ W_p| + moved) / 4`, where moved = waiters whose parent changed;
    for a handoff unit only `|n_j − n_p| / 4` (re-parenting at a handoff is not a change).
  - `score(j,p)` = the sum over units; with no p, use the empty state. Constants: ROOT_W = 3, EDGE_W = 0.25, SIG_ROWS = 12.
  - The mockup's first version (`3·|R Δ| + |E Δ|/4` over raw roots and edges) picked the same 8 demo frames but
    on the stress set it chased convoy holder rotation and blips.
- **Candidates:** `C = [allTs[0]] ∪ { t_i : score(t_i, t_{i−1}) > 0 }`. In the fixture, 23 of 40 samples.
- **Greedy merge** down to K frames:
  - While `|C| > K`, remove the unprotected candidate `C_j` with minimal `score(C_j, C_{j−1})`. Ties go to the earliest (strict `<`).
  - Recompute after each removal: removing `C_j` only changes the loss of `C_{j+1}`, which is now diffed against `C_{j−1}`
    (the mockup keeps a loss array and updates only that neighbour).
  - **Protected candidates:** only the first. The last is *not* protected: on the stress set the last raw
    change is a blip vanishing at 08:14:40. Also protect the first sample of each episode from
    `makeEpisodes()`, so recurrences each get a frame.
  - **Complexity:** O(|C|) linear scans per removal on the loss array; with 720 samples use a min-heap.
  - **Result on the fixture:** 08:03:10, 08:04:00, 08:05:10, 08:06:00, 08:07:50, 08:08:10, 08:09:00, 08:09:40.
- **Frame model** (frame k at `C_k`, previous `C_{k−1}`):
  - Take the union `U = P_prev ∪ P_cur`, with cur winning on conflict.
  - Blockers = values(U), and these become inner nodes. Leaves = waiters that never block in U.
  - Each node is classed as **new** (in cur only), **gone** (in prev only) or **same**.
  - Leaves are grouped per parent by module/action + dominant event, i.e. `groupKey(parent, identityFor(w), ev)` (the tree/stack key).
  - A handoff unit is one hub (rounded square) whose children are its members grouped the same way,
    regardless of which holder they waited on at that sample; the header shows `n handoffs` since the previous frame.
  - Keep a separate threshold of 2 for frames: there is no room for single rows. The tree and lanes keep 3.
  - A group carries `cur` and `prev` counts. Its status is new/gone/same by presence, and the delta is shown when same.
  - A waiter present in both with a different parent is **moved**: the mockup fills such an inner node amber and
    adds `↻ n waiters behind <root> changed blocker` (n ≥ 3); a moved leaf should get the same treatment.
  - A chain is "unchanged" iff every node is same, every group delta is 0 and no node moved.
- **Captions:** candidate sentences with weights; units with `sig < 0.5` and < 3 waiters produce none.
  - **New chain:** weight `10·sig + n_cur`, "▶ <sid> <module> starts blocking <n>"; handoff: "▶ ⇄ handoff on <object> starts (<n> queued)".
  - **Gone chain:** weight `10·sig + max(n_prev, n_last)`: "◀ all N behind <sid> <module> gone in one sample"
    when the unit had N ≥ 5 waiters at the sample right before `C_k` (gap ≤ `SAMPLE_MS·1.05`); otherwise
    "◀ <sid> <module> no longer observed".
  - **Chain grows/shrinks** |Δn| ≥ 3: weight |Δn|, "+31 waiting behind 100 PAYROLL_RUN (now 79)".
  - **Group delta** |d| ≥ 3 with both counts > 0: weight |d|/2, "+d <module> queue behind <sid>" / "−d <module> left <sid>'s queue".
  - **Window start:** if `C_1 = allTs[0]`: "▶ already blocking at window start" + the two biggest chains; else "▶ onset: …".
  - Unidentified holders are named by `[event · object]` (`R.ma`), never "undefined".
- **Settings:** K (6 / 8 / 10 / 12, default 8). ROOT_W, EDGE_W, SIG_ROWS and the caption thresholds (3, and 5 for "all N") stay constants.
- **Wording:**
  - Frames are sampled snapshots. "Gone" means not observed in that sample, not released. A lock held for 3s between two 10s samples is invisible.
  - The hover must say how many raw change samples were merged.
  - When `C_k − C_{k−1} > episodeGapMs`, add "after an unobserved gap of Xs".

### Integration into `assets/template.html`
- **Placement:** a new `<section id="filmPanel">` between the overview section (`#chart-overview`) and the
  lanes section. It contains `<div id="filmstrip">` (frames), `<div id="filmTrack">` (track) and a `#filmFrames` select.
  Render with plain DOM and inline SVG. The frames are dozens of tiny trees with HTML captions; one
  ECharts instance per frame would be heavier and harder to lay out responsively.
  Use a CSS grid: `repeat(auto-fill, minmax(180px, 1fr))`, so frames reflow to 1–2 columns at 390px.
- **Scope:** compute in a cache `_film` (null-ed in `rebuildScope()` next to `_laneStacks`) from the scoped
  `data` / `allTs`. An empty scope hides the panel. With an episode selected, frames cover only it.
- **Selection:**
  - Clicking a frame → `applySelection(C_k, null)`. Clicking a track marker does the same and scrolls the frame into view.
  - The frame whose time equals `selectedT` gets the accent border. Otherwise the last keyframe ≤
    `selectedT` gets a lighter border, so stepping with `#treePrev` / `#treeNext` / `#treePlay` shows which "chapter" you are in.
  - `selectedRoot` dims other chains inside frames.
- **Search:** frames containing a node in `searchSids` get a badge, and nodes get the tree's search ring
  (`#f1c40f`). For ×N, any member matching counts (same as `laneHit()`).
- **Identity / colour:** labels use `identityFor()` module (and action when space allows), not
  `decorateSidLabel()` (no room). Status colours are fixed and independent of `#colorBy`.
- **Incident brief:** append to `incidentBrief()` a "## Sampled timeline (keyframes)" list: one bullet
  per frame with time, `+joined/−left` and the hedged captions. With `redact`, emit only
  "frame k: +a / −b waiters" (no times, SIDs or modules), which keeps the aggregate-only allowlist.
- **Reuse:** `allTs`, `sessAtT`, `waiterKey()` / `blockerKey()`, `identityFor()`, `groupKey()`,
  `makeEpisodes()` (episode starts, plus the address rule for unknown serials), `SAMPLE_MS`, `fmtTs()`,
  `escapeHtml()`, `applySelection()`. Count the track's waiters the same way as `renderOverview()` (distinct waiters per sample).
- **Keys:** use the template's instance + SID + serial keys. The mockup keys by `inst:sid`.
- **Syntax:** Node 12 compatible.
- **Scale:** see the next section.

### Scale (dozens typical, ~200 max)
- **Chain units:** score, diff and draw per unit, using the same `chainUnits()` as specs 04/06: per-sample
  roots (cycle → smallest key) linked by `resourceKey()` with union-find; ≥ 3 holders and ≤ 3 at once on
  average = one **handoff unit** (convoy / buffer-busy storm). On the stress set 115 roots → 62 units
  (2 handoff). Holder rotation inside a handoff unit is never a change; only its queue length is.
- **Noise:** a unit's weight scales with `sig = min(1, rows/12)`, so a blip of 1–3 waiters × 1–3 samples
  scores ≤ ~1.8 against ~3 + n/4 for a real chain, gets merged away, gets no caption and lands in
  "+k more chains changed" when it is in a frame.
- **Per-frame caps:** ≤ 3 changed chains drawn (by importance), each ≤ 5 leaf rows (kids sorted
  changed-first, then by size; overflow → one dashed `+k more · n waiting` row), depth ≤ 3 (a deeper
  tail is `<sid> ⋯ +n deeper`); `+k more chains changed (n waiters)`; `unchanged:` ≤ 8 tokens / 2 lines.
  Frames stay ≤ ~300 viewBox px; the strip is one row of K frames per 4.
- **Labels:** captions wrap/truncate by measured width; tree labels truncate to the frame; the full
  sentence list is in the frame tooltip.
- **Budget:** ≈ 590 SVG elements and ≈ 45 ms on the stress set at K = 8 (860 at K = 12); demo ≈ 340.
- **Verified (Chrome, `#stress`):** 83 change samples → 8 frames at 08:00:00 (already blocking:
  NIGHTLY_BATCH), 08:03:00 (ID_COUNTER and APP.EVENTS handoffs start), 08:06:00 (PAYROLL_RUN starts
  blocking 48, DDL starts), 08:06:50 (+31 behind PAYROLL_RUN), 08:07:40 (all 45 behind DDL_ADMIN gone),
  08:10:10 (+38 behind PAYROLL_RUN, UL starts), 08:11:40 (all 132 behind PAYROLL_RUN gone; 109 WEB_API
  — the cascade — now a root of 31), 08:13:10 (the rest ends). Demo: the same 8 keyframes as before.
  Checked at 760px and in dark mode. Note: `stress.js` shuffles with `sort(() => rnd() − 0.5)`, which
  is engine-dependent (Node builds 8,513 rows, Chrome 8,507), so frame times differ slightly in Node.

### Edge cases
- **Unknown serial:** use the address-based edge identity above. Never invent changes or merge with a known incarnation.
- **SID reuse:** a new serial appears as a new node and the old one as gone. Caption: "SID n reused (new serial)".
- **RAC:** keys carry the instance. Cross-instance edges are ordinary edges.
- **Cycles:** there may be no instant root. Seed one as `renderTreePanel()` does: the lowest key in the cycle,
  marked `⟲ cycle` (the mockup's units do this; it does not draw the marker). Every tree walk is guarded by a seen-set.
- **Re-parenting:** "moved" status (above). It must not count as one gone plus one new waiter in `+joined/−left`.
- **Sparse cadence:** candidates exist only at observed samples. Gaps are annotated as above.
- **Single sample:** one frame. **No changes after the first sample:** one frame plus "structure unchanged for the rest of the window".
- **Chains alive at window start/end:** use the "already blocking at window start" wording. The last frame
  notes "still observed at last sample" for chains present in the last sample of `allTs`.

### Tests
- **Rendering:** assert on DOM attributes emitted per frame (`data-t`, `data-joined`, `data-left`,
  `data-merged`), using `get('filmstrip')` from `tests/report-harness.cjs`.
- **`fixtures.fanIn`:** frame 1 contains a ×6 FANIN group plus the OTHER chain; there are no further frames (structure unchanged).
- **`fixtures.changing`:** sid 20 moving from blocker 10 to 30 produces a frame with one **moved** node, and `+joined/−left` exclude it.
- **Unknown serial:** a fixture whose blocker serial is unknown in every sample must yield exactly one frame
  (no spurious per-sample changes). Mirror the existing investigation test "unknown serial references do not invent observed parent changes".
- **Greedy merge:** a new `fixtures.cascade` with 12 change samples and K = 8. Assert that the first candidate
  is kept, that a trailing 1-sample blip does not get the last frame, that the lowest-score changes merge into their right neighbour, and that the `data-merged` values sum to 12.
- **Noise / convoy:** a fixture with one 3-holder handoff (waiters re-parent every sample) plus 5 one-sample
  blips yields frames only at the handoff's start/end and no caption mentioning a blip.
- **Interaction:** a frame click calls `applySelection` (check `#sampleSel` text). `rebuildScope()` with a
  filter recomputes the frames. An empty scope hides the panel.
- **Brief:** the `incidentBrief(true)` output contains only "frame k: +a / −b" lines for the timeline.
- **Browser:** frames reflow at 390px with no page overflow, and the track marker click scrolls to its frame.

### Mockup notes
- Frames, counts and captions come from the real demo fixture. The keyframe choice is the algorithm above, not hand-picked.
- **Shortcuts not to copy:**
  - group threshold 2 also used for counting;
  - root colours from the mockup palette (the template has no root identity palette; use ink or `colorMapFor()` when `#colorBy = blocker`);
  - label widths estimated as 5.3px per char;
  - the "releases all N at once" wording.
- **Not exercised by the demo fixture:** re-parenting, unknown serials, cycles and episode gaps; the stress
  set covers re-parenting (convoy), a cycle and depth 5, but not unknown serials or gaps.
- **Open questions:**
  - Should K adapt to window length (e.g. one frame per ~5 minutes, min 6, max 16)?
  - Should the frame caption sentences double as `renderSummary()` findings?

---

## 06 · Union graph with edge timelines — today's tree, but nothing ever moves

> **Expanded:** this idea was developed further, together with 04, into an integrated prototype with its own hand-off: [linked/HANDOFF.md](linked/HANDOFF.md) and [linked/linked-views.html](linked/linked-views.html).

![06 · Union graph](screenshots/m06.png)
![06 · Union graph with the stress dataset (≈210 concurrent)](screenshots/m06-stress.png)

**Question it answers.** Which blocking relationships existed at all in this window, and how long did each
one last? Which of them were live at a given instant?

**Verdict.** value ●●● · effort ●●● · wild ●●○ — Add it as a second mode of the tree panel
("Whole window" next to today's "At sample"). Drive it with the existing selection and play controls.

**Mockup source.** [`src/m06-union-graph.js`](src/m06-union-graph.js)

### What it shows
- **The diagram:** one fixed, layered, left→right diagram of **every** blocker → waiter relationship
  seen in the window. Roots sit in a column at x = 176 with right-aligned labels:
  `◆ <sid> <module/action>`, and a second muted line `<dur> held · <short event>`.
  - Chains are ordered by blocked session-time (busiest first), one row per non-root node (18px), with a 9px gap between chains.
  - With depth ≤ 2, depth-1 nodes sit at x = 428 and depth-2 nodes at x = 612 (the original geometry). With
    depth 3 the columns narrow: barcodes 206–356 / 390–500 / 534–624, nodes at 368 / 512 / 636.
- **Edges:** each edge is drawn in three parts:
  - a cubic Bézier from the parent node's right edge to the start of its barcode, in the chain colour at 0.55 opacity, width `1 + 3.5·√(Σlive/800)`;
  - a **barcode**: one cell per ASH sample, on a time scale shared by every barcode in the same column.
    Column 1 is 206–416 (210px); column 2 is 450–600 (150px);
  - a thin line from the barcode to the child node.
  - Edge width `1 + 3·√(Σlive / maxNodeSamples)`.
- **Cells:**
  - present cell: fill = event colour of that sample, height 9px; ×N edges use opacity `0.3 + 0.7·q/4`, q = ⌈4·live/members⌉;
  - waiting on a *different* blocker at that sample (re-parenting): a hollow 7px outline cell;
  - absent sample: only a baseline gridline;
  - equal consecutive cells are one run (one rect); bins of ≥ 2px when a column is too narrow (see Scale).
  - Minute ticks and labels sit above each column; column 2 labels every other minute. Vertical minute gridlines run through the whole diagram.
- **Nodes:**
  - root: filled with the chain colour, radius `5 + 13·√(s/max)`;
  - waiter: card fill with a 2px ring in the chain colour, radius `3.5 + 8·√(s/max)`;
  - ×N group: an extra offset ring behind it, and a bold `×N module/action` label;
  - "blocks & waits" node (271): filled orange `#e67e22`; it owns a row and is labelled to its right,
    `271 NIGHTLY_BATCH/CHAIN_MID (blocks & waits)`; its waiters follow on the next rows one column deeper.
  - handoff hub (convoy): a rounded square with `⇄` in the root column, labelled `⇄ <object> handoff` /
    `<n> holders · <k> changes`.
  - remainder: a grey dot `+K more chains` / `≈<dur> · raise Rows` with its own barcode in column 1.
  - `s` is sample count (root: waiter rows in its chain; waiter: its own rows).
  - **Secondary links:** a dashed amber curve from any other drawn blocker a session also waited on
    (re-parenting, the back-edge of a cycle), ≤ 20, tooltip "also waited on <sid> in n sample(s)".
- **Controls:** `▶ play` (320ms per step, stops at the end and restarts from 0, pauses when the card scrolls
  off-screen), a range slider 0..N−1 that defaults to the peak sample, a readout
  `hh:mm:ss · N waiting · K chain(s) live (+x waiting in hidden chains)`, and a `Rows` select (15 / 30 / 60, default 30).
- **Header:** column titles and minute labels sit in a separate SVG above the scroll box, so they stay
  visible; column 1 says `one cell = 2 samples` when binned.
- **Cursor:** a translucent blue one-sample band through each barcode column.
- **Fading:** at the cursor sample, edges with ≥ 1 member waiting stay at opacity 1 and others drop to 0.16.
  - A node stays at opacity 1 if its incoming edge or any child edge is live, otherwise 0.22.
  - A root is live if any descendant edge is live.
- **Hover:**
  - on a barcode: waiter(s) → blocker, event, first–last seen, sample count, and the state at the hovered
    sample (mouse x → sample via the SVG's inverse screen CTM);
  - on a node: session-time caused (roots) or suffered (waiters), and the member SIDs for ×N.

### Data and derivation
- Fields: `t, inst, sid, serial, bInst, bSid, bSer` (via `waiterKey()`/`blockerKey()`), `ev, wc`,
  module/action via `identityFor()`, and row weights. **No `sql/20_emit_html.sql` changes.**
- **Structure:** use `CHAIN.parentOf` (window-level dominant blocker per waiter key) as the primary forest, with `childrenOf` derived from it.
  - Every other observed (waiter, blocker) pair is a **secondary edge**; see Re-parenting.
  - The mockup uses the dominant blocker too, but its chain *membership* comes from per-sample chain units
    (Scale): the window-level dominant-parent graph of a convoy is a tangle of 2-cycles (A's dominant
    blocker is B and B's is A), which is what overflowed the stack in the first version.
  - Every walk is guarded (seen-set during DFS, ≤ 50 steps up the parent pointers).
- **Grouping:** reuse `laneStacks()` unchanged. A stack (pure waiters, same `CHAIN.parentOf`, same dominant
  module/action and dominant event, ≥ 3) becomes one ×N node, so the union graph, lanes and tree group
  identically. The mockup now does the same (the short event is appended only when two sibling groups
  share a module/action). Under a handoff hub every member groups, holders included.
- **Row layout** (mockup, to keep):
  - DFS from each root. Children are sorted by first observation, then key. Leaf items come first
    (stacks before singles, larger first), then inner (blocking) children, recursed at depth + 1.
  - Every non-root node takes the next row, inner nodes included (the first version put an inner node on
    its first leaf's row; its label above then collided with the row above at scale). A root sits at
    the midpoint of its first and last rows.
- **Relation to `layoutTree()`:** the same leaf-cursor tidy idea, but applied to the union instead of one sample's `nodeMap`.
  - **No R-wrap.** Wrapping leaves into extra columns breaks the shared time axis per column.
  - Orientation is always left→right; `#treeOrient` is ignored in this mode, because top→down would need vertical barcodes.
  - Depth > 2: add a column per depth up to 3 (see the column geometry above); deeper levels collapse.
- **Live counts:**
  - `live_e[i]` = number of the edge's members whose row at sample i has `blockerKey()` equal to the parent key;
  - cell colour = `colorMapFor()` over `colorKey()` of those rows (dominant), so `#colorBy` applies.
  - The mockup uses one event per edge, taken from the first row.
- **Sizes:** use `blockedMs()` (weighted by `sampleWeightMs()`), not sample counts.
  - root: rows whose `CHAIN.rootOf(waiter)` is the root;
  - waiter or ×N: its own rows;
  - edge width: Σ weighted ms, normalised to the largest edge.
- **Barcode decimation:** when `columnWidth / allTs.length < 2px` (e.g. 720 samples in 210px), bin samples
  into `floor(columnWidth / 2)` bins. Bin opacity = max live fraction in the bin; colour = dominant colour; tooltip lists the bin's time range.
- **Wording:**
  - "seen hh:mm:ss – hh:mm:ss (n samples)";
  - "≈ … blocked session-time (sample-weight estimate)";
  - gaps inside a barcode are "not observed blocked in that sample", not proof of release;
  - `TIME_WAITED` is not used.

### Integration into `assets/template.html`
- **Placement:** add a `#treeMode` select (`At sample` | `Whole window`) to the `#treePanel` header.
  - The "Whole window" mode renders into a new `<div id="chart-union">` (same height rules as `#chart-tree`) and hides `#chart-tree`.
  - `#treeWrap`, `#treeOrient` and `#treeGroup` are disabled in this mode.
- **Slider = selection:** there is no separate slider. The cursor is `selectedT`.
  - `#treePrev` / `#treeNext` / `#treePlay` (900ms per step; `treeStopPlay()` on scope change) and the
    panel's ←/→ handler already call `applySelection()`.
  - Hook the union redraw into `applySelection()` next to `renderTreePanel()`. Only cursor and opacity change, never positions.
- **Clicks:**
  - node → `applySelection(selectedT, CHAIN.rootOf(key))`, then `showSamples()` with the node's own plus downstream rows (same as tree node clicks);
  - barcode cell → `applySelection(snapT(t), CHAIN.rootOf(waiter))`.
- **`selectedRoot`:** render only that chain's rows, or dim the others to 0.22 (consistent with lanes).
- **Search:** nodes matching `searchSids` (×N: any member) get the tree's ring `#f1c40f` width 4, and the rest fade to 0.25 (same values as the tree).
- **Identity toggles:** single-node labels via `decorateSidLabel(key)`; ×N labels as in stacks (`×N module/action`).
- **Scope:** cache `_union` (null it in `rebuildScope()` next to `_laneStacks`). It is built from `CHAIN`,
  `laneStacks()`, `allTs` and the scoped `data`.
  - **Cap:** whole chains, busiest first, honouring `#topN` "Max lanes" (rows ≈ lanes), plus the remainder row
    (Scale). Show a note "n chains in the remainder row", like `#laneNote`.
- **Rendering:** one ECharts custom series in its own instance (`unionChart`), on a cartesian grid with
  hidden value axes (x = layout px, y = row index). Use `dataZoom` on y for long forests.
  - Per edge, `renderItem` returns a `group`: a `bezierCurve`, the coalesced cell rects (merge consecutive
    equal cells into runs), and a node `circle` plus `text`.
  - ECharts keeps tooltips, resize and theme consistent with the other charts. Canvas copes with thousands of rects.
  - Updating the cursor is a merge-mode `setOption` of the series data with new `dim` flags. It must not
    reset zoom, the same pattern as `refreshLanesSelection()`.
- **Reuse:** `CHAIN` (`parentOf`, `sidInfo`, `groups`, `rootOf`), `laneStacks()`, `allTs`, `snapT()`,
  `peakT`, `sessAtT`, `waiterKey()` / `blockerKey()`, `identityFor()`, `decorateSidLabel()`, `colorKey()` /
  `colorMapFor()` / `oemColorForKey()`, `blockedMs()`, `SAMPLE_MS`, `showSamples()`, `fmtTs()`.
- **Incident brief:** no change needed. Optionally list the top 5 edges by duration under the existing selected-chain evidence.
- **Keys:** use the template's instance + SID + serial keys. The mockup keys by `inst:sid`.
- **Syntax:** Node 12 compatible.
- **Scale:** see the next section.

### Scale (dozens typical, ~200 max)
- **Chain units:** chains are per-sample-root units (`chainUnits()`, shared with specs 04/05): roots whose
  direct waiters contend for the same `resourceKey()` are linked with union-find; ≥ 3 holders and ≤ 3 at once
  on average → one **handoff unit**. A session belongs to the unit it spent most samples in.
- **Convoy = one hub node:** `⇄ <object> handoff · <n> holders · <k> changes`, one barcode per (module/action,
  event) group of its members (live = members waiting on *any* of the unit's holders). The 40-session
  ID_COUNTER convoy is one hub + one ×40 row instead of 40 rows and ~40 roots; the 14-holder buffer-busy
  storm likewise.
- **Grouping:** ×N by (blocker, module/action, event), ≥ 3 — collapses the ~500 distinct stress edges to 30 rows.
- **Top-N + remainder:** whole chains, busiest first, until `Rows` (default 30; template: `#topN`); the
  busiest chain always shows. Everything else is one remainder row (`+K more chains · ≈dur`) whose barcode is
  the per-sample count of waiters in hidden chains, opacity ∝ count / max, tooltip with the 6 largest.
- **Depth:** ≤ 3 barcode columns; a node at depth 3 with descendants shows `<sid> · ⋯ +n deeper` and lists
  them in its tooltip.
- **Barcode budget:** column px per sample < 2 → bins of `⌈2 / pxPerSample⌉` samples (bin opacity = max
  live fraction, colour = dominant event); equal consecutive bins coalesce into one rect.
- **Height / scroll:** rows × 18 + 9 per chain; the body scrolls inside an 860px box under a fixed header.
- **Labels:** measured truncation (`getComputedTextLength`), full label in the tooltip; root labels
  right-aligned left of the node; RAC sessions as `inst:sid`.
- **Verified (Chrome, `#stress`, 1100px):** 5 of 60 chains, 30 rows (HOT_ACCT 13 incl. the 109 → ×24 →
  671 → ×6 cascade, ID_COUNTER hub, NIGHTLY_BATCH with `+4 deeper`, APP.EVENTS hub, DDL storm 9 groups),
  +55 chains in the remainder row; 3 columns, column 1 binned to 2 samples. ≈ 475 SVG elements, ≈ 45 ms,
  ≈ 940px tall; Rows 60 → ≈ 840 elements with the scroll box. Demo: 9 chains, 21 rows, ≈ 280 elements.
  Slider, play/pause and every `Rows` value checked without console errors; 760px and dark mode checked.

### Edge cases
- **Unknown blocker serial:** `blockerKey()` is sample-local (`?@t`), which would create one node per
  sample. Re-key unresolved references by address (`inst:sid`) into a single node labelled
  "SID n (serial unknown)". Keep it separate from known incarnations; never merge.
- **SID reuse:** distinct serials are distinct nodes. Show `,serial` in the label when one `inst:sid` has more than one node.
- **RAC:** prefix the instance in labels; cross-instance edges are ordinary edges (fixture: `1:410 → 2:400`).
- **Re-parenting** (DAG): the dominant parent defines the row. Draw each secondary edge as a dashed curve
  from the other blocker's node into the waiter's row (mockup: amber, ≤ 20).
  - Its cells are hollow outlines in the same barcode, so both blockers' periods read on one timeline (mockup: done).
  - The tooltip names the blocker ("via <sid>").
  - Inside a handoff unit re-parenting is the norm and is not drawn: the hub absorbs it.
- **Cycles:** `CHAIN` breaks cycles (the mockup's units root a cycle at its smallest key). Draw the back-edge as a
  dashed arc with no barcode column (mockup: the secondary-link curve); its timeline goes in the tooltip.
- **Sparse cadence:** the x axis is time-based, so gaps show as gaps. Cell width stays one `SAMPLE_MS`.
- **Mixed row weights:** sizes use `blockedMs()`.
- **Single sample:** barcodes are one cell; play/prev/next are disabled as they are today.
- **Empty scope:** "No blocking" placeholder.
- **Edges alive at window start/end:** add a small `◀` / `▶` cap on the barcode when the edge's first/last
  observed sample equals `allTs[0]` / the last element of `allTs` ("already blocking at window start" / "still observed at last sample").

### Tests
- **Convoy / cycles:** a fixture where 3 holders take turns on one row (waiters re-parent every sample, so
  their dominant parents form 2-cycles) yields one hub node plus one ×N node, renders without recursion
  errors, and keeps node positions stable across `applySelection()`.
- **Cap:** with `#topN` below the total rows, the remainder item exists and its per-sample counts sum to the
  hidden chains' rows.
- **Payload:** `charts['chart-union']._last.series[0].data` (via `tests/report-harness.cjs`) has one item
  per node and one per edge after `change('treeMode', 'union')`.
- **`fixtures.fanIn`:** one ×6 node whose membership equals the lanes' stack (`laneStacks()`), plus the OTHER chain.
- **`fixtures.changing`:** waiter sid 20 has a primary edge (dominant parent) and one dashed secondary edge. Assert that both appear.
- **Stability:** node positions are identical between two `applySelection()` calls at different
  `selectedT`. Only `dim` flags change, and the zoom option is untouched.
- **Unknown serial:** a fixture with unresolved serials across 3 samples yields a single
  "(serial unknown)" node that is distinct from the known incarnation.
- **Search:** with `#sessSearch` = a member SID, the ×N node carries the ring; non-matching nodes are faded.
- **Browser:** "Whole window" mode at 1440px (no label/barcode overlap), at 390px (scrolls inside the
  panel, no page overflow), and ▶ play advances the cursor.

### Mockup notes
- **Real fixture data:** structure, barcodes, sizes and fading. The slider/play are mockup-local stand-ins for `selectedT` / `#treePlay`.
- **Shortcuts not to copy:**
  - sizes from sample counts;
  - fixed column x positions (two or three geometry presets);
  - cell colour = event of the first live member at that sample (use `colorKey()` / `colorMapFor()`);
  - root identity palette borrowed from m01 (the template's tree uses role colours: blue waiter, orange
    `#e67e22` blocks & waits, red root; prefer those, with chain colour as an optional ring);
  - label widths estimated per character.
- **Open questions:**
  - Chain order now follows lanes (busiest first); onset order would make the play-through read top-down — worth a toggle?
  - Should a chain larger than `Rows` be truncated (first rows + "+k rows") instead of skipped?
  - Should this mode replace the at-sample tree as the default once secondary edges exist?

---

## 07 · Resource lanes — what were they fighting over?

![07 · Resource lanes](screenshots/m07.png)
![07 · Resource lanes with the stress dataset (≈210 concurrent)](screenshots/m07-stress.png)

**Question it answers.** Which row, block, table or library-cache object was the bottleneck? Who held it at each moment, and how deep was the queue? And what kind of fix does that point to?

**Verdict.** value ●●● · effort ●●○ · wild ●●○. Ship as a second grouping mode of the existing lanes chart ("Group lanes by: session | resource"), not as a separate chart.

**Mockup source.** [`src/m07-resource-lanes.js`](src/m07-resource-lanes.js)

### What it shows
- **Hot-object share strip** (top, full width). One segment per shown object plus one "+K more" segment for folded objects, with width ∝ that object's share of blocked session-time. Fill is ink at opacity `max(0.12, 0.85 − 0.14·rank)`. The label `OBJ NN%` appears only when it fits, and hovering gives a tooltip with the duration and percentage.
- **Controls row** above the chart: `Max lanes` select (12 / **18** / 30 / all) and a note that says what was folded, e.g. “15 lanes for 123 resources · 50 short-lived folded · 51 grouped as ×N · 6 objects in +6 more” (the template's `#laneNote`).
- **Legend.** Holder swatch, a two-tone brown "hand-off chain" swatch (only when a chain exists), then one swatch per wait event (`shortEv` label, OEM event colours).
- **Body.** Object groups, sorted by blocked session-time (descending).
  - **Object header**: a 24 px soft row with the object name in bold, a muted **fix hint** at the plot start (≤ 92 chars), and the object's session-time on the right.
  - **Lanes**: one per contended resource, sorted by session-time within the object. The left column shows the resource key in mono (e.g. `TX row 14/61002/7`) and a sub-label `<kind> · max N waiting` (hand-off chain: `⇄ H holders · K hand-offs · max N`). The right column shows the lane's session-time.
  - **Aggregate lanes** (see Scale): `×N <noun>` (same holder), `+N short-lived <noun>` / `+N other <noun>` (per-object remainder), and a final `+K more objects` header with one `all N resources` lane. Their labels are bold small text instead of a mono key.
- **Lane anatomy.**
  - **Holder band** at the lane top, 12 px high. It is made of runs of consecutive samples with the same (dominant) holder, filled with the holder's root colour. White label: `◆SID MODULE/ACTION` when the holder is a root, `SID MODULE/ACTION (waits on ◆ROOT)` when it is mid-chain, `◆SID (not sampled)` when the holder has no identity. The label is truncated to fit (≈ 5.4 px/char). A new run, and so a new label, appears whenever ownership changes.
    - **Hand-off chain lane** (≥ 3 holders, see Scale): runs alternate between `#6d5440` and `#a88b70` at every hand-off, with **no** per-run labels; the count lives in the lane's sub-label. Root identity colours are not used, so 40 short-lived holders don't consume the palette.
    - **Aggregate lanes** (`+N …`, `+K more objects`): a neutral band (`MINOR_GREY` at 0.55) wherever any member is held; the holder count is in the sub-label.
  - **Queue area** below the band: per-sample waiter count on that resource, stacked by event with OEM event colours, as a step chart. Consecutive samples with an identical stack are coalesced into one rect.
    - Height within a lane is `count / lanePeak × aH`, where `aH = round(8 + 38·√(min(1, lanePeak / QREF)))` and `QREF = max(40, largest lanePeak in scope)`. Lane height is `14 + aH + 8` (34–68 svg units), so the worst queue gets the tallest lane (√ scale) and a 150-deep queue cannot blow up the layout.
    - A peak count is printed when `lanePeak > 3`.
- **Kind labels:** hot row, hand-off chain, row lock, ITL, table lock, user lock, hot block, RAC block, shared scan, library cache.
- **Hover** (one transparent target per lane; the sample is found from the pointer x) shows: time; object and resource key; holder SID, module/action and activity; for a hand-off chain the holder/hand-off counts and "new holder at this sample"; queue size and events; up to 6 waiters (`SID module/action`) and "+N more". Aggregate lanes list the top 5 resources at that sample with their queue counts.
- **Proposed click:**
  - a lane cell → `applySelection(snapT(t), CHAIN.rootOf(holderKey))`;
  - an object header → set `#filterObject` and call `rebuildScope()`.

### Data and derivation
- **Fields used:** `ev`, `obj` (waiter `CURRENT_OBJ#` via `CDB_OBJECTS`), `bObj`, `conId`, `curFile/curBlock/curRow` (`curRow` is emitted only when `current_block# > 0`), `p1/p2/p3`, the blocker identity fields and `bState/bEv/bObserved`. **No emitter change needed.**
- **Mockup resource-key rules.** These are evaluated in order on `ev`, and the lane key is `obj + '|' + key`:

  | `ev` match | object | key | kind |
  |---|---|---|---|
  | `^enq: TX - row lock` | `obj` | `TX row {curFile}/{curBlock}/{curRow}` | `row` |
  | `^enq: TX - allocate ITL` | `obj` | `ITL block {curFile}/{curBlock}` | `itl` |
  | `^enq: TM` | `obj` | `TM table lock` | `tm` |
  | `^enq: UL` | `obj` | `UL lock id {p2}` | `ul` |
  | `^library cache` | **`bObj` ‖ `obj`** | `lib cache handle …{last 4 digits of p1}` | `lib` |
  | `^gc ` | `obj` | `gc block {p1}/{p2}` | `gc` |
  | `read by other` | `obj` | `read-by-other {p1}/{p2}` | `rbo` |
  | `buffer busy` | `obj` | `buffer {p1}/{p2}` | `block` |
  | anything else | `obj` | `shortEv(ev)` | `other` |

  A `row` lane with `lanePeak ≥ 10` is reclassified as `hotrow`; a `row`/`hotrow` lane that is a hand-off chain becomes `convoy`.
- **Library-cache exception.** For library-cache waits the waiter's `CURRENT_OBJ#` is stale; the fixture shows `APP.ORDERS`. So the mockup takes the object from the **holder's** `bObj` (`APP.PKG_ORDERS`, the target of its `ALTER PACKAGE`). That is a heuristic: `bObj` is the holder's `CURRENT_OBJ#`, not a proven DDL target. In the template, label it "holder's current object: X", or "(object unresolved)" when `bObj` is absent.
- **Recommended keys for the template** (stricter than the mockup):
  - **Enqueues.** Use `enqInfo(ev, p1, p2, p3)`.
    - TX mode 6 = row lock → `(conId, obj, curFile, curBlock, curRow)`. Also keep `enqInfo().res` (`TX-usn.slot.seq`, the holder's transaction), so several rows held by one transaction can be tagged with it.
    - TX mode 4 = unique-key / ITL / bitmap → `enqInfo().res`, plus the block when known.
    - TM → `(conId, object_id = p2)`, labelled with `obj`.
    - UL → lock id.
    - Any other enqueue → `type + res`.
  - **Buffer-class waits** (buffer busy, read by other session, `gc …`) → `(p1 = file#, p2 = block#)` **without** `obj`, because `CURRENT_OBJ#` may be stale. Label the lane with the dominant `obj`.
  - **Library cache lock/pin** → `(inst, p1 handle)`. Handle addresses are instance-local.
  - **Fallback** → `ev + p1 + p2`.
- **Per lane and per sample.** `rows[i]`, `lanePeak = max |rows[i]|`. Session-time = **`blockedMs(rows)`**; the mockup's `rows × 10 s` is wrong for weighted reports. Object session-time = sum over its lanes.
- **Holder per sample.**
  - The set of `blockerKey(row)` over that sample's rows. The mockup only shows the first row's holder.
  - With more than one holder (TM shared modes, library cache, buffer-class waits with varying reported blockers), draw a split or hatched band labelled "N holders".
  - Ownership changes when the holder address changes between consecutive observations ≤ 1.5 × `SAMPLE_MS` apart. Never coalesce a run across a larger gap. An unknown serial alone is not a change (same rule as `makeEpisodes()`).
- **Fix hints (mockup copy):**
  - hotrow: dozens serialised on one row → commit sooner / redesign the balance row
  - convoy: short transactions take turns on one row → use a sequence / cache the counter
  - row: holder keeps its transaction open → commit sooner
  - itl: raise INITRANS / PCTFREE on the table
  - tm: LOCK TABLE / DDL, or unindexed foreign key → index FK columns
  - ul: DBMS_LOCK held by the application → check why the holder keeps it
  - block: hash-partition / reverse-key / ASSM
  - gc: service-to-instance affinity
  - rbo: fix the scans / cache
  - lib: DDL / recompile while the package is in use → schedule it off-peak

  The header shows the first hint, plus a second when the combined text stays under 90 chars. In the template, extend `rootCauseHint()` with a short per-kind sentence rather than adding a second hint table.
- **Evidence wording.**
  - Resource identity comes from the **waiter's** view (`CURRENT_*`, P1–P3); holders are not sampled on the resource.
  - "Holder" means the reported `blocking_session`.
  - Queue depth counts sampled waiters, not every waiter.
  - Hints are heuristics ("usually", "consider"), never verdicts.

### Integration into `assets/template.html`
- **Placement.** A new select `#laneGroup` (session | resource) next to `#laneStack` on the lanes panel. Resource mode is rendered by `renderResourceLanes()` into the existing `lanesChart`, so minimap and zoom sync, `lanesMarkers()` and the selection band keep working unchanged.
- **Rendering.** Reuse the lanes custom series and `renderItem` approach: runs per lane, `interval: 0` y labels, rich text for object headers acting as separators (as the chain separator rows do), and the same coalescing into runs.
  - **Max lanes.** `#topN` caps lanes and objects stay whole; the per-object cap, ×N grouping, short-lived folding and the "+K more objects" lane are specified under Scale. `#laneNote` reports what was folded.
- **Scope.** Rebuild from scoped `data` in `rebuildScope()`, with a cache reset (`_resLanes = null`) next to `_laneStacks`. `#filterObject` already filters on `obj`.
- **Selection.** Clicking a cell calls `applySelection(snapT(x), CHAIN.rootOf(holderKey))`. With `selectedRoot` set, dim lanes whose holder root differs, via `refreshLanesSelection()` (merge mode keeps zoom).
- **Search.** A lane matches if any waiter or holder key is in `searchSids`. Optionally extend `computeSearch()` to match `obj` and resource labels.
- **Identity.** Holder labels via `decorateSidLabel()` / `identityFor()`.
- **Colour.**
  - The queue follows `#colorBy` via `colorKey()` → `oemColorForKey()`, with event as the natural default.
  - The holder band uses `blockerActivity()` categories (ON CPU / waiting / not observed, hatched), since the template has no root-identity palette. Use root colours only if m01's palette lands.
- **Incident brief.** In `incidentBrief()`, add a "Hot resources" section: the top 5 as `obj · key · kind · max queue · ≈ session-time`. The redacted variant includes kinds and counts only.
- **Reuse:** `enqInfo()`, `ENQ_MODE`, `rootCauseHint()`, `blockedMs()`, `waiterKey()`/`blockerKey()`, `CHAIN`, `allTs`, `snapT()`, `SAMPLE_MS`, `filterFields`/`rebuildScope()`, `sqlForSample()`. The tooltip can link to the existing `DBMS_ROWID.ROWID_CREATE` row lookup.
- **Node 12 syntax only.** Key by instance+SID+serial, never `inst:sid`.
- **Scale.** See the Scale section. Resource keys are computed once per row (O(rows) ≤ 100k); runs keep 720+ samples cheap.

### Scale (dozens typical, ~200 max)
- **Problem at scale.** The stress window has 123 distinct resources: 45 library-cache handles on one package, 48 one-to-three-sample noise rows on two tables, a depth-5 chain holding 10 rows, a 40-holder counter convoy and a 14-holder buffer-busy storm. Unfolded that is 123 lanes (≈ 6 000 px).
- **Per-object folding** (constants; `LANES_PER_OBJ = 7` counts the remainder lane). Applied in this order, per object, lanes sorted by session-time:
  1. **×N group** — only when the object has more than 7 lanes: lanes with the same kind and the same holder set (sorted distinct `blockerKey`s), **≥ 3** of them and not hand-off chains, become one `×N <noun>` lane (queue = summed counts; holder band = that holder). E.g. 45 handles held by one `ALTER PACKAGE` → `×45 lib cache handles`; 3 rows held by one step of a chain → `×3 TX rows`. This is the resource analogue of `laneStacks()`.
  2. **Short-lived blips** — lanes observed in **≤ 3 samples** with **≤ 3 waiters** (`BLIP_SAMPLES`, `BLIP_PEAK`) fold into one `+N short-lived <noun>` lane when there are ≥ 2 of them, whatever the cap.
  3. **Cap** — if still over 7, keep the top 6 and fold the rest into the same remainder lane (`+N other …`).
  - A remainder of one lane is never created; the lane is shown instead.
- **Whole objects past the budget** fold into one `+K more objects` header plus a single `all N resources` lane (summed queue stacked by event, neutral holder band, object names listed in the header). An object is shown while `lanes ≤ Max lanes` (default **18**) **and** `lane area ≤ Max lanes × 44` svg units (headers 24 + lane heights, so tall hot lanes count). The busiest object is always shown; the order is never skipped (no smaller object jumps the queue). "all" lifts both limits. The share strip draws the folded objects as one "+K more" segment.
- **Hand-off chains (convoys)** — shared rule with 08 and 10. Per resource, take the dominant holder per sample; a resource is a chain when it has **≥ 3 distinct holders**, **≥ 3 hand-offs** (dominant holder changes between observed samples) and a **mean hold ≤ 6 samples** (runs break at gaps). Drawn as alternating brown runs with one count (`⇄ 40 holders · 44 hand-offs`) in the sub-label; the lane stays one lane, re-parenting waiters stay in it, and the queue area is unchanged. Row-lock chains get the `convoy` kind and hint.
- **Labels.** Lane labels are fixed-position (left column, two lines), so they never collide; holder labels inside bands only when ≥ 4 chars fit, truncated with "…" and complete in the tooltip. RAC: the SID is prefixed with `inst:` only when that SID number occurs on more than one instance. A never-sampled holder is labelled `◆SID (not sampled)` — the lane already names `event · object`, so `R.ma` would repeat it.
- **Budget, verified on `#stress`** (headless Chrome, 1100 px): 15 lanes (6 objects folded, 50 short-lived and 51 grouped resources), ≈ 1 220 px tall — the same as the demo's 1 190 px; ≈ 770 SVG elements; render ≈ 11 ms. Switching Max lanes redraws in ≈ 4 ms; "all" gives 28 lanes, 2 000 px, < 900 elements. The demo has 17 lanes ≤ 18 and no blips, groups or chains, so the chart renders as before (only the controls row is new). Also checked dark mode and 760 px.
- **Template.** Reuse `#topN` for Max lanes (plus the 44 px-per-lane area rule) and `#laneNote` for the fold summary. Clicking an aggregate lane could expand it in place (like `expandedGroups`); the remainder lanes' tooltips already list their top resources.

### Edge cases
- **SID reuse / serial changes:** the holder key includes the serial, so a reused SID is a different holder (an ownership change). An unknown serial (`?@t`) is compared by address only.
- **RAC:** library-cache handles must be keyed per instance. `gc` blocks are database-wide. Holders may sit on another instance.
- **Multitenant:** include `conId` in object and enqueue keys. The same `OWNER.NAME` in two PDBs is two objects.
- **Missing locators:**
  - `curFile/curBlock` null → key `TX row (unknown)` under the object;
  - `obj` null → `(unknown object)`;
  - `curRow` absent → block-level key.
- **Re-parenting / hand-off:** this is exactly the ownership change. Show it as a new labelled run, never merged. When a resource qualifies as a hand-off chain, show alternating unlabelled runs instead (see Scale).
- **Cycles:** not relevant to lanes. The holder's root uses the `CHAIN` cycle guard.
- **Sparse cadence:** no run spans a gap > 1.5 × `SAMPLE_MS`.
- **Mixed weights:** `blockedMs()` everywhere.
- **Empty scope:** cleared chart with the existing empty-state text.
- **Single sample:** one-cell lanes.

### Tests
- **New fixtures** (`resources` in `tests/fixtures.cjs`, via `row()`):
  - one holder with 3 TX rows on different `curRow` → 3 lanes with the same holder label;
  - two waiters on one row whose holder changes at t = 20 → two runs, two labels;
  - TM rows (`p1` = TM|mode) → one lane keyed by `p2`;
  - buffer busy on `p1/p2` with two different `obj` values → one lane;
  - library-cache rows with the same `p1` on `inst` 1 and 2 → two lanes;
  - `conId` 3 and 4 with the same `obj` → two object groups;
  - weighted rows (`sampleWeightMs`) → the object order follows `blockedMs()`.
  - scale: 10 lanes of one object with one holder → one `×10` lane; 4 two-sample blips → one `+4 short-lived` lane; a row handed between 5 holders every sample → one lane with sub-label `⇄ 5 holders · 4 hand-offs`, and no root colours in its band; 25 objects → `+K more objects` with `#laneNote` text.
- **Harness assertions:**
  - `change('laneGroup', 'resource')`, then check the y labels and object order in `charts['chart-lanes']._last`;
  - hint text present;
  - a cell click via `emit('click')` updates `#sampleSel` and isolates the chain;
  - `#filterObject` and Max lanes interplay, with `#laneNote` text;
  - search dims non-matching lanes.
- **Browser:** label truncation inside holder bands, header rows, and no overflow at 390 px.

### Mockup notes
- **Fixture data.** All demo rows are real fixture rows, but the demo has **no ownership change** (one holder per resource). The stress set (`#stress`) exercises hand-offs: the `APP.ID_COUNTER` convoy and the `APP.EVENTS` buffer-busy storm.
- **Fixture quirks.** `APP.PKG_ORDERS` exists only through the fixture's `bObj`. Block 12/45010 appears under two objects (`APP.EVENTS_LOG` buffer busy, `DW.FACT_SALES` gc), which the mockup keeps apart only because it keys by `obj`.
- **Shortcuts not to copy:**
  - holder = the dominant `bk` of the sample (a set of holders is not shown);
  - `rows × 10 s` session-time;
  - `obj` inside block keys;
  - no `conId` / `inst` in keys;
  - the per-instant root walk;
  - the floor of 40 in `QREF` (fine for small scopes, but document it);
  - lib-cache handles labelled by the last 4 digits only;
  - per-sample hover via a linear `x.invert` scan;
  - `inst:sid` keys.
- **Open questions:**
  - Should mode-4 TX (unique key) get its own kind and hint?
  - Should the holder band show activity (recommended) or root identity?
  - Should clicking an object header set the Object filter, or only isolate it visually?

---

## 08 · Impact heatmap + horizon rows

![08 · Impact heatmap + horizon rows](screenshots/m08.png)
![08 · Impact heatmap with the stress dataset (≈210 concurrent)](screenshots/m08-stress.png)

**Question it answers.** Over a long window with hundreds of sessions, which blockers mattered and when? Do the same ones keep coming back, and do many blockers flare up together?

**Verdict.** value ●●● · effort ●●○ · wild ●○○. Ship it as a "Blockers" panel between the overview and the lanes. Make it the default primary view for long or busy windows, with the auto-switch thresholds below.

**Mockup source.** [`src/m08-impact-heatmap.js`](src/m08-impact-heatmap.js)

### What it shows
- **Controls row**: `Top blockers` select (10 / **15** / 30 / all) and a note, e.g. "15 of 67 blocker rows · 2 hand-off chains = 54 holders · +52 in the remainder row".
- **Panel A · heatmap (real data).**
  - One row per blocker *unit* in scope: a session that blocked anyone (root or mid-chain), or one **hand-off chain** standing for all its short-lived holders (see Scale). A session row is labelled `◆{sid} {module/action}` if the session is an instant root at some sample, otherwise `↳…`; a never-sampled root uses `R.ma` (`◆1334 [UL · APP.PRICE_LIST]`); a chain row is `⇄ {object} · {N} holders`. Labels are truncated to 36 chars with "…".
  - Rows are sorted by total impact, descending (ties: earliest first). Only the top N are drawn; the rest share one muted `+K more blockers` row under a separator. Row height is 17 px, with alternate rows tinted.
  - A chain row's cells are 10 px tall and leave room for a 3 px **hand-off strip**: one rect per holder run, alternating `#6d5440` / `#a88b70` at every hand-off.
  - Columns are samples (sample-centred `t ± SAMPLE_MS/2`, minute ticks).
  - Cell colour = sessions held downstream (transitive) at that sample. The colour is a 4-stop sequential ramp `#fcd9c4 → #ef6548 → #b2182b → #5c0a16` at `t = √(v / maxV)`, where `maxV` is the largest cell in scope. Zero cells are empty.
  - A colour key strip runs "held: 1 … maxV". The right column is the row total ("session-time").
- **Panel B · horizon (same rows).**
  - Rows are 11 px tall with 2 folded bands, using the same √ normalisation and global `maxV`.
  - Band 1 is `#f4a582`, height `min(t, .5)·2·h`. Band 2 is `#b2182b`, height `max(0, t − .5)·2·h`. Both are drawn from the row baseline, with band 2 over band 1.
  - The legend reads "≤ ½ peak" and "> ½ peak (folded)".
- **Panel C · SIMULATED 2 h** (mockup only, labelled as simulated): 100 synthetic rows × 720 samples as 3 px heat strips, quantised to 8 colour buckets, built from this window's units. It demonstrates density, a recurring job and a correlated incident. Both annotations come from detectors, not from the simulation's ground truth: the stripe marks the column with the most active rows (±3-sample mean, shown only when ≥ 2 × the median column); "dashes every N min" marks the first row with ≥ 4 bursts whose start gaps vary < 15 % (coefficient of variation). A dashed line after row N shows where the Top-N cap would cut at 2 h. **Do not implement panel C.** It exists to argue the scaling case.
- **Hover (A).** Time, role (root/mid-chain), `sid module/action`, "holding N session(s) downstream (D direct)" and holder activity. Otherwise "not seen blocking at this sample". A chain row names the object, resource count, holder count (with the most common module/action), hand-offs and the current holder. The remainder row says how many distinct sessions the hidden blockers held and which hidden blocker held most.
- The mockup has no clicks. See Integration.

### Data and derivation
- **Fields used:** `t`, `inst`, `sid`, `serial`, `bInst`, `bSid`, `bSer` (keys); `sampleWeightMs`/`usecsPerRow` (via `sampleWeightMs()`); `bState`/`bEv`/`bObserved` (via `blockerActivity()`); identity fields via `identityFor()`. **No change to `sql/20_emit_html.sql`.**
- **Algorithm, per scope.** Recompute in `rebuildScope()`.
  1. **Per sample `t`.** Build children adjacency `C_t(blockerKey(d)) += waiterKey(d)` and keep the rows, so weights stay available.
  2. **Held count.** `held_t(k)` = size of the set reachable from `k` through `C_t` (DFS with a visited set, so it is cycle-safe). This is the cell value.
     - **Weighted held:** `heldMs_t(k)` = Σ `sampleWeightMs(row)` over the reachable waiters' rows at `t`.
     - Memoise per sample: post-order over the forest, with a visited guard for cycles.
  3. **Rows.** One per distinct blocker *display identity* (see the unknown-serial rule), restricted to `Σ_t held_t > 0`. Before that, a blocker that holds a hand-off-chain resource at `t` contributes its `held_t` to the chain's row instead of its own (per sample, so it keeps its own row for other samples).
  4. **Role.**
     - A key is a root at `t` if it has no parent in `P_t` (`waiterKey → blockerKey`).
     - Label the row `◆` if it is a root at the majority of its blocking samples, otherwise `↳`.
     - The per-cell tooltip states the role at that sample.
  5. **Sort.** By `Σ_t heldMs_t(k)` descending, then by first blocking sample, then by key.
  6. **Total column.** `Σ_t heldMs_t(k)`, formatted with `fmtDur()` and prefixed "≈". The mockup uses `Σ held × 10 s`, which is wrong once weights vary.
  7. **Colour.** `t = √(v / maxV)`, where `maxV` is over the current scope, so filters and episodes re-normalise. Offer a scale setting: √ (default) or log.
  8. **Horizon.** Use the band formulas above.
- **Double counting.** A mid-chain blocker's held sessions are also counted in its root's row. The total column must be titled "held incl. downstream" and **must not be summed across rows**. The KPI "≈ blocked session-time" stays the authority.
- **Evidence wording.**
  - A cell means "seen holding N sessions at this sample" (observed).
  - Totals are a "sample-weight estimate (≈)".
  - Empty cells mean not observed blocking, not "released".
  - Holder activity uses `blockerActivity()` strings: "not observed / unknown", never "idle".
  - `TIME_WAITED` is not used.

### Integration into `assets/template.html`
- **Placement.** Add a new `<section id="blockersPanel">` between "Timeline overview" and "Session timeline". It contains:
  - a header with `<select id="blockersMode">` (heatmap | horizon);
  - `<div id="chart-blockers">`, with height = rows × (17 | 11) px + 60, capped;
  - a note `<div id="blockersNote">` (row cap and hidden rows, double-counting caveat).
- **Auto-default (settings).** Collapse the lanes section and expand this panel by default when either holds:
  - the lanes would hide chains under `#topN` even with stacking (`layoutLanes()` already knows this);
  - `allTs.length > 360` (1 h at 10 s cadence).
  The user can always expand the lanes.
- **Rendering.** Use an ECharts custom series on a **time** x-axis (not a category heatmap):
  - `renderItem` draws one rect per non-zero cell `[t − SAMPLE_MS/2, t + SAMPLE_MS/2]`, or 2 rects in horizon mode;
  - y is a category axis of rows.
  A time axis keeps sparse samples honest (no stretched gaps). It also lets the overview slider zoom this chart with the same percent sync `renderOverview()` already applies to `lanesChart`.
- **Selection.**
  - Click a cell → `applySelection(snapT(t), CHAIN.rootOf(rowKey))`. A mid-chain row isolates the chain its window-level root belongs to.
  - Click a row label → `applySelection(selectedT, CHAIN.rootOf(rowKey))`.
  - Extend `applySelection()` with a merge-mode refresh, like `refreshLanesSelection()`: a `lanesMarkers()`-style focus band at `selectedT`, and rows with `CHAIN.rootOf(rowKey) !== selectedRoot` dimmed.
- **Search.** Rows whose key is in `searchSids` get the hit label style; others dim when a search is active. A useful extra: also mark a row as a hit if any session it holds matches.
- **Identity toggles.** Row labels are `◆`/`↳` + `decorateSidLabel(rowKey)`.
- **`#colorBy`.** Not applicable: this is a single-hue magnitude scale. State that in the note.
- **Incident brief.** Add a non-redacted `incidentBrief()` section: "Top blockers by held session-time (incl. downstream, not additive)", top 5 with keys. The redacted form keeps only the count of blockers.
- **Reuse:** `allTs`, `snapT()`, `SAMPLE_MS`, `sampleWeightMs()`, `waiterKey()`/`blockerKey()`, `CHAIN`, `blockerActivity()`, `identityFor()`, `decorateSidLabel()`, `fmtDur()`, `escapeHtml()`. Cache like `_laneStacks`, and reset the cache in `rebuildScope()`.
- **Scope.** The panel follows `data`, so filters and episodes apply automatically. Add `chart-blockers` to the empty-scope clear list in `rebuildScope()`.
- **Keys.** Template keys only (`inst:sid,serial`).
- **Syntax.** Node 12 syntax only.
- **Scale.**
  - Cells = Σ_t (#blockers at t), always ≤ waiter rows, so ≤ 100k at the guard. `renderItem` skips zeros.
  - Top-N rows (default 15) plus one remainder row and hand-off-chain rows, as specified under Scale; `#blockersNote` carries the fold summary.
  - With more than ~1 sample per plot pixel, decimate when zoomed out: take the max per pixel bucket.
  - Horizon mode fits about 1.5× the rows in the same height (11 px vs 17 px).

### Scale (dozens typical, ~200 max)
- **Problem at scale.** The stress window has 119 distinct blockers (115 roots). Unfolded that is 119 rows of 17 px plus the same again in B (≈ 5 000 px at 1100 px), and the second-largest problem, a 40-holder counter convoy (≈ 6 h 38 m), is invisible: each holder holds for 1–2 samples, so each holder row ranks below the cut.
- **Hand-off chains first** (shared with 07 and 10). `resourceKey(row)` per waiter row; per resource and sample take the dominant holder. A resource is a chain when it has **≥ 3 distinct holders**, **≥ 3 hand-offs** and a **mean hold ≤ 6 samples**. Chain resources whose holder sets overlap merge into one chain (union-find on holder keys), so a buffer-busy storm over three blocks with the same 14 sessions is one row. At sample `t`, a blocker that holds a chain resource is mapped to the chain; the chain row's cell = Σ `held_t` of its holders at `t`. Stress: 2 chain rows replace 54 holder rows.
- **Top-N + remainder.** Units are sorted by total; the top **15** (setting 10/15/30/all) are drawn. If 2 or more units are left (never a remainder of one), they become one `+K more blockers` row: its cell at `t` = the number of **distinct** sessions held downstream by any hidden unit's blockers at `t` (union of the per-sample downstream sets, cycle-safe), and its total = Σ cell × weight, prefixed "≈". It is therefore not the sum of the hidden rows, and like every row it overlaps the others (mid-chain double counting).
- **Colour scale.** `maxV` includes the remainder row, so a heavy tail can lighten the top rows; that is intended (it shows the tail is heavy).
- **Labels.** One label per row, fixed position, so no overlap: 17 px rows with 11 px bold labels (A), 11 px rows with 9.5 px labels (B). Truncate at 36 chars with a tooltip. RAC: prefix `inst:` only when the SID number occurs on more than one instance.
- **Element/perf budget, verified on `#stress`** (headless Chrome): 67 units → 15 rows + remainder; ≈ 1 200 SVG elements; render ≈ 22 ms; height ≈ 1 270 px at 1100 px (demo ≈ 1 050 px, of which panel C is 400 px). "all" gives 67 rows, ≈ 1 650 elements, ≈ 3 200 px. The demo has 10 blockers and no chains, so A and B render as before (only the controls row is new). Checked dark mode and 760 px.
- **Template.** The cap is a select next to `#blockersMode`; clicking the remainder row could expand it in steps of 15. ECharts: the hand-off strip is a second `renderItem` rect per run in the same custom series.

### Edge cases
- **Unknown blocker serial.**
  - `blockerKey()` is sample-local (`inst:sid,?@t`), so the naive rule makes one row per sample.
  - Group rows by the address `inst:sid,?` labelled "serial unknown". Never merge them with a known-serial row of the same SID.
  - Cells still compute from the raw per-sample keys.
- **SID reuse.** A different serial gets a different row. Show `,serial` in the label when two rows share `inst:sid`.
- **RAC.** The instance appears in the label. A cross-instance blocker is a normal row.
- **Cycles.** Visited-set DFS. Cycle members count each other once, and the tooltip says "cycle observed".
- **Mixed roles.** A session that is root at some samples and mid-chain at others: the label uses the majority role, and each cell's tooltip gives its own role.
- **Sparse cadence.** Cells only at observed samples; nothing is drawn across gaps.
- **Mixed weights.** Cells are counts; totals are weights.
- **Window edges.** Columns at the plot edges. Rows active at the first or last sample get a small "→ window edge" marker, so "first seen" isn't read as "started".
- **Empty scope** clears the chart. A **single sample** is one column.

### Tests
- Harness: add `blockers()` returning `charts['chart-blockers']._last.series[0]`.
- **`fixtures.fanIn`:**
  - rows ordered `[1:10,100, 1:70,700]`;
  - cell values `[6, 6, 6]` and `[1, 1, 1]`;
  - totals 180 s and 30 s with the default 10 s weight;
  - `maxV = 6`.
- **New `cascade3`** (A←B←C): B's row is `↳` with value 1; A's row is `◆` with value 2 at the sample where C waits.
- **Weights.** The existing explicit-row-weights test's rows: totals follow `sampleWeightMs()`, not `SAMPLE_MS`.
- **Unknown serial:** exactly one "serial unknown" row across samples, distinct from any known-serial row.
- **Cycle fixture:** terminates, and counts are bounded by the number of distinct sessions.
- **Selection:** emitting a cell click sets `#sampleSel` text and isolates the chain (the lanes payload dims other chains).
- **Scope:** a filter to an empty scope clears the series; reset restores it.
- **Mode:** `change('blockersMode', 'horizon')` yields 2 band items per non-zero cell.
- **Scale fixtures:** a row handed between 5 holders every sample → one `⇄` row whose cells equal the per-sample waiter counts and whose strip has 5 runs; 20 single-sample blockers → 15 rows + `+5 more blockers` whose cell = distinct held sessions; a remainder of exactly one unit is drawn as a normal row.
- **Browser smoke:** panel present on the demo, 10 rows, no page errors, no horizontal overflow at 390 px. Manual: zoom sync with the overview slider.

### Mockup notes
- **Real vs simulated.** Panels A and B are real fixture data. Panel C is **simulated**: seeded mulberry32(42), this window's unit rows (chains merged, uncapped) tiled with stretch 1–3×, amplitude `.2 + rnd·rnd·1.6`, 14% recurring rows (8 repeats every 90 samples), and 22% "incident" rows starting at sample 400 ± 12 (×1.6). The annotations are found by the two detectors above, not read from these flags. Never ship panel C.
- **Shortcuts that must not be copied:**
  - totals = `Σ held × STEP`;
  - `isRoot` comes from the mockup's per-row `rootAt` with a 30-step guard;
  - `inst:sid` keys;
  - UTC time parsing;
  - labels truncated by character count;
  - holder activity from the mockup's `M.activityAt` instead of `blockerActivity()`.
- **Open questions:**
  - Should the default totals show "held incl. downstream" or only direct waiters? The first matches the chart; the second is additive.
  - What auto-switch thresholds?
  - Row cap default (15 here) and whether the remainder row should be expandable in place.
  - Should the horizon mode be offered at all, or only the heatmap with a smaller row height?

---

## 09 · Damage race (cumulative cost per root, with what-if kill)

![09 · Damage race](screenshots/m09.png)

![09 · Damage race with the stress dataset (≈210 concurrent)](screenshots/m09-stress.png)

**Question it answers.** Which blocker is doing the most damage, how fast is its bill growing, and what would killing it earlier have bought us?

**Verdict.** value ●●○ · effort ●○○ · wild ●●○. Ship the cumulative chart inside the Key findings card. Put the what-if behind an explicit disclosure, always labelled as an estimate. Cheap once the shared root grouping (see Scale) exists.

**Mockup source.** [`src/m09-damage-race.js`](src/m09-damage-race.js)

### What it shows
- **One line per chain** (root group: a single root, or several holders taking turns on one resource), in chain identity colour; the top chain 2.6 px, others 1.8 px. Plus one grey dashed **"+K other roots"** line = the sum of every chain outside the top N.
- **y** = cumulative blocked session-time caused by that chain so far. Linear; the grid step is the first of 1/2/5/10/15/30 min/1/2/3/5/10 h giving ≤ 7 steps; `yMax` rounded up to it.
- **x** = the window (sample-centred, minute ticks).
- **Path shape:** flat at 0 until the first sample; across each observed sample interval `[t − cadence/2, t + cadence/2]` the line rises by that sample's increment, so the **slope is the damage rate** (≈ number of waiters); flat between samples, across gaps and after the last one. Lines never go down.
- **Right-end labels** `short label` + bold total (`→` appended when still observed at the window end). Labels are truncated (measured) so they end before the total; full name in the tooltip. De-overlap: push down to a 12.5 px gap; if the stack overflows the bottom, pin the last label to the bottom and push upwards only as far as needed (an isolated top label stays next to its line).
- **Annotations** (data-driven; candidate offsets, box collision check, else skipped; card-colour halo):
  - **Top chain** at its steepest sample: `slope: N waiters = +X of session-time per 10 s of wall clock`.
  - **Steady chain:** the longest-running other chain spanning ≥ half the window: `tag: steady N waiters = +X per sample, <span | whole window>` (N = mean waiters over its span).
  - **Convoy:** if a convoy chain is drawn: `⇄ convoy: K holders take turns — killing one passes the lock on`.
- **What-if kill:**
  - Controls: a chain `<select>` (top 8 lines; chains without a single holder are listed but **disabled**, "— no single holder"), a range slider over its `[first, last]` samples, and drag on the plot.
  - **Computed default** (no hard-coded offset): the chain's first **fan-in jump** (shared threshold: waiters rise by ≥ 10 within 30 s, i.e. vs the minimum of the previous 3 samples), else onset + 60 s. The control row names the preset ("preset: first fan-in jump (+15 waiters within 30 s)"); moving the slider clears it.
  - Drawn: vertical marker `✕ kill ◆sid at HH:MM:SS`, dashed counterfactual flat at `cum[k]`, a chain-colour wedge (16%) between actual and counterfactual, `saved ≈ X`.
  - Control row: "→ would have saved ≈ X of Y blocked session-time (estimate)", or "last observation: nothing to save within the window".
- **Hover** a line (8 px hit area): full label, total and share of the window, first–last, peak, holders for multi-holder chains, the largest hidden chains for the "other" line.

### Data and derivation
- **Fields used:** row keys (`waiterKey()`, `blockerKey()`), weights (`sampleWeightMs()`), and for grouping `ev`, `obj`, `p2`, `curFile/curBlock/curRow`, `bObj`. Labels use identity fields. **No change to `sql/20_emit_html.sql`.**
- **Algorithm, per scope:**
  1. **Attribution.** `root(d) = rootAtT(d._tms, waiterKey(d))` (shared block 2), then `group(root)` from `rootGroups()`. Also switch `renderSummary()`'s "Biggest root cause … ≈ duration" to the same per-sample totals so the numbers agree. Selection/isolation still use `CHAIN.rootOf()`.
  2. **Increment.** `inc_G(t) = Σ sampleWeightMs(d)` over rows at `t` whose root is in `G`.
  3. **Cumulative.** `cum_G(t_i) = Σ_{j ≤ i} inc_G(t_j)`. Points `(t_i − SAMPLE_MS/2, cum_G(t_{i−1}))` and `(t_i + SAMPLE_MS/2, cum_G(t_i))` for samples with `inc > 0`; flat across gaps > `episodeGapMs`.
  4. **Rate.** `inc_G(t) / SAMPLE_MS` session-seconds per wall-second; equals the waiter count when weight = cadence, else "≈ N waiter-equivalents".
  5. **Lines.** Top N chains by final `cum` (default 10, setting) + one "other" line = Σ of the rest. Σ of all lines = `blockedMs(data)`.
  6. **What-if.** Only for single-holder chains. `saved(G, k) = cum_G(last) − cum_G(t_k)`; the kill is assumed right after sample `k`. Default `k` = first fan-in jump (Δ ≥ 10 within 30 s), else `first + 60 s / cadence`, clamped to `last`.
- **Evidence wording (required):** totals carry "≈" and "sample-weight estimate". The what-if always says "estimate"; its footnote says it assumes the waiters would have been free after the kill, ignores the next lock they might hit, and ignores that rolling back the killed transaction keeps its locks until the rollback ends. "Seen at every sample", not "continuously blocked". `TIME_WAITED` is not used. Never phrase the what-if as a recommendation to kill; for a convoy say why there is nothing to kill.

### Integration into `assets/template.html`
- **Placement.** Inside the Key findings card at the end of `renderSummary()`, below `#findings`: `<div id="chart-damage" style="height:260px">`, `<details id="damageWhatIf">` with `<select id="damageRoot">`, `<input type="range" id="damageKill">`, `<span id="damageNote">`; `#damageTop` (top N) optional.
- **Rendering.** ECharts `line` series per chain (explicit points from step 3, `showSymbol:false`, time x-axis), dashed for "other". What-if: a dashed `line` + a custom polygon wedge + a `markLine` for the kill time. Drag via `getZr()` `mousedown`/`mousemove` + `convertFromPixel()`, snapped to the chain's samples. Right-end labels via `endLabel` with `labelLayout: { moveOverlap: 'shiftY' }`, or a custom graphic layer using the de-overlap rule above.
- **Selection.** `markLine` at `selectedT`; plot click → `applySelection(snapT(t), null)`; line/label click → `applySelection(selectedT, CHAIN.rootOf(first root of the chain))`. With `selectedRoot` set, emphasise the line containing it (fade others to 0.3) via merge-mode `setOption`; the slider is untouched.
- **Search.** Emphasise lines whose chain contains a key in `searchSids`.
- **Identity.** Labels/options via `decorateSidLabel(root)`; unidentified holders `◆sid [event · object]`; convoys `⇄ convoy on OBJ · K holders`.
- **Colour.** Shared chain→colour map with 02/03 (shared block 8); not `colorMapFor()`. `#colorBy` does not apply.
- **Incident brief.** Non-redacted: "Cost by root (≈ sample-weight session-time)", the top 5 chains with totals and first/last sample. Redacted: only the top chain's share in %. No what-if export.
- **Reuse:** `CHAIN`, `allTs`, `snapT()`, `SAMPLE_MS`, `episodeGapMs`, `sampleWeightMs()`, `blockedMs()`, `decorateSidLabel()`, `fmtDur()`, `fmtTs()`, `escapeHtml()`. Template keys; Node 12 syntax.

### Scale (dozens typical, ~200 max)
Verified on `#stress` (115 roots, 40-holder convoy, 14-holder buffer-busy storm, 48 noise roots): 61 chains → 10 lines + "+51 other roots" (≈ 31 min), **~12 ms, ~140 SVG elements**; demo (9 chains, no "other" line) ~7 ms, ~100 elements; also at 760 px and dark mode; every select option and the slider end run without errors.
- **Root groups** (`rootGroups()`, shared with 02/03; per scope): per-sample roots keyed by the dominant resource of their direct waiters (TX row `obj + file/block/row`, ITL/index `obj + file/block`, TM `obj`, UL lock id, other enqueue `ev + p2 + p3`, buffer/gc `obj`, library cache `bObj`). **≥ 3 roots on one key → one chain**; convoy when ≤ 2 holders at once, else "K holders". The convoy (40 short-lived per-sample roots) is ONE line, so it ranks 2nd instead of being 40 tiny lines.
- **Top-N + remainder.** Default 10 lines (palette size), plus one grey "+K other roots" line; its tooltip lists the largest hidden chains. Nothing is dropped.
- **What-if scope.** Offered for the top 8 lines; disabled for convoy / multi-holder chains (no single session to kill) with the reason in the option and a convoy annotation on the chart.
- **Labels.** 11 right-end labels fit in the 286 px plot (12.5 px pitch = 138 px); truncation by measured width before the total; annotations only where their box is free.
- **Budget.** One pass over rows; ≤ 2 points per active sample per line, ≤ 11 lines: trivial at the 100k-row guard and 720+ samples. No `sampling` needed.

### Edge cases
- **Unknown blocker serial.** A sample-local key (`inst:sid,?@t`) would split into one tiny root per sample: aggregate by address `inst:sid,?` labelled "serial unknown"; never merge with known serials.
- **SID reuse.** Different serials are different roots; show `,serial` when `inst:sid` collides.
- **Cycles.** `rootAtT()` is cycle-guarded; a two-session cycle is two tiny chains in "other".
- **Re-parenting.** Per-sample attribution charges each sample to the root at that sample; inside a convoy chain re-parenting does not move cost between lines.
- **RAC.** Keys carry the instance; the mockup prints `inst:sid` for SIDs not on the first instance (`◆2:400`).
- **Holder never sampled.** Label `◆sid [event · object]`; still killable (it is one session).
- **Sparse cadence.** No rise across gaps. **Mixed weights.** Slopes and totals use weights; the slope note switches to "waiter-equivalents".
- **Window edges.** Active at the first sample: total covers "since window start". Active at the last: `→` on the total, "still observed at window end" in the tooltip. What-if at `k = last`: "nothing to save within the window".
- **No killable chain in the top lines:** controls disabled with a note. **Single sample:** one segment. **Empty scope:** clear `#chart-damage` with `renderSummary()`'s early return.

### Tests
- Harness: `damage()` returning `charts['chart-damage']._last.series`.
- **`fixtures.fanIn`:** root `1:10,100` ends at 180 000 ms, root `1:70,700` at 30 000 ms; they match `#findings` "Biggest root cause"; Σ final = `blockedMs`.
- **Convoy fixture** (3+ holders rotating on one row): one line, kind convoy, its `#damageRoot` option disabled.
- **Scale fixture** (> 10 chains): 10 lines + one "other" line whose final value = Σ of the hidden chains.
- **Weights:** explicit row weights drive the cumulative values.
- **What-if:** default `k` = first fan-in jump (fixture with +10 waiters in 2 samples) and `#damageNote` names the preset; without a jump `k = first + 60 s`; `change('damageKill', last)` → "nothing to save".
- **Unknown serial:** one line "serial unknown". **Gap fixture:** flat between 10 s and 100 s.
- **Selection:** clicking a line sets `selectedRoot`; other lines at opacity 0.3. **Empty scope:** cleared.
- **Browser:** disclosure opens, drag changes `#damageNote`, no page errors, labels don't overlap at 390 px.

### Mockup notes
- **Data.** Real demo fixture rows or the synthetic `#stress` window. Demo: kill SID 600 at the computed preset 08:05:20 → "saved ≈ 1h 37m of 1h 41m" (the old fixed default `first + 3` gave 1h 28m at 08:05:40). The demo has no re-parenting, so per-sample and `CHAIN` attribution agree (1h 41m = the report's KPI).
- **Shortcuts not to copy:** `M.rootAt` per-sample walks; `STEP` (10 s) per row instead of `sampleWeightMs()`; the root-group code duplicated in 02/03/09; `inst:sid` keys; UTC parsing; label truncation with `getComputedTextLength()`; annotation boxes from character counts.
- **Mockup constants:** top 10 lines, top 8 in the select, fan-in jump Δ 10 within 3 samples, fallback onset + 60 s, label gap 12.5 px.
- **Open questions:** Does a forensic report want a what-if at all (risk of being over-read)? Hidden by default? Should the chart move to the overview area to share zoom?

---

## 10 · Blame flow — who starved whom (Sankey with a time brush)

![10 · Blame flow](screenshots/m10.png)
![10 · Blame flow with the stress dataset (≈210 concurrent)](screenshots/m10-stress.png)

**Question it answers.** Which application held the lock, on what resource, and which business functions and services paid for it, over the whole window and in each phase of the incident?

**Verdict.** value ●●● · effort ●●○ · wild ●●○ — Ship as a secondary panel under "Key findings". It is the communication view for app teams and incident reviews. It follows the investigation scope and the timeline zoom window.

**Mockup source.** [`src/m10-blame-flow.js`](src/m10-blame-flow.js)

### What it shows
- **Four fixed columns**, left → right:
  1. **Holder** = root blocker. Label `◆<SID> <MODULE>/<ACTION>`, bold, right-aligned left of the node. A never-sampled root uses `R.ma` (`◆1334 [UL · APP.PRICE_LIST]`). A **hand-off chain** is one node `⇄ <object> ×<holders>` in brown `#6d5440` (see Scale).
  2. **Contended resource** = `shortEv(ev) + ' · ' + obj`, e.g. `TX row lock · APP.GL_BALANCE`, `TM · APP.PRICE_LIST`.
  3. **Victim** = waiter `module/action`.
  4. **Victim service** = waiter `svc`, or `(no service)`.
  - Each column shows at most **10 / 18 / 18 / 12** nodes (holder / resource / victim / service). Beyond that the smallest fold into one muted grey `other holders (K)` / `other resources (K)` / … node, always placed last in its column.
- **Node height** is linear in estimated blocked session-time. One global scale applies to all columns, so every column sums to the same total.
  - Each node gets a minimum label slot of 12 px and is centred in its slot. Gap between slots: 5 px. Minimum drawn height: 1.5 px.
  - Scale: start at `min over columns of (Hs − gap·(n−1)) / total`, with `Hs = 380`. Multiply by 0.95, at most 60 times, until the tallest column (slots included) fits in `Hs`.
- **Band** = one link per (column pair, source node, target node, holder).
  - Width = that flow's session-time × scale.
  - Fill = the holder's identity colour at opacity 0.5 (0.85 on hover). The holder colour therefore carries through all four columns. Bands of folded holders are `MINOR_GREY`; a chain's bands are brown.
  - A band thinner than **1 px** is drawn as a 1 px stroked centre line (opacity 0.6) instead of an area, so tiny flows stay visible and hoverable without changing the layout.
  - Shape: cubic Bézier with both control points at the horizontal midpoint.
- **Ordering:**
  - Holder column: by value, descending; "other" last.
  - Columns 2–4: by barycentre, i.e. the value-weighted mean centre-y of each node's incoming bands. Ties go to larger value first. This is one left-to-right pass. "other" nodes go last.
  - Within a node: outgoing bands sorted by target y, then holder rank. Incoming bands sorted by source y, then holder rank.
- **Node fill:** holder colour in column 1; ink at 0.55 elsewhere.
- **Labels:** column 1 in bold 11 px; columns 2–4 in the small 9.5 px style, left of the node. Labels have a halo (`paint-order: stroke`, card colour) so they read over bands.
  - A node at least 26 px tall gets a second line: `≈dur · share%` (a chain adds `N holders · `). Shares under 1 % print as `<1%`.
  - Truncation (mockup): 25 / 26 / 29 / 15 characters per column.
- **Time strip above the Sankey:** stacked bars per sample. Height = waiters at that sample, stacked by holder colour (the 10 largest holder units over the window, then one grey layer for the rest), scaled to the window peak. Drawn as one path per layer.
- **Interactions:**
  - **Drag on the strip** to select a sample range. The Sankey and the headline recompute live during the drag. A box marks the selection and the outside is dimmed.
  - **Phase buttons:** Whole window, Build-up, Plateau, Tail. The active button gets an outline.
  - **Hover a band:** `source → target`, the holder, `≈ session-time`, and its % of the selected window.
  - **Hover a node:** total, % of window, and its top 4 contributing bands ("on:" for holders, "from:" for the other columns).
- **Generated headline** (HTML, above the chart):
  - Mockup wording: `<from> – <to> · ≈ <dur> blocked session-time across N holder(s). ◆SID MOD/ACT (USER) caused P%, holding <top resource>; it starved MOD a% · MOD b% · MOD c%. Next: ◆SID MOD/ACT q%.`
  - See the wording rules below. The shipped wording must be hedged.

### Data and derivation
- **Fields used:** `t`, `inst`, `sid`, `serial`, `bInst`, `bSid`, `bSer` (keys); `ev`, `obj`, `module`, `action`, `svc`; the holder identity via `identityFor()`, which already falls back to `bUser`/`bMod`/`bAct`.
  - All of these are emitted today, so **`sql/20_emit_html.sql` needs no change.**
  - Optional: `p1`/`p2`/`p3` to label the resource through `enqInfo()` when `obj` is missing.
- **Holder of a row = root at that instant**, or the hand-off chain that root belongs to at that sample. Walk `blockerKey → waiter row` within the same sample (same `_tms`) until the blocker is not itself waiting. Use a `seen` set; on a cycle, stop at the first repeat.
  - This is deliberately *per sample*, not `CHAIN.rootOf()`. A brushed window must attribute each sample to whoever was root then, including after a re-parent.
  - Cache the per-sample root on each row (e.g. `d._rootNow`, or the chain id) once per `rebuildScope()`. Do not recompute it on every brush move. The mockup keeps the four node keys per row in a per-sample array, so a brush only re-aggregates.
- **Weight per row:** `sampleWeightMs(d)`. The mockup uses a constant 10 s. Every node, band and total = Σ `sampleWeightMs` over the rows in that path within `[a, b]`.
- **Aggregation:**
  - Each row in the window adds its weight to exactly one node per column and to 3 bands, with keys `c|src|dst|holder`.
  - Node keys: holder key; `shortEv(ev)+' · '+obj`; `module/action`; `svc`.
  - Missing values become `(no object)`, `(no module)`, `(no service)`, like `fieldValue()` does.
- **Phases** (mockup):
  - `peak` = max waiters per sample. Threshold = **0.6 × peak**.
  - Plateau = the contiguous run of samples around the peak sample (`peakT`) where waiters ≥ threshold.
  - Build-up = everything before the plateau; Tail = everything after. Omit a phase if it is empty.
  - In the template, compute this **within the episode that contains the peak** (`makeEpisodes()`), so a gap between episodes never counts as contiguous.
  - When there are several episodes, the episode list (`#episodeSelect`) is the coarser phase picker.
  - Make the 0.6 threshold a constant (`BLAME_PLATEAU_FRAC`), not a UI setting.
- **Headline algorithm:**
  - Top holder = largest holder node that is not "other". A chain is named "⇄ hand-off chain on <object> (N holders, mostly <module/action>)". The holder count is the number of distinct holder units in the window, before folding.
  - Its top resource = the resource with the largest sum over that holder's outgoing bands.
  - Victims = that holder's rows in the window grouped by `module` (module only), as shares of the holder's weight; take the top 3. The mockup counts rows; use weights.
  - Next = second holder and its share.
- **Wording rules** (required in the template):
  - Say "≈ … sampled blocked session-time (estimate from ASH row weights)", never "wait time".
  - Do not write "caused" or "starved" as fact. Use: `◆SID … accounts for ≈P% of sampled blocked session-time; its waiters mostly waited on <resource>; most affected modules: …`.
  - The holder is inferred from `BLOCKING_SESSION` at each sample. Brushing gives sampled observations, not a continuous incident.
  - `obj` comes from the waiter's `CURRENT_OBJ#`, which can be stale or irrelevant for non-segment waits (library cache, gc). Tooltips should say "object (from waiter's current_obj#)".

### Integration into `assets/template.html`
- **Placement:** new `<section id="blamePanel">` after `section.summary` and before the activity overview.
  - DOM ids: `#chart-blame` (div, height about 420 px), `#blameHead` (headline div), `#blamePhases` (button bar).
- **Time window:** do not duplicate the strip. Drive the window from the existing overview slider:
  - Listen to `overviewChart.on('dataZoom')` (already wired once in `renderOverview()`), convert start/end percent to `allTs` indices, and redraw on `requestAnimationFrame`.
  - The phase buttons dispatch `dataZoom` on `overviewChart` and `lanesChart`, so lanes, overview and Sankey always show the same window.
  - Default = whole scope.
- **Scope:** `rebuildScope()` calls `renderBlame()` after `renderOverview()`. Empty scope → `chart.setOption({series: []}, true)` and the headline "No matching waiter rows."
- **Clicks feed the existing exact filters** (they are already window-scoped):
  - resource node → `#filterObject` (`obj`);
  - victim node → `#filterModule` (`module`; decide whether this column shows module or module/action, see open questions);
  - service node → `#filterService` (`svc`).
  - Each sets the select's value and calls `rebuildScope()` with `episodeIndex` unchanged.
  - A holder node instead calls `applySelection(<holder's busiest sample in the window>, CHAIN.rootOf(holderKey))`. Do not filter: filters match waiter fields only.
- **Search:** when `searchSids != null`, a band is a hit if any contributing waiter key or the holder key is in `searchSids`. Non-hits fade to 0.15; hit nodes get a `#f1c40f` border, as the tree does. Keep a per-band `Set` of waiter keys during aggregation.
- **Identity toggles:** holder labels use `decorateSidLabel(holderKey)`, with the module/action from `identityFor()` appended when the toggles are off.
- **Colours:** holder colour from `colorMapFor(holderKeys)` (the `PALETTE` fallback for non-OEM keys). It is independent of `#colorBy`.
  - Optional "colour bands by wait event" mode: `oemColorForKey(ev)` on the resource→victim and victim→service bands.
- **Incident brief:** `incidentBrief()` adds `## Blame flow (current window)` with the hedged headline plus a top-10 band table (holder → resource → module → service, ≈seconds, %).
  - With `briefRedact`, omit the section entirely. It is identifier-only content.
- **Rendering:** use the vendored ECharts `sankey` series. The 5.5.0 full build includes it and honours node `depth`, so pin the columns with `depth: 0..3`, set `layoutIterations: 0` to keep the barycentre order, and set `nodeGap: 5`.
  - Node names must be unique across columns: prefix them `h|`, `r|`, `v|`, `s|`.
  - Holder-coloured bands need several links with the same source/target (one per holder). **Verify in a browser that ECharts 5.5 lays out parallel links separately.**
  - If it merges them, render an SVG string into `#chart-blame.innerHTML` with the mockup's layout algorithm and `escapeHtml()` every label. That stays testable in the harness, which has no `createElementNS`.
- **Keys:** use `waiterKey()`/`blockerKey()` (instance + SID + serial). The mockup keys by `inst:sid` only.
- **Syntax:** Node 12 (no optional chaining, no `??`).
- **Scale (100k rows, 720+ samples, hundreds of modules):**
  - Aggregation is O(rows) per window change. Precompute `_rootNow` and debounce brush redraws to 1 frame.
  - Column caps, "other" nodes, chains and minimum link width as specified under Scale.

### Scale (dozens typical, ~200 max)
- **Problem at scale.** The stress window has 115 roots, 14 resources, 33 victim module/actions and 12 services. Unfolded, the holder column alone needs 115 × 17 px label slots: the layout scale collapses, bands become hairlines and labels run off the chart.
- **Hand-off chains** (shared with 07 and 08): resources with ≥ 3 distinct holders, ≥ 3 hand-offs and a mean hold ≤ 6 samples, merged when their holder sets overlap. A row whose per-sample root holds a chain resource at that sample is attributed to the chain node, so the 40-holder counter convoy is one holder node (28 % of the window) instead of 40 slivers that would all fold into "other".
- **Top-N per column + "other".** Caps `[10, 18, 18, 12]` (holders, resources, victims, services) *include* the "other" node: if a column has more nodes than its cap, keep the top cap − 1 by value in the brushed window and fold the rest into `other … (K)`; a column at or under its cap is shown whole (never an "other" of one). The holder cap matches the 10 identity colours. 18 is what fits: 18 × (12 px slot + 5 px gap) ≈ 306 px ≤ `Hs` 380 px, so every node keeps a label slot. Folding is recomputed for every brush window, and bands keep their holder colour through every "other" node.
- **Minimum link width** 1 px (thinner bands become stroked lines). Minimum node height stays 1.5 px.
- **Label policy.** Every node keeps a ≥ 12 px slot, so labels never overlap. Labels are truncated per column (25 / 26 / 29 / 15 chars) with the full text in the tooltip. "other" labels are muted. The second line appears only for nodes ≥ 26 px. RAC: `inst:` prefix only when a SID number occurs on more than one instance.
- **Brush speed.** Node keys are precomputed per row; a brush move aggregates the rows of the selected samples twice (totals, then folded bands) and redraws ≈ 200 SVG nodes. `pointermove` is throttled to one redraw per animation frame.
- **Verified on `#stress`** (headless Chrome, 1100 px and 760 px, light and dark): initial render ≈ 21 ms; phase/brush redraw 1–8 ms; ≈ 260 SVG elements. Whole window: 9 holders + `other holders (54)`, 14 resources (no fold), 17 victims + `other victims (16)`, 12 services. The demo (9 holders, 9 resources, 17 victims, 9 services) stays under every cap and renders as before.

### Edge cases
- **SID reuse / serial change:** separate keys, so separate holder or victim sessions. Labels show the SID, and the tooltip shows the full key.
- **Unresolved blocker serial** (`blockerKey()` returns `…,?@<t>`): one holder node **per address** (`inst:sid`) labelled `◆SID (serial unresolved)`. The tooltip says it "may combine different sessions that reused this SID".
  - Do not split it into one node per sample, and never merge it with a resolved-serial node.
- **RAC:** the holder label carries `inst:` when more than one instance is present. Victim and service columns are cluster-wide.
- **Cycles:** the per-sample walk stops at the first repeat. Make that session the holder node and append ` (cycle)`.
- **Mid-chain sessions** (e.g. 271 in 49 → 271 → 305): attributed to the root as holder. They also appear as victims. Their own waiters' rows sit under the resource they wait on.
- **Re-parenting:** handled naturally by per-sample attribution; the Sankey shows both holders. When the holders rotate on one resource (a hand-off chain), they are one chain node.
- **Mixed row weights:** all sizes and percentages come from `sampleWeightMs()`.
- **Empty or single-sample window:** a one-sample window is valid (one column of flows). An empty selection shows "No blocked samples in this window".
- **Chains already alive at window start or end:** nothing special, but the headline must not say "started" or "ended".

### Tests
- **`tests/report.test.cjs` with `fixtures.fanIn`:**
  - `charts['chart-blame']._last.series[0]` has 2 holder nodes (`1:10,100`, `1:70,700`).
  - The sum of holder-column link values = `blockedMs(rows)` = 21 rows × 10 000 ms.
  - The FANIN victim node = 180 000 ms.
- **With `fixtures.changing`:** the t=0 row of waiter `1:20,200` is attributed to holder `1:5,50` (per-sample walk through `1:10,100`); the t=10 row is attributed to `1:30,300`.
- **New fixture `unknownSerial`** (rows with `bSer: null` across 3 samples): one holder node with "serial unresolved", not 3.
- **Scale fixtures:** 15 roots with one waiter each → 9 holder nodes + `other holders (6)`, link sum still `blockedMs(rows)`; a row handed between 5 holders every sample → one `⇄` holder node; a column with exactly cap nodes shows no "other".
- **New fixture `weighted`** (rows with `sampleWeightMs` of 1000 vs 10000): shares follow the weights.
- **Scope and filters:**
  - Set `#filterModule` → the Sankey drops the other modules.
  - Empty scope → series cleared and the headline text shown.
  - A click on a service node sets `#filterService` and rebuilds scope.
- **Search:** `#sessSearch` = `FANIN` → OTHER bands faded (inspect the link `lineStyle.opacity`).
- **Brief:** contains `Blame flow` when not redacted. With `#briefRedact` checked, it contains no module or object names (extends the existing redaction test).
- **Browser (`tests/browser-smoke.cjs` or manual):**
  - Dragging the overview slider redraws the Sankey.
  - Phase buttons sync the lanes zoom.
  - Parallel holder bands render separately.
  - Labels are not clipped at 390 px and 1440 px.

### Mockup notes
- All flows, phases and headlines come from the real demo fixture (1028 rows, 40 samples, 9 roots), or from the synthetic stress set with `#stress`.
  - Plateau in the fixture: 08:05:30–08:08:00. ◆600 accounts for ≈72% there and ≈59% over the whole window.
- **Shortcuts not to copy:**
  - `inst:sid` keys.
  - Constant 10 s weight.
  - Victim shares counted in rows.
  - Character-count label truncation.
  - Its own strip and brush, which duplicate the overview.
  - A full re-layout per animation frame while dragging (fine at this size; the template should still reuse the ECharts series).
  - `x.invert` as a linear scan.
  - The words "caused" and "starved" in the headline.
- **Open questions:**
  - Victim column granularity: `module/action` is more telling, but `#filterModule` filters `module` only. Either add a module/action filter or show module only.
  - Should intermediate blockers get their own holder nodes (a "direct blocker" mode)?
  - Should the holder colour match the lanes when `#colorBy = blocker`? `colorMapFor` over the same keys would make them match.

---

## 11 · Incident storyline — the timeline narrates itself

![11 · Incident storyline](screenshots/m11.png)
![11 · Incident storyline with the stress dataset (≈210 concurrent)](screenshots/m11-stress.png)

**Question it answers.** What happened, and in what order? It produces the short, timestamped story a DBA pastes into the incident ticket, with each sentence pinned to the moment it describes.

**Verdict.** value ●●● · effort ●●○ · wild ●●○. Ship: phase bands and event pins go on the existing overview strip, the storyline list goes in the Key findings card, and the same events feed `incidentBrief()`.

**Mockup source.** [`src/m11-incident-storyline.js`](src/m11-incident-storyline.js)

### What it shows
- **Overview area.** Waiting sessions per sample, stacked by wait class with `OEM_WAIT_CLASS` colours. Classes are ordered by total, largest at the bottom. Linear y-axis from 0 to `ceil(peak / 10) × 10`, with only `peak` and `0` labelled. Minute ticks. A wait-class legend sits under the axis.
- **Phase bands** behind the area. Each phase has a translucent fill (opacity 0.08), a dashed start line and a bold label above the chart. Labels are pushed right when they would overlap (≥ 4 px apart). Colours: onset `#2e86c1`, escalation `#e67e22`, plateau `#c0392b`, release `#1e8449`, tail `#7f8c8d`. Hovering a band shows its name, from–to and duration.
- **Event pins** above the chart. Each is a numbered circle (r = 8) with a faint stem down to the chart top.
  - Pins are placed in rows by greedy levelling: a pin takes the first row whose previous pin is ≥ 19 viewBox px to its left. The row pitch is 19 px.
  - Pin colour by kind: start and convoy = the unit's identity colour; jump and peak `#c0392b`; cascade and cycle `#7E398E`; idle and abandon `#b9770e`; release `#1e8449`; window end `#6b7887`; blips `#8d98a6`.
- **Span strip** (only when present) between the pins and the phase labels. Events that cover a time range (a convoy, merged abandonment waves, a cascade that deepens over time, the blips summary) get their numbered pin at the start plus a 3 px bar (opacity 0.55) to the end with an end tick. Bars are interval-packed into 18 px rows. Hovering one also tints its range on the chart.
- **Storyline list** (HTML `<ol>`) under the chart. Each line has a number badge in the pin colour, `hh:mm:ss`, an icon (start ▶, jump ⇑, cascade ↳, peak ▲, idle ⚠, release ▼, abandon ✕, end ■, convoy ⇄, cycle ↻, blips ⋯) and one sentence.
  - Lines are ordered by sample, then by severity (descending), and numbered 1…n.
  - Severity 3 lines are bold; severity 1 lines (small chains) are muted.
- **`+K minor events` toggle** under the list, only when events were capped (see Scale). It re-renders with every event listed and pinned; minor lines are drawn at opacity 0.75.
- **Linked hover.** Hovering a list line or a pin enlarges the pin (r = 11, ink stroke), highlights the line and shows a dashed vertical guide through the chart.
- **Proposed click** (line or pin): `applySelection(snapT(t), root)`. Use the event's chain as `root`, or `null` for the peak and window-end events.

### Data and derivation
- **Fields used:** `t`, waiter and blocker identity fields, `ev`, `wc`, `module/action`, `obj`, `bState/bEv/bObserved`. **No emitter change needed.**
- **Per-sample forest.** Each waiter's parent at sample *i* is that row's blocker. The **root** is reached by walking parents within the same sample, with a cycle guard. `R.per[i]` = waiters at *i* whose per-sample root is R (transitive). `rowsOf(i, R)` = those rows. `N` = number of samples in scope; `n[i]` = distinct waiters at *i*.
- **Detectors** (mockup thresholds; all of them should be named constants):
  1. **Root start**, at `R.first`. Template: `◆SID MOD/ACT starts blocking k sessions (top-2 victim modules as "c× MODULE") on OBJ, <shortEv>.`
     - Severity 3 if `R.peak ≥ 10`, otherwise 1.
     - If the first sample is the window's first, append "Already blocking when the window opens, so the onset may be earlier."
     - For small chains (peak < 10) that end before the window end and are not mass-released, append "Last seen hh:mm:ss." instead of emitting a separate end event.
     - If more than half of the root's waiters at its first sample were already waiting at the previous sample (under another root), the verb becomes "now heads N sessions that were already waiting". This is what a cascade looks like after its root releases: the mid-chain waiter becomes the root.
  2. **Fan-in jump.** `best = max over j in [first, last−3] of R.per[j+3] − R.per[j]`. If `best ≥ 10`, emit at `j+3` (severity 3). The sentence names the arrivals (waiters at `j+3` not present at `j`) by their top-3 modules.
     - The mockup's 3 samples = 30 s at 10 s cadence. In the template, make it time-based: `JUMP_WINDOW_MS = 30000`, `JUMP_MIN = 10`.
  3. **Cascade.** The first sample at which a waiter also has its own waiters, once per session, **merged per chain** (one line per root/convoy), severity 2. One cascade: `waits on X and blocks Y, Z, so the chain is now D levels deep`, where `D = max(depth of its children) + 1` (root = level 1). Several: `Cascade behind ◆R: k waiters also block others (S1 blocks …; S2 blocks …; …), so the chain reaches D levels by hh:mm:ss` (child lists longer than 3 become a count). Cycle members are excluded.
  4. **Peak**, at the sample with max `n[i]` (severity 3). Text: `Peak: n sessions blocked at once across C chains. ◆SID accounts for k.`, where C = distinct per-sample roots at the peak and ◆SID = the root with the largest `per` **at the peak**.
  5. **Release.** For each root R and each `i` in `[first, last]` that has a next sample: `gone` = R's waiters at *i* that are **not waiting at all** at *i+1* (a waiter that re-parented to another holder is not gone). If `gone ≥ 5` and `R.per[i+1] = 0`, emit a release event (severity 3). If some of R's waiters still wait at *i+1*, append "K still wait, now behind ◆X" (X = their new per-sample root).
  6. **Abandonment.** Same pass: else if `gone ≥ 3` and `R.per[i+1] > 0`, record a wave. One wave per root: "n waiters (top modules) left ◆SID's queue while it still blocked → client timeout / cancel?". Several waves are **merged into one line** (a span event): "N waiters … left ◆SID's queue in K waves between t₀ and t₁ while it still blocked → client timeouts / cancels?" (severity 2). Not run for convoys (a convoy waiter leaves the queue by getting the lock).
  7. **Holder unseen (idle-in-transaction suspect).**
     - Iterate the samples where R's holder activity is known to be involved.
     - Count `tot` and `unk`. Unknown = the blocker was not sampled; in the template, `blockerActivity()` returns `'not observed / unknown'`. `'observed; activity unknown'` does **not** count.
     - Flag at the end of the **first run of 6 consecutive unseen involved samples** (`IDLE_MIN_SAMPLES`), and only if `tot ≥ 6` and `unk / tot > 0.8`. Severity 3 if `R.peak ≥ 10`, otherwise 2. (The first version flagged only when the first 6 involved samples were all unseen; at scale that missed the stress window's payroll holder, which was seen ON CPU in its first two samples and never again.)
     - The text says "60 s" (6 × cadence; use real elapsed time in the template) and the total life `(last − first + 1) × cadence`.
     - Not run for convoys: their holders rotate.
  8. **Window end**, at the last sample (severity 2): units still blocking at the last sample, largest first, with their current `per`; at most 3 named, then "and K more". Text: "Still blocking at window end: … What happened next is outside the window."
  9. **Convoy** (hand-off chain; see Scale), at its first sample, a span event to its last: "Convoy on OBJ (where, short event): H hand-offs among K holders (n× MODULE/ACTION) between t₀ and t₁, up to P waiting. Holders ON CPU x %, log file sync y %: a hot resource passed from session to session, not one stuck holder." Severity 3 if peak ≥ 10, else 2. Its end uses the release detector on the convoy's summed `per`: "Convoy on OBJ last seen t: its last n waiters are gone at t′ (all in one sample), consistent with the queue draining."
  10. **Cycle**, at each sample where the parent walk returns to a visited waiter (severity 2): "Cycle: A ⇄ B wait on each other at this sample. Consistent with a deadlock; Oracle raises ORA-00060 in one of them, so it is rarely seen for long."
  11. **Blips summary** (one line, severity 1, span event): roots with peak ≤ 3 waiters and life ≤ 30 s get no events of their own. "N short blips across K roots (≤ 3 waiters, ≤ 30 s each) between t₀ and t₁, on top objects; holders: top modules (or `not sampled in ASH`). Each is small and short: background unless the same holder recurs."
- **Phases.** With `p = max n`:
  - `a` = first *i* with `n ≥ 0.2p`;
  - `b` = first *i* with `n ≥ 0.8p`;
  - `c` = last *i* with `n ≥ 0.8p`;
  - `d` = first *i* > c with `n ≤ 0.3p`.

  The phases are then:
  - onset `[0, a−1]` if a > 0;
  - escalation `[a, b−1]` if b > a;
  - plateau `[b, c]`;
  - release `[c+1, d]` if d < N;
  - tail `[d+1, N−1]` if any samples remain.

  This assumes one burst: dips inside `[b, c]` stay "plateau". In the template, compute phases **per episode** from `makeEpisodes()`.
- **Evidence wording** (mandatory):
  - "starts blocking" means *first observed* in scope.
  - "Last seen" is not "ended".
  - Release reads "N sessions not seen waiting after t: holder ◆X no longer seen blocking at t′. Consistent with COMMIT, ROLLBACK or kill (all in one sample)." (The mockup's earlier "committed, rolled back or was killed" was too assertive and has been replaced.)
  - A convoy is "a hot resource passed from session to session", never a single culprit.
  - "suspect" plus "Absence is evidence, not proof" for unseen holders.
  - The onset hedge at window start.
  - Phases describe the curve's shape, not causes.
  - Counts are distinct sampled sessions, not weighted session-time. If a sentence quotes time, use `blockedMs()`.

### Integration into `assets/template.html`
- **Placement.**
  - Add phase `markArea`s and pins to `renderOverview()`'s `overviewChart`. Use the transparent `_markers` series pattern already there, plus a `scatter` or `custom` series for the pins.
  - Put the list in a new `<ol id="storyline">` inside the Key findings card after `#findings`, collapsible (`<details id="storylineBox">`).
  - Compute the events in `buildStoryline()` from scoped `data`. Cache them and reset them in `rebuildScope()`.
- **Per-sample forest.** Factor the per-sample parent walk that `renderTreePanel()` performs at `selectedT` (`childrenOf`) into a helper, and run it once over `allTs`. Map each event's root to `CHAIN.rootOf()` for selection.
- **Selection.** A click calls `applySelection(snapT(t), root)`. For a release, select the **last observed** sample, so the tree still shows the intact chain; `#treeNext` shows the aftermath. Highlight the event matching `selectedT` in the list.
- **Search.** Bold or ring events whose sessions are in `searchSids`.
- **Identity.** Render SIDs with `decorateSidLabel()` (respects `#idToggles`) and modules via `identityFor()`.
- **Incident brief.** In `incidentBrief()`, add `## Storyline` (timestamped sentences) to the full brief. The redacted brief gets only event counts per kind and the phase durations.
- **Reuse:** `allTs`, `sessAtT`, `peakT`/`findPeak()`, `CHAIN` (`rootOf`, `sidInfo`), `blockerActivity()`, `makeEpisodes()` (per-episode phases, and its observed parent changes could become a "hand-off" event), `rootCauseHint()` (optional clause on big-root starts), `blockedMs()`, `SAMPLE_MS`, `OEM_WAIT_CLASS`, `fmtTs()`.
- **Rendering.** Pins and bands are ECharts options on the existing overview, so they zoom with it. The list is plain DOM, which is accessible, selectable and copyable.
- **Node 12 syntax only.** Key by instance+SID+serial, never `inst:sid`.
- **Scale:** see the next section. Detectors are O(rows + samples × units); convoy detection is one pass over rows per sample.

### Scale (dozens typical, ~200 max)

Verified on `#stress` (peak 214 waiting, 474 waiters, 115 roots, a 40-holder ID-counter convoy, a 14-holder buffer-busy convoy, a depth-5 chain, a cycle, 48 noise blips): **35 events → 15 listed and pinned + "+20 minor events"**, about 15 ms and about 130 SVG elements (before: 199 events, ~4,400 px of list, 199 pins in 13 rows). Demo unchanged: 18 events, all shown, identical text except the hedged release sentence.

- **Units, not roots.** Detectors run per display unit = each convoy (merged) plus each root that is not a convoy holder. Units are ranked by blocked session-time; the top 10 get identity colours, the rest `MINOR_GREY` (rank assigned **after** convoy merging, so 40 convoy holders do not use up the palette).
- **Convoy detection** (shared building block, same code in specs 14 and 19). Per sample, each root holder's resource = the dominant `resourceKey()` of its direct waiters (TX row `obj|file/block/row`, UL/TM lock id `p2`, buffer/gc/ITL `obj|file/block`, else `obj|event`). A resource is a hand-off chain when it had **≥ 3 distinct holders**, **≥ 3 holder changes** between consecutive samples, and **one holder in ≥ 80 %** of its samples. Hand-off resources with the same object + event merge into one convoy ("3 hot blocks"). A root belongs to the convoy when ≥ 50 % of its holding samples are on convoy resources. `per[i]` = waiters whose per-sample root is a convoy holder. Stress: `APP.ID_COUNTER` (1 row, 40 holders, 44 hand-offs) and `APP.EVENTS` (3 blocks, 14 holders, 59 hand-offs); demo: none.
- **Convoys inside detectors:** one convoy line (span), jump and release on the summed `per`; no abandonment, idle or per-holder start lines. The per-root release detector would otherwise report "35 sessions released" at every hand-off (it did before this change).
- **Merging:** abandonment waves and cascades merge per unit; short small roots merge into one blips line; cycles get their own line. Peak counts chains after merging ("across 7 chains (2 of them convoys)").
- **Cap and rank** (only when there are more than 20 events, so normal incidents show everything):
  - `score = forced + 1000 × severity + min(999, impact)`; impact = sessions involved (peak, gone, Δ, downstream count).
  - Peak and window end are forced. The **best event of each kind** gets +500 000, so the story keeps its variety (cascade, cycle, abandonment, blips, idle suspect …) instead of 15 releases.
  - The top 15 by score are listed and pinned in time order; the rest sit behind **`+K minor events`** ("top 15 of 35 events by severity and impact"). Pins exist only for listed events.
  - Settings: `LIST_ALL_MAX = 20`, `LIST_KEEP = 15`, `BLIP_WAITERS = 3`, `BLIP_MS = 30000`, the convoy constants above.
- **Phases** are unchanged (one burst at 20 / 80 / 30 % of peak); on the stress window they read onset → escalation → plateau → release → tail and the DDL dip stays inside the plateau. Per-episode phases in the template remain the recommendation.
- **Labels:** none on the chart besides pin numbers and phase names; sentences live in the list (HTML, wraps). Pin rows grow with collisions (19 px each) and spans add 18 px rows; at the 15-event cap that is ≤ 3 pin rows + ≤ 4 span rows.
- **Budget:** list ≤ ~15 lines (~450 px at 1100 px, ~650 px at 760 px), chart ~310 px. Long windows (720+ samples, hundreds of roots) keep the same cap, so the size does not grow with the window.

### Edge cases
- **Empty scope:** no phases and no list. Guard `p = max([])` and show the existing empty-state text.
- **Single sample:** only start, peak and window-end events; phase = plateau.
- **Flat profile:** everything is plateau. **Multiple bursts:** phases per `makeEpisodes()` episode.
- **Window start:** the onset hedge must compare the first sample with `meta.beginTime` (within one cadence), not with index 0. Filters and episodes shift index 0.
- **Window end:** the window-end event, and no "release" claimed for the last sample.
- **Sparse cadence:** "next sample" must be ≤ 1.5 × `SAMPLE_MS` later. Otherwise word it as "not observed after a gap" and emit no release or abandonment.
- **Cycles:** the cycle guard stops the walk; the mockup emits one "Cycle: A ⇄ B" line per sample with a cycle and leaves its members out of cascades and blips.
- **Re-parenting:** inside a convoy it is absorbed by the convoy line. Elsewhere, a waiter that moves to another holder is **not** "gone" (release/abandon count only waiters absent from the next sample), and a root that inherits waiters is worded "now heads N sessions that were already waiting". An unknown serial alone must not create start, release or convoy hand-offs (compare unresolved serials by `inst:sid`).
- **SID reuse:** the serial is in the key, so a reused SID is a new session.
- **RAC:** show the instance in labels (`decorateSidLabel()` already does).
- **Mixed weights:** counts stay distinct sessions.

### Tests
- **New fixture** `story` in `tests/fixtures.cjs` (via `row()`):
  - root A with 2 waiters from 0 s, still present at the last sample;
  - root B from 20 s, growing +12 within 30 s, with no `bState`/`bObserved` for ≥ 6 samples;
  - 3 of B's waiters vanish while B still blocks;
  - later, 6 waiters vanish together with B;
  - a mid-chain waiter of A that also blocks (depth 3).
- **Harness assertions:**
  - `get('storyline')` contains, in order: start A (with the window-start hedge), cascade, start B, jump, idle suspect, abandon, release, peak, window end;
  - the timestamps match;
  - `charts['chart-overview']._last` has the expected phase `markArea` labels;
  - a line click (`dispatch('click')`) updates `#sampleSel` and the tree time;
  - a filter change in `rebuildScope()` changes the events;
  - the redacted brief contains no SIDs or modules;
  - **peak attribution names the root biggest at the peak, not the biggest overall** (regression).
- **Scale fixture** `storyScale` (generated in the fixture file, not hand-written): 4 holders handing one row (same `curFile/curBlock/curRow`) back and forth every sample with 8 re-parenting waiters, plus 25 one-sample single-waiter roots and a 2-session cycle. Assert:
  - exactly one convoy line ("4 holders", hand-off count) and **no release lines at hand-offs**;
  - one blips line ("25 short blips across 25 roots"), one cycle line;
  - with > 20 events, 15 `li` elements plus a `+K minor events` button; clicking it lists all; peak and window end are always among the 15;
  - the idle suspect still fires for a holder seen ON CPU in its first 2 samples and unseen for the next ≥ 6.
- **Browser:** pin–line hover linkage, span-bar hover tint, list wrapping at 390 px, and no overflow.

### Mockup notes
- **Fixture data.** All rows are real fixture rows, giving 18 events and 5 phases (the release phase is one sample wide). The fixture has no `bObserved`, so every holder without `bState` counts as unseen: 287, 600 and 330 are all flagged.
- **Bug fixed in the mockup** (`src/m11-incident-storyline.js`): the peak sentence credited the window's biggest root (`M.roots[0]`) rather than the root with the most waiters at the peak sample. The fixture output is unchanged (SID 600 is both).
- **Shortcuts not to copy:**
  - the local `detectConvoys()` / `displayUnits()` copy (it belongs next to `buildChain()` as a shared helper, with `resourceKey()`);
  - sample-index arithmetic (`j+3` = 30 s, `i+1` = next sample, `i === 0` = window start);
  - the "60 s" literal;
  - per-wait-class counts of rows (the template's overview assigns each waiter its dominant class per sample; reuse that);
  - `inst:sid` keys;
  - the injected `<style>`.
- **Threshold mismatch with m03.** m03 uses release ≥ 4 and abandon ≥ 4; m11 uses release ≥ 5 and abandon ≥ 3. Define the constants once and share them.
- **Open questions:**
  - Are 15 listed events the right default, and should the cap scale with window length?
  - Should `rootCauseHint()` text be appended to big-root starts?
  - Should the storyline go into the brief by default?

---

## 12 · Space-time cube — the whole incident as one sculpture

![12 · Space-time cube](screenshots/m12.png)
![12 · Space-time cube with the stress dataset (≈210 concurrent)](screenshots/m12-stress.png)

**Question it answers.** What did the whole incident look like as one object? Which chains were long-lived pillars, which were short bursts, and how wide did each fan-in get?

**Verdict.** value ●○○ · effort ●●● · wild ●●● — Presentation mode only: a lazily built overlay behind a "3D" button, for post-mortems and slides. Never the default view, and lowest priority of the set. Skipping it is a valid outcome.

**Mockup source.** [`src/m12-space-time-cube.js`](src/m12-space-time-cube.js)

### What it shows
- Each ASH sample is a horizontal **slice** (a disc of radius 1.15 world units). Time rises upward.
- Every **display unit** and every session or ×N bundle in it has a **fixed (u, v) position**, the same in every slice. A display unit is a root blocker, a handoff chain, or the "+K more chains" remainder (see Scale); on the demo every unit is simply a root.
  - The largest unit (rank 0) sits at the centre (0, 0).
  - The other units sit on a ring of radius 0.78. Unit `n` (1-based among the rest) is at angle `2π·(n−1)/(U−1) − π/2`. The remainder takes the last ring slot.
  - A root's members (its waiters) spiral around it on a phyllotaxis: member `j` gets radius `c·√(j+1)` and angle `(j+1)·2.39996 + n·0.7` (golden angle, in radians).
  - Clusters with more than 8 members use `c = 0.042` plus a 0.03 offset; smaller clusters use `c = 0.1`. With ×N bundles on, `c = 0.06` plus a 0.05 offset, because bundles are wide.
  - Members are ordered by depth at first appearance, then by first sample, then by key. Direct waiters therefore sit nearest their root.
- **Marks:**
  - **Tube:** a run of consecutive observed samples of one waiter with the same chain colour and event colour. Line width 2.4·fit, opacity 0.9. A single-sample run is a dot (r = 1.8·fit).
  - **Pillar:** a holder's run of samples where it blocks someone (`per[i] > 0`). An ink underlay of width 7.5·fit at opacity 0.45, then the holder colour at 5.5·fit, with round caps.
  - **Spoke:** per row per sample, a line from the waiter to its blocker inside that slice. Opacity 0.09; on the highlighted slice, opacity 0.75 and width 1.1.
  - **Highlighted slice:** a translucent accent disc, a dashed leader from the time axis, waiter dots (r = 2.8) and holder dots (r = 5, ink stroke), all with tooltips.
  - **×N bundle** (scale mode): one vertical ribbon per run of a group of similar waiters. It is the projected centre line widened by ±w/2 per slice, `w = min(16, 2.4·√n)·fit` with n = members waiting at that slice, fill opacity 0.62. A one-slice run is a disc.
  - **Sleeve:** the same ribbon at 1.6× width and opacity 0.26 for a handoff chain's queue (wrapped around its pillar) and for the "+K more chains" remainder.
  - **Handoff tick:** a short ink line across a handoff chain's pillar at every slice where the holder changed.
  - **Floor and ceiling:** a filled floor disc at slice −1 and a dashed ceiling ring at slice N.
  - **Unit labels:** `◆SID MODULE` (root), `⇄ OBJECT` (handoff chain) or `+K more` on the floor in the unit colour, with a dashed stem up to the unit's first sample. Labels are collision-avoided (see Scale).
- **Colour:** chain identity (the root's colour) by default. A select switches to the OEM wait-event colour.
- **Time axis:** screen-space at x = 30, with minute ticks. Each tick is placed at the projection of the cylinder's centre line (0, 0, i).
- **Controls:**
  - yaw 0–359° (default 35);
  - tilt 6–85° (default 30);
  - colour mode;
  - chains with their own cluster: top 6 / 10 / 15 (default 10);
  - waiters: auto / ×N bundles / every session (default auto);
  - "⟳ spin": requestAnimationFrame, +1.5° yaw per ≥40 ms (15° per 700 ms under `prefers-reduced-motion`); it stops when the card scrolls out of view;
  - slice slider (default = peak sample), with the label `HH:MM:SS · N waiting · K chain(s)`.

### Data and derivation
- **Fields used:** `t`, `inst`, `sid`, `bInst`, `bSid`, `ev`, plus identity for tooltips and labels, and for handoff detection `obj`, `curFile`, `curBlock`, `curRow`, `p1`, `p2`, `bObj`. **No change to `sql/20_emit_html.sql`.**
- **Projection** (orthographic, no perspective). θ = yaw, φ = tilt, `S = 190` px per world unit, `DT = 0.05` world units per slice. For a point (u, v, i):
  - `X = u·cosθ − v·sinθ`
  - `Z = u·sinθ + v·cosθ`
  - `Y = i·DT`
  - screen `x = X·S`
  - screen `y = (−Y·cosφ + Z·sinφ)·S` (y points down)
  - depth `d = Z·cosφ + Y·sinφ` (larger = nearer the viewer)
- **Fit:** project two 32-point rings of radius 1.15 at slices −1 and N and take their bounding box. Then `fit = min(1, (W−150)/bw, (H−50)/bh)`. Centre at `cx = 70 + (W−70)/2`, `cy = H/2 + 6`, with `W = 760`, `H = 560`.
- **Painter's algorithm** around the highlighted slice `s`:
  - Runs that end at or below `s` go to "below"; runs that start at or above `s` go to "above"; runs that span `s` are split into `[i, s]` and `[s, i2]`.
  - Spokes with `i < s` go below; the rest go above.
  - Sort each list by mean endpoint depth, farthest first.
  - Paint order: floor → below → slice plane and its dots → above → ceiling → labels. The translucent plane therefore correctly covers everything under it when tilt > 0.
- **Template version:**
  - Positions come from `CHAIN.groups` (window-level root → members) and `CHAIN.sidInfo` depth, so each session's position is stable.
  - Colour comes from the per-sample root. A re-parented waiter stays in its dominant cluster, and its spokes stretch to the other cluster. That stretch is exactly the visual cue for re-parenting.
  - **Time-proportional height:** `Y = (t − t0)/(t1 − t0)·Htot` with `Htot = 2.0`, instead of `i·DT`. Gaps then show as empty space, and a 720-slice window does not shrink to nothing under `fit`.
  - **Break a run** when consecutive observations of a key are more than `episodeGapMs` apart, when the parent (`blockerKey`) changes, or when the colour changes.
- **Required wording:**
  - In the card and tooltip: "tubes join consecutive sampled observations; a gap between samples is not proof that the wait was continuous or that it ended".
  - Holder pillars mean "observed blocking", not "holding the lock the whole time".
  - Pillar heights compare only roughly. In an oblique view, things nearer the viewer sit lower on screen. The time axis is exact only at the centre line.

### Integration into `assets/template.html`
- **Placement:** a "3D" button in the lanes section header opens a full-screen overlay `#cubeOverlay` containing `#cubeCanvas`, `#cubeYaw`, `#cubeTilt`, `#cubeColour`, `#cubeSpin`, `#cubeSlice` and `#cubeSliceLabel`.
  - Reuse the tree's full-screen/overlay pattern (`.tree-overlay`, Esc to close).
  - Build lazily on first open, and tear down on close (`cancelAnimationFrame`, drop listeners).
- **Selection:**
  - The slice slider maps to `allTs[i]` and calls `applySelection(allTs[i], selectedRoot)`, so lanes, tree, banner and sample detail stay in sync.
  - On open, the slider starts at `allTs.indexOf(selectedT)`.
  - When `selectedRoot != null`, fade other chains' primitives to 0.15.
  - ←/→ steps slices, like `#treePanel`'s handler. Stop spin first, the way `treeStopPlay()` does.
- **Search:** sessions in `searchSids` get their tubes widened and ringed `#f1c40f`; everything else fades to 0.25.
- **Scope:** `rebuildScope()` closes the overlay, or rebuilds it if it is open. Empty scope disables the button.
- **Identity toggles:** tooltips and root labels use `decorateSidLabel(key)`.
- **Colour:** "by chain" uses `colorMapFor` over root keys. "By wait event" uses `oemColorForKey(ev)`. `#colorBy` can choose the default.
- **Incident brief:** none. Optionally add a "Save PNG" button (`canvas.toBlob`) for slides.
- **Rendering:** canvas 2D, not SVG and not ECharts.
  - The mockup's SVG rebuilds about 1.2k nodes per frame, which is fine for the fixture but not for hours of data.
  - ECharts 3D needs echarts-gl, which is not vendored. Adding it would break the pinned, licensed vendoring in `PACKAGING.md`.
  - Keep `project(u, v, t)`, `buildRuns()` and `splitAtSlice()` as pure functions, separate from drawing.
- **Keys:**
  - Use `waiterKey()`/`blockerKey()`.
  - Position a holder whose serial is unresolved (`…,?@t`) by its address (`inst:sid`), draw its pillar dashed, and label it "serial unresolved". Never link it into one pillar with a resolved-serial session.
- **Syntax:** Node 12 (no optional chaining).
- **Scale:** see the next section for the concurrency rules. For long windows (720+ samples) additionally bucket more than 240 slices into 240 (max waiters per bucket) and draw on canvas; target 30 fps while spinning and fall back to a static frame if one takes more than 50 ms.

### Scale (dozens typical, ~200 max)
- **Display units** (shared rule; the mockup's `scaleModel()` is duplicated in m12/m13/m17 and belongs next to `buildChain()`):
  - `resourceKey(row)`: TX row lock → `obj + curFile/curBlock/curRow`; other TX enqueues (ITL, index) → `obj + curFile/curBlock`; TM → `obj`; other enqueues → event + `p2` (lock id); buffer busy, read by other session, gc → `p1/p2` (file#/block#); library cache → the holder's `bObj`, else `obj`; otherwise event + `obj`.
  - Per sample, a per-sample root's resource is the dominant `resourceKey` of its **direct** waiters.
  - A resource that ≥ 3 distinct per-sample roots hold over the window (`HANDOFF_MIN = 3`) is a **handoff chain**: all those roots' samples on it form ONE unit. `holderAt[i]` = the member root with most sessions at i; a holder change is a sample where it differs from the previous sample. Every other root is its own unit.
  - Units are ranked by blocked session-time (row weights via `blockedMs()`; the mockup uses rows × 10 s). The top `cap` units (setting 6 / **10** / 15) keep their own cluster and a palette colour by rank; if only one unit would be left over it is shown too. The rest merge into one **"+K more chains · ≈X session-time"** unit in `MINOR_GREY`, drawn as a grey sleeve on the last ring slot; its label and slice tooltip (top 5 chains at that slice) make the remainder explicit.
- **×N bundles:** pure waiters (never a blocker in scope) grouped by (window-dominant display unit, dominant blocker, module/action via `identityFor()`, dominant event), ≥ 3 members, the `laneStacks()`/`groupKey()` rule. A row uses its bundle only while its current unit is the bundle's unit; otherwise it is drawn as itself. Mode "auto" bundles when the scope has > 3,000 rows or > 150 distinct waiters, so the demo (1,028 rows, 57 waiters) keeps one tube per session and the stress window (8.5k rows, 474 waiters) bundles. "Every session" is always available.
- **Handoff chain:** one pillar at the unit position (observed holding, any holder), a queue sleeve around it whose width follows the queue length, and a tick per holder change. Re-parenting waiters stay in the sleeve. Stress: the APP.ID_COUNTER convoy (40 holders, 44 holder changes) is one pillar instead of 40 roots; the buffer-busy blocks of APP.EVENTS are 3 more.
- **Spokes:** only for individual sessions and bundles (one spoke per bundle per slice, width × min(3, √n)). Faint spokes are thinned to every k-th slice, `k = ceil(spokes / 1400)`; the highlighted slice always has all of them. While rotating (slider drag, 180 ms debounce, or spin) no faint spokes are drawn.
- **Labels:** floor labels in rank order with the remainder second; each tries three vertical offsets and is dropped if it would overlap a placed one (its stem gets thicker and keeps the tooltip). ×N counts on the highlighted slice: bundles with n ≥ 3, largest 14 first, collision-skipped, drawn above everything. RAC: `inst:SID` only where the same SID exists on two instances.
- **Budget, verified on `#stress`** (peak 214 waiting, 115 roots → 65 units, 21 bundles holding 266 sessions, ≤ 33 marks per slice): 1.1k SVG nodes at the default view (2.6k with "every session"), demo 1.3k; first render ≈ 9 ms; ≈ 2.5 ms of script per rotation step. Checked at 1,100 and 760 px and in dark mode.
- **Product:** keep the same unit/bundle model on canvas; it already bounds the mark count by units × bundles, not by sessions.

### Edge cases
- **SID reuse:** different serials get different keys and so different positions in the same cluster.
- **Unknown blocker serial:** see Keys.
- **RAC:** put the instance number in labels. Optionally sector the ring by instance.
- **Cycles:** `CHAIN` breaks them for positions. Spokes of a cycle form a closed loop in the slice; flag them in the tooltip.
- **Re-parenting:** a long spoke across clusters, and the run breaks at the parent change. Inside a handoff chain re-parenting is expected: waiters stay in its sleeve and only the holder ticks change.
- **Sparse or irregular cadence:** with time-proportional `Y`, gaps are visible, and runs never bridge gaps over `episodeGapMs`.
- **Single-sample scope:** one slice; dots and spokes only; hide spin.
- **Chains alive at window start or end:** pillars or tubes touching slice 0 or N get an open (unfilled) cap, meaning "continues beyond the window".
- **Mixed row weights:** do not affect geometry, which is based on presence. Tooltips show `sampleWeightMs()`.

### Tests
- **Harness** (`tests/report.test.cjs` with `fixtures.fanIn`):
  - Clicking the "3D" button and changing `#cubeSlice` does not throw.
  - `#cubeSliceLabel` reads `… 7 waiting · 2 chain(s)`.
  - `#sampleSel` (the banner) reflects the chosen `allTs[i]`, proving it routes through `applySelection()`.
  - An empty scope (filter to an absent module) disables the button.
- **Scale model** (shared with 13/17): a 3-holder FIFO handoff fixture on one row yields one handoff unit with `holderAt` changes and no per-holder roots; 4 roots with cap 2 give 2 units + "+2 more"; cap 3 shows all 4 (no remainder of one); 3 pure waiters with the same blocker/module/event form a bundle, 2 do not.
- **Pure functions, if exported through a test-only path**, or else covered indirectly:
  - The `fixtures.changing` re-parent splits waiter `1:20,200` into 2 runs.
  - The new fixture `gap` (one waiter at t = 0, 10, 60) gives 2 runs, not 1.
  - `splitAtSlice` keeps total run length.
- **Browser (manual or `tests/browser-smoke.cjs`):**
  - The overlay opens and closes with the button and with Esc.
  - Spin stops on close.
  - No console errors.
  - A screenshot at yaw 35 / tilt 30 matches the mockup's look on the demo.
  - Frame time on a synthetic 100k-row report stays under 50 ms with decimation.

### Mockup notes
- **Data:**
  - Positions, tubes, pillars and spokes are the real demo fixture.
  - Colours: the mockup's root palette (`ROOT_PALETTE`) and its OEM event table.
  - What you see: ◆600 MONTH_END's 40 tubes appear 08:05:10–08:08:00 and all end in one slice. ◆287 ETL_LOAD's 3 waiters span the whole window.
- **Shortcuts not to copy:**
  - Index-based height (`i·DT`).
  - `inst:sid` keys and per-sample roots used for positions.
  - SVG rebuilt on every input event.
  - Tooltips only on the highlighted slice's dots.
  - `scaleModel()` copied into three modules; unit colours by rank instead of shared rule 8 (`strHash` with probing); session-time as rows × 10 s.
  - The single-sample pillar branch draws a zero-length line, which renders as a dot only because of round caps.
- **Why it should stay a presentation mode:**
  - Occlusion hides small chains behind big ones.
  - The oblique view makes heights only roughly comparable.
  - It needs interaction to be legible.
  - It is not accessible, and it cannot be checked by the headless harness.
  - Every question it answers is answered more exactly by #01 (blame ridges), #03 (wait-age sawtooth) and the existing lanes.
- **Open question:** is a static "PNG export of the default angle" enough, avoiding the interactive overlay altogether?

---


# Even wilder

Bolder forms, same evidence rules. Every idea below still says something true about the incident (from the fixture, or from data visibly labelled SIMULATED), and each card states plainly how much it would really help a DBA.

## 13 · Gravity well replay — lock holders as masses, waiters in orbit

![13 · Gravity well replay](screenshots/m13.png)
![13 · Gravity well replay with the stress dataset (≈210 concurrent)](screenshots/m13-stress.png)

**Question it answers.** Which session was the centre of gravity of the incident, how fast did it pull sessions in, and what was the holder doing while it held them?

**Verdict.** value ●●○ · effort ●●● · wild ●●● — Presentation/replay mode only (an opt-in "Replay" section or full-screen overlay). Never replaces the lanes or tree; it is for post-mortems and building intuition, not for exact reading.

**Mockup source.** [`src/m13-gravity-well.js`](src/m13-gravity-well.js)

### What it shows
- One `<canvas>`, width = container, height `clamp(440, 0.6·W, 620)` px; the bottom 40 px is a timeline strip. Every radius/gap is multiplied by `sc = max(0.6, min(W/1000, (H−40)/560))`; device-pixel-ratio aware.
- **Fixed well layout** (never moves during the replay, so motion = change in data): one **well** per display unit (a root, a handoff chain, or the grey "+K more chains" remainder; see Scale), ordered by blocked session-time; rank 0 at the centre; ranks 1..n−1 evenly spaced on an ellipse starting at 12 o'clock, clockwise, `rx = W/2 − max(100, 112·sc)`, `ry = (H−40)/2 − 62·sc − 20`. On the demo every well is a root, as before.
- **Holder body** (a well with ≥1 waiter at that sample, or a mid-chain session with waiters): radius `sc·(4 + 3.4·√n·massScale)`, n = transitive downstream waiters, linearly interpolated between samples (area ∝ sessions held). `massScale = min(1, √(40/maxMass))`, so the biggest body is never larger than the demo's 40-session well. Look = holder activity at the nearest sample:
  - ON CPU: green glow `#4F8A2D`; I/O: blue `#1F77B4`; itself waiting (holder is also a waiter row): red `#C8001E`. Glow = radial gradient to 2.4r plus a lit core.
  - Not observed in ASH: **black hole** — core `#050608`, light photon ring, tilted amber accretion ellipse 1.55r × 0.46r (back half drawn under the core, front half over it), three hot spots whose phase follows the replay clock, amber halo to 2.5r.
  - Handoff-chain well: the look of the **current** holder, plus a dashed collar in the unit colour and a flash ring (alpha `0.8(1−u)`, growing by `26·sc·u`) on transitions where the holder changes.
  - "+K more chains" well: grey `MINOR_GREY` glow with a dashed ring ("mixed").
- **Waiters**: dots, radius `max(2.6, 3.6·sc)`, fill = wait-event colour, 0.8 px card-colour outline. They orbit their *current* blocker:
  - ring radius = `holderR(window-peak n of the blocker) + gap + sub'(blocker) + extra`; gap = 15·sc around a well, 9·sc around a mid-chain blocker; `sub()` = outer radius of the largest child system whose member is itself a blocker (so 271 with its satellite 305 fits on 49's ring); `sub' = sub` for a well and `0.5·sub` for a mid-chain blocker (so a depth-5 chain grows linearly instead of doubling per level); `extra = clusterR(largest ×N cluster on that ring) − dotR`, 0 without clusters. `sub()`/`ringOuter()` are memoised per layout with an in-progress guard (a cycle contributes 0).
  - blockers with >12 children use two rings (slot parity, +13·sc).
  - slot angle: ≤12 children evenly spaced from a per-blocker hash offset; >12 golden angle `j·2.39996` rad. Slot `j` = order of first appearance as a child of that blocker (ties by inst, SID), so slots are stable.
  - orbit phase `θ = slot angle + ω(r)·f`, `ω = 0.05·(40·sc/r)^1.5` rad per sample (inner rings faster). Decorative; driven by replay position `f`, so a paused frame is still.
- **Wait-age tail**: arc on the orbit behind the dot, length `min(age, 20)·0.05` rad, 4 segments, alpha 0.10→0.37. age = consecutive samples seen waiting on the same blocker.
- **Transitions** between samples a and a+1, `u = f − a`:
  - persistent waiter: smoothstep between the two orbit positions (re-parenting = visible move to the new ring).
  - first observed at a+1: falls in from `DF = 0.6·max(W,H)` beyond its ring on a spiral (radius `r + DF·(1−u)²`, angle `+1.4·(1−u)²`), alpha `min(1, 2.5u)`, short streak from the u−0.05 position. Hidden at u = 0.
  - gone at a+1: flung out (radius `r + DL·(1−(1−u)²)`, `DL = 0.35·max(W,H)`, angle `−0.5·…`), alpha `(1−u)²`.
  - ≥5 waiters of one root gone between a and a+1: shock ring in the root colour, from the system's outer radius growing by `u·DL`, alpha `0.6(1−u)`, plus caption "−N released in one sample" (alpha `sin(πu)`); ≥5 first observed: "+N first observed".
- **×N clusters** (scale mode): a halo of radius `clamp(0.75·dotR·√n, 1.2·dotR, 6.5·dotR)` in the dominant event colour (22% fill, solid outline; dashed for a handoff queue or the remainder crowd), with up to 10 member particles on a sunflower inside, rotating with the replay clock. Between samples up to 4 particles fall in (joins) and 4 fly out (departures) per cluster. `×N` count label to the right.
- **Warped grid**: lines every `max(18, 26·sc)` px, sampled every 8 px; each point moves toward each of the **16 biggest** holders by `g·v/(|v|²+s²)` with `s = sc·(26 + 7√(n·massScale²))`, `g = 0.9·s²·(n/maxN)^0.6` (g < s², so no line crosses a centre). Radial shading `rgba(0,0,0,0.16·√(n/maxN))` to 2.2s for the same 16. Grid in the muted ink at 20% alpha.
- **Parking orbits**: dashed unit-colour ring at every well position at all times; live rings solid at 45% alpha.
- **Labels** (one per well, if it fits): `◆ SID module/action` (◆ in root colour), `⇄ OBJECT · K holders` for a handoff chain, `+K more chains` for the remainder; and a status line: "holds N · ON CPU | on I/O | itself waiting | not seen active (idle-in-txn suspect)", "holder SID · activity · N queued" (handoff), "N waiting in k of them" (remainder), or "not yet observed" / "no longer holding (last seen hh:mm:ss)" / "not holding at this sample"; 55% opacity when not holding. Candidate spots: below the system, above it, then just under or over the body; a label that overlaps an already placed one is dropped (the well keeps its tooltip). Text has a halo in the background colour. Mid-chain blockers show only their SID beside the body, also collision-skipped.
- **HUD**: big sample time top-left + "N sessions waiting · M holders"; top-right caption "10 s ASH samples · motion between samples is interpolated".
- **Strip**: waiting count per sample (bars), current sample in accent colour, playhead line, minute ticks; hover = count; click = seek.
- **Controls** (`.mctl` row): ▶/❚❚ play-pause, ⏮ rewind, range slider `0..N−1` step 0.01, speed 1/2/4 samples/s (default 2), wells 5 / 8 / 12 (default 8), waiters auto / ×N clusters / every session (default auto), readout `hh:mm:ss · sample i/N · W waiting · H holders`. It starts **paused on the peak sample**. Hover tooltips: holder = role (root / mid-chain), holds N downstream (direct), activity + hedge, victims' event and object, window and estimated session-time. Waiter = SID, module/action, user, blocker, event, object, wait-age "seen waiting in k consecutive samples (≈ k×10 s, sampled)", or "first/last observed at …" during transitions. Cluster = ×N, module/action, blocker, event, object, "n of the group's M sessions waiting". Handoff well = holder changes in the window, current holder and its activity, queue length. Remainder well = its top 6 chains at that sample.

### Data and derivation
- Fields: `t`, `inst`, `sid`, `serial`, `bInst`, `bSid`, `bSer`, `ev`, `wc`, `obj`, `module`, `action`, `user`, `bMod`, `bAct`, `bUser`, `bState`, `bEv`, `bWc`, `bObserved`, and for handoff detection `curFile`, `curBlock`, `curRow`, `p1`, `p2`, `bObj`. **No change to `sql/20_emit_html.sql`.**
- Per sample t (from `allTs`): edges `waiterKey(d) → blockerKey(d)`; holders = distinct blocker keys; `direct` = children count; `down` = transitive waiters via DFS with a seen-set (cycle guard). `renderTreePanel()` builds the same graph inline (`nodeMap`/`edgeMap`); factor it into a new pure helper, e.g. `forestAt(t)` → `{parentOf, childrenOf, down, roots}`, and share it.
- Well order: per display unit (a CHAIN root via `CHAIN.rootOf`, or a handoff chain keyed by its resource), `blockedMs()` of its members' rows, descending. Layout positions are keyed by unit, so a chain keeps its place for the whole window even when its per-sample holder rotates.
- Holder activity at t (new classifier next to `blockerActivity()`, which supplies the wording):
  1. holder is a waiter row at t → itself waiting (red);
  2. any row at t naming it as blocker has `bState === 'ON CPU'` → CPU (state wins over a stale event, as in `blockerActivity()`);
  3. `bState === 'WAITING'` and `bWc` is `User I/O`/`System I/O` → I/O; otherwise waiting;
  4. `bObserved` set but no state → "observed; activity unknown": neutral grey glow, **not** a black hole;
  5. no `bObserved`, no state → black hole.
- Wait age: consecutive `allTs` steps where the same waiter key has the same blocker key; reset when the gap exceeds 2×`SAMPLE_MS` (same rule as `makeEpisodes()`).
- Releases/joins: keys present at a and absent at a+1 (and vice versa), grouped by the display unit at a (resp. a+1). Threshold 5 → the shared mass-release constant.
- Settings worth exposing: speed, release threshold, orbit rotation on/off (see open questions).
- Evidence wording (tooltips, labels, captions):
  - Black hole: "not seen active in ASH — idle-in-transaction suspect, not proof (inactive sessions are not sampled)".
  - Release: "gone between hh:mm:ss and hh:mm:ss — consistent with COMMIT, ROLLBACK or a kill; not proof".
  - Wait age: "seen waiting in k consecutive samples (≈ duration, sampled)"; never say "waited k×10 s".
  - Session-time: "≈ … blocked session-time (est.)" from `blockedMs()` / `sampleWeightMs()`.
  - The interpolation caption must stay visible in the canvas.

### Integration into `assets/template.html`
- Placement: a new optional section after `#treePanel`, collapsed by default (`<details id="gravityPanel"><summary>Replay (presentation)</summary>`), plus a full-screen button reusing the tree's `requestFullscreen` / `.tree-overlay` fallback pattern. New ids: `#gravityCanvas`, `#gravPlay`, `#gravRew`, `#gravPos`, `#gravSpeed`, `#gravReadout`, `#gravLegend`. Build nothing until the section is opened (no cost for users who never use it).
- Scope: add `gravityRebuild()` to `rebuildScope()` after `CHAIN = buildChain()` (it reads `data`, `allTs`, `sessAtT`); stop playback wherever `treeStopPlay()` is called. Empty scope → hide the canvas and show the empty message.
- Selection: when paused on an integer sample, clicking a body calls `applySelection(allTs[i], CHAIN.rootOf(key))`. When `applySelection()` changes `selectedT` while the replay is paused, move the slider to that sample (guard against feedback loops). Never call `applySelection()` per animation frame; it re-renders the tree.
- Search: if `searchSids` is non-null, draw non-matching bodies at 25% alpha and ring matches `#f1c40f` (as the tree does); recompute on the same debounce as `computeSearch()`.
- Identity toggles: root labels use `decorateSidLabel()`; tooltips use `identityFor()`.
- Colour mode: waiter dot colour = `oemColorForKey(colorKey(d))`, so it follows `#colorBy`; holder looks stay fixed (activity).
- Incident brief: no change (`incidentBrief()` is text; an animation adds nothing there).
- Rendering: plain Canvas 2D, not ECharts (custom physics, per-frame tweening, grid warp). `requestAnimationFrame` only while playing; pause via `IntersectionObserver` when scrolled away; relayout via `ResizeObserver` (the template already guards it with `typeof ResizeObserver !== 'undefined'`). Read ink colours from the template's CSS variables (`--ink`, `--muted`, `--line`, `--card`, `--accent`) at draw time. Respect `prefers-reduced-motion`: step whole samples (no tweening, no fall/fling) at the chosen speed.
- Keys: the mockup keys by `inst:sid`. Use `waiterKey()`/`blockerKey()`; a blocker with unresolved serial (`…,?@t`) is sample-local, so give it a *display* position keyed by `inst:sid` for that sample only, label it "serial unknown", and never merge it with a known incarnation.
- Node 12 syntax: no optional chaining or `??`.
- Scale: see the next section. For long windows (720+ samples) additionally decimate strip bars to one per pixel (max), thin the minute ticks (the mockup already does), compute per-sample entities lazily (Map by index) instead of for the whole window, and add 8/16 samples/s speeds.

### Scale (dozens typical, ~200 max)
- **Why the mockup hung on the stress set:** `sub(p) → ringOuter(c) → sub(c)` recursed over the window-level slot graph (every blocker → every waiter it ever had) with only a depth limit of 12 and no memo, and `orbit()` called it per waiter per frame. The 40-session convoy makes that graph a near-complete cyclic digraph, so one call was ~39¹² steps. Fix: memoise `sub`/`ringOuter` per layout with an in-progress guard, and collapse the convoy into one unit (below), which also removes the cycle.
- **Wells = display units** (shared rule; `scaleModel()` in the mockup, duplicated in m12/m17): roots, plus **handoff chains** — a resource (`resourceKey()`: TX row `obj+file/block/row`, other TX `obj+file/block`, TM `obj`, other enqueue lock id `p2`, buffer/gc `p1/p2`, library cache `bObj`) held by ≥ 3 distinct per-sample roots over the window is ONE unit; the member root with most sessions at a sample is its current holder. Top `cap` units by blocked session-time (setting 5 / **8** / 12) get a well; if only one would be left over it gets one too; the rest share one grey **"+K more chains"** well (label, tooltip with its top 6 at that sample). On stress: 115 roots → 65 units → 8 wells + the remainder; the APP.ID_COUNTER convoy (40 holders, 44 changes) is one well whose core changes holder.
- **Waiter entities:** a row of a handoff chain joins that well's **queue** cluster (re-parenting waiters stay in it); a row of the remainder joins its **crowd** cluster; in a root well, pure waiters with the same (dominant unit, dominant blocker, module/action, event) form a **×N cluster** (≥ 3 members, the `groupKey()` rule) and everything else stays an individual dot. Mode "auto" clusters only when the peak concurrent waiters exceed 80, so the demo (peak 56) still shows every dot; "every session" is always selectable. Stress at the peak: 28 bodies instead of 213 dots.
- **Particle budget:** ≤ 420 drawn dots per frame: cluster particles first (≤ 10 each, biggest clusters first), then in-flight transients (≤ 4 in and 4 out per cluster), then individual dots; when over budget, in-flight individual dots are skipped first. The grid bends around the 16 biggest masses only.
- **Per-frame cost:** per-sample entities, parents, slots, holder masses, wait ages and join/leave counts are precomputed once per option change (13 ms on stress); a frame is linear in visible bodies (no pair loops besides grid × ≤ 16 masses). Verified on `#stress`: first frame ≈ 6 ms, ≈ 0.6 ms of script per replayed frame (headless), no console errors; checked at 1,100 and 760 px and in dark mode; the scene is clipped above the strip so in-flight bodies never cross it.
- **Labels:** well labels first (largest well, then the remainder, then by rank), then mid-chain SIDs, then ×N counts (largest 18), all collision-skipped; nothing overlaps. RAC: `inst:SID` only where a SID exists on two instances.
- **Animation:** `requestAnimationFrame` only while playing; paused by `IntersectionObserver` when off-screen; `prefers-reduced-motion` steps whole samples and drops cluster transients.

### Edge cases
- SID reuse / serial change: different keys, separate bodies; a new incarnation falls in, the old one is flung out.
- Unknown blocker serial: sample-local display key (above); its waiters still orbit it for that sample.
- RAC: positions are unaffected; labels show `inst:SID` when more than one instance is in scope.
- Cycles: DFS seen-set; the cycle is placed under its `CHAIN.rootOf` root; the cycle holder's activity is "itself waiting".
- Re-parenting: the waiter's slot belongs to the (blocker, waiter) pair; the transition moves it between rings. Never re-layout the wells. Inside a handoff chain waiters do not move at all: the queue cluster stays and only the core's holder changes.
- Sparse/irregular cadence: only tween between consecutive `allTs` entries ≤ 2×`SAMPLE_MS` apart; across a larger gap, cut (fade out/in) and mark the gap in the strip.
- Mixed row weights: sizes use session counts; only tooltip session-time uses weights.
- Single-sample window: still frame; play disabled.
- Chains alive at window start/end: present at the first sample = already in orbit (no fall-in); present at the last = no fling.
- Empty scope: no canvas; message only.

### Tests
- Make the model pure and DOM-free: `gravityModel(rows)` (per-sample forest, slots, ages, releases) and `gravityFrame(model, f, size)` → bodies `{key, x, y, r, kind, alpha, state}`. The canvas painter only consumes that list.
- `tests/report.test.cjs` (harness) assertions:
  - root positions identical for every f;
  - at integer f, the waiters are exactly that sample's waiters, all alpha 1;
  - first-observed waiters have alpha 0 at u = 0; gone ones exist at u = 0 and are absent from the next integer frame;
  - holder kind: `bState 'ON CPU'` → cpu; `bObserved` without state → observed-unknown (not black hole); no `bObserved` → black hole; waiter row → waiting;
  - release caption only when ≥5 gone; slot indices stable across samples (fan-in fixture).
- Fixtures (`tests/fixtures.cjs`): reuse `fanIn` and `changing`; add a 6-waiter mass release (all gone in one sample), an unknown-serial blocker, an ON CPU vs. unobserved holder pair, a 2-cycle, and a FIFO handoff of one row between ≥ 3 sessions (one well, holder changes counted, layout finishes in < 50 ms) plus a depth-5 chain (finite, memoised ring sizes).
- Scale assertions: with `cap = 2` and 4 roots, `gravityModel` yields 2 wells + one remainder well; drawn dots ≤ the particle budget at the stress peak.
- The harness has no canvas: stub `getContext` with a recording no-op, or guard painting when `getContext` is missing.
- `tests/browser-smoke.cjs`: open the panel; canvas pixels not blank; play advances `#gravReadout`; pause on scroll-away; strip click seeks; no page errors; no horizontal scroll at 390 px.

### Mockup notes
- All real fixture data; nothing simulated. Peak 08:06:40 (56 waiting); 600 holds 40 as a black hole; 34 gone between 08:08:00 and 08:08:10; 49 → 271 → 305 is the only satellite system. The demo has 9 roots, no handoff chain and peak 56, so it renders exactly as before the scale work.
- `#stress` (synthetic, `src/stress.js`) at the 08:10:50 still frame: the payroll holder is a black hole holding ~130 with ×N clusters per module and the TRANSFER cascade as satellites; the ID_COUNTER convoy is one green well with its queue; an APP.EVENTS buffer-busy block with rotating holders is another handoff well; the NIGHTLY_BATCH depth-5 chain, UL, TM, DDL and DW roots have wells; 57 smaller chains share the grey well.
- Shortcuts NOT to copy: `scaleModel()` duplicated in three modules; well colours by unit rank instead of shared rule 8; `inst:sid` keys; `M.activityAt()` ignores `bObserved` (any missing state is drawn as a black hole) and classifies I/O by an event-name regex; roots ranked by row count instead of `blockedMs()`; colours by per-sample unit instead of `CHAIN.rootOf`; the ellipse layout is tuned for ≤ 9 wells (so 12 wells crowd at 760 px); own tooltip div instead of the template's tooltip style.
- Open questions: should orbit rotation exist at all? It is decorative motion and conflicts with "motion = change"; consider a toggle defaulting to off in the product. Should a running replay drive `selectedT` live (expensive), or only on pause?

---

## 14 · git log --graph for locks — the incident as a commit history

![14 · git log --graph for locks](screenshots/m14.png)
![14 · git log --graph with the stress dataset (≈210 concurrent)](screenshots/m14-stress.png)

**Question it answers.** What changed, in what order, and who "authored" each change? The view reads the incident top to bottom, one line per change, the way a developer reads `git log --graph`.

**Verdict.** value ●●○ · effort ●●● · wild ●●●. Build it as an optional "History" view beside the lanes (a toggle, not a replacement). Its commit model doubles as a text section for `incidentBrief()`.

**Mockup source.** [`src/m14-git-graph.js`](src/m14-git-graph.js)

### What it shows
- **Rows are commits, not samples.** A row exists only where something changes. On the fixture, 1028 rows over 40 samples become 26 rows, with time flowing **down** (`git log --graph --reverse`).
  - Row pitch is 30 px with two text lines per row.
  - Left column: `hh:mm:ss` in mono, plus `+Δ` since the previous row's sample, muted, on line 2.
  - A second commit in the same sample shows its time at opacity 0.35 and no Δ.
- **Lanes.** Each shown chain gets a vertical **trunk**: 3 px wide, in the chain identity colour. A chain is a root blocker, or a whole **convoy** (one trunk for a hand-off chain, with a short ink tick across the trunk per hand-off, max one per 3.5 px), and the chains below the top-N cut share one grey **"other roots"** trunk (18 px column, counts only, no branches).
  - The trunk is drawn between consecutive commit rows. A segment is **dashed** (`4 3`) when the holder was not seen active in any sample of that span.
  - Each **branch unit** gets its own sub-column. A unit is one waiting session, or a ×N group (see Data). Branches are 1.8 px for a single session and 3.4 px for a group.
  - A mid-chain blocker (271) is a branch, and it is the parent lane for its own waiters (305).
- **Curves** (cubic Béziers with vertical tangents):
  - **Fork** = starts waiting: from the holder's node at row y to the branch column at y+12. Later joins into an existing ×N branch draw another fork onto it.
  - **Merge back** = released: from the branch at y−12 into the holder's release node. When several branches merge into one node, it is an octopus merge (◆600: 6 branches, 34 sessions).
  - **Peel-off ⊣** = left while the holder still blocked others: from (x, y) to (x+8, y+10), ending in a 7 px bar. It is drawn on the group branch, and the group continues.
- **Nodes** (one per commit, on the lane of the holder that changed):

  | Commit | Node |
  |---|---|
  | join, start | r 4.2, filled with the **wait-event colour** of the joiners (dominant `ev`) |
  | cascade | the join node plus an r 6.4 ring in the chain colour |
  | release | hollow ring in the chain colour, r 4.8 (r 6 when ≥ 5 released) |
  | leave | small hollow ring |
  | grafted | dashed ring |
  | holder-activity change | 7 px square in the activity colour |
  | HEAD | ink dot on every still-open trunk |
- **×N badge.** A pill in the chain colour at y+20 under each commit where a group's count changes (×7 → ×14 → ×20 → ×17).
- **Window edges.**
  - Lanes alive at window start come from above the first row, dotted (`1 2.5`), and the trunk is labelled `◆287`.
  - Lanes alive at the end continue dotted below HEAD.
- **Message, line 1:** `hash (decorations) message · muted tail`.
  - The hash is the first 7 characters of the author's SQL_ID: the waiters' dominant `sqlId` for joins, cascades and leaves; the holder's dominant `bSqlId` for graft, release, activity and HEAD commits.
  - Decorations: `(grafted)` = already blocking at window start, so the onset may be earlier. `(◆600)` = branch name, in the chain colour, on a chain's first commit. `(tag: peak 56)` = the last commit at or before the peak sample. `(HEAD)` = window end.
  - The muted tail carries `(event · object)` (only on a chain's start, or when it differs from the chain's) and `· N waiting` (the chain's transitive count after the commit).
- **Message, line 2:** the author line, muted.
  - Joins: `user <module/action> · SIDs …`.
  - Holder commits: `user <module/action> · txn <XID> · holder <activity>`.
  - A chain-start commit prefixes `holder …` to the waiter author line.
- **Truncation.** Text is measured. The tail is shortened first (with …), then the message; line 2 is cut separately. The full text is in the hover.
- **Legend** (two rows above the graph): fork, merge back, peel-off, dashed trunk, ×N, and dotted = beyond the window. A third row appears only when needed: convoy ticks, other roots, squash/fold.
- **×N badges** are placed biggest first; a badge that would overlap an already placed one is skipped (its count is in the branch hover). The header shows the "command" `$ git log --graph --reverse --format='%h%d %s%n%an <%ae>' ash/CDB1 --since=… --until=…`.
- **Hover.**
  - A **row** gets a soft background and a tooltip: kind, lane, full message, author line, SQL text from `meta.sqlText`, and an evidence note.
  - A **branch** gets a widened stroke and a tooltip: members, event, object, first seen, last seen per departure group, est. session-time, SIDs.
  - A **trunk** gets a tooltip: root, first and last seen, peak, est. session-time, holder activity histogram, XID.
- **Condensed rows** (only when there are more than 28 rows): a **squash** row (hollow square on the trunk, decoration `(squash N)`) merges a trunk's consecutive minor changes within 60 s: `◆100: +23 joined, −5 left · 100 waiting`, line 2 = time range and top module/actions (convoys add hand-offs and the holder sequence `930 → 936 → 857 …`). A **fold** row is half height (18 px), muted, with a dotted hairline across the graph: `⋯ 11 more changes · 08:08:10–08:10:40 · ◆1137, other roots, ◆100, … · click to show all`. Lanes run through folds without curves.
- **Controls.**
  - `Group fan-ins`: ×N when ≥ 3 alike (default), ≥ 2, or off (one branch per session, uncapped, to show the explosion).
  - `Trunks`: top 8 + other (default), top 5, top 12.
  - `Rows`: condensed (default) or all changes (internal scroll box, max-height 900 px). Clicking a fold row switches to all.
  - A status line reports what was cut: `top 8 of 61 chains as trunks, 53 in "other roots" · 247 changes → 34 rows (minor ones squashed per lane, 14 folds) · ⚠ 33 lanes squeezed to 71 % width`. When the packed graph would exceed `GMAX`, positions are scaled down; grouping off on the demo still shows `⚠ 66 lanes squeezed to 58 % width`.

### Data and derivation
- **Fields used:** `t`, `inst/sid/serial`, `bInst/bSid/bSer`, `ev`, `module`, `action`, `user`, `obj`, `sqlId`, `bSqlId`, `bXid`, `bState`/`bEv` (holder activity), `meta.sqlText`. **No `sql/20_emit_html.sql` change.**
- **Observed spans.** Per waiter key: `first`/`last` sample, the set of samples it was seen, row count `n`, and the dominant `parent`, `ev`, `sqlId` and `obj`. A session is a **mid-chain blocker** if at some sample it waits *and* has waiters (a session that only blocks while not waiting, e.g. a convoy holder between its own waits, is not). Its chain = its **dominant per-sample unit** (the convoy, or the per-sample root) over its rows.
- **Branch units** = the template's stacking rule.
  - Group pure waiters (not mid-chain blockers) by `parent | module/action | ev` (= `groupKey()`); in a convoy trunk the parent part is the convoy, because its waiters re-parent at every hand-off.
  - If a group has ≥ `G` members (setting; default 3, matching `laneStacks()`), it becomes one ×N unit. Everything else is one unit per session, and blockers are never grouped.
  - With G > 0, at most `BR_CAP = 6` units per trunk: mid-chain blockers first, then by row count; the rest share one dashed `×K more waiters` unit forked from the trunk.
  - `count(u, i)` = members **seen at sample i** (a convoy waiter is absent while it holds the lock).
- **Commits.** For each chain R, at each sample i, using `joins = members with first = i` and `leaves = members with last = i−1`:
  1. If `i > 0` and the holder's last blocking sample is `i−1` → **release** (all remaining leaves; n = count). Members still waiting (re-parented to a waiter that now heads them) add `· k still wait behind X`.
  2. Otherwise, leaves grouped by parent → one **leave** commit per parent; after the holder's release they are **releases by the heir** (`−13 released by 109 (it held them after ◆100 let go)`).
  3. Joins at `i = 0` → **graft**.
  4. Otherwise, joins grouped by parent:
     - parent = root and `i = R.first` → **start**;
     - parent = root otherwise → **join**;
     - non-root parent whose first child appears at i → **cascade**;
     - otherwise → join.
  5. For `R.first ≤ i ≤ R.last` (root trunks only): if the holder activity kind (cpu / io / wait / unknown) changes **and the new kind persists for `ACT_MIN = 3` involved samples** → **act** at the first of them. Without the debounce a holder alternating ON CPU / I/O emits a commit every sample (the stress DDL holder did).
  6. The other-roots trunk gets one **other** commit per sample with changes: `other roots: +a waiting, −b gone · k new roots · n waiting in other chains`.
  7. A **HEAD** commit at the last sample lists the trunks still open (at most 4 named).
- **Order.** By sample, then kind priority (graft 0, release 1, leave 2, act 3, start 4, join 5, cascade 6), then chain onset, then chain rank. The `peak` tag goes on the last non-HEAD commit with sample ≤ the peak sample. State only changes at commits, so that commit's state *is* the peak state.
- **Row intervals.**
  - Trunk: start row (−1 if grafted) → release row, or past HEAD if open.
  - Unit: first join row (−1 if grafted) → row of its last leave/release. The end kind is `merge` (release), `peel` (leave) or `open`.
- **Columns.**
  - Within a chain: trunk 8 px, then sub-columns (single 6 px, group 18 px). A unit reuses a sub-column of the same width whose previous unit ended before its start row.
  - Chain blocks are packed first-fit along x, among blocks that overlap in rows. Gap 4 px, sorted by start row.
  - Scale `f = min(1, GMAX / width)` with `GMAX = 250`. Warn when `f < 0.85`.
  - Fixture with G = 3: 9 trunks + 21 branches. With grouping off: 66 lanes. Stress with defaults: 9 trunks (8 + other) + 24 branches = 33 lanes at 71 %.
- **Constants that should become settings:** `G` (×N threshold), top-N trunks (8), `BR_CAP` (6), `SQUASH_MS` (60 s), the row budget (`ROW_CAP = 28` / `H_BUDGET = 860 px`), `ACT_MIN` (3), `GMAX`.
- **Evidence wording** (mandatory, already in the mockup):
  - Join: "first seen waiting at this sample; the wait may have begun up to one cadence earlier".
  - Release: "−N released in one sample (COMMIT/ROLLBACK/kill?)", with a hover note "consistent with … not proof".
  - Leave: "left …'s queue while K still wait (timeout/cancel?)".
  - Holder: "not seen active in ASH" and "idle-in-transaction suspect", never "idle".
  - Graft: "onset may be earlier".
  - HEAD: "branches continue past the window".
  - Branch length is first → last *seen*, not a continuous wait. Session-time in tooltips must come from `blockedMs()` (rows × `sampleWeightMs()`), not rows × 10 s.

### Integration into `assets/template.html`
- **Placement.** A view toggle in the lanes section (`#lanesView`: Lanes | History) swaps `#chart-lanes` for `<div id="historyPanel">`. A full replacement is not recommended: History loses proportional time.
- **Model / render split.**
  - `buildHistory(rows)` is pure: spans → units → commits → rows. It returns `{commits, units, chains}` plus a oneline text form.
  - `renderHistory()` builds an SVG **string** into `innerHTML`. The headless harness has no `createElementNS`. Use char-count truncation with a fixed per-character estimate, or a monospace message font, which fits the git look.
- **Scope.** Rebuild in `rebuildScope()` from the scoped `data`. With an episode selected, the first sample of the episode is the "window start" for `(grafted)`.
- **Selection.**
  - Row click → `applySelection(snapT(t), CHAIN.rootOf(holderKey))`. For release/leave commits, use the **last observed** sample (i−1), so the tree still shows the intact chain.
  - Branch or trunk click → the same call, at its first-seen sample.
  - Highlight the commit at or before `selectedT`. When `selectedRoot` is set, dim other chains' lanes and rows (opacity 0.25).
- **Search.** `searchSids` rings the branches with a matching member (`#f1c40f`), bolds the rows whose SIDs or author match, and dims the rest. `jumpToMatch()` can scroll to the first matching row.
- **Identity.** Build the author line from `identityFor()`. Render SIDs with `decorateSidLabel()` so `#idToggles` apply.
- **Colour.**
  - Node fill follows the event colour (`oemColorForKey()` / `OEM_WAIT_EVENT`).
  - The template has no root-identity palette yet. Add one categorical palette for chain lanes; it can be shared with other chain-identity views.
  - `#colorBy` = module or wait class could recolour nodes via `colorKey()`.
- **Incident brief.** In `incidentBrief()`, add `## History` as a fenced block of `hh:mm:ss hash (deco) message` lines, which are ticket-friendly. The redacted brief gets only commit counts per kind.
- **Reuse:**
  - `CHAIN` (`buildChain()`: `rootOf`, `parentOf`, `sidInfo`) to decide chain membership. Per-sample parents are used only for commit detection.
  - `laneStacks()` / `groupKey()` for the ×N units, so lanes and history group identically.
  - `blockerActivity()` for the holder-activity kind and the dashed trunk.
  - `allTs`, `snapT()`, `sessAtT`, `peakT` (tag), `SAMPLE_MS`, `blockedMs()`, `sqlSnip()` (hover SQL text), `rootCauseHint()` (optional hover line on start commits), `makeEpisodes()`.
- **Rendering approach.** Plain SVG rather than ECharts: curves, tspans and per-row hover are trivial in SVG and awkward in a custom series. Keep it virtualized for long windows.
- **Keys.**
  - The mockup keys by `inst:sid`. Use `waiterKey()`/`blockerKey()` (instance+SID+serial).
  - An unresolved blocker serial (`'?@' + t`) is sample-local and would look like a new root every sample. Treat such a key as the same lane as the resolved `inst:sid` when unique; otherwise open a dotted "unknown serial" lane. An unknown serial alone must never create start/release commits (the same rule as `makeEpisodes()`).
- **Node 12 syntax:** no optional chaining or `??`.
- **Scale:** see the next section. The commit model is O(rows + samples × trunks); condensing is O(rows²) on the squashed rows (≤ a few hundred). In "all changes" mode, render only the visible rows (virtualise) for long windows.

### Scale (dozens typical, ~200 max)

Verified on `#stress` (peak 214 waiting, 474 waiters, 115 roots, 40-holder and 14-holder convoys, depth-5 chain, cycle, 48 blips). Before: **threw** (`reading 'row'`: a convoy holder's chain had no `start` commit). Now: 247 raw changes → **34 rows (20 full + 14 folds), 33 lanes at 71 %, ~80 ms, ~760 SVG elements**; "all changes" 144 ms / ~5,000 elements in a 900 px scroll box; grouping off 336 lanes at 16 % (the intended demonstration). Demo unchanged (26 rows, identical text except `◆400@2` for the instance-2 root), ~65 ms.

- **Trunks = top-N display units** by blocked session-time (default 8). Display units are convoys (merged) plus roots that are not convoy holders; identity colours go to the top 10 units after merging. The rest share one grey **other roots** trunk (counts only, `×n` badge on its rows). Never fold a single chain: with N + 1 chains all are shown.
- **Convoy = one trunk** (detection shared with specs 11 and 19: ≥ 3 holders, ≥ 3 changes, one holder in ≥ 80 % of the resource's samples; same object + event merged). Its waiters group into one ×N branch regardless of the current holder; join messages name the current holder (`+6 wait on ⇄APP.ID_COUNTER (holder 857)`); holder changes are ticks on the trunk between rows, not rows. No act commits for convoys.
- **Branch cap:** 6 per trunk + `×K more waiters`.
- **Row budget.** Raw commits are shown as-is up to 28 rows. Above that:
  1. **Importance** per commit: tag/graft 90+, start 90 + rank bonus (never folded), cascade 60, release 70 (≥ 5) or 30, join 50 (≥ 5) or 10 + n, leave 45 (≥ 3) or 8, act 5, other 2–12; rank bonus +10 for the top 3 trunks, +5 for the next 3.
  2. **Squash** per trunk: consecutive minor commits (importance < 40; not start/graft/cascade/tag) within 60 s of the run's first become one row at the run's last sample. A squash that adds ≥ 10 waiters is a fan-in jump and is kept at importance 50+.
  3. **Fold** until the rows fit `H_BUDGET = 860 px` (full row 30 px, fold row 18 px): repeatedly fold the row with the lowest `importance × (1 | 0.75 next to a fold | 0.6 between two folds)`, so folds merge into fewer, longer ones. Consecutive folded rows become one `⋯ N more changes` row naming the trunks inside; its hover lists the first 6 changes.
- **Labels:** commit text is truncated tail-first then message (full text in the hover); measuring is skipped when a char estimate (6.1 px/char) fits. ×N badges never overlap (biggest first). No label on the graph area besides badges.
- **Height:** ≤ ~860 px of rows + 100 px header/legend at the default; "all changes" scrolls internally.

### Edge cases
- **SID reuse:** the serial is in the key, so a reused SID is a new branch and never merges.
- **Unknown blocker serial:** see Keys.
- **RAC:** SIDs print as `sid@inst` when more than one instance is present (◆400 on instance 2). Lanes key by instance.
- **Cycles:** `rootOf` stops at the cycle guard. Draw the cycle members' shared lane as a "cycle X↔Y" pseudo-trunk and emit one `cycle` commit. (Not in the mockup: the stress cycle's two one-sample roots land in "other roots".)
- **Re-parenting:** inside a convoy it is absorbed (one trunk, one ×N branch, ticks). A cascade whose root releases hands its waiters to the mid-chain session: the mockup keeps them on the original trunk and words their end as `released by <heir>`. Other re-parenting still needs a `moved` commit: end the branch on the old lane (dotted end), fork a new one from the new holder in the same row, message "271 moved: now waits on X (was Y)".
- **Gaps in an observed span** (mockup treats first..last as contiguous): split a branch when the gap exceeds 2 × `SAMPLE_MS` (the `makeEpisodes()` gap rule), and draw the gap dotted.
- **Sparse or irregular cadence:** the Δ column uses real time, and "in one sample" requires the next sample to be ≤ 1.5 × `SAMPLE_MS` later. Otherwise write "gone after a gap".
- **Mixed row weights:** counts stay distinct sessions; only session-time uses weights.
- **Empty scope:** no SVG; show "No blocking commits in scope". **Single sample:** graft + HEAD only.
- **Chains alive at window start or end:** grafted / HEAD as described. Never claim a release at the last sample.

### Tests
- **New fixture** `history` in `tests/fixtures.cjs` (via `row()`):
  - root A, `bSid: 10`, with 3 waiters present from 0 s to the last sample (grafted, HEAD);
  - root B, `bSid: 50`, `bMod: 'BATCH'`, from 30 s: 4 waiters with `module: 'FANIN'` join at 30 s and 2 more at 40 s;
  - 1 FANIN waiter is gone at 60 s while B still blocks;
  - a waiter of B (sid 61) that blocks sid 62 from 50 s (cascade);
  - all of B's waiters gone at 80 s;
  - no `bState` for B (unseen holder).
- **Harness assertions** on `buildHistory` output via the rendered oneline text in `get('historyPanel').innerHTML`, or a `data-` attribute per row:
  - commit kinds in order: graft, start, join, cascade, leave, release, HEAD;
  - ×N counts 4 → 6 → 5 → released;
  - release text contains "−7 released in one sample" (5 FANIN + 61 + 62) and the "(COMMIT/ROLLBACK/kill?)" hedge;
  - the `tag: peak` sits on the right row;
  - `G = 0` yields one branch per session;
  - a row click updates `#sampleSel` to the **last observed** sample of a release;
  - a scope filter re-runs it;
  - the redacted brief has no SIDs or SQL_IDs;
  - the `changing` fixture produces `moved` commits and a `cycle` commit at 20 s, not release + start pairs.
- **Scale fixture** (generated: 12 roots of decreasing size, one 4-holder convoy on one row, 30 one-sample blips, a holder alternating ON CPU / I/O every sample):
  - 8 trunks + `other roots`; the convoy is one trunk with one ×N branch and hand-off ticks; no `start`/`release` commit per convoy holder;
  - no `act` commit for the alternating holder (debounce);
  - rows ≤ 28, or total row height ≤ 860 px with fold rows; every `start` row survives; a fold row's hover lists its changes; clicking it switches to all rows;
  - no two ×N badges overlap (expose badge boxes via `data-box`).
- **Browser** (`tests/browser-smoke.cjs`): toggle to History; no page horizontal overflow at 390 px (the graph area scrolls internally); row hover shows a tooltip.

### Mockup notes
- **All real fixture data:** 26 rows, 9 trunks + 21 branches at G = 3, octopus merge of 6 branches / 34 sessions at 08:08:10, 6 early leavers at 08:07:40, cascade 49 → 271 → 305 at 08:03:40, grafted ◆287, HEAD with ◆287 ×3 and ◆500 ×1.
- **Deviation from the brief.** The brief described a join as a curve *merging into* the holder and a release as *curving out*. The mockup uses git's real topology instead: a waiter forks out of the holder's lane and merges back at release. Peel-off is reserved for "left while the holder still blocked". The distinction between holder-caused and waiter-side endings is the point.
- **Shortcuts not to copy:**
  - the local `detectConvoys()` / `displayUnits()` copy (shared helper next to `buildChain()`);
  - `inst:sid` keys;
  - per-sample `rootAt` at the first sample as chain membership;
  - sample-index arithmetic (`i−1` = previous sample, `i = 0` = window start);
  - rows × 10 s session-time;
  - `M.activityAt` (the fixture has no `bObserved`, so every unsampled holder counts as unseen);
  - injected `<style>`, `ROOT_PALETTE`, `getComputedTextLength` truncation.
- **Open questions:**
  - Tab vs. separate panel?
  - Is the squash window per lane (mockup) or global? Should the row budget follow the viewport height?
  - Should unchanged holder activity be restated on later commits?
  - Should the message font be monospace (more "git", easier truncation)?

---

## 15 · Topology recurrence plot — time × time similarity of the blocking graph

![15 · Topology recurrence plot](screenshots/m15.png)
![15 · Recurrence plot with the stress dataset (≈210 concurrent)](screenshots/m15-stress.png)

**Question it answers.** Is the blocking structure stable, changing in phases or cycling? When does an earlier configuration come back, and what exactly differs between two moments?

**Verdict.** value ●●○ · effort ●●○ · wild ●●● — Optional collapsed "Recurrence" section, useful for windows of 30 min or more. For a single 7-minute incident it adds little; the lanes and tree already say it all. Ship after the history spiral (m16) if both are wanted.

**Mockup source.** [`src/m15-recurrence-plot.js`](src/m15-recurrence-plot.js)

### What it shows
- An n × n matrix with time on both axes (row = cell i, column = cell j, time running down and to the right). Cell colour is the similarity s(i, j) ∈ [0, 1] of the blocking edges at i and j. The diagonal is always 1.
  - Colour: card colour → `--accent`, with t = s^0.8 (the gamma lifts mid values). Panel A draws one `--accent` rect through an n × n **alpha mask** (an `<image>` whose pixel alpha = t, `image-rendering: pixelated`) plus one `--soft` rect masked to the empty cells, so it has 2 elements instead of n² and still follows theme changes; panel B's canvas interpolates the RGB of `--card` → `--accent`. In light mode high similarity is dark blue; in dark mode it is light blue (bright).
  - Cells where neither side has blocking get `--soft` and are excluded from every mean.
- **Phase bands** run along the top and the left: one segment per auto-detected phase, coloured by the phase's dominant holder. The letter is the phase *class* (the same letter means the same configuration again), drawn only when the segment is ≥ 11 px. With ≤ 12 phases, dashed boundary lines also cross the matrix (panel A only).
- **Boundary-test strip** under the matrix: one bar per cell for the similarity to the reference (the previous cell or the phase so far). Bars below θ are red, the rest muted; a dashed red line marks θ.
- **Phase list / class list:**
  - A (≤ 60 cells): one row per phase with its time range, sample count and dominant holder. Below that come "+ heaviest edge new vs previous phase (avg N)" and "− heaviest edge gone". These diffs use raw per-sample averages of the phase centroids. At most 7 phases are listed (the longest, in time order), then "+K shorter phases (≤ n samples each)". In holder mode a muted line names the hand-off chains that were collapsed (⇄, see Data).
  - B (long windows): classes sorted by occurrence count, each with its letter swatch, ×count, first–last, median spacing ("every ~15 min"), and the heaviest edge. Singletons show "best match elsewhere 0.xx".
- **Generated findings:** see the rules under Data. Examples: "A recurs 14×, a new phase about every 15 min: INVOICE_BATCH/POST_RUN ← ORDERS_API/SUBMIT_ORDER · TX row lock"; "Regime change at 09:20 … gone after: ETL_LOAD/HOLD_ROW1, new after: REPORTING/BUILD_CUBE"; "E occurs once … resembles no other phase"; for the fixture, "C (from 08:08:10) is closest to earlier A (mean similarity 0.51): a partial return".
- **Controls** (one `.mctl` row per panel):
  - edge granularity: roles / holder session ← waiter group / sessions;
  - weight: √count / count / presence;
  - boundary test: phase so far / previous cell;
  - θ: 0.30–0.90, step 0.05, default 0.60.
  Every change recomputes everything.
- **Hover** a cell to get a tooltip: both times, s, the counts in common / only at i / only at j, then the top 3 "only" edges on each side with weights and "… +N more (Σ weight)". Weights are "×n" for single samples and "avg n" for multi-sample cells.
- **Click** a cell to pin it: an orange crosshair (`#e07b28`) marks it on the matrix, and an inline diff box shows three lists — "− only at i", "+ only at j" and "in both (weight at j)" — at most 7 each, then "+N more edges (Σ weight)".
- **Findings** in A are capped at 4 lines (recurring classes first), then "+K more findings".
- Default pins: in A, the sample before the longest phase vs the peak sample (08:05:00 vs 08:06:40, s = 0.32). In B, the 2nd vs the 8th occurrence of the most frequent class (s = 0.99, nothing only on either side).

### Data and derivation
- Fields used: `t`, `inst`, `sid`, `serial`, `bInst`, `bSid`, `bSer`, `module`, `action`, `ev`, `bMod`, `bAct`. **No change to `sql/20_emit_html.sql`** for the in-window plot. A multi-day version would need m16's history query, which has no per-edge detail, so it is out of scope.
- **Cells.**
  - If `allTs.length ≤ 240`: one cell per distinct sample.
  - Otherwise: `cellMs = SAMPLE_MS × k`, with k the smallest of 6, 12, 30, 60, 180 that gives ≤ 360 cells. Cell c covers `[t0 + c·cellMs, t0 + (c+1)·cellMs)`, with t0 = first sample floored to cellMs.
  - The mockup's simulated 6 h window uses 2160 samples → 360 one-minute cells.
- **Edge key per waiter row d** (setting "edges"):
  - sessions: `waiterKey(d) + ' → ' + blockerKey(d)`;
  - holder: `holderKey + ' ← ' + (d.module||'?') + '/' + (d.action||'')`, where holderKey = `blockerKey(d)`, **except** that every member of a hand-off chain maps to one chain key `⇄ <module/action> ×N` (see Scale). This is what keeps a convoy from creating a new phase at every hand-off;
  - roles: `holderRole + ' ← ' + waiterRole + ' · ' + d.ev`. Here holderRole = `d.bMod/d.bAct`, falling back to `identityFor(blockerKey(d))` module/action, else `[shortEv · obj]` of the row (an unsampled holder is named by what its waiters wait on, never `'(not sampled)'`, which would merge unrelated holders), and waiterRole = `d.module/d.action`.
- **Raw weight per cell and key:** Σ over rows of `sampleWeightMs(d) / SAMPLE_MS`, ÷ (cellMs / SAMPLE_MS). This is the mean number of waiters per sample over the cell's time; with one sample per cell it is the plain count. Missing samples count as zero, because only blocking rows are emitted.
- **Similarity weight:** f(raw) with f = √ (default), identity, or presence (1 if raw > 0). √ keeps a 40-waiter fan-in from drowning small chains; presence ignores fan-in size entirely.
- **Similarity:** weighted Jaccard s = Σ_k min(a_k, b_k) / Σ_k max(a_k, b_k). It is `null` (NaN) when both are empty, and 0 when only one is. Store it in a `Float32Array(n·n)`; symmetric, so compute the upper triangle only.
- **Phase segmentation** (θ, ref, minLen = 2):
  1. Start a phase at cell 0.
  2. For each i ≥ 1, take the reference: the previous cell (ref = prev), or the running mean vector of the current phase (ref = phase, the default).
  3. If s(v_i, ref) is non-null and < θ, close the phase at i−1 and start a new one at i.
  4. Then, repeatedly, merge the first phase shorter than minLen into whichever neighbour has the higher block mean (mean of S over the two index ranges, NaN skipped).
  - "prev" misses gradual ramps. On the fixture it finds no boundary inside the 600 fan-in with √count, so default to "phase so far".
- **Phase classes:** in time order, a phase joins the earliest class whose founding phase has block mean ≥ θc with it (mockup: θc = θ). Otherwise it founds a new class, lettered A, B, …
- **Dominant holder** of a phase: sum the centroid weights per holder (holder session in the sessions/holder modes, holder role in roles mode) and take the maximum.
- **Regime change:**
  1. For each phase start τ in [0.15n, 0.85n], compute score = ½(mean of S over [0,τ)×[0,τ) + mean over [τ,n)×[τ,n)) − mean over [0,τ)×[τ,n). Use a summed-area table, which makes it O(n²) once.
  2. Report the best τ if its score is ≥ 0.15.
  3. "Gone after" / "new after" are holders with ≥ 10 % of the raw weight on one side, < 1 % on the other, and present in ≥ 3 phases. This keeps one-offs out.
- **Unique:** a class with one member, ≥ 5 cells long, whose best block mean against any phase of another class is < 0.45.
- **Spacing:** the median gap between the start cells of a class's phases, in cell units converted to minutes.
- **Closest earlier phase** (short windows): for phase k ≥ 2, take the maximum block mean against phases 0..k−2. Report it if ≥ 0.40 and the class differs.
- **Constants that should become settings:** θ (0.60), edge mode, weight transform, ref mode, minLen (2), the cell size ladder. Keep θc tied to θ unless users ask otherwise.
- **Evidence wording:**
  - "similar" means "the same roles / sessions were *seen* blocking in the same way in sampled ASH". It does not mean the same transaction, and it does not mean blocking was continuous between the two cells.
  - A cell averages k samples; say so in the tooltip ("one cell averages 6 ASH samples").
  - A "regime change" is a change in what was sampled, never a claim about its cause.
  - An empty cell is "no blocking sampled", not "no blocking".

### Integration into `assets/template.html`
- **Placement:** a new `<details id="recurPanel"><summary>Recurrence — has this configuration happened before in the window?</summary>` after the "Sample detail" section. Collapsed by default, and nothing is computed until it is opened (the cost is O(n²)).
  - New ids: `#recurCanvas`, `#recurEdges`, `#recurWeight`, `#recurRef`, `#recurTheta`, `#recurThetaVal`, `#recurSide`, `#recurDiff`.
- **Scope:** recompute in `rebuildScope()` (when the panel is open) from the scoped `data`, after `CHAIN = buildChain()`. Episodes and filters therefore apply. An empty scope hides the canvas and shows the empty message.
- **Selection:**
  - Draw thin `--accent` lines at the row and column of the cell that contains `selectedT`, so the matrix shows where the tree is.
  - Clicking a cell pins the diff (no selection change). The diff box has two buttons, "Open i in tree" and "Open j in tree", which call `applySelection(snapT(cellMidT), null)`. The bands' class letters are clickable too and select the phase's first sample.
  - Never call `applySelection()` from hover.
  - `selectedRoot` does not restrict the matrix. Optionally add a "this chain only" checkbox that keeps rows with `CHAIN.rootOf(waiterKey(d)) === selectedRoot`.
- **Search:** when `searchSids` is non-null, mark diff-list entries whose waiter or blocker key matches, and add the count of matching edges to the tooltip. Do not recolour the matrix.
- **Identity toggles:** session keys in the lists and tooltips go through `decorateSidLabel()`. Roles come from the row fields, falling back to `identityFor()`.
- **Colour mode:** the band colour is `oemColorForKey()` of the phase's most frequent `colorKey(d)`, so it follows `#colorBy`. The mockup's root identity colours do not exist in the template. The matrix colour is fixed (accent).
- **Incident brief:** `incidentBrief()` gets an optional "Recurrence" block with the phase count, class count, recurring classes (letter, ×n, spacing), the regime change time and unique phases. When redacted, keep only the counts.
- **Rendering:** plain canvas, not ECharts. A 360² heatmap is 129,600 items and too heavy for ECharts.
  - Build the n × n `ImageData` and `drawImage` it scaled with `imageSmoothingEnabled = false`. Draw bands, axes and the strip on the same canvas; the lists are DOM.
  - Read `--card`, `--accent`, `--ink`, `--muted` and `--line` at draw time. Redraw on the template's existing `ResizeObserver` guard pattern and on a `prefers-color-scheme` change.
  - Resolve hover from the mouse position (no per-cell elements).
- **Keys:** the mockup uses `inst:sid`. Use `waiterKey()`/`blockerKey()`. Unresolved blocker serials (`…,?@t`) are sample-local, so in sessions/holder mode they would never match across samples. Map them to the address key `inst:sid,?` for similarity only; they may match each other, never a resolved key. Mark them "serial unknown" in the lists.
- **Node 12 syntax:** no optional chaining or `??`. `Float32Array`/`Float64Array` are fine.
- **Scale:**
  - n ≤ 360 by construction (720 as a hard cap). The similarity cost is n²/2 × edges per cell: about 65k pairs × ≤ 50 keys, well under 100 ms.
  - Cap the keys per cell at the top 200 by weight; put the rest into one `'(other)'` key per holder.
  - At the 100k-row guard, building cell vectors is O(rows).
  - Compute only when the panel is open; debounce the θ slider at 100 ms.

### Scale (dozens typical, ~200 max)
- **What grows with concurrency is the number of edges per cell, not n.** n is bounded by the cell ladder (≤ 360); at 200 concurrent waiters an exact-mode cell has ~200 keys, roles mode ~30. The similarity pass stays O(n² × keys) and is computed once per control change (stress set, 90 × 90: 78 ms render in the mockup).
- **Hand-off chains are one holder** (shared rule 3, `roleGroups()`): group root sessions by role (module/action, or "not sampled" + dominant event + object). A group with ≥ 2 members and ≥ 2 observed hand-offs (a waiter whose blocker at t−1 and at t are different members of the group) is a hand-off chain. In holder mode all its members share the key `⇄ <module/action> ×N`, and the band colour is the chain's best-ranked root colour. Roles mode collapses it by construction (same module/action at both ends); sessions mode deliberately does not (it is the "exact" view).
  - Stress set, holder mode, θ 0.60: 23 phases / 23 classes before → **9 phases / 7 classes** after, and the convoy-dominated class C recurs 3×. Sessions mode still gives 28 / 28, which is the expected lesson.
  - The buffer-busy storm (14 INGEST holders, ≤ 3 at once, rotating every sample) is collapsed too: rotation, not one-at-a-time, is the criterion here, because the question is "same configuration?", not "is it a queue?".
- **Cell layer:** never one element per cell. Canvas `ImageData` (production) or an SVG alpha-mask image (mockup panel A). Hover resolves the cell from the pointer position.
- **Side lists:** ≤ 7 phases listed (longest first, shown in time order) + "+K shorter phases"; ≤ 4 findings; class list in long windows ≤ 7 + "+K more classes"; tooltip edge lists top 3 per side, pinned diff lists top 7 per side, each with "+N more (Σ weight)". Labels are clipped at ~50 characters with the full text in the tooltip.
- **Phase-band letters** only when the segment is ≥ 11 px; dashed cross lines only with ≤ 12 phases. Bottom-axis minute labels are thinned to ≥ 34 px apart (every 2 min at 90 samples in 360 px).
- **Element budget:** mockup panel A on the stress set = 287 SVG elements (was 8.6k), panel B is one canvas. The SVG grows taller only when the side list needs it.
- **Verified** on `#stress` and the demo (demo output unchanged: 3 phases, C closest to A 0.51), light and dark mode, 1100 and 760 px.

### Edge cases
- **SID reuse / serial change:** different keys in sessions/holder modes, so the similarity drops. Roles mode is unaffected, which is the point.
- **Unknown blocker serial:** address-level key (above), flagged in the diff lists.
- **RAC:** keys include the instance. Roles mode ignores it, so the same batch on two nodes counts as one role. Show the instance in the lists when more than one is in scope.
- **Cycles:** irrelevant, because there is no graph walk. Edges are counted as rows. (The hand-off-chain grouping uses per-sample roots from `forestAt(t)`, which is cycle-guarded.)
- **Re-parenting:** an edge disappears and another appears, and the similarity falls; that is intended and visible in the diff. The exception is re-parenting *inside* a hand-off chain, which keeps the chain key in holder mode (Scale).
- **Sparse / irregular cadence:** cells are time-based, so a gap becomes empty cells. These are drawn `--soft`, excluded from means, and never create a boundary on their own: skip null tests and keep the reference unchanged.
- **Mixed row weights:** use `sampleWeightMs()` in the cell weights (above).
- **Empty scope:** hidden. Fewer than 3 cells: show "needs at least 3 samples" instead of the matrix.
- **Chains alive at the window edges:** the first/last phase is truncated; label it "starts before window" / "continues after window" when it touches the edge.
- **Mostly-unique results:** when classes > 0.5 × phases, show the finding that suggests roles mode (the mockup does this).

### Tests
- Make the model pure: `recurrenceModel(rows, {edges, weight, ref, theta, cellMs})` → `{cells, S, test, phases, classes, regime}`. Painting only consumes that.
- Harness (`tests/report.test.cjs`, via `renderReport()` + `change()` + `dispatch()`):
  - `fanIn` (`tests/fixtures.cjs`): identical samples → 1 phase, all non-null S = 1.
  - `changing`: a boundary at the re-parenting sample; the diff lists the old and new parent edges.
  - New `periodic` fixture: configurations X, Y, X, Y in 4 blocks of 3 samples each, with new holder serials per block. Roles mode → classes `A,B,A,B` (A×2, B×2); sessions mode → 4 classes.
  - New `regime` fixture: holder H1 for the first half and H2 for the second, plus a periodic job. Assert τ at the switch, H1 "gone after" and H2 "new after".
  - Both-empty cells are null; a one-sided empty cell is 0.
  - New `convoy` fixture (holder rotates among 4 same-module sessions every sample, the same 6 waiters re-parent each time): holder mode → 1 phase and the dominant holder label starts with `⇄`; sessions mode → a boundary at most hand-offs.
  - Side-list caps: a fixture with > 7 phases lists exactly 7 plus "+K shorter phases"; the diff list shows "+N more edges (Σ …)".
  - An unknown-serial blocker matches its address key across samples in sessions mode.
  - Click on the class letter → `applySelection` → `#treeTime` shows that phase's first sample.
- `tests/browser-smoke.cjs`: open the panel; the canvas is not blank; hover shows a tooltip with two times; a click pins the diff; changing θ changes the phase count; a dark-mode redraw changes the background pixel; no horizontal scroll at 390 px.

### Mockup notes
- **Panel A is the real fixture** (40 samples). Defaults: holder ← waiter group, √count, phase so far, θ 0.60. That gives 3 phases: A 08:03:10–08:05:00, B 08:05:10–08:08:00 (the 600 fan-in), C 08:08:10–08:09:40. C is closest to A (0.51). Nothing recurs exactly.
- **Stress set (`#stress`)**, same defaults: 9 phases / 7 classes; C (the ID-counter convoy, ⇄ ORDERS_API/NEXT_ORDER_ID ×40) recurs 3× (08:02:20, 08:03:40, 08:12:10) around the HOT_ACCT phase D/E (PAYROLL_RUN/POST_LEDGER); F and G are partial returns (0.50, 0.46).
- **Panel B is SIMULATED** (mulberry32 seed 15015, 06:00–12:00, 2160 samples):
  - a background chain ETL_LOAD/HOLD_ROW1 ← 2–3 ORDERS_API/POST_INVOICE until 09:20, then REPORTING/BUILD_CUBE ← 2–3 DW_QUERY/SCAN_FACT;
  - INVOICE_BATCH/POST_RUN every 15 min (0–80 s jitter, 4–6 min long, a new holder SID per run, 7–11 pooled ORDERS_API/SUBMIT_ORDER waiters ramping +1 per 30 s, plus 1 BILLING_BATCH waiter);
  - one 12-min MAINT_REORG TM fan-in at 10:07.
  - Roles mode gives A×14 (batch, old background), B×13, C×11, D×9 (batch, new background) and E×1 (incident). Sessions mode gives 28 classes for 49 phases.
- **Shortcuts NOT to copy:**
  - `inst:sid` keys and the holder module from `M.sessions` (first seen);
  - band colours from the mockup's root palette (`M.rootByKey`, `M.ROOT_PALETTE`); panel B's colours are a fixed map per simulated holder role;
  - the SVG alpha-mask image in A (a mockup convenience; production uses one canvas for both panels);
  - the local hand-off-chain detector (it should come from the shared `roleGroups()`);
  - an own tooltip element;
  - weights as plain row counts (no `sampleWeightMs()`);
  - θc hard-wired to θ.
- **Open questions:**
  - Default edge mode by window length (holder for < 30 min, roles otherwise)?
  - Should classes be matched against the class centroid rather than the founding phase (more stable but order-dependent)?
  - Is the regime-change finding worth its false positives on windows with one big incident in the middle? On the fixture it is suppressed by the 15–85 % bound and the 0.15 score floor.

---

## 16 · Recurrence spiral — has this happened before, at this time of day?

![16 · Recurrence spiral](screenshots/m16.png)
![16 · Recurrence spiral with the stress dataset (≈210 concurrent)](screenshots/m16-stress.png)

**Question it answers.** Is this blocking a one-off, or does it come back every night, every weekday or every Monday at the same time, and is it the same root module each time? This is the DBA's first follow-up question after any incident.

**Verdict.** value ●●● · effort ●●● · wild ●●● — Ship as an opt-in "History" section, right after Key findings, when the report is built with `ASH_HISTORY_DAYS > 0`. The side panel's "same time on other days" strip and the generated sentence carry most of the value. The spiral is the overview. If effort must be cut, ship the strip and the sentence first.

**Mockup source.** [`src/m16-recurrence-spiral.js`](src/m16-recurrence-spiral.js)

### What it shows
- **Archimedean spiral** (SVG 760 × 562): one turn = 24 h, midnight at the top, clockwise; the innermost turn is the oldest day.
  - Radius r(u) = r0 + u·(r1 − r0)/U, with u = day index + bucket/288 and U = number of days (r0 = 40, r1 = 198).
  - The newest turn stops at the report end (08:10 in the fixture). After that there is "no data", not "quiet".
- **Buckets:** one 5-minute bucket per arc segment.
  - Stroke colour = average blocked sessions in the bucket, from a 7-bin sequential palette. Bins: < 0.25, 0.25–1, 1–2, 2–4, 4–8, 8–16, ≥ 16; colours `#f2d46a #f0ae45 #e8873a #d9602d #c23b2d #a52241 #8b1a5e` (all readable on both themes).
  - Stroke width = 1.3 + (min(maxW, 0.92·turn spacing) − 1.3)·√min(1, v/32), with maxW 10.5 in daily mode and 22 in weekly mode.
  - The thin `--line` track marks history with no blocking sampled.
- **Labels:** hour ticks every hour, labels every 3 h. Turn labels ("Thu 7" … "Wed 20 (report)") sit left of the midnight spoke, with a card-coloured halo.
- **Report window:** the buckets that overlap `[beginTime, endTime]` are outlined (ink stroke, card gap, data on top) and a callout reads "this report (real) · 08:03–08:09 · peak 56 waiting".
- **Probe:** a dashed radial line at the probe time (daily mode). Rings on every day that "hits" at the probe, except the report-window bucket, which is already outlined. The default probe is the report-window bucket with the most rows (computed; 08:05 in both datasets).
- **Period toggle "7 days":** one turn = Mon 00:00 → Sun 24:00, Mon at the top. It has `ceil((offset + N)/7)` turns (r0 = 74), weekday sector lines and names, and turn labels "week of 4 May". Weekly patterns align radially: the two Monday 08:05 runs land on the same angle, and the weekday-only 12:00 report leaves a gap over Sat/Sun.
- **Colour toggle "dominant root module":** the stroke colour is the module with the most rows in the bucket (categorical). Top-N + other: a module that is one of this report's identity-coloured roots keeps that colour; the next modules ranked by *number of buckets they dominate* (then rows) get the unused palette colours up to 8; every other module is one grey "other". The legend lists every coloured module plus "other (K modules)", wrapping to a third row (the SVG grows) if needed.
- **Side panel** "Same time on other days · probe ±1 h":
  - One row per day, newest first, each with an area sparkline of 25 buckets on one shared linear scale. A shaded band marks probe ±10 min. The value column is the max avg in the band, or "no data".
  - When the report day is more than 2× the busiest other day in the ±1 h window, the shared scale is capped at 2× that day and the report row is clipped; the footnote says "scale 0–38 (◆ row clipped, max 154)". Otherwise one 0–max scale (demo: 0–32, unchanged).
  - Hit days are in bold, and their area is in the hit colour (otherwise muted). Report-window buckets are outlined in the newest row.
  - Under the rows: "Has this happened before? (generated)" (rules below) and the hedge line "Sampled AWR ASH, 5-min averages; quiet = none sampled."
- **Hover** a bucket for a tooltip:
  - day, bucket range, "avg X blocked sessions (peak N in one sample)", dominant root module and event, and "also:" with the next 2 modules by share;
  - "after this report's end: no data" or "no blocking sampled" where that applies;
  - "real fixture (partial bucket …)" vs "SIMULATED history".
- **Click** a bucket to move the probe to its time of day. "Back to this report" resets it.

### Data and derivation
- **This needs a NEW optional aggregate in `sql/20_emit_html.sql`. The report stays read-only and the stdout protocol is unchanged.**
  - Driver: `run_report.sh` reads the env var `ASH_HISTORY_DAYS` (default 0 = off). It validates it with `case` (digits only, 0–31) and passes it as a third positional, `@build_report.sql "$BEGIN_TIME" "$END_TIME" "$HIST_DAYS"`. `build_report.sql` adds `DEFINE hist_days = &3`. Update the packaging tests' fake SQL*Plus for the extra argument.
  - Output: a new member `history` inside the **meta** JSON (`'history' VALUE l_hist FORMAT JSON`, absent when off). It is printed through the existing `print_clob('META_JSON', …)`, so there are no new markers, no awk changes and no template placeholder changes.
- **Query** (reference only; it cannot be validated on the dev machine, which has no Oracle; validate on the DB host):
  - `l_hbeg = TRUNC(CAST(l_end AS DATE)) - hist_days` (midnight N days before the report day); the range is `[l_hbeg, l_end)`.
  - `snaps`: per `(dbid, instance_number)` from `DBA_HIST_SNAPSHOT`, with `dbid = v$database.dbid` and intervals overlapping the range → `MIN/MAX(snap_id)`. This bounds `DBA_HIST_ACTIVE_SESS_HISTORY` by `snap_id` (partition pruning).
  - `w` (`/*+ MATERIALIZE */`): blocking waiter rows in range. Use the same predicate as the window query (`blocking_session IS NOT NULL AND blocking_session_status IN ('VALID','NOT IN WAIT','GLOBAL')`). Columns: `dbid, snap_id, sample_id, instance_number, session_id, session_serial#, blocking_inst_id, blocking_session, blocking_session_serial#, event, current_obj#, con_id, usecs_per_row, CAST(sample_time AS DATE) st`.
  - `walk`: recursive subquery factoring from each waiter row to its root *within the same (dbid, snap_id, sample_id)*. Each step joins `w` on the current blocker's (inst, sid, serial). Cap at `lvl < 10` and add `CYCLE rinst, rsid, rser SET is_cyc TO 'Y' DEFAULT 'N'`. The root = the deepest hop per waiter row (`KEEP (DENSE_RANK LAST ORDER BY lvl)`).
  - Root module: `LEFT JOIN DBA_HIST_ACTIVE_SESS_HISTORY` on the root's (dbid, snap_id, sample_id, inst, sid, serial). This is an indexed lookup on the WRH$ primary key columns. `root_ma = SUBSTR(module || NVL2(action,'/'||action,''), 1, 64)`. It is **NULL when the root was not sampled** (an idle holder, which is exactly the fixture's SID 600 case).
  - Group per `(bucket, inst, sample_id, root_ma, event, current_obj#, con_id)` → n (waiter rows in that sample). Then per `(bucket, root_ma, event, obj, con_id)` → `rows = SUM(n)`, `peak = MAX(n)` and `blocked_s = SUM(usecs_per_row) × 10 / 1e6`. The last uses the same weight rule as `sampleWeightMs()`: USECS_PER_ROW × 10.
  - Bucket: `TRUNC(st,'HH24') + FLOOR(TO_NUMBER(TO_CHAR(st,'MI'))/5)*5/1440`. Emit it as the integer `(bucket − l_hbeg)·288`.
  - Object name from `CDB_OBJECTS` on (con_id, object_id), as the window query already does.
  - Keep the top 3 groups per bucket by rows and fold the remainder into `root_ma = '(other)'`.
- **JSON shape:** `{"days":8,"bucketMin":5,"begin":"…","end":"…","rootMode":"walked","truncated":false,"b":[[bucketIdx,"MONTH_END/CLOSE_PERIOD","enq: TX - row lock contention","APP.GL_BALANCE",rows,peak,blockedS],…],"snaps":[[inst,"beginIso","endIso"],…]}`. `root_ma` is `null` when the root was not sampled.
  - `snaps` lists the AWR snapshot intervals per instance, so the client can tell *quiet* from *not covered*.
- **Guards:**
  - Count the history waiter rows first. If there are more than 1,000,000, skip `walk` and group by the **immediate** blocker's module (one self-join, as in the window query), with `rootMode:"immediate"`.
  - If there are more than 40,000 `b` entries, keep the top 1 per bucket and set `truncated:true`.
  - The existing 100k guard still applies only to the detailed window.
- **Client derivations** (mockup constants become settings):
  - **Bucket mapping:** `avg = blockedS / 300` (falling back to rows × 10 / 300). Days and time of day come from the wall-clock bucket timestamp (`begin` + idx·5 min, formatted as DB time). On DST days a turn therefore has a missing or repeated hour, rather than shifting every later bucket.
  - **Daily geometry:** u(d, b) = d + b/288. **Weekly:** u = (d + off + b/288)/7, where off = days from the Monday before day 0. The inverse for hover: a = angle/2π, k = round((r − r0)/spacing − a), u = k + a; accept only if |r(u) − r| ≤ spacing/2 + 1.
  - **Covered day** at probe bucket b: the bucket is ≤ the report end, the day is not before `begin`, and some `snaps` interval covers it. Uncovered days print "no data" and are excluded from every denominator.
  - **Probe stats:** window = buckets b−2..b+2 (25 min, wrapping across midnight). `val[d]` = max avg in the window; `dom[d]` = root_ma with the most rows in the window. `thr = max(1, 0.25 × min(maxAll, 2 × maxOther))`, where maxAll = max over covered days and maxOther = max over covered days other than the report day; a day hits if `val ≥ thr`. The cap matters at scale: a report day 8× bigger than history (stress: 154 vs 19) must not raise the bar above the earlier, smaller runs of the same thing. On the demo the cap is inactive (32 < 2 × 19), so the threshold is unchanged (8.0).
- **Generated sentence rules** (in order; the mockup output for the fixture probe 08:05 is quoted):
  1. "Blocking at 07:55–08:20 (≥ 8.0 avg blocked sessions in a 5-min bucket) on **3 of 14** days: Mon 11 May, Mon 18 May, Wed 20 May (this report)." Days are listed only when there are ≤ 5 hits.
  2. "Same dominant root module on all 3: **MONTH_END/CLOSE_PERIOD**." Otherwise: "Dominant root modules: a (k), b (j), c (i) +N more" (at most 3 named). With one hit: "Dominant root module: …".
     - Magnitude: if the report day hits, there is ≥ 1 other hit and the report day is ≥ 2× maxOther, add "This report is **8.1×** the largest earlier value at this time (154 vs 19.0 avg blocked sessions)."
  3. Pattern, first that applies:
     - every covered day → "A daily pattern";
     - all hits on weekdays, covering ≥ 80 % of the covered weekdays, with ≥ 1 weekend day covered → "Weekdays only: 9 of 9 weekdays, none of 4 weekend days";
     - only today → "Not seen at this time on any of the previous N days: either new behaviour or older than the retained history";
     - ≥ 2 earlier hits, all on the same weekday → "Earlier occurrences were all on Mondays (2 of 2 Mondays in range)", and if today is a hit on another weekday, "; this report's day is a Wednesday. An extra or moved run? Ask the application team.";
     - one hit → "Seen once (Sat 16 May)."
  4. None → "No bucket at … reaches 1 avg blocked session on any of the N days with data."
  - A NULL `root_ma` is written "root not sampled (idle-in-transaction suspect) · <event> on <object>". Never invent a module.
- **Evidence wording:**
  - "avg blocked sessions" is an estimate from 10-s samples weighted by USECS_PER_ROW × 10.
  - "quiet" means none sampled; "no data" means not covered by AWR.
  - A recurrence means "seen at the same time of day", not "the same transaction" and not a schedule.
  - The weekday inference is phrased as a question for the application team.

### Integration into `assets/template.html`
- **Placement:**
  - `<section id="histPanel">`, after `<section class="summary">` (Key findings), shown only when `meta.history` exists.
  - Otherwise: a one-line hint in `#findings`: "Run with ASH_HISTORY_DAYS=8 to compare with previous days."
  - New ids: `#histSvg`, `#histPeriod`, `#histColor`, `#histProbe`, `#histReset`, `#histSide`, `#histSentence`.
- **Scope:** history is database-wide and does **not** follow the waiter filters or episodes. When `rebuildScope()` runs with any filter set, show the note "History ignores the investigation filters". Do not re-render the spiral in `rebuildScope()`, only the outline of the scoped window.
- **Selection:**
  - When `applySelection()` runs, move the probe to the bucket that contains `selectedT` (initially `peakT`) and redraw only the side panel. That is cheap and keeps "this sample → other days" in sync.
  - Clicking a bucket inside the report window calls `applySelection(snapT(bucketMid), null)`. Outside the window it only moves the probe.
- **Search:** when `searchSids` is non-null, also take the raw search text. Ring the history buckets whose `root_ma` contains it (case-insensitive). History has no SIDs.
- **Identity toggles / `decorateSidLabel()`:** not applicable (module-level aggregate).
- **Colour:**
  - Load mode is fixed (the sequential bins), independent of `#colorBy`.
  - Module mode uses a stable categorical colour, `hslToHex(strHash01(module) × 360, …)` with the template's `strHash01()`/`hslToHex()`. "Root not sampled" gets a grey hatch.
  - Do not reuse `oemColorForKey()` (wait-class semantics).
- **Incident brief:** `incidentBrief()` gets "## Recurrence (AWR history, N days)" with the generated sentences. Redacted: only "Similar blocking at the same time of day on k of N covered days" (no times, modules or weekdays).
- **Rendering:** plain SVG, as in the mockup. At 8–14 days it is ≤ 4k paths; at 31 days, merge consecutive buckets in the same colour bin and width step into one path. Use a single transparent overlay circle with polar inversion for hover and click. Read `--ink`, `--muted`, `--line` and `--card` via CSS variables in the SVG attributes, so theme switches need no redraw. ECharts polar charts cannot draw an Archimedean spiral with variable width.
- **Keys:** none needed (aggregates). The window outline is computed from `meta.beginTime` / `meta.endTime`.
- **Node 12 syntax:** no optional chaining or `??`.
- **Scale:** the payload is ≤ 40k entries (about 2–4 MB worst case, typically < 300 KB). The client does O(entries) bucketing into a `Float32Array(days × 288)` plus a dominant-module index. Probe stats are O(days × 5).

### Scale (dozens typical, ~200 max)
- **History is an aggregate, so concurrency does not add marks:** one arc per 5-min bucket per day (≤ 4,032 at 14 days, ≤ 8,928 at 31 days; merge equal-bin neighbours beyond ~4k). 200 concurrent waiters only change the bucket's value and colour bin (≥ 16 = top bin). Mockup: 708 SVG elements, 12 ms on `#stress`.
- **Many root modules → top-N + other** (shared rule 2): see the colour toggle above (≤ 8 extra colours + this report's identity colours, the rest one grey "other"; legend names every coloured module and counts the rest). Ranking by buckets dominated colours what is actually drawn; ranking by rows let the big report day's 20+ modules take every colour.
- **Convoys are one module** for free: the history groups by the root's module/action, so 40 short-lived per-sample roots of a hand-off chain (ORDERS_API/NEXT_ORDER_ID) are one series. Unsampled roots group by `[event · object]` (the mockup's `R.ma`), never by a guessed module, so 14 unrelated idle holders on APP.CUSTOMERS share one "not sampled · TX row lock · APP.CUSTOMERS" key rather than inventing identities.
- **Magnitude mismatch** (report day ≫ history): threshold cap `2 × maxOther` and the clipped report row in the side panel (above); the sentence states the ratio instead of hiding the earlier days.
- **Labels:** turn labels one per day (≤ 31), probe sentence ≤ 4 short paragraphs, module lists ≤ 3 names + "+N more". Callout text stays inside the 760 viewBox.
- **Verified** on `#stress` (sentence: "3 of 14 days: Mon 11 May, Mon 18 May, Thu 21 May (this report)", "Same dominant root module on all 3: PAYROLL_RUN/POST_LEDGER", "8.1×", "all on Mondays … this report's day is a Thursday") and on the demo (output unchanged), both colour modes, the weekly period, dark mode, 760 px.

### Edge cases
- **AWR retention shorter than N, purged snapshots or instance downtime:** days/buckets outside `snaps` are "no data" (dotted track), excluded from denominators, and said in the sentence ("on 3 of 6 days with AWR data").
- **RAC:** `blocked_s` and rows sum across instances. `peak` is the max per (inst, sample_id), so concurrent peaks on two nodes are not added together. The tooltip says "per instance".
- **CDB:** all containers, as in the window query. `con_id` is kept in the group, and the tooltip shows the PDB name when more than one is present.
- **Root not sampled** (idle in transaction): NULL module. In the fixture, SID 600 would appear as "root not sampled · TX row lock on APP.GL_BALANCE", not as MONTH_END/CLOSE_PERIOD. Recurrence should therefore also match on (event, object) when the module is NULL: use `root_ma ?? event+object` as the dominance key.
- **Cycles:** the `CYCLE` clause stops the walk. Attribute the row to the last non-cyclic hop and label it "cycle".
- **Jobs crossing midnight:** continuous on the spiral; the probe window wraps across days.
- **Report end mid-day:** a partial newest turn; later buckets are "no data". A report window older than the history begin is not shown in history (show a note).
- **Timezone/DST:** wall-clock mapping (above); label "DB time".
- **Very long N (31 days):** turn spacing ≈ 5 px, so the weekly mode or the side strip become the readable views. Clamp the stroke width to the spacing.
- **N = 0 or the query fails:** no panel. A history SQL error must not fail the report: catch it in PL/SQL and emit `"history":{"error":"…"}`.

### Tests
- Make the client logic pure: `historyModel(meta.history, meta)` → per-bucket arrays and coverage; `probeStats(model, b)` and `recurrenceSentence(stats)` return strings.
- **Harness** (`tests/report.test.cjs`, `renderReport({meta: {...meta, history}})`): add a synthetic `history` builder in `tests/fixtures.cjs`, with a daily 02:00 entry, weekday-only 12:00 entries, Monday 08:05 entries plus the report day, and one Saturday 22:30 entry.
  - Probe 02:00 → "on 14 of 14 days" and "A daily pattern".
  - Probe 12:00 → "Weekdays only: 9 of 9 weekdays, none of 4 weekend days" (the report day is not covered).
  - Probe 08:05 → "3 of 14" and "Earlier occurrences were all on Mondays".
  - Probe 22:30 → "Seen once (Sat …)".
  - A day removed from `snaps` → "no data", and the denominator drops by one.
  - A NULL `root_ma` → the "root not sampled" wording.
  - No `meta.history` → no `#histPanel` and the hint present.
  - `applySelection()` moves `#histProbe`.
  - Redacted `incidentBrief()` contains no times or modules.
  - Geometry: `inv(u(d, b))` round-trips for every bucket in both modes.
- **Packaging** (`tests/packaging`): `ASH_HISTORY_DAYS` validation (rejects `-1`, `8x`, `40`); the fake SQL*Plus receives the third argument; a meta containing `history` passes `split-protocol.awk` and assembly unchanged.
- **Live (DB host only):** `./demo/run_seed.sh`, then `ASH_HISTORY_DAYS=8 ./run_report.sh AUTO <begin> <end>`. The history should contain the seed window's buckets with TX/TM/UL events. The seeded roots sleep in `DBMS_LOCK.SLEEP` (an idle wait, not sampled), so expect mostly `root_ma = null` ("root not sampled"), with event + object identifying them. Any sampled root should show its seeded module (`ETL_LOAD/HOLD_ROW1`, `NIGHTLY_BATCH/CHAIN_ROOT`, `MAINT_REORG/LOCK_TABLE_EXCL`, `PRICING_SVC/HOLD_USER_LOCK`). Time the query, and compare the window's history rows with the detailed `data` row count; they should match up to the bucket edges.
- **Browser smoke:** the spiral is non-empty; hover shows a tooltip; a click moves the probe and changes the sentence; the period toggle renders the weekly spiral; no horizontal scroll at 390 px.

### Mockup notes
- **SIMULATED history:** 14 days ending on the fixture day (Thu 7 – Wed 20 May 2026), seeded mulberry32 per day. It contains:
  - business-hours noise (16 % of buckets, 1–9 rows);
  - a nightly NIGHTLY_BATCH/CHAIN_ROOT at 02:00 ± 5 min, peak avg 3–7.5;
  - a weekday REPORTING/BUILD_CUBE at 12:00 (read by other session);
  - the report's top root module (demo: MONTH_END/CLOSE_PERIOD; stress: PAYROLL_RUN/POST_LEDGER) on the two most recent Mondays before the report day, starting at the report's busiest bucket +1 / +0 (demo: Mon 11 May 08:10, peak 13; Mon 18 May 08:05, peak 19);
  - a one-off MAINT_REORG TM at 22:30 on the most recent Saturday (Sat 16 May in both datasets).
  The weekday story (Mondays + a Wednesday) is invented to exercise the sentence rules.
- **Real:** the report day's 08:00 and 08:05 buckets come from the fixture rows (08:03:10–08:09:40), grouped by the mockup's per-sample root. The 08:00 bucket holds only the fixture's 08:03:10+ rows, while a real history bucket would hold the whole 5 minutes.
- **Shortcuts NOT to copy:**
  - The root module comes from the fixture's `bMod` enrichment for SID 600. Real ASH would not have it, because 600 is never sampled; see "Root not sampled".
  - Simulated per-bucket `peak`.
  - No AWR gaps simulated.
  - Module colours borrowed from the mockup's root palette (identity colours of this report's top-10 roots; history-only modules take the remaining palette slots).
  - Report end hard-wired to the last fixture sample.
  - Probe default = the busiest report bucket (computed) instead of the bucket of `selectedT`.
  - The simulated recurring job adopts the report's top root module and its busiest bucket on the two most recent Mondays before the report day (and the TM one-off on the most recent Saturday), so the story stays coherent on any dataset; real history would of course be read, not made to match.
- **Open questions:**
  - Should N default to the AWR retention (query `DBA_HIST_WR_CONTROL`) when `ASH_HISTORY_DAYS=auto`?
  - Is the per-day strip plus sentence enough without the spiral (lower effort, no learning curve)?
  - Should recurrence also match on event + object (robust when the root is unsampled) rather than on module only?

---

## 17 · Hear the incident — the blocking window as a score you can play

![17 · Hear the incident](screenshots/m17.png)
![17 · Hear the incident with the stress dataset (≈210 concurrent)](screenshots/m17-stress.png)

**Question it answers.** Can you hear a pile-up building, and hear which holder is silently causing it, without looking at a chart?

**Verdict.** value ●○○ · effort ●●○ · wild ●●● — Do not ship in the report by default. At most, add an opt-in "Listen" button in a presentation mode. The serious version is a live NOC monitor outside this report (ambient alerting, accessibility).

**Mockup source.** [`src/m17-sonification.js`](src/m17-sonification.js)

### What it shows
- SVG score, viewBox 760 wide; height `64 + 32·bands + 6 + 34 + 6 + 30 + 6 + 22`, bands = voices + 1 when there is a remainder. Label column 0–200, plot x 200–746 on the shared sample-centred time scale; minute gridlines and ticks.
- Header: two legend lines (pitch mapping with example note names generated from the mapping itself; length/brightness/beat). Below them, a **dynamics row** (italic serif `pp p mf f ff`) with crescendo/decrescendo hairpins.
- **Voices**: one band per display unit (a root, or a handoff chain; see Scale), top 9 by blocked session-time, in impact order. Band fill = unit colour at 7%, plus faint staff lines at degrees 0/5/10 (C3/C4/C5). Each band label is a mute toggle: `◆ SID module/action` over `event · peak N`; for a handoff chain `⇄ OBJECT · K holders` over `event · H handoffs · peak N`; ellipsised to 26/34 chars.
- **Remainder band** ("+K more chains", only when chains were cut): a grey step-area of the sessions waiting in all smaller chains per sample, scaled to its own peak; label `murmur · ≈session-time · peak N`; per-sample tooltip with its top 4 chains. It is a mute toggle like a voice.
- **Pitch**: `deg(n) = min(13, round(2.5·log2(1 + n)))`, n = sessions held downstream at that sample. Degree → C-major pentatonic: `semis = 12·floor(d/5) + [0,2,4,7,9][d mod 5]`, `freq = 130.81·2^(semis/12)` (degree 0 = C3, 13 = G5). In the band, `y = top + 30 − 5 − d/13·20`. So 1 held ≈ G3, 3 ≈ C4, 15 ≈ C5, 40 ≈ G5.
- **Notes**: a run of consecutive samples with the same degree and no new waiters. A note restarts when the degree changes, any waiter joins (re-attack = audible growth), or, for a handoff chain, the holder changes (re-attack plus a 12 px ink tick at the note start: a convoy sounds like a stutter). Rect from the left edge of its first sample to the right edge of its last, height 7, rx 2. Fill = root colour with `fill-opacity = velocity`; 1 px root-colour stroke keeps soft notes visible in dark mode.
- **Velocity** = `0.32 + 0.68·min(1, joins/8)`. joins = waiters in the root's tree at i that were not in it at i−1. At the first sample of the window, joins = 0: already waiting is not growth.
- **Drone track**: per sample, the voices with `per[i] > 0` whose holder (a handoff chain: its current holder) is not observed in ASH, plus one grey share for such holders among the smaller chains. Mirrored stacked bars around a centre line, half-height ∝ `n/maxUnseen`, stacked in impact order, unit colour at 75%. It reads like a waveform that swells with the silent holders' hostages.
- **Percussion track**: `gone[i]` = waiters present at i−1 and absent at i, attributed to their unit at i−1. A **hit** needs ≥ 5 (`HIT`) gone from ONE unit (counted per real unit, not the merged remainder); its size is the sum over such units. Hit: an 8-point star at the sample boundary, radius `6 + 8·√(hit/maxHit)`; the "−N" labels go on top afterwards, biggest first, right of the star or else left, skipped if they would overlap. Otherwise a small muted tick (silent).
- **Dynamics**: total waiting per sample → `pp <4, p <10, mf <25, f <45, ff`. A marking goes where the level changes; a change within 3 samples of the previous marking replaces it (newest level wins). Hairpins are drawn when the gap is >10 px.
- **Playhead**: vertical line + triangle, 35% opacity at rest (sample 0). While playing it moves continuously (whole samples under `prefers-reduced-motion`). Notes under the playhead get a 1.8 px ink stroke. The status line shows `playing hh:mm:ss · W waiting · drone U · release −N`.
- **Controls**: "▶ play (sound)" / "■ stop", volume slider 0–1 (default 0.15), voices 6 / 9 / 12 (default 9; changing it stops audio and rebuilds the score), and a status line "≈11 s · audio starts only when you press play". Track labels are `role=button`, focusable, and toggle mute with click/Enter/Space (live, via the track's gain). Muted tracks drop to 25% opacity.
- **Tooltips**:
  - Notes: root, time span, samples, held range, note name and degree, joins → velocity (or "already waiting at window start"), stereo pan.
  - Drone columns: level and the unseen holders with their counts, plus the hedge.
  - Releases: count, departures by root, plus the hedge.

**Audio (WebAudio; created only inside the click handler).**
- Graph: master gain (= volume) → `DynamicsCompressor` → destination. `SPS = clamp(24/N, 0.05, 0.28)` s per sample, so 40 samples ≈ 11 s and 90 samples ≈ 24 s; `t0 = currentTime + 0.15`.
- Per-voice bus: gain (mute) → `StereoPanner` (`pan = −0.8 + 1.6·rank/(n−1)`, biggest root left; skipped if the API is missing) → master. Drone and percussion each get a centred bus.
- Note: triangle oscillator. Gain 0 at `ts`, linear to `peak` at +12 ms, `setTargetAtTime(0.6·peak, ts+20 ms, τ 0.12)`, `setTargetAtTime(0, te−60 ms, τ 0.02)`, stop at `te+0.12`. `peak = 0.16·vel·(0.55 + 0.45·log2(1+nMax)/log2(1+maxPeak))`.
- Drone: sawtooth C2 (65.41 Hz) + sine G2 (98 Hz) → lowpass 260 Hz → gain. Per sample: `setTargetAtTime(unseen ? 0.05 + 0.16·√(unseen/maxUnseen) : 0, t0+i·SPS, τ 0.06)`, fading out at the end.
- Release hit: 0.5 s white-noise buffer → lowpass 1400 Hz → gain from `amp` exponentially to 0.001 over 0.4 s. Plus a sine "thump" sweeping 150→45 Hz in 0.25 s at `0.9·amp`. `amp = 0.25 + 0.5·√(gone/maxGone)`.
- Remainder murmur: the release noise buffer, looped → band-pass 650 Hz, Q 0.7 → gain `setTargetAtTime(n ? 0.03 + 0.09·√(n/peak) : 0, t0+i·SPS, τ 0.05)` with n = sessions waiting in smaller chains; own bus panned +0.15.
- Stop: stop every source, `close()` the context, reset the playhead. Auto-stop at `N + 0.4` samples, and stop when the card scrolls out of view (`IntersectionObserver`).

### Data and derivation
- Fields: `t`, `inst`, `sid`, `serial`, `bInst`, `bSid`, `bSer`, `module`, `action`, `ev`, `bState`, `bObserved`, and for handoff detection `obj`, `curFile`, `curBlock`, `curRow`, `p1`, `p2`, `bObj`. **No change to `sql/20_emit_html.sql`.**
- Per sample t (from `allTs`), build the per-instant forest: waiterKey → blockerKey, a root walk with a cycle guard, and transitive membership. `renderTreePanel()` does this inline (`nodeMap`/`edgeMap`). Extract a shared pure helper, for example `forestAt(t)`, used by both this view and m13.
- Voice identity: the window-level `CHAIN.rootOf()`, so a voice never splits when the per-instant root flaps. `per[i]` = waiters at t whose `CHAIN.rootOf(waiterKey)` is the voice. Voice order = `blockedMs()` of the voice's rows, descending. Cap at 9 voices and merge the rest into the remainder murmur (see Scale) so the ear is not overloaded.
- "Not seen active" = no `bObserved` and no `bState` in any row naming that holder at t: the same evidence that makes `blockerActivity()` say "not observed / unknown". `bObserved` without a state is "observed, activity unknown" and does **not** drive the drone.
- joins / gone: set differences of waiter keys between consecutive `allTs` entries (per voice for joins; gone per unit at i−1, hit only when one unit loses ≥ 5).
- Constants worth exposing: `SPS` (tempo), `HIT` (5), the volume default, and the pitch multiplier (2.5). Keep the scale pentatonic.
- Evidence wording:
  - Drone: "held by holders not seen active in ASH — idle-in-transaction suspects, not proof".
  - Release: "N waiters gone since hh:mm:ss — consistent with COMMIT, ROLLBACK or a kill; not proof".
  - Legend: "beat = one 10 s sample". Rhythm reflects samples, not real timing, and sampled ≠ continuous.
  - Never present pitch as an exact count. Tooltips carry the numbers.

### Integration into `assets/template.html`
- Placement: no default panel. Add a "Listen (experimental)" `<details id="listenPanel">` under the key findings, collapsed, building nothing until opened. Ids: `#listenScore` (SVG host), `#listenPlay`, `#listenVol`, `#listenStatus`.
- Scope: `rebuildScope()` calls `listenRebuild()` after `CHAIN = buildChain()`. Any rebuild or `treeStopPlay()` also stops audio (stale schedule).
- Selection: clicking a note or a drone/percussion column calls `applySelection(t, CHAIN.rootOf(key))` (voice root for notes, `null` for global tracks). During playback, optionally move `selectedT` once per sample (throttled), behind a "follow" checkbox that is off by default. The tree re-render per sample is heavy.
- Search: when `searchSids` is non-null, dim voices with no matching member to 30% and pre-mute them for playback. "Hear only what I searched for" is the one genuinely useful filter.
- Identity toggles: band labels use `decorateSidLabel(rootKey)`; tooltips use `identityFor()`.
- Colour mode: voice colours stay root identity (same palette as the chain colours). `#colorBy` does not apply.
- Incident brief: `incidentBrief()` unchanged. The score is not evidence beyond what lanes show.
- Rendering: plain SVG (DOM), not ECharts. It is a static score with a moving line, cheap to draw and accessible (labels are buttons). Audio uses WebAudio only, with feature detection for `AudioContext`/`webkitAudioContext` and `createStereoPanner`. Never autoplay. Keep the default volume low and the stop button always visible.
- Keys: use `waiterKey()`/`blockerKey()`. Unresolved blocker serials (`…,?@t`) are sample-local: a root that is only known that way is its own voice per sample. Merge such voices into "other roots" instead of creating one voice per sample.
- Node 12 syntax: no optional chaining.
- Scale: see the next section. For 720+ samples the 24 s cap gives 0.05 s per sample, the floor; above ~200 samples aggregate to bins of k samples (held = max, joins = sum, gone = sum), decimate the drone/percussion SVG to one column per pixel, and schedule audio in chunks (look-ahead ~2 s with a timer) instead of creating thousands of oscillators up front.

### Scale (dozens typical, ~200 max)
- **115 roots cannot be 115 voices.** Voices are display units (shared rule, `scaleModel()` in the mockup, duplicated in m12/m13): a root, or a **handoff chain** = a resource (`resourceKey()`: TX row `obj+file/block/row`, other TX `obj+file/block`, TM `obj`, other enqueue lock id `p2`, buffer/gc `p1/p2`, library cache `bObj`) held by ≥ 3 distinct per-sample roots over the window. Top `cap` units by blocked session-time (setting 6 / **9** / 12) get a voice; if only one would be left over it gets one too.
- **Remainder:** every other chain feeds ONE "+K more chains" band and murmur (filtered noise, loudness ∝ √ of sessions waiting there). Nothing is dropped silently: the band shows the count per sample and its tooltip names the biggest chains; the drone keeps a grey share for unseen holders among them; percussion still counts their releases per chain.
- **Convoy = one voice:** the APP.ID_COUNTER convoy (40 holders, 44 holder changes on stress) is one band whose pitch follows the queue length; each holder change re-attacks the note with a tick. Re-parenting inside the chain is neither a join nor a release.
- **Percussion threshold per chain:** on stress, ≥ 5 waiters are gone somewhere in almost every sample (one-sample buffer-busy waits, abandonment), so a global threshold turned the track into constant noise. The hit now needs ≥ 5 gone from one unit, which leaves the real releases (DDL, payroll holder, cascade, UL, TM).
- **Tempo:** total duration ≤ 24 s (`SPS = clamp(24/N, 0.05, 0.28)`); the demo keeps 0.28 s/sample.
- **Budget, verified on `#stress`:** 9 voices + remainder (56 chains), 255 notes, ≈ 1.2k SVG nodes (demo 372), 255 note oscillators plus a few dozen sources for drone, hits and murmur scheduled up front; no console errors; checked at 1,100 and 760 px and in dark mode; label collisions avoided on the percussion row. Voice labels keep the 26/34-character ellipsis; tooltips carry the full text.

### Edge cases
- SID reuse / serial change: different keys. A new incarnation joining counts as a join; the old one counts as gone.
- Unknown blocker serial: see Keys. Never merge it with a known incarnation.
- RAC: pan and voices are unaffected; labels show `inst:SID` when more than one instance is in scope.
- Cycles: no true root. `CHAIN.rootOf()` breaks the cycle at window level; the voice is labelled with a ⟲ marker.
- Re-parenting across chains: a waiter moving between voices is a gone for one and a join for the other. It is not a release, so exclude re-parented keys from `gone`.
- Sparse/irregular cadence: a gap > 2×`SAMPLE_MS` between consecutive `allTs` entries ends every note (rest). Draw a break mark on the axis. Joins after a gap count normally.
- Mixed row weights: pitch uses session counts, so weights are irrelevant. Tooltips may add `blockedMs()` per note.
- Single-sample window: one chord. Play still works (0.28 s).
- Chains alive at window start/end: the first note is soft (joins = 0). No release hit at the end of the window: absence after the last sample is unknown, not a release.
- Empty scope: disable Play and show "nothing to play".

### Tests
- Keep the score model pure: `listenModel(rows)` → `{voices:[{key, notes:[{i0,i1,deg,vel,nMax}]}], unseen[], gone[], marks[]}`.
- Harness assertions (`tests/report.test.cjs`; the harness has no WebAudio, which must not throw at render):
  - `deg()` is monotonic and maps 1/3/15/40 → 3/5/10/13;
  - a fan-in growing every sample produces re-attacked notes with velocity > 0.32; a steady chain produces one note;
  - a window-start chain's first note has velocity 0.32;
  - a release of exactly 5 creates a hit and 4 does not;
  - an unobserved holder contributes to `unseen`, but `bObserved` without state and ON CPU do not;
  - mute toggling updates opacity and the `muted` set;
  - rendering with `AudioContext` undefined shows the fallback status text after clicking Play.
- Fixtures: reuse `fanIn` (6 joins at one sample) and `changing` (re-parenting must not count as a release). Add a 5-waiter mass release, an unobserved holder vs. an ON CPU holder, a sparse window with a gap, a FIFO handoff of one row between ≥ 3 sessions (one voice, re-attacks at holder changes, no hits), and two chains losing 3 each in one sample (ticks, no hit).
- Scale: with `cap = 2` and 4 roots, `listenModel` has 2 voices + a remainder band whose per-sample count equals the other two chains' sum.
- `tests/browser-smoke.cjs`: open `#listenPanel`, click Play, check the status changes to "playing …" and the playhead transform advances, click Stop, and check there are no page errors. No audio-content assertion; headless Chromium provides an `AudioContext`.

### Mockup notes
- All real fixture data; nothing simulated. 600 is the rising loud phrase from 08:05:10 (G4 → G5). 287 is a soft C4 note for the whole window. Releases: −6 at 08:07:40 and −34 at 08:08:10. The drone swells to 45 (600 + 287 + 330) at the peak. The demo has 9 roots and no handoff chain, so it renders as before the scale work.
- `#stress` (synthetic): the payroll holder is the rising top voice and the main drone; the ID_COUNTER convoy and two APP.EVENTS buffer-busy blocks stutter; the remainder murmur spikes around the payroll release.
- Shortcuts NOT to copy:
  - `inst:sid` keys; `scaleModel()` duplicated in three modules; unit colours by rank instead of shared rule 8.
  - Per-sample roots via `M.rootAt` instead of `CHAIN.rootOf`.
  - "Not seen active" from `M.activityAt()`, which ignores `bObserved`.
  - Roots ranked by row count, not `blockedMs()`.
  - Every oscillator scheduled up front (fine for 40 samples, not for 720).
  - `Math.random()` noise each play (harmless, but not deterministic).
- Open questions:
  - Is a fixed-duration replay better than a fixed tempo? Probably yes for long windows.
  - Should the live NOC variant live in this repo at all? It needs polling, which this read-only, offline report does not do.
  - Do users want per-voice timbre (instrument per wait class) in addition to pan? That risks overload.

---

## 18 · Kill simulator: an incident flight simulator for "what if we had killed it?"

![18 · Kill simulator](screenshots/m18.png)
![18 · Kill simulator with the stress dataset (≈210 concurrent)](screenshots/m18-stress.png)

**Question it answers.** If we had killed this holder at that moment, how much waiting would it really have saved? Or would the rollback and the queue behind it have made things worse?

**Verdict.** value ●●○ · effort ●●● · wild ●●● — Build it as an optional, collapsed "What-if (SIMULATED)" disclosure under the Key findings card, never open by default. If m09 is also built, this replaces m09's instant-relief what-if: with rollback = 0 and hold = 0 it reduces to the same number.

**Mockup source.** [`src/m18-kill-simulator.js`](src/m18-kill-simulator.js)

### What it shows
- **Controls** (one row each):
  - **Presets.** Computed buttons (Data step 8); the active one is outlined in accent. Demo: "Kill ◆600 at onset + 60 s" (hold = observed), "… same, 10 s hold (convoy)", "Kill ◆600 late, 60 s rollback" (k = 08:07:40), "Kill ◆287 at start", "Kill nothing". Stress adds "⇄ Hand-off chain: kill the holder at peak queue, no rollback". Any manual change clears the preset highlight.
  - **Holder.** A `<select>` with "— nobody —", then an optgroup "Top 12 root blockers by blocked session-time" (roots that are not part of a hand-off chain), an optgroup "Hand-off chains (one entry each)", and a disabled line "— K more holders (smaller roots, mid-chain): type in the search box —". Label: `◆sid module/action · N waiters · short event · ≈session-time`, plus "(mid-chain)" for non-roots; an unsampled holder shows `[event · object]` instead of a module. Holders whose waiters' dominant event is not `enq: …` or `library cache …` are listed but disabled: "(not a lock queue — not modelled)".
  - **Search** (`type=search`, "find SID / module"): replaces the list with up to 30 matches by SID or module/action (chains first), then "… +N more — refine the search". Members of a hand-off chain are listed but disabled: "(in a hand-off chain — pick the ⇄ entry)". The current choice always stays in the list.
  - **Kill time.** Range slider over the holder's blocking span (first..last sample index), showing `HH:MM:SS`. Dragging on the chart sets the same value, floored to a sample.
  - **Rollback.** Range 0–120 s, step 5, default 10 s.
  - **Hold per new holder.** `<select>` with 0, 1, 2, 5, **10 (default)**, 20 and 30 s. When the data supports it (Data step 7), an extra first option reads "≈0.3 s (observed: 34 cleared between two samples)".
- **Model line.** Always visible, small muted text: "Model (SIMULATED): ✕ kill → holder rolls back, locks still held → lock passes to waiters of the same resource in FIFO order (arrival = first observed sample, ties by SID) → each keeps it for the hold time, then hands on. Compatible lock modes go together; waiters that left early still leave; other chains unchanged." For a hand-off chain it switches to the chain model (Data step 9).
- **Readout** (HTML, above the chart). Headline: "≈ X blocked session-time saved" in green `#3c9a5f`, "≈ X added" in red `#d0453a`, or "no change"; "≥ X saved" when the observed queue was still blocking at window end. Sub-line: "SIMULATED estimate (rows × weight) · this queue observed: ≈ Y". Second line: queue size and resource ("40 on APP.GL_BALANCE row 14/61002/7", or "3 waiters on 3 different resources"), simulated "lock free" and "last hand-off done" times, and the observed release.
- **Warning box** (red border, 8% red fill) when net > 0. "⚠ Worse than not killing (in this model):" followed by generated reasons, joined with "; and":
  - rollback end ≥ observed release → "the R s rollback alone keeps the lock until T1, later than the observed release at T0";
  - last hand-off > observed release and hold > 0 → "the convoy (N waiters × h s hold, one at a time) runs until T2";
  - fallback → "the queue behind the killed session drains more slowly than the observed release".
  When the waiters want several different resources, a muted note instead: "No convoy: … all proceed when the rollback ends".
- **(a) Chart.** SVG step chart, sample-aligned steps (value at `t_i` held over `[t_i, t_i + cadence)`). Plot x 150–748; the left 0–140 holds a vertical legend. y = waiting sessions, linear, gridlines every 10 (20 above 60). Layers, bottom to top:
  1. "other chains (unchanged)": soft fill, `act − actQueue`.
  2. The killed holder's subtree, observed: root colour at 20%.
  3. Saved cells (`sim < act`): green at 55% between the two values.
  4. Added cells (`sim > act`): red hatch.
  5. Observed total: solid ink line, 1.3 px.
  6. SIMULATED total: dashed 5/3 ink line, 1.9 px, from the kill sample on.

  Also drawn: the kill marker (red 2 px vertical line, label "✕ kill ◆sid at T · rolls back R s", flipped left near the right edge); the rollback band `[tk, tk + R]` as a grey hatch; a dotted "observed release T" line; and a red-outlined "SIMULATED · ESTIMATE" badge top right.
  - **Beyond the window**, the x-axis extends (cap +90 samples) into a hatched zone, "after window end: simulated queue only", that draws only the queue's simulated count (other chains are unknown there). If the observed queue was still active at window end, those cells are a dashed outline: "not compared". **Hover:** observed and SIMULATED totals and queue counts, and Δ sessions × weight.
- **(b) Queue hand-off strip** ("the baton"), on the same x scale.
  - Row 0 is the killed holder: hatched bar `[tk, tk + R]`, labelled "✕ sid rolls back" in red.
  - Then one row per affected waiter, sorted by grant time, then depth, then SID. Row height = `clamp(150/(n+1), 3.4, 13)`.
  - Each waiter row draws:
    - observed wait: root colour at 16%, `[first, last + cadence)`;
    - simulated wait: root colour at 90%, half height, `[first, grant)`;
    - simulated hold: ink block `[grant, grant + h]`, min 2.2 px wide;
    - a thin elbow connector from the previous hold's end (same queue) to this grant, which makes the staircase;
    - "×" where a waiter leaves without the lock.
  - Labels: every row when row height ≥ 10, else the first and last rows plus "⋮ N more, FIFO order", pushed apart to ≥ 11 px with tiny leaders.
  - **More than 48 queued waiters → cumulative-flow bands** instead of rows (see Scale): one band per queue (the largest top-level queue at up to 120 px, then the 2 largest other queues with ≥ 3 members at 48 px), "+K more queues further down the chain (M waiters)" for the rest. In each band, x = time, y = cumulative count: ink line = arrivals (first observed sample), dashed muted line = observed exits (last sample + cadence), solid ink line = SIMULATED exits (grant or give-up). The faint fill between arrivals and observed exits is the observed queue; the 55 % fill between arrivals and simulated exits is the SIMULATED queue, clipped to t ≥ kill (before it both worlds are equal). A red line marks the kill. Hover: "arrived a · left (observed) o → queue a−o; SIMULATED: left s → queue a−s". Footer: "baton: ✕600 → rollback until T → 601 → 604 → 607 → … → 640 (last grant T)" (or "(all at once)"), plus "· k leave without the lock". Row tooltip: resource, requested mode, observed wait span, and "gets the lock T, holds h s" or "leaves at T without the lock (left early in reality → assumed to give up on its own)".

### Data and derivation
- **Fields used:** `t`/`_tms`, keys via `waiterKey()`/`blockerKey()`, `ev`, `p1`, `p2`, `p3` (via `enqInfo()`: type, requested `mode`, resource), `obj`, `curFile`, `curBlock`, `curRow`, `module`/`action` (labels), `sampleWeightMs()`. **No change to `sql/20_emit_html.sql`.**
- **Algorithm** (scope = current `data`; `T` = `allTs`; kill index k, kill time `tk = T[k]`, rollback R, hold h):
  1. **Presence.** For each waiter key, sort its observed sample indices: `first`, `last`.
  2. **Holders.** All blocker keys with their blocked-row count, span and dominant waiter event. Killable when the dominant event matches `/^enq: |library cache/`. Buffer busy, gc, read-by-other, latch and mutex waits are not queues: disable them.
  3. **Resource key.** Waiters only queue together when they want the same thing:
     - TX row lock: `obj|curFile/curBlock/curRow`;
     - TM: `tm|p2`;
     - `enq: TX - allocate ITL entry`: `itl|curFile/curBlock`;
     - library cache: `lib|` + holder object (`bObj`, else `obj`), the shared `resourceKey()` rule;
     - otherwise: `ev|p1/p2`.
     Requested mode comes from `enqInfo().mode` (non-enqueue waits are treated as 6 = X). The compatibility matrix `COMPAT`, as in the mockup: 1 with all; 2 with 1–5; 3 with 1–3; 4 with 1, 2, 4; 5 with 1, 2; 6 with 1.
  4. **Release cascade** `release(X, free, depth)`, starting at `release(H, tk + R, 0)`. If H is itself a waiter, its own waiting ends at tk.
     - Children of X: waiters whose row at some sample ≥ k names X, taking the first such row, and skipping keys already scheduled (this is also the cycle guard; depth cap 12).
     - Group them by resource key. In each queue, sort FIFO by `first`, then SID. `qLast` = max `last` in the queue; observed release = `T[qLast + 1]` if `qLast` is not the last sample.
     - `cur = free`. Repeat:
       - `g = max(cur, arrival(next))`;
       - batch the next waiters that arrived by g and are mode-compatible with every batch member;
       - **gave up:** a member with `last < qLast` left before the queue did, so it is assumed to have timed out or cancelled. If `T[last] + cadence ≤ g`, it leaves at that time without the lock.
       - **granted:** everyone else waits until g, holds until `g + h`, and recursively `release(member, g + h, depth + 1)`;
       - if anyone was granted, `cur = g + h`.
  5. **Simulated counts per sample i.** Unaffected keys use observed presence. An affected key counts as observed for `i ≤ k`, and for `i > k` it counts while `first ≤ i` and `T_i < end(key)`. Extend the sample grid past the window at `SAMPLE_MS` (cap 90) to cover the last grant + h.
  6. **Net.**
     - In window: `Σ_{i<N} (simQ_i − actQ_i) × w`.
     - Tail: `Σ_{i≥N} simQ_i × w`.
     - `net = inWindow + tail`, unless the observed queue is still present at the last sample. Then `net = inWindow`: the saving is a lower bound ("≥") and the tail is "not compared".
     - w = the waiter's mean `sampleWeightMs()` of its observed rows (fallback `SAMPLE_MS`). The mockup uses 10 s.
  7. **Observed hold calibration** (offered, never silently applied). For the holder's largest mode-6 queue, count the members whose `last == qLast`, where `qLast` is not the window end. If ≥ 3, offer `hold ≈ max(0.1, round1(SAMPLE_MS / count))`: "observed: N cleared between two samples". Wording: "if they took the row one at a time, each held it ≲ X s". (Stress: 101 cleared → ≈ 0.1 s.)
  8. **Generated presets** (killable roots ranked by blocked session-time, hand-off-chain members excluded):
     - top root at `first + 60 s` (in samples, clamped to its span), observed hold if available;
     - the same at 10 s hold;
     - the same root at `qLast − 2` (calibration's queue end, else `last − 2`) with 60 s rollback;
     - contrast: the first root among the top 12 whose direct waiters want ≥ 2 different resources, else the second root, at its first sample;
     - if a killable hand-off chain exists: "⇄ Hand-off chain: kill the holder at peak queue, no rollback" (k = the chain's sample with the longest queue);
     - "Kill nothing".
  9. **Hand-off chain (convoy) model.** A chain = a `roleGroups()` group with ≥ 2 members, one holder at a time and ≥ 2 observed hand-offs (a waiter whose blocker at t−1 and t are consecutive members). It is ONE select entry; killing it means killing *the holder of the moment* X at k.
     - Queue = direct waiters of any member, per sample; runs = contiguous presence of a waiter in that queue (it re-parents but stays queued).
     - `th` = the first sample after k whose holder ≠ X (observed next hand-off), or the queue's end + cadence. The row is free at `tk + R` instead of `th`, so δ = `tk + R − th`.
     - Every run whose observed exit `e = T[last] + cadence` is ≥ `th` exits at `max(arrival, e + δ)`; earlier runs are unchanged. Simulated counts and net as in steps 5–6.
     - The FIFO cascade is NOT used: the next session in line takes the row and the chain continues. Readout: "A convoy is a queue, not a culprit. At best the kill saves one hand-off's remaining hold for each queued session (here ≈ 11m 40s of the chain's ≈ 6h 38m of queueing) … only removing the hot spot (the shared row) ends it." With δ > 0 the red warning says the rollback holds the row past the observed hand-off and the whole queue waits that much longer.
- **Settings:** rollback range/default (0–120 / 10 s), hold choices/default (10 s), tail cap (90 samples), the calibration threshold (≥ 3 cleared), the killable-event regex, top-N holders (12), search cap (30), row cap before bands (48), bands shown (3).
- **Evidence wording (required).**
  - "SIMULATED" in the chart badge, strip title and model line, plus "estimate" next to every session-time number.
  - Never phrase it as advice to kill.
  - Arrival = first *observed* sample, and order inside one sample is unknown.
  - "Released between two samples" is consistent with COMMIT/ROLLBACK/kill, not proof.
  - `TIME_WAITED` is not used for arrival order, because it is only filled on the last sample of a wait.
  - The footnote must say:
    - enqueue hand-off is not strictly FIFO for every lock type, and TX waiters re-queue on the new holder's transaction;
    - rollback can take longer than the transaction did, and keeps the locks until it ends;
    - killed applications retry and batch jobs rerun;
    - waiters that left early are assumed to have given up on their own.

### Integration into `assets/template.html`
- **Placement.** `<details id="killSim"><summary>What-if: kill simulator (SIMULATED)</summary>` at the end of the Key findings card, after `renderSummary()`'s SQL box. Inside:
  - `#ksPresets`, `<select id="ksHolder">`, `<input type="range" id="ksKill">`, `<input type="range" id="ksRollback">`, `<select id="ksHold">`;
  - `#ksModel`, `#ksReadout`, `#chart-killsim` (chart), `#ksStrip` (strip).
  Render lazily on the first `toggle` open, and re-render on control changes.
- **Scope.** `rebuildScope()` resets the simulator (precomputed presence, holders and resource queues are per-scope caches; invalidate them alongside `CHAIN`). Filters can remove waiters from a queue. When a filter is active, show "queue = scoped waiters only".
- **Selection.**
  - On open, the default holder is `selectedRoot` if killable (its ⇄ chain entry if it belongs to a hand-off chain), else the top killable root by `blockedMs()`.
  - The default kill time is `snapT(selectedT)` clamped to the holder span.
  - A click without drag on the chart → `applySelection(snapT(t), CHAIN.rootOf(H))`. A drag only moves the kill marker and never touches the global selection.
  - Draw `selectedT` as a thin marker. Do not call `refreshLanesSelection()` from slider moves.
- **Search.** Ring strip rows whose key is in `searchSids`.
- **Identity.** Strip labels and select options via `decorateSidLabel()` / `identityFor()`.
- **Colour.** Root identity colour for the queue (the same root→colour map as other root views). `#colorBy` does not apply. The saved/added green/red are fixed literals.
- **Incident brief.** Do not export simulations. At most, non-redacted `incidentBrief()` adds one line "What-if run (SIMULATED): kill X at T, R s rollback, h s hold → ≈ Δ (estimate)", and only if the user ran one. Redacted: nothing.
- **Reuse:** `enqInfo()` (mode/type), `ENQ_MODE` (labels), `CHAIN` (`rootOf`, `parentOf`), `allTs`, `snapT()`, `SAMPLE_MS`, `sampleWeightMs()`, `blockedMs()`, `waiterKey()`/`blockerKey()`, `fmtTs()`, `fmtDur()`, `escapeHtml()`, `decorateSidLabel()`.
- **Rendering.** The chart can be ECharts: a `custom` series for the step bands and delta cells, two `line` series with `step: 'start'`, a `markLine` for kill/release, and a `markArea` for rollback and after-window; drag via `getZr()` + `convertFromPixel()`. The strip is simpler as plain SVG/DOM (≤ 48 rows with elbow connectors, else ≤ 3 cumulative-flow bands of a few paths each). Put the HTML readout in the DOM so text wraps.
- **Keys.** Template keys (instance + SID + serial). Unresolved blocker serials (sample-local `…,?@t`) cannot be one killable session across samples. List them grouped by address with "serial unknown", disabled.
- **Syntax.** Node 12 syntax.
- **Scale.**
  - Precompute presence, rows-by-holder and the hand-off chains once per scope: O(rows). Calibration is memoised per holder.
  - A run touches only the holder's subtree, O(n log n) in queue size, so slider moves are interactive at the 100k-row guard.
  - Strip: rows ≤ 48, else cumulative-flow bands (Scale section); the readout is always exact.
  - Tail cap 90 samples. At 720+ samples the chart stays one path per layer (the per-sample delta cells can become one path per sign).

### Scale (dozens typical, ~200 max)
- **Holder list:** never one option per blocker. Top 12 roots by blocked session-time (hand-off-chain members excluded), one entry per hand-off chain, then a disabled "K more holders: type in the search box" line; search shows ≤ 30 matches + "+N more". Stress: 15 options instead of ~250.
- **Convoys / hand-offs are one thing** (shared rule 3): the stress ID-counter row (40 ORDERS_API/NEXT_ORDER_ID sessions, a new holder every 1–2 samples, every waiter re-parenting) is one entry "⇄ hand-off chain ORDERS_API/NEXT_ORDER_ID · 40 holders · TX row lock on APP.ID_COUNTER row 9/2201/0", simulated with the shift model (Data step 9), never with the FIFO cascade (which would credit one short-lived holder with the whole convoy's waiting). Its strip is one cumulative-flow band ("79 queue visits") with observed hand-off ticks (ink) and simulated ones (green if earlier, red if later) above it.
- **Big queues:** > 48 affected waiters switch the baton strip to cumulative-flow bands (≤ 3 bands, the rest summarised in one line). A 150-waiter single-row queue reads as two staircases: arrivals rising over minutes, simulated exits jumping at the grant time (or a slow staircase with a 10 s hold). Rows mode (and its "⋮ N more" labels) is unchanged for ≤ 48, so the demo looks as before.
- **Labels:** strip labels only for the first/last row or per band (clipped to 26 chars, tooltip has the rest); chart y grid every 50 above 150; minute labels thinned to ≥ 34 px.
- **Budget:** stress 212 SVG elements and 13 ms for the default preset (FIFO run over 175 waiters on 8 resources); every preset < 20 ms in the mockup.
- **Verified on `#stress`** (preset results): ◆100 PAYROLL_RUN at onset + 60 s with observed ≈ 0.1 s hold → ≈ 9h 33m saved; same with 10 s hold → ≈ 1h 22m added; late + 60 s rollback → ≈ 1h 11m added (warning); ◆1289 NIGHTLY_BATCH/STEP_A at start → ≥ 2h 16m saved (depth-5 cascade, 10 rows); hand-off chain, no rollback → ≈ 11m 40s saved of ≈ 6h 38m; the same with 60 s rollback → ≈ 58m added (warning). The demo presets give the same numbers as before.

### Edge cases
- **SID reuse.** A different serial is a different holder or waiter. Never merge.
- **Unknown blocker serial.** Disabled in the holder list (see Keys). Their waiters still appear in "other chains".
- **RAC.** Keys include the instance. A cross-instance TX queue is one resource: the resource key has no instance part. Grant order across instances is even less FIFO, so add "(RAC: grant order across instances unknown)" when a queue spans instances.
- **Cycles.** Handled by the "already scheduled" set and the depth cap. A cycle member killed breaks the cycle in the simulation; say so in the readout.
- **Re-parenting.** A waiter is assigned to the first holder it names at or after k. Later observed re-parenting is ignored in the simulation; flag "observed parents changed after the kill time" if any child changes parent later. Systematic re-parenting between same-role holders is a hand-off chain and uses the chain model instead (Data step 9).
- **Mid-chain holder.** Killing it also ends its own wait on its parent at tk. Its parent's queue then simply loses a member.
- **Sparse or irregular cadence.** Arrival = first observed sample. Simulated counts are evaluated at `allTs` in-window and at `SAMPLE_MS` steps beyond it. A gap > `episodeGapMs` inside a waiter's presence: treat each run as a separate arrival.
- **Mixed weights.** Use per-waiter weights (Data step 6).
- **Window edges.** Chains alive at window start have an unknown arrival order ("arrival before window start; order by SID"). Chains alive at window end give a lower bound ("≥"), with the tail not compared.
- **Single-sample window:** tail only, so "not enough observations to compare". **Empty scope:** hide the disclosure. **"Kill nothing":** sim = observed, Δ 0.

### Tests
- **Fixture `convoy`** in `tests/fixtures.cjs`:
  - samples t = 0, 10, 20, 30, 40;
  - holder `1:10,100`; waiters sid 20–25 (serials 200–205) on one row (default `curFile/curBlock/curRow`, `p1 = 1415053318`, mode 6) at t = 0, 10, 20 only;
  - an unrelated pair `80 → 70` at every t, so the window runs to 40.
  Assertions (on `#ksReadout` text and the chart payload):
  - k = 0, R = 0, h = 0 → saved = 2 samples × 6 × 10 s = **120 s**; the strip footer says "(all at once)".
  - k = 0, R = 0, h = 10 → grants at 0/10/…/50 (FIFO by SID); simulated queue counts 4, 3, 2, 1 at t = 10…40 vs observed 6, 6, 0, 0 → net **−20 s** (≈ 20 s saved).
  - k = 1 (t = 10), R = 30 s, h = 0 → lock free at 40, observed release at 30 → net **+60 s**. The warning contains "rollback alone keeps the lock until" and "later than the observed release".
- **Fixture `splitRows`:** the same holder, 3 waiters on 3 different `curRow` → all granted at `tk + R`, and the readout says "3 different resources" with no warning.
- **Mode batching:** two TM waiters with `p1` mode 3 (SX) → granted together.
- **Gave up:** one waiter with `last < qLast` → "leave without the lock" and no hold block.
- **Calibration:** `convoy` with all 6 cleared together → the hold select offers "≈1.7 s (observed: 6 cleared…)". `fixtures.fanIn` (active at window end) → no observed option.
- **Hand-off chain:** new fixture `handoff` (4 same-module holders take turns on one row, one per sample, 5 waiters re-parent each time) → the select shows one ⇄ entry and its members disabled; R = 0 at the first hand-off → net = −(queue × cadence) and the readout contains "A convoy is a queue, not a culprit"; R = 30 s → net > 0 and the warning.
- **Caps:** a fixture with 20 roots → 12 in the default list + the "type in the search box" line; searching a SID outside the top 12 lists it. A queue of 60 waiters → the strip renders bands (no per-waiter rows) and the "+K more queues" line when > 3 queues.
- **Holder list:** a `buffer busy waits` holder is disabled; an unknown-serial holder is disabled.
- **Scope:** filtering a module out of the queue changes the queue size; `rebuildScope()` resets the controls.
- **Browser smoke** (`tests/browser-smoke.cjs`): the disclosure opens, presets switch and the headline changes sign between preset 1 and 2, dragging moves the marker, no overflow at 390 px, no page errors.

### Mockup notes
- **Data.** Real fixture data drives everything up to the kill. Everything after the kill is the simulation.
- **Fixture-derived numbers** (preset 1: ≈ 1h 2m saved; 10 s hold: ≈ 40 m added; late kill + 60 s rollback: ≈ 22 m 30 s added; ◆287 at start: ≥ 19 m 30 s saved). Break-even for ◆600 with 0.3 s hold: before ≈ 08:07:50 with a 10 s rollback, before ≈ 08:07:00 with 60 s. With a 10 s hold, no kill time helps. These are mockup outputs, not facts about Oracle.
- **The fixture's `tw` is filled on every sample** (synthetic). Real ASH fills `TIME_WAITED` only on the last sample of a wait, so the mockup ignores it on purpose.
- **Shortcuts that must not be copied:** `inst:sid` keys; a fixed 10 s weight; `M.T[0] + i × STEP` as the extended grid (assumes regular cadence); `p1 % 65536` mode decoding instead of `enqInfo()`; the local hand-off-chain detector (use the shared `roleGroups()`); the native `<select>` + search (a combobox with keyboard filtering is better). The holder's own activity is not part of the model. Presets are computed (no SIDs or times from the fixture).
- **Open questions:** Should hold time default to the observed calibration when available? (Mockup: only presets use it; the default stays 10 s per the brief.) Should the model include a retry (a killed app re-taking the lock after N s)? Is a forensic report the right home, or does this belong in a training/runbook mode?

---

## 19 · Metro map of the incident — chains as transit lines

![19 · Metro map of the incident](screenshots/m19.png)
![19 · Metro map with the stress dataset (≈210 concurrent)](screenshots/m19-stress.png)

**Question it answers.** Can the whole incident fit on one slide for people who will never open the Gantt? It should show which tables were congested, which chain was the big one, where it branched, and how each chain ended.

**Verdict.** value ●●○ · effort ●●● · wild ●●●. Presentation mode only: an "Incident map" overlay with SVG export, for reviews and executive summaries. It is not an investigation view.

**Mockup source.** [`src/m19-metro-map.js`](src/m19-metro-map.js)

### What it shows
- **Lines.** One metro line per root chain, or per **convoy** (a hand-off chain: one line, a thin card-coloured tie across it at every holder change), in the chain identity colour, running left → right along a **schematic** time axis.
  - Width is stepped by sessions held: 1 → 3.5 px, 2–3 → 5.5, 4–9 → 8, 10–29 → 11, 30+ → 14 (`WSTEP`).
  - Width changes at sample boundaries. Butt-capped segments make the steps visible.
  - Each line has a `var(--m-card)` casing 3 px wider, so crossings and parallel lines separate.
- **Corridors.** A corridor is one pale band (`--m-soft`, pill-shaped) per contended object, holding its lines on parallel tracks 10 px apart.
  - In the left margin: the object name (bold) and `N lines · dominant event`, or `N lines + K small · event` when the corridor has a bundle.
  - Corridors are ordered by total samples: GL_BALANCE, ORDERS, EVENTS_LOG, PRICE_LIST, FACT_SALES. Beyond 6 corridors the rest share one **other objects** corridor (`5 objects · 4 lines + …`, hover lists the objects).
- **Other-lines bundle.** A corridor's folded chains share one thin grey dashed line (2.5 px, `MINOR_GREY`, dash `6 2.5`) on the outer bottom track, drawn wherever any of them is active (gaps ≤ 3 samples bridged). Hover: count, blips, session-time, peak, the 5 largest folded chains.
- **Octilinear spurs.** A line starts at its **onset station** on the corridor's edge, 9 px outside the band. It runs 6 px horizontally, then 45° (dx = dy) onto its track.
  - At the end it leaves on a 45° spur to a **terminus**: a 5 px bar perpendicular to the line, at last-seen time.
  - Lines already running at window start begin at the left edge with ◂. Lines still running at the end run to the right edge with ▸.
  - All bends are 0° or 45°, with round joins.
- **Stations.**
  - Regular: a white dot (card fill) with an ink ring, r ≈ min(w/2, 5) + 1.6 on the line, r 4.8 at the onset.
  - **Interchange:** a capsule with a 2.6 px ink stroke spanning the main track and the cascade branch track. The 271 capsule starts the thin branch that carries ◆49's depth-2 waiter (305).
  - The branch merges back into the main track with a 45° jog just before the exit spur.
- **Station labels.** Bold sans line 1 (10.5 px) plus muted line 2 (9.5 px), with a card-coloured halo (`paint-order: stroke`).
  - Identity labels are coloured with the line colour nudged 28 % toward ink (`color-mix`) for contrast in both themes.
  - Labels use module only (`◆600 MONTH_END`). The legend carries module/action.

  | Station | Line 1 | Line 2 |
  |---|---|---|
  | onset | `◆sid MODULE` | `opens hh:mm:ss · +k <short event>` |
  | rush | `rush +k` | time |
  | peak | `peak n held` | time |
  | early leavers | `−n left early` | `hh:mm:ss · timeout/cancel?`, or `K waves hh:mm–hh:mm · timeout/cancel?` when merged |
  | hand-offs (convoy) | `⇄ 44 hand-offs` | `40 holders · 08:02–08:13` |
  | interchange | `271 interchange` | `hh:mm:ss · waits on ◆49, blocks 305` (more than 3 → `blocks N sessions`) |
  | terminus, ≥ 5 | `−34 released in one sample` | `last seen hh:mm:ss · holder never seen active` (major lines) or `· COMMIT/ROLLBACK/kill?` |
  | terminus, small | `◆150 −2 released` | `last seen hh:mm:ss` |
  | still running | `◆500 still running` | `n held at hh:mm:ss ▸` |

  A line alive at both window edges (◆287) gets its identity on the right-hand label: `all window · 3 held at …`. A convoy's identity label is `⇄ convoy · 40 holders`.
- **Decor.**
  - A **title cartouche**: ink-bordered card with a ◆ roundel. It shows the DB name, date, window, `9 lines · 5 corridors · 57 waiting sessions`, and widens to fit the subtitle.
  - A **rush hour** marker: dashed vertical at the peak sample, labelled `rush hour · 56 waiting at 08:06:40`.
  - A **time river**: pale-blue band (`#d3e6f4` light / `#1c3447` dark) with minute ticks mapped through the schematic x. The uneven tick spacing exposes the compression. A one-line "Not to scale …" note sits under it.
  - A **legend box**: "Lines" (2 columns, ≥ 5 rows, swatch thickness ∝ max width, names truncated to fit) and "Symbols" (station, interchange, terminus, ◂/▸, width classes, plus convoy ties and the grey bundle when present). The cartouche adds `(+52 small chains in grey bundles)`.
- **Interactions.**
  - Hover a **station** (marker or label) for evidence text.
  - Hover a **line** to highlight it (drop-shadow) and show a tooltip: root, user, corridor, event, first → last seen, peak, sessions, est. session-time, holder-activity histogram, idle-in-transaction flag.
  - The `Time axis: Schematic | To scale` toggle re-renders with a linear x.

### Data and derivation
- **Fields used:** `t`, waiter and blocker keys, `ev`, `obj`, `module/action`, `user`, `bState/bEv` (holder activity). **No emitter change.**
- **Per line** (display unit: a convoy, or a root that is not a convoy holder; one pass over rows, each row charged to its per-sample root's unit):
  - `per[i]` = transitive waiters at sample i.
  - `branchPer[i]` = members whose parent ≠ R.
  - `main = per − branchPer`.
  - `joins[i]` = members first seen at i; `leaves[i]` = members whose last seen in this unit is i−1 **and that are not waiting at all at i** (re-parented ≠ released: the stress payroll terminus reads −101, not −132).
  - `cascade` = first i with `branchPer > 0`; `bLast` = last such i; `mid` = the parent of those members (271).
  - `idle` = holder unseen (unknown activity) in > 80 % of ≥ 6 involved samples (roots only; a convoy's holders rotate).
  - `blip` = not a convoy, peak ≤ 3 waiters and life ≤ 30 s: never a line of its own.
- **Corridor** = the chain's dominant `obj` (most rows). Order corridors by Σ samples.
- **Tracks.** Lines in a corridor are sorted by onset, then samples. The first line takes track 0; the next lines alternate above (−1, −2, …) and below (+1, …).
  - A line with a cascade takes two adjacent tracks, with the branch on the **inner** side.
  - No track reuse (with ≤ 4 lines per corridor it is not needed). A bundle takes the track below the outermost one.
- **Entry and exit side.** At the onset (or last) sample, count the other active tracks (including branch tracks) between this track and each edge, and pick the side with fewer crossings.
  - Ties go outward (by track sign).
  - The centre line enters at the top and leaves at the bottom (a "Z").
  - The fixture has zero crossings.
- **Stations:**
  - onset at `first` (origin ◂ if alive at the first sample);
  - **rush** = argmax `joins` after the onset, if ≥ max(5, 0.2 × peak);
  - **peak** = the first sample with `per = peak`, if peak ≥ 10 and it is neither onset nor rush;
  - **early leavers** = samples where `leaves ≥ 3` while the line continues, **merged into one station per line** at the biggest wave (n = total, K waves, first–last); not for convoys;
  - **hand-offs** (convoys only) at the middle hand-off sample;
  - **interchange** at `cascade`;
  - **terminus** at `last`, if `last < N−1`, with n = `leaves[last+1]`;
  - otherwise **still running**.
- **Schematic x.**
  - Keys = every station sample plus the first and last sample.
  - The gap between consecutive keys gets a width ∝ √Δ (∝ Δ "to scale"), normalised to `[X0, X1] = [122, 704]`. x is piecewise linear between keys, and minute ticks use the same mapping.
- **Vertical layout.** Label zone `LZ = 58` px between corridors.
  - Band = tracks ± (maxWidth/2 + 5); portals 9 px outside the band.
- **Label placement.** Greedy and deterministic.
  - Order: the biggest line's labels first, then identity labels (onset / still-running, or terminus for lines alive at start), then interchange, termini, and the rest.
  - Candidates:
    - preferred side (onset: entry side, terminus: exit side, peak: below, others: above), then the other side;
    - outward offsets 0 / 12 / 24 / 40 px;
    - x anchors centred, left-aligned, right-aligned, ±24 and ±60 px beyond;
    - for portal stations, beside-left and beside-right, tried first.
  - Obstacles are **text** (corridor names, the rush-hour label, already-placed labels) or **graphics** (bands, station markers, spur boxes, interchange areas).
  - Take the first free box; otherwise the box with the least graphic overlap and **no text overlap**; if none exists the label is left off (tooltip only) and a note under the time river says `N station labels left off …`. Offset labels get a dashed leader.
- **Settings to expose:** width classes; rush/leave thresholds; `CORR_CAP` (6), `LINES_PER_CORR` (4), `LINES_MAX` (12), blip limits (3 waiters, 30 s); schematic exponent (0.5).
- **Evidence wording:**
  - "opens" = first observed in scope.
  - The terminus is "last seen", never "ended".
  - "−N released in one sample" plus "COMMIT/ROLLBACK/kill?" (tooltip: "consistent with …, not proof").
  - "left early · timeout/cancel?".
  - "holder never seen active" (tooltip: "idle-in-transaction suspect").
  - The on-map note "Not to scale".
  - Session-time in tooltips via `blockedMs()`. Line widths are distinct-session counts, not weights.

### Integration into `assets/template.html`
- **Placement.** An "Incident map" button in the Key findings card (`.summary`, next to `#findings`) opens a full-screen overlay. Reuse the tree's full-screen pattern (`#treeFull`, `requestFullscreen`, `.tree-overlay`/`.tree-fs`) with an `#metroPanel` section.
  - Add an "Export SVG" button: serialise the `<svg>` with inline styles and download it via Blob, as `incidentBrief()` does.
  - Optionally embed the SVG (or a link note) in the full brief.
- **Model / render split.** `buildMetro(rows)` is pure: lines, corridors, tracks, stations and key times. `renderMetro()` builds an SVG string into `innerHTML`.
  - The harness has no `createElementNS` or text measurement, so label widths need a char-width estimate in tests.
- **Scope.** Rebuild in `rebuildScope()`. Filters and the selected episode define the map. For multi-episode scope, use `makeEpisodes()` to compress the gaps between episodes hardest, and draw a "≈" break on the river.
- **Selection.**
  - Station click → close the overlay, then `applySelection(snapT(t), CHAIN.rootOf(rootKey))`. For a terminus, use the last observed sample.
  - Line click → the same call at the line's peak sample.
  - While open, highlight the line equal to `selectedRoot`.
- **Search.** `searchSids` dims lines with no matching member to 0.25 and rings matching stations.
- **Identity.** Station identity text comes from `identityFor()` (module). Honour `#idToggles` for the legend names via `decorateSidLabel()`.
- **Colour.** Line colour = chain identity. Add the same categorical root palette proposed for other chain views. `#colorBy` does not apply; event colours (`oemColorForKey()`) can tint the terminus bar or station ring if wanted.
- **Reuse:**
  - `CHAIN` (`rootOf`, `groups`, `parentOf`) for membership and depth (branch = `sidInfo.depth ≥ 2`).
  - `allTs`, `snapT()`, `sessAtT`, `peakT` (rush-hour marker), `SAMPLE_MS`.
  - `blockerActivity()` (the idle flag: count `'not observed / unknown'` only).
  - `blockedMs()`, `makeEpisodes()`, `rootCauseHint()` (one line in the line tooltip), `enqInfo()` (TM object id as a fallback corridor key when `obj` is missing).
- **Rendering approach.** Hand-built SVG, not ECharts. Octilinear paths, casings, capsules and the label placer need full geometric control, and the result must export as a clean vector.
- **Keys.** The mockup keys by `inst:sid`. Use `waiterKey()`/`blockerKey()`. Unresolved blocker serials must not split a line: membership comes from window-level `CHAIN`.
- **Node 12 syntax** in the script. In CSS, set the `color-mix()` fill after a plain-colour fallback, as the mockup does.
- **Scale:** see the next section.

### Scale (dozens typical, ~200 max)

Verified on `#stress` (peak 214 waiting, 474 waiters, 115 roots, 40-holder and 14-holder convoys, depth-5 chain, cycle, 48 blips). Before: 115 lines in 11 corridors, the ID_COUNTER corridor alone 40 lines tall, labels piled on each other, 289 ms / ~2,500 SVG elements. Now: **11 lines (+52 small chains in grey bundles), 7 corridors, ~30–55 ms, ~520 SVG elements**, no overlapping text, map ≈ 900 viewBox px tall. "To scale" works the same. Demo unchanged (9 lines, 5 corridors, identical text), ~20–40 ms.

- **Convoy = one line.** Detection is shared with specs 11 and 14 (≥ 3 holders, ≥ 3 changes, one holder in ≥ 80 % of the resource's samples; same object + event merged, e.g. 3 hot blocks of APP.EVENTS). Width follows the queue length (`main`), one card-coloured tie per hand-off (ties closer than 3 px merged), one `⇄ N hand-offs` station mid-way. No early-leaver stations: in a convoy, leaving the queue usually means getting the lock.
- **Caps with an explicit remainder:**
  - corridors: top 6 by session-time + one **other objects** corridor (never for a single extra object);
  - lines: top 4 per corridor by session-time, at most 12 in total (lowest demoted first), never a blip; the rest go to the corridor's **grey bundle**; a lone non-blip leftover is drawn as a line instead of a bundle of one;
  - stations: one merged early-leaver station per line (the stress payroll line had 6 waves → `−24 left early · 6 waves 08:06–08:11`).
- **Colours:** identity colours to the top 10 display units after convoy merging, `MINOR_GREY` for the rest and for bundles.
- **Labels:** biggest line first, identity/end labels before the rest; never over text; otherwise tooltip only, with the count noted under the river.
- **Short lines:** when the two 45° spurs would cross (`x(last) − x(first) < spur widths`), the run shrinks to 6 px and the spurs get steeper than 45° (stress: the 2-sample ◆109 hand-over chain).
- **Cost:** model = one pass over rows (O(rows)) plus the convoy pass; placement is O(labels × candidates × obstacles) with ≤ ~50 labels.

### Edge cases
- **Missing `obj`** (null `CURRENT_OBJ#`): corridor "(no object) · event", or group by `enqInfo()` resource. **Same name in two PDBs:** key corridors by `conId + obj`.
- **Non-object waits** (library cache, buffer busy on undo) land in misleading corridors, e.g. ◆88 in APP.ORDERS. Consider an "Other waits" corridor for non-enqueue events.
- **RAC:** label `◆400@2` when there are multiple instances. Cross-instance waiters (410 on inst 1) need no special drawing.
- **Cycles:** there is no root. Draw a short "cycle" line between its members' corridor tracks with an interchange at each member. (In the mockup the stress cycle's two one-sample roots are blips and land in the ACCOUNTS bundle.)
- **Re-parenting:** window-level `CHAIN` keeps the line stable. Per-sample counts can still dip, which is fine for widths.
- **Single-sample chain or very short chain:** blips go to the bundle; a short chain that is still shown gets a 6 px run with steeper spurs (mockup guard). A minimum key gap per line would keep 45° spurs.
- **Chain alive across the whole window:** ◂ … ▸ with the identity on the right.
- **Sparse or irregular cadence:** key x must use time (ms), not sample index (mockup shortcut). Keep the "in one sample" wording only if the next sample is ≤ 1.5 × `SAMPLE_MS` later.
- **Mixed row weights:** widths stay session counts.
- **Empty scope:** the overlay shows "No blocking in scope".
- **One corridor, one line:** still a valid map (Z-shaped line, cartouche, legend).

### Tests
- **Fixtures:**
  - Reuse `fanIn`: 6 FANIN waiters on root 10, plus OTHER waiting on 70, both `obj: 'APP.ORDERS'`, gives one corridor and two lines. Assert the tracks are 0 and −1, and that the 6-session line has width class 4–9. Both lines exist at the first sample, so both start at the left edge (◂) with no onset portal.
  - New `metro` fixture: two objects; one chain with a depth-2 member (interchange); one chain whose waiters all vanish in one sample (terminus label contains "released in one sample"); one chain alive at the last sample ("still running").
- **Harness assertions** on `get('metroPanel').innerHTML` (or `data-` attributes):
  - corridor order;
  - station kinds per line;
  - the interchange capsule is present;
  - no two placed label boxes overlap (expose the boxes via `data-box`);
  - "To scale" changes x positions but not stations;
  - a filter re-run in `rebuildScope()` drops a corridor;
  - a station click calls `applySelection` (check `#sampleSel`).
- **Scale fixture** (generated: 10 objects, 30 chains, one 4-holder convoy on one row, 25 one-sample blips):
  - ≤ 7 corridors with the last named `other objects`; ≤ 4 lines per corridor and ≤ 12 in total; every folded chain is counted in a bundle (`data-` count = chains − lines);
  - the convoy is one line with one tie per hand-off and one `⇄` station; no blip is a line;
  - no two placed text boxes overlap (`data-box`), and the hidden-label note matches the number of skipped labels.
- **Browser:**
  - the overlay opens and closes (Esc);
  - SVG export downloads valid SVG;
  - the dark-mode contrast of label colours;
  - no overflow at 390 px (the overlay scrolls).

### Mockup notes
- **All real fixture data:** 5 corridors, 9 lines.
  - The thick ◆600 Z-line on APP.GL_BALANCE: rush +10 at 08:05:30, peak 40 at 08:06:30, −6 left early at 08:07:40, −34 released in one sample, holder never seen active.
  - The ORDERS corridor carries ◆287 (◂ … ▸), ◆49 with the 271 interchange and the 305 branch, ◆88 and ◆330.
  - The FACT_SALES corridor carries ◆400 and ◆500.
  - The fixture has no line crossings.
- **Shortcuts not to copy:**
  - the local `detectConvoys()` / `displayUnits()` copy (shared helper next to `buildChain()`);
  - per-sample `rootAt` membership;
  - sample-index x keys;
  - `M.activityAt` (no `bObserved` in the fixture);
  - `inst:sid` keys;
  - the injected `<style>`;
  - `getComputedTextLength`/`getBBox` measuring;
  - the module-only label via `M.sessions`.
- **Known mockup weaknesses:**
  - The **other objects** corridor mixes unrelated objects, so its lines cross more (stress: four DW/TM lines); the line tooltip names each line's real object.
  - A terminus label pushed far from its station (stress: TM `−5 released` sits near the PRICE_LIST band) relies on its dashed leader.
  - "To scale" mode crowds the right edge, so the ◆330 terminus label falls back below the band with a long leader.
  - Track assignment is a heuristic, not crossing-minimal in general.
- **Open questions:**
  - Overlay vs. separate printable page?
  - Should corridors group by object or by resource (`enqInfo()`)?
  - Should export include the legend and cartouche only, or also a footnote with the evidence caveats?

---

## 20 · Incident fingerprints: one glyph per episode, so a recurring incident looks familiar

![20 · Incident fingerprints](screenshots/m20.png)
![20 · Incident fingerprints with the stress dataset (≈210 concurrent)](screenshots/m20-stress.png)

**Question it answers.** Have we seen this incident before? Which past episodes have the same shape, and what does a normal bad day look like?

**Verdict.** value ●●○ · effort ●●● · wild ●●● — Ship in phases: (1) a per-episode glyph in Key findings, which needs no history and already helps a window with several episodes; (2) history from saved fingerprint files; (3) an optional SQL history block where AWR retention allows. Recurrence search is the payoff, but only with stored history.

**Mockup source.** [`src/m20-incident-fingerprints.js`](src/m20-incident-fingerprints.js)

### What it shows
- **Glyph** (one per episode; radius R; all scales are absolute, so glyphs are comparable across days):
  - **Clock rim.** A circle of radius R, with a start tick at 12 o'clock. Angle = time since episode start, clockwise; one full turn = episode span (first sample → last sample + cadence).
  - **Petals: one per root blocker, or per role group at scale** (see Scale; top 12 + one remainder petal). Angle `−90° + 360°·onset`, where onset = (root's first sample − start) / span. Base `r0 = 0.9·rDisc`. Length `L = r0 + (0.97R − r0)·clamp(√(sessS/7200 s), 0.12, 1)`. Half-width `hw = R·clamp(0.03·√fanIn, 0.045, 0.22)`, where fanIn = peak *direct* waiters at one sample. Cubic petal `M r0,0 C r0+0.3·len,−1.25hw L,−1.15hw L,0` plus its mirror. Fill = event colour (`oemColorForKey()`/`OEM_WAIT_EVENT`) at 0.9, with a 1 px card stroke. Drawn longest first.
  - **Dark notch** (idle suspect: ≥ 6 involved samples and > 80 % of them unseen, the shared threshold): a V at the tip, half-height `max(0.42·hw, 0.04R)`, depth `min(0.35·len, max(0.7·hw, 0.08R))`. Fill `#14181d`, card-colour stroke, so it reads as a cut in both themes.
  - **Rings.** `min(depth, 6)` concentric circles at `rDisc + 0.05R·j`, ink at 60%, drawn over the petals.
  - **Hand-off chain petal:** a dashed card-colour spine along the petal axis (1.6 px, dash 4/3; small glyphs 0.8 px).
  - **Remainder petal:** `MINOR_GREY` at 55 %, dashed ink outline, label "+K".
  - **Centre disc.** Radius `R·(0.07 + 0.13·min(1, √(peak/64)))`, ink at 88%. The big glyph prints `peak` inside.
  - **Mass-release tick.** A radial line in the petal colour at angle `−90° + 360°·relFrac`, from 0.87R to 1.07R (small glyphs: 0.84R to 1.14R), 3.2 px (1.8 px small), round cap.
- **Panel A: the current episode, large** (R = 140). Minute ticks and "+Nm" labels on the rim (≤ 12 labels: every ⌈minutes/12⌉ min); "HH:MM:SS start" at 12 o'clock. Petal labels (`◆sid`, `×N` for a role group, `⇄×N` for a hand-off chain, `+K` for the remainder) have a card-colour halo and avoid each other, the start label and the minute labels (step outward 7 px; at each radius try nudges 0, ±7°, ±14°); a label with no free spot is dropped (the tooltip carries it), never overlapped. Up to nine callouts with leader lines (clock, hand-off chain, rim tick, disc, rings / colour, length, width, notch), every example picked from the data: the largest petal, the largest petal of a different event family, the widest, the idle ones, the largest mass release, the deepest chain (cycle-guarded, abbreviated "◆a → b → … → y → z" beyond 5 hops). E.g. "◆600 held 40 direct waiters at once", "(◆600, ◆287, ◆330)", "◆49 → 271 → 305". If no petal is idle and a remainder exists, the notch callout explains the grey petal instead. A two-row "colour =" event legend (≤ 8 events + "+K more roots"). Petal hover: root (or group: role, N roots, first 8 SIDs, "hand-off chain …"), first sample, ≈ session-time, fan-in, event + object, and the notch/tick hedges.
- **Panel B: history** (SIMULATED in the mockup, with a red-outlined badge). A 30-day calendar (Mon–Sun columns, 108×96 soft cells): date label plus up to 2 glyphs (R = 24, ±26 px apart) with the start time under each; empty days show "—". The report's own day is outlined in accent ("this report"). Nearest neighbours get a dashed accent rim and the label "#rank · HH:MM".
- **Nearest-neighbour row.** This report (solid rim) "≈" the top 3 (dashed rim), each with date, weekday, start, family, `d = 0.24` and "most different: <feature>". Then a generated sentence: "Looks like 3 previous incidents: 2026-03-31, 2026-04-30, 2026-02-28 — all month-end close (simulated history)". In production, say "all labelled <tag>" only if the user tagged them; otherwise list the dates.
- **"Shapes to learn":** one exemplar per family with a 3-line description. In production, use the user's tagged exemplars or a static legend.
- **Glyph hover:** date, start, duration, roots, peak, depth, ≈ session-time, top root (module/action, event, fan-in, never seen active, mass release), and the distance to this report.

### Data and derivation
- **Per-episode fingerprint** (pure function `fingerprint(rows)` over one episode's rows; no SQL change for phases 1–2).
  - **Fields used:** `_tms`, `waiterKey()`/`blockerKey()`, `ev`, `wc`, `module`/`action` (root label from `identityFor()`), `bState`/`bEv`/`bObserved` (via `blockerActivity()`), `sampleWeightMs()`.
  - Steps:
  1. **Episodes.** `makeEpisodes(rows)` (gap > `episodeGapMs`). Span = `last − start + SAMPLE_MS`.
  2. **Roots.** Use the window-level dominant parent *within the episode*. Refactor `buildChain()` into `buildChainFor(rows)` (same code; `buildChain()` calls it with `data`) and take `rootOf()` per waiter. Root = a key that is a blocker and has no parent in that map.
  3. **Per root R:**
     - `onset` = (first `_tms` of rows with `rootOf(waiterKey) = R` − start) / span;
     - `sessS` = `blockedMs()` of those rows / 1000;
     - `fanIn` = max over samples of rows whose `blockerKey()` = R (direct);
     - `per[t]` = rows with root R at t (transitive);
     - `ev` = dominant `ev` by weight.
  4. **Idle suspect** (shared thresholds). Over the samples where R (or any member of its role group) is blocking, count involved samples and those where all rows naming it give `blockerActivity(d) === 'not observed / unknown'`. Idle if involved ≥ 6 and unseen / involved > 0.8. ("observed; activity unknown" does not count as unseen.) Stress: PAYROLL_RUN, seen ON CPU at 3 of 45 samples, is now a suspect; the demo's ◆600/◆287/◆330 are unchanged.
  5. **Mass release.** At consecutive in-episode samples `t_i → t_{i+1}`, `drop = per[t_i] − per[t_{i+1}]` (0 if absent). Mass if `drop ≥ 5` and `drop ≥ 0.5·per[t_i]`, and `t_{i+1}` exists in the scope (not the last observed sample). Keep the largest drop: `relFrac` = (t_{i+1} − start) / span, `relN` = drop.
  6. **Episode:** `peak` = max distinct waiters per sample (= `ep.peak`); `depth` = max per-sample hop count from waiter to root (cycle-guarded walk over that sample's `waiterKey → blockerKey`; a cycle stops the walk and is counted separately, never as depth — the mockup read 30 before the guard); `startMin` = minutes since local midnight of the start (DB time, as emitted).
  7. **Petal units and caps.** Group roots into role groups (`roleGroups()`: module/action, or "not sampled", + dominant event + object). A group is one petal: `sessS` summed, `onset` = first sample of any member, `fanIn` = max over samples of the members' summed direct waiters, `per[t]` summed (so a convoy's hand-offs are not drops), idle/mass computed on the group. Keep the top 12 units by `sessS`; merge the rest into one grey remainder petal: `sessS` summed, onset = median onset, fanIn = max concurrent remainder roots, ev = dominant by session-time, `n`/`units` counts, plus `idleS`/`massS` (session-time of idle / mass-release units) for the features.
- **Constants (settings):** `REF_S = 7200` (full petal), `REF_P = 64` (full disc), mass-release thresholds 5 / 50%, idle suspect ≥ 6 involved samples and > 80 % unseen (shared), petal cap 12 + 1 remainder, rings cap 6.
- **Feature vector** (15 numbers, weights `FW` in brackets):
  - `min(1.2, √(totalS/14400))` [1]
  - `√(min(peak,100)/64)` [1]
  - `min(depth,4)/4` [0.6]
  - `min(1, log2(1+units)/log2(11))` [0.8], units = role groups (a convoy = 1), so 115 roots do not push the vector out of range
  - top-root share of session-time [1]
  - idle-suspect share [1.2] (the remainder contributes its `idleS`)
  - mass-release share [1] (the remainder contributes its `massS`)
  - top-root share uses the largest *real* unit, never the remainder
  - event-bucket shares (TX row lock, TM, ITL, hot block = buffer busy/gc/read by other, library cache, other) [0.9 each]
  - `cos`/`sin` of the start hour on the 24 h circle [0.4 each]

  Distance = Euclidean on weighted features. Neighbours = top 3 by distance from the same DB (`dbId`), excluding the current episode itself. "Most different" = the feature with the largest weighted |Δ|. The weights are a judgement call; expose them as one constant object.
- **Stored summary** (schema v1, about 1 KB):
  ```json
  {"v":1,"dbId":…,"db":"CDB1","start":"2026-05-20T08:03:10","durS":400,"peak":56,"peakT":"…","depth":2,"rows":1028,"sessS":10280,"nRoots":9,"nUnits":9,
   "roots":[{"key":"1:600,60021","ma":"MONTH_END/CLOSE_PERIOD","ev":"enq: TX - row lock contention","onset":0.3,"sessS":6070,"fanIn":40,"idle":1,"mass":1,"relFrac":0.75,"relN":34}],
   "cut":{"start":false,"end":false}}
  ```
  Recompute features on load, so weight changes apply to old files. `cut` marks episodes clipped by the report window.
- **History sources** (all read-only on the database):
  - **A. Saved fingerprints (phase 2, recommended).**
    - "Save fingerprints" downloads the scoped episodes as JSON via Blob (like `incidentBrief()`).
    - "Load history…" (`<input type=file multiple accept=".json,.html">`) reads saved JSON files, *or* older generated reports. For a report, extract the text between the `window.ASH_DATA =` line and the closing `;` (the template's placeholder layout guarantees this), `JSON.parse` it, and run `makeEpisodes` + `fingerprint`.
    - Works offline, survives AWR purge, and needs nothing on the server.
    - It is manual: users keep a folder. `run_report.sh` *may* print a hint, but it cannot compute chains in awk.
  - **B. Optional SQL history block (phase 3).**
    - Add a positional `[history_days]` (default 0 = off) to `run_report.sh`, validated as an integer 0–60 in sh before substitution, then `DEFINE history_days` in `build_report.sql`.
    - In `sql/20_emit_html.sql`, if > 0, build `l_history` and add `'history' VALUE l_history FORMAT JSON` to the meta `JSON_OBJECT`. It rides inside the existing `__META_JSON__` chunks: **no protocol change**, still only `SELECT`s.
    - Clamp the window to AWR retention (`SELECT retention FROM dba_hist_wr_control WHERE dbid = l_dbid`; default retention is 8 days, so 30 days needs a longer retention). Emit `historyDays` actually covered.
    - Guard: count blocking rows first. If > 2,000,000, skip and emit `historySkipped`.
    - Sketch below (**unvalidated**: there is no Oracle on the dev machine; validate on the DB host with `demo/run_seed.sh` + `run_report.sh`):
    ```sql
    WITH s AS (SELECT MIN(snap_id) lo, MAX(snap_id) hi FROM dba_hist_snapshot
               WHERE dbid = l_dbid AND end_interval_time >= l_hist_begin AND begin_interval_time < l_begin),
    w AS (SELECT h.dbid, h.snap_id, h.sample_id, CAST(h.sample_time AS DATE) st, h.instance_number inst,
                 h.session_id sid, h.session_serial# ser, NVL(h.blocking_inst_id, h.instance_number) b_inst,
                 h.blocking_session b_sid, h.blocking_session_serial# b_ser, h.event,
                 NVL(h.usecs_per_row, 1000000) / 1000 * 10 w_ms
          FROM dba_hist_active_sess_history h, s
          WHERE h.dbid = l_dbid AND h.snap_id BETWEEN s.lo AND s.hi              -- partition pruning
            AND h.sample_time >= l_hist_begin AND h.sample_time < l_begin AND h.blocking_session IS NOT NULL),
    r (dbid, snap_id, sample_id, st, inst, sid, ser, r_inst, r_sid, r_ser, lvl, event, w_ms) AS (
      SELECT a.dbid, a.snap_id, a.sample_id, a.st, a.inst, a.sid, a.ser, a.b_inst, a.b_sid, a.b_ser, 1, a.event, a.w_ms
      FROM w a WHERE NOT EXISTS (SELECT 1 FROM w x WHERE x.dbid = a.dbid AND x.snap_id = a.snap_id
                                 AND x.sample_id = a.sample_id AND x.inst = a.b_inst AND x.sid = a.b_sid)
      UNION ALL
      SELECT c.dbid, c.snap_id, c.sample_id, c.st, c.inst, c.sid, c.ser, r.r_inst, r.r_sid, r.r_ser, r.lvl + 1, c.event, c.w_ms
      FROM w c JOIN r ON c.dbid = r.dbid AND c.snap_id = r.snap_id AND c.sample_id = r.sample_id
                      AND c.b_inst = r.inst AND c.b_sid = r.sid)
      CYCLE inst, sid SET cyc TO 'Y' DEFAULT 'N',
    t  AS (SELECT st, SUM(brk) OVER (ORDER BY st) ep FROM (SELECT st, CASE WHEN st - LAG(st) OVER (ORDER BY st) > 20/86400
                                                       THEN 1 ELSE 0 END brk FROM (SELECT DISTINCT st FROM w))),
    prs AS (SELECT t.ep, r.r_inst, r.r_sid, r.r_ser, r.st, COUNT(*) n, COUNT(CASE WHEN r.lvl = 1 THEN 1 END) direct,
                   MAX(r.lvl) lvl, SUM(r.w_ms) w_ms, STATS_MODE(r.event) ev
            FROM r JOIN t ON t.st = r.st WHERE r.cyc = 'N' GROUP BY t.ep, r.r_inst, r.r_sid, r.r_ser, r.st)
    -- per (ep, root): MIN/MAX(st), SUM(w_ms), MAX(direct), STATS_MODE(ev); mass release via LEAD(n) (0 if the next
    -- episode sample lacks the root); idle = NOT EXISTS an ASH row of (r_inst,r_sid,r_ser) in [first,last];
    -- per ep: start, span, peak, MAX(lvl); JSON_ARRAYAGG(JSON_OBJECT(... top-12 roots ...) RETURNING CLOB) INTO l_history
    ```
    The history window ends where the report window begins, so the current episode is not duplicated. Cycle-only groups (no anchor) are dropped; count them in `historyCycles`. Root module/action: from the root's own ASH rows if present, else null; never guess it from waiters.
- **Evidence wording (required).**
  - Notch = "never seen active in ASH — idle-in-transaction *suspect*", never "idle".
  - Tick = "N waiters gone between two samples — consistent with COMMIT/ROLLBACK/kill, not proof".
  - Session-time = "≈ … (sample-weight estimate)".
  - Neighbours: "similar shape", not "same cause".
  - `TIME_WAITED` is not used.
  - A glyph built from a clipped episode (`cut`) says "episode cut at window start/end — shape incomplete".

### Integration into `assets/template.html`
- **Phase 1 placement.** A "Fingerprint" block in the Key findings card, rendered by `renderSummary()`:
  - `#fpGlyph`: the large glyph of the current scope (the selected episode, or the largest episode by `blockedMs()` when "All episodes");
  - `#fpEpisodes`: one small glyph per episode of `makeEpisodes(filteredRows())`. A click sets `#episodeSelect` and runs its existing `onchange` (→ `rebuildScope()`).
- **Phase 2:** a `<details id="fpHistory">` with `<input type="file" id="fpLoad" multiple>`, `<button id="fpSave">`, `<button id="fpSaveRedacted">`, `#fpCalendar`, `#fpNearest` (text sentence + glyph row). Phase 3 also fills it from `meta.history` when present.
- **Selection.** A petal click → `applySelection(firstT(R), R)`. When `selectedRoot` is set, fade the other petals to 0.3; a marker on the rim at `selectedT`'s angle shows the selected sample.
- **Search.** Ring petals whose chain (`CHAIN.groups.get(root)`) contains a key in `searchSids`.
- **Identity.** Petal labels via `decorateSidLabel()`.
- **Colour.** Petal colour comes from the event (`oemColorForKey()`), independent of `#colorBy`.
- **Incident brief.**
  - Non-redacted `incidentBrief()`: add the fingerprint line ("N roots, peak P, depth D, idle-suspect share X%, mass releases M") and, if history is loaded, "nearest: dates (d)".
  - Redacted: shape numbers only (no keys, modules, dates). `#fpSaveRedacted` follows the same allowlist (drops `key`, `ma`, `db`, `dbId`, absolute times; keeps relative onsets and numbers).
- **Reuse:** `makeEpisodes()`, `episodeGapMs`, `buildChain()` (refactored), `blockerActivity()`, `sampleWeightMs()`, `blockedMs()`, `SAMPLE_MS`, `identityFor()`, `decorateSidLabel()`, `oemColorForKey()`/`OEM_WAIT_EVENT`, `escapeHtml()`, `fmtTs()`, `fmtDur()`, the `incidentBrief()` Blob-download pattern.
- **Rendering.** Plain inline SVG built as a string (`escapeHtml` for every label). Glyphs are static and small, and ECharts adds nothing here. Use one delegated `mousemove` handler for tooltips, not per-element listeners. The calendar uses CSS grid with SVG cells.
- **Keys.** Template keys. An unresolved-serial root (`…,?@t`) would become many one-sample petals, so aggregate those by address `inst:sid,?` as one petal labelled "serial unknown" (never merged with known serials).
- **Syntax.** Node 12 syntax.
- **Scale.**
  - The fingerprint is one pass per episode, O(rows).
  - At the 100k guard with hundreds of roots, the 12-petal cap plus "other roots" keeps a glyph readable.
  - The history calendar shows at most 2 glyphs per day + "+N". The neighbour search over even 10,000 stored episodes × 15 features is trivial.
  - Loading HTML reports can be large: parse sequentially and keep only the fingerprints.

### Scale (dozens typical, ~200 max)
- **Petal unit = role group** (shared `roleGroups()`), so the stress window's 115 root sessions become 24 units: the ID-counter convoy is ONE petal `⇄×40` (dashed spine, no rim ticks — its per-sample drops at hand-offs are re-parenting, not releases), the 14 rotating INGEST buffer-busy holders are `×14`, and 14 unrelated idle holders on APP.CUSTOMERS share one "not sampled · TX row lock · APP.CUSTOMERS" petal.
- **Top-N + remainder** (shared rule 2): 12 petals by session-time + one grey dashed `+K` petal (stress: "+27 more roots" in 12 roles). The title says "115 roots in 24 roles: 12 petals + 1 remainder"; the demo keeps "9 root blockers".
- **Bounded glyph:** rings ≤ 6 (the callout says "(6 drawn)" beyond), rim labels ≤ 12, legend ≤ 8 events + the remainder swatch, labels never overlap (dropped when no free spot).
- **Mass release** uses the shared threshold on the unit's per-sample count (≥ 5 gone and ≥ half of the unit in one sample). Stress shows ticks for HOT_ACCT (132 gone at 08:11:40), the DDL storm, TM, UL — and none for the convoy.
- **Stable nearest neighbours:** every feature is bounded and computed from the capped units, so history files stay comparable at any concurrency. The simulated neighbours of the demo are unchanged (d = 0.24 / 0.25 / 0.63); on the stress set they are 0.72 / 0.80 / 1.16 (most different: total session-time), i.e. "a much bigger month-end-like day", which is the honest answer.
- **Budget:** stress 757 SVG elements (glyph ~60 + 30-day calendar), 11 ms; demo 700. Calendar cells keep ≤ 2 glyphs + "+N".
- **Verified** on `#stress` and the demo, light/dark, 1100/760 px.

### Edge cases
- **SID reuse:** serial-distinct roots are separate petals. **Unknown serial:** see Keys.
- **RAC.** Cross-instance roots are fine on the client. In the SQL block, `sample_id` alignment across instances is not guaranteed, so join on `(dbid, snap_id, sample_id)` as the main emitter does and document the caveat.
- **Cycles.** No root exists: show the members as one petal with a dashed outline, labelled "cycle". Depth walks stop at a repeated key; the rings callout adds "a cycle was seen and cut (not counted as depth)".
- **Re-parenting.** Window-level dominant parent per episode (the same simplification as `CHAIN`). The episode's `changes` count from `makeEpisodes()` goes in the tooltip. Re-parenting between same-role holders makes them one hand-off-chain petal (Scale).
- **Sparse or irregular cadence.** Onset uses real times. A single-sample episode puts every petal at 12 o'clock with span = `SAMPLE_MS`; no mass release is possible, so say "single observation".
- **Mixed weights.** `sessS` uses weights; `fanIn`/`peak` are counts.
- **Window edges.** An episode touching the first or last sample of the scope is marked `cut`. Draw that part of the rim dashed and exclude it from the neighbour search by default (toggle).
- **Empty scope:** hide the block. **Other DBs:** filter by `dbId` (files without it load with a warning). **Duplicates** (same `dbId` + `start`): keep one.
- **Time zones / DST.** Times are DB local time as emitted; the hour feature can jump by an hour across DST.

### Tests
- **`fixtures.fanIn`:** 2 roots. Root `1:10,100`: `fanIn` 6, `idle` **false** (only 3 involved samples, below the shared minimum of 6; extend the fixture to 6 samples to get `true`), `mass` false (present at the last sample → `cut.end`). Root `1:70,700`: `fanIn` 1. `peak` 7, `depth` 1, onsets 0.
- **New fixture `release`:** 6 waiters on `1:10,100` at t = 0, 10, absent at 20; pair `80 → 70` at t = 0…30 → `mass` true, `relN` 6, `relFrac` = 20/40 = 0.5.
- **Idle vs observed:** add `bState: 'ON CPU'` to one row → `idle` false. `bObserved: 1` without state → `idle` false.
- **Scale:** a fixture with 15 single-root roles → 12 petals + a remainder petal whose `n` = 3; a `handoff` fixture (4 same-module holders taking turns, waiters re-parenting) → one petal with `convoy` true and `mass` false; a 2-session cycle → `depth` stays finite (≤ chain length) and `cycles` > 0.
- **Features:** length 15, and distance to self = 0; all values bounded (roots feature ≤ 1 for 115 roots). Pass `meta.history` = [the `release` fingerprint, a TM-only fingerprint] with `renderReport({meta})` → `#fpNearest` lists the `release` date first.
- **Episodes:** the investigation fixture with a gap → `#fpEpisodes` has 2 glyphs, and clicking the second sets `#episodeSelect` = 1.
- **Redaction:** `#fpSaveRedacted` output contains no `key`, `ma`, `db` or ISO dates.
- **Packaging (phase 3):** `history_days` validation (rejects `30;`, `-1`, `abc`), and the fake SQL*Plus emitting meta with `history` still splits and assembles.
- **Browser smoke:** glyphs render, petal hover shows a tooltip, no overflow at 390 px, and loading a saved JSON via the file input works under `file:`.

### Mockup notes
- **Real vs simulated.** Panel A and the 05-20 cell use the real fixture. The rest of Panel B is **SIMULATED**: `mulberry32(0x5eed2605)` over 120 days (2026-01-20 → 05-19). Families: month-end close on calendar month-end (light on weekends), nightly ETL on 72% of weekdays at 01:30–03:00, DDL on Tue/Thu at 50%, hot-block storms at 13%, one-offs at 16%; at most 2 per day. Family names are generator ground truth, not a classifier.
- **The neighbour result is computed, not hard-coded:** #1 2026-03-31 (d = 0.24), #2 2026-04-30 (0.25), #3 2026-02-28 (0.63, a light Saturday close, so a weaker match). Retuning the generator changes them.
- **The fixture's root module is `MONTH_END/CLOSE_PERIOD` on 05-20**, which is not a month-end. In real use that mismatch is itself a finding ("why did the close run mid-month?").
- **Shortcuts that must not be copied:** `inst:sid` keys; per-sample `M.rootAt` attribution (use the refactored chain); `M.activityAt` merging observed-unknown into unknown (use `blockerActivity()`); fixed 10 s weights; UTC parsing; the local role-group/hand-off detector (use `roleGroups()`); the colour names in the colour callout (a small event → name map); the "Shapes to learn" descriptions. Callout examples are now picked from the data, not hard-coded.
- **Open questions:** Should the petal angle be absolute clock time (a 24 h dial), so time-of-day recurrence shows in the glyph itself? Should users tag episodes ("month-end") and the sentence use the tags? Is phase 3 worth it with the default 8-day AWR retention?

