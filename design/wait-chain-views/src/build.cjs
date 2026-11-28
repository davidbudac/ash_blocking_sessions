// Builds the self-contained mockup page from the modules in this directory.
//   node build.cjs                          -> ../wait-chain-views.html (all mockups, standalone page)
//   node build.cjs --mods m13,m14 --out X   -> X (only those modules, no intro; for previews)
//   node build.cjs --artifact X             -> X (claude.ai Artifact body: no doctype/html/head/body)
// Append #stress to the page URL to render every mockup with the scale-test dataset (stress.js).
const fs = require('fs'), path = require('path');
const dir = __dirname;
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const want = arg('--mods') ? arg('--mods').split(',') : null;
const mods = fs.readdirSync(dir).filter(f => /^m\d\d.*\.js$/.test(f) && (!want || want.includes(f.slice(0, 3)))).sort();
const css = read('style.css'), data = read('data.js') + '\n' + read('stress.js'), common = read('common.js'), intro = read('intro.html');
const modsJs = mods.map(f => `/* ${f} */\n` + read(f)).join('\n');
const title = 'ASH Wait-Chain Views';
const body = withIntro => `<div class="wrap">${withIntro ? intro : ''}<div id="cards"></div></div>
<script>${data}</script><script>${common}</script><script>${modsJs}</script>
<script>MOCK.renderCards(document.getElementById('cards'), null);</script>`;
const full = withIntro => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title><style>${css}</style></head><body style="margin:0">
${body(withIntro)}
</body></html>
`;
let out;
if (arg('--artifact')) {
  out = arg('--artifact');
  fs.writeFileSync(out, `<title>${title}</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n<style>${css}</style>\n${body(true)}\n`);
} else if (arg('--out')) {
  out = arg('--out'); fs.writeFileSync(out, full(false));
} else {
  out = path.join(dir, '..', 'wait-chain-views.html'); fs.writeFileSync(out, full(true));
}
console.log('wrote', out, '|', mods.join(' '));
