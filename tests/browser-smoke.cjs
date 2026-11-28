const {chromium}=require(process.env.ASH_PLAYWRIGHT_PATH || 'playwright');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(__dirname, '..');
const artifacts=process.env.ASH_BROWSER_ARTIFACTS || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ash-browser-'));
fs.mkdirSync(artifacts,{recursive:true});
(async()=>{
const browser=await chromium.launch({headless:true, ...(process.env.ASH_CHROMIUM_PATH ? {executablePath:process.env.ASH_CHROMIUM_PATH} : {})});
try {
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true,offline:true});
 const page=await context.newPage(), errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
 await page.goto('file://'+root+'/reports/ash_blocking_demo.html');
 await page.waitForFunction(()=>/matching waiter rows/.test(document.querySelector('#scopeCount').textContent));
 assert.equal(await page.evaluate(()=>echarts.version),'5.5.0');
 assert.equal(await page.locator('#chart-overview canvas').count(),1);
 assert.ok(await page.locator('#lanes-view svg').count()>=1,'linked lanes render as SVG');
 assert.ok(await page.locator('#graph-view svg').count()>=1,'stable graph renders as SVG');
 await page.screenshot({path:path.join(artifacts,'desktop.png'),fullPage:true});
 const row=await page.evaluate(()=>window.ASH_DATA.find(r=>r.module&&r.svc&&r.obj&&r.sqlId));
 // Scope: facet values in the Scope popover (a value missing from the top of a facet goes through the hook).
 await page.click('#scopeBtn');
 for(const k of ['conId','svc','module','obj','sqlId']){
   const btn=page.locator(`#scopeFacets .fv[data-fx="${k}"][data-fv="${String(row[k])}"]`);
   if(await btn.count())await btn.first().click();else await page.evaluate(([f,v])=>window.ASH_LINKED.views.scope.keep(f,v),[k,String(row[k])]);
 }
 assert.ok(await page.locator('#scopePop').isVisible(),'the popover stays open while filtering');
 const count=await page.evaluate(r=>window.ASH_DATA.filter(x=>['conId','svc','module','obj','sqlId'].every(k=>x[k]===r[k])).length,row);
 assert.match(await page.locator('#scopeCount').innerText(),new RegExp('^'+count+' matching'));
 assert.ok(await page.locator('#scopeChips .chip').count()>=4,'active filters show as chips');
 await page.keyboard.press('Escape');assert.ok(!(await page.locator('#scopePop').isVisible()),'Esc closes the popover');
 await page.locator('#episodeStrip .ep-seg').first().click();
 assert.match(await page.locator('#scopeCount').innerText(),/episode 1/);
 await page.click('#exportBtn');
 await page.locator('#exportPop details summary').first().click();
 let downloaded=page.waitForEvent('download'); await page.click('#briefDownload'); let download=await downloaded;
 const markdown=fs.readFileSync(await download.path(),'utf8'); assert.match(markdown,/Investigation SQL/);
 assert.equal(markdown,await page.locator('#briefText').inputValue());
 await page.check('#briefRedact'); downloaded=page.waitForEvent('download'); await page.click('#briefDownload'); download=await downloaded;
 const redacted=fs.readFileSync(await download.path(),'utf8'); assert.match(redacted,/aggregate-only/); assert.ok(!redacted.includes(row.module)); assert.ok(!redacted.includes('```'));
 await page.click('#exportBtn');
 // Only a module from a different service gives an empty combined scope.
 const other=await page.evaluate(r=>window.ASH_DATA.find(x=>x.module!==r.module&&!window.ASH_DATA.some(y=>y.module===x.module&&y.svc===r.svc))?.module,row);
 if(other){await page.evaluate(m=>window.ASH_LINKED.views.scope.only('module',m),other);assert.match(await page.locator('#scopeCount').innerText(),/^0 matching/);}
 // Display: segmented buttons drive the hidden selects.
 await page.click('#displayBtn');
 await page.locator('#displayPop .seg button[data-v="module"]').click();
 assert.equal(await page.evaluate(()=>document.getElementById('colorBy').value),'module');
 assert.equal(await page.locator('#displayPop .seg button[data-v="module"]').getAttribute('aria-pressed'),'true');
 await page.locator('#labelToks .tok[data-f="prog"]').click();
 assert.equal(await page.evaluate(()=>document.getElementById('labelPreset').value),'id,user,module,prog');
 await page.click('#displayBtn');
 await page.click('#scopeBtn');
 await page.click('#scopeReset');assert.match(await page.locator('#scopeCount').innerText(),/^1028 matching/);
 await page.click('#scopeBtn');
 // Click a value in the sample detail: the value menu filters by it.
 await page.locator('#sampleTableWrap .fval[data-fvf="obj"]').first().click();
 assert.ok(await page.locator('#valMenu').isVisible(),'value menu opens');
 await page.locator('#valMenu [data-vm="only"]').click();
 assert.match(await page.locator('#scopeChips').innerText(),/object =/);
 await page.click('#scopeBtn');await page.click('#scopeReset');await page.click('#scopeBtn');
 await page.fill('#sessSearch','ORDERS');await page.waitForFunction(()=>document.querySelector('#sessMatch').textContent.includes('sessions'));
 await page.locator('#sessSearch').press('Enter');
 await page.locator('#treePanel').focus();await page.keyboard.press('ArrowRight');
 await page.fill('#sessSearch','');
 // Dark mode: the header toggle sets html[data-theme], the page and the canvases follow, and it is remembered.
 const bgOf=()=>page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
 const lightBg=await bgOf();
 await page.click('#themeToggle');
 assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark');
 assert.notEqual(await bgOf(),lightBg,'the page background changes');
 assert.equal(await page.evaluate(()=>{try{return localStorage.getItem('ash-report-theme');}catch(e){return 'dark';}}),'dark');
 assert.match(await page.locator('#themeToggle').innerText(),/Light mode/);
 await page.screenshot({path:path.join(artifacts,'dark.png'),fullPage:true});
 await page.click('#themeToggle');
 assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'light');
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
 await page.screenshot({path:path.join(artifacts,'mobile.png'),fullPage:false});
 console.log(JSON.stringify({artifacts,errors,requests,desktopCharts:3,filteredRows:count,downloadBytes:markdown.length,redactedBytes:redacted.length,mobileOverflow:await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:innerWidth}))}));
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
