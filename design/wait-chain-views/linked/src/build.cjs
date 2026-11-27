// node build.cjs                -> ../linked-views.html (standalone page)
// node build.cjs --out X        -> X (same page, for previews)
// node build.cjs --artifact X   -> X (claude.ai Artifact body: no doctype/html/head/body)
// Append #stress to the URL for the scale-test dataset. Each script is its own <script> tag, so a
// broken view does not take the other one down.
const fs = require('fs'), path = require('path');
const here = __dirname, base = path.join(here, '..', '..', 'src');
const read = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const css = read(base, 'style.css') + '\n' + read(here, 'linked.css');
const scripts = [[base, 'data.js'], [base, 'stress.js'], [base, 'common.js'], [here, 'bus.js'], [here, 'model.js'],
  [here, 'lanes.js'], [here, 'graph.js'], [here, 'page.js']]
  .map(([d, f]) => `<script>/* ${f} */\nwindow.LV = window.LV || {};\n${read(d, f)}\n</script>`).join('\n');
const title = 'Linked Lanes and Graph';
const body = `<div class="wrap wide">
<header class="lk-head">
  <h1>Linked lanes + stable blocking graph</h1>
  <div class="lk-tools">
    <nav class="dataset" aria-label="Dataset" style="margin:0">
      <a href="#" data-ds="demo">Demo fixture <small>peak 56</small></a>
      <a href="#stress" data-ds="stress">Stress <small>peak ≈210 · 115 roots</small></a>
    </nav>
    <label for="search">Find</label><input type="search" id="search" placeholder="SID, user, module, SQL_ID"><span id="searchNote"></span>
    <label for="layoutSel">Layout</label><select id="layoutSel"><option value="stack">stacked (as in the report)</option><option value="side">side by side</option></select>
  </div>
  <p>Prototype for ideas 04 and 06 together: today’s session lanes with the dependencies drawn, and the blocking tree on a
  layout that never moves. Both views share one selection: sample, chain, pinned session, time range, A/B compare and
  expanded groups. Data is the report’s demo fixture or the synthetic stress window; nothing here is connected to a database.</p>
</header>
<section class="panel" id="ovPanel"><h2>Overview <span class="note" id="rangeNote"></span></h2><div id="overview"></div></section>
<div class="views">
  <section class="panel" id="lanesPanel"><h2>Session timeline · linked lanes (04)</h2><div class="mctl" id="lanesCtl"></div><div id="lanesHost"></div></section>
  <section class="panel" id="graphPanel"><h2>Blocking graph · stable layout (06)</h2><div class="mctl" id="graphCtl"></div><div id="graphHost"></div></section>
</div>
<section class="panel" id="detailPanel"><h2>Selection</h2><div id="detail"></div></section>
</div>
${scripts}`;
const full = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title><style>${css}</style></head><body style="margin:0">
${body}
</body></html>
`;
let out;
if (arg('--artifact')) { out = arg('--artifact'); fs.writeFileSync(out, `<title>${title}</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n<style>${css}</style>\n${body}\n`); }
else { out = arg('--out') || path.join(here, '..', 'linked-views.html'); fs.writeFileSync(out, full); }
console.log('wrote', out);
