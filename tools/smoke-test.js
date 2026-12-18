/* smoke-test.js -- Phase 8 headless browser test (Chromium via Playwright): game boot + globals + script order + console errors (+ --full flows).
 * KYA KARTA HAI:
 *   QUICK (default, bench-sim.js ke saath chalta hai): khud ka static server (Node http, koi dependency nahi) -> index.html 1280x720 -> check:
 *     - expected globals defined (GKUI, GKStory, GKAudio... + data + sim classes) -- Phase 7 ka "window.GKx hamesha false" bug dobara na aaye
 *     - script order: index.html ke <script> tags dependency order mein (DEPS list), har script 200 OK
 *     - console errors / page errors / failed requests = 0
 *   --full: upar wala 1280x720, 844x390, 740x360 teeno par + har chapter (1-8) start -> cutscene fit check -> force win -> outro -> progress save -> page reload -> done persist,
 *     chapter 1 tutorial hints (orders) toast mein aate hain, campaign save -> reload -> load same day/gold, ?cam=fight tactical camera, OFFLINE (service worker) load.
 *   --shots <dir>: previews (1280x720 + 844x390, ?cam=fight): menu, cutscene, Sands of Ctesiphon, Winter Snow, Clan Banner, Crown Basin.
 * KAISE KAAM KARTA HAI: Playwright sirf DEV tool hai (runtime dependency nahi). Installed na ho to "SKIP" print karke exit 0 (Mis ke PC par bench toote nahi).
 * CHALANA: node tools/smoke-test.js  |  node tools/smoke-test.js --full  |  node tools/smoke-test.js --shots previews  (exit 1 agar koi check fail) */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log('smoke-test: SKIP (playwright not installed -- `npm i -g playwright` se chalao)'); process.exit(0); }
const ROOT = path.join(__dirname, '..'), ARGS = process.argv.slice(2), FULL = ARGS.includes('--full'), SHOTS = ARGS.includes('--shots') ? ARGS[ARGS.indexOf('--shots') + 1] : null;
const GLOBALS = ['Phaser', 'GK', 'Iso', 'ASSET_MANIFEST', 'ROSTER', 'ABILITY_PARAMS', 'CHAPTERS', 'NPC_DATA', 'WorldMap', 'WorldNav', 'WorldSim', 'Campaign', 'CampaignSave', 'NpcSim', 'BattleSim',
  'GKMobile', 'GKAudio', 'GKBanner', 'GKStory', 'GKUI', 'GKOW', 'GKCamp', 'GKCampX', 'game'];   // naya global module = yahan jodo
// [pehle, baad mein] -- index.html mein yeh order zaroori (baad wala pehle wale ko load time par use karta hai)
const DEPS = [['lib/phaser.min.js', 'src/main.js'], ['src/core/constants.js', 'src/systems/iso.js'], ['src/data/roster.js', 'src/ui/ui.js'], ['src/data/chapters.js', 'src/ui/story.js'],
  ['src/systems/world-sim.js', 'src/systems/world-sim-ext.js'], ['src/systems/world-sim-ext.js', 'src/systems/world-sim-p7.js'], ['src/systems/world-sim-p7.js', 'src/systems/campaign.js'],
  ['src/systems/campaign.js', 'src/systems/save.js'], ['src/ui/mobile.js', 'src/systems/audio.js'], ['src/systems/audio.js', 'src/ui/ui.js'], ['src/ui/banner.js', 'src/ui/ui.js'],
  ['src/ui/story.js', 'src/ui/ui.js'], ['src/ui/campaign-ui.js', 'src/ui/campaign-screens.js'], ['src/scenes/OverworldScene.js', 'src/main.js'], ['src/scenes/BattleScene.js', 'src/main.js']];
/* src/ ke saare `window.Xyz` (capital) guards scan -- browser builtins chhod ke. Naya module aaye to yeh khud pakad lega. */
const BUILTIN = { AudioContext: 1, Image: 1, Event: 1 };
const WGUARDS = (() => { const set = {}; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js'))
  for (const m of fs.readFileSync(p, 'utf8').matchAll(/window\.([A-Z][A-Za-z_]+)/g)) if (!BUILTIN[m[1]]) set[m[1]] = 1; } })(path.join(ROOT, 'src')); return Object.keys(set).sort(); })();
const VIEWS = FULL ? [[1280, 720], [844, 390], [740, 360]] : [[1280, 720]];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml' };
let fails = 0; const ok = (c, m) => { console.log((c ? '  OK   ' : '  FAIL ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function serve() {                                                                   // static file server (repo root), sirf GET
  const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0].split('#')[0]); const f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!f.startsWith(ROOT)) { s.writeHead(403); return s.end(); }
    fs.readFile(f, (e, b) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); s.end(b); }); });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}
function watch(pg, bag) {                                                            // console error / page error / failed request sab bag mein
  pg.on('console', m => { if (m.type() === 'error') bag.push('console: ' + m.text()); });
  pg.on('pageerror', e => bag.push('pageerror: ' + e.message));
  pg.on('requestfailed', r => { if (!/sw\.js|favicon/.test(r.url())) bag.push('requestfailed: ' + r.url() + ' ' + (r.failure() || {}).errorText); });
  pg.on('response', r => { if (r.status() >= 400) bag.push('http ' + r.status() + ': ' + r.url()); });
}
async function boot(pg, base, q) { await pg.goto(base + '/index.html' + (q || '')); await pg.waitForFunction(() => window.game && window.GKUI && document.getElementById('gk-menu'), null, { timeout: 20000 }); await sleep(800); }

async function startup(ctx, base, w, h) {
  const pg = await ctx.newPage(), bag = []; watch(pg, bag); await pg.setViewportSize({ width: w, height: h }); await boot(pg, base);
  const missing = await pg.evaluate(G => G.filter(k => { try { return new Function('return typeof ' + k)() === 'undefined'; } catch (e) { return true; } }), GLOBALS);
  ok(missing.length === 0, `${w}x${h} globals defined (${GLOBALS.length})${missing.length ? ' missing: ' + missing.join(',') : ''}`);
  // BUG CLASS (Phase 7): src mein jo bhi `window.X` guard hai, X sach mein window par hona chahiye (top-level const window par nahi hota => guard hamesha false)
  const wmiss = await pg.evaluate(G => G.filter(k => typeof window[k] === 'undefined'), WGUARDS);
  ok(wmiss.length === 0, `${w}x${h} window.* guards resolve (${WGUARDS.length} names scanned in src/: ${WGUARDS.join(' ')})${wmiss.length ? ' UNDEFINED: ' + wmiss.join(',') : ''}`);
  const order = await pg.evaluate(() => [...document.scripts].map(s => s.getAttribute('src')).filter(Boolean));
  const badOrder = DEPS.filter(([a, b]) => order.indexOf(a) < 0 || order.indexOf(b) < 0 || order.indexOf(a) > order.indexOf(b));
  ok(badOrder.length === 0, `${w}x${h} script order (${order.length} scripts, ${DEPS.length} rules)${badOrder.length ? ' bad: ' + badOrder.map(x => x.join(' > ')).join('; ') : ''}`);
  const menuVis = await pg.evaluate(() => { const m = document.getElementById('gk-menu'); return !!m && !m.classList.contains('gk-hide') && m.getBoundingClientRect().height > 0; });
  ok(menuVis, `${w}x${h} menu visible`);
  ok(bag.length === 0, `${w}x${h} console/page errors + failed requests = ${bag.length}${bag.length ? '\n         ' + bag.slice(0, 6).join('\n         ') : ''}`);
  return pg;
}
/* cutscene card viewport ke andar? har line + button poora dikhna chahiye (kata nahi) */
async function cutFits(pg) {
  return pg.evaluate(() => { const o = document.getElementById('gk-cut'); if (!o || o.classList.contains('gk-hide')) return 'no cutscene';
    const H = window.innerHeight, W = window.innerWidth, els = [...o.querySelectorAll('.gk-title, .gk-cutlines p, #gk-cutgo')], bad = [];
    for (const e of els) { const r = e.getBoundingClientRect(); if (r.top < -1 || r.bottom > H + 1 || r.left < -1 || r.right > W + 1 || e.scrollWidth > e.clientWidth + 2) bad.push((e.id || e.tagName) + ' ' + Math.round(r.top) + '..' + Math.round(r.bottom)); }
    return bad.length ? bad.join(', ') : ''; });
}
async function chapters(ctx, base, w, h) {
  const pg = await ctx.newPage(), bag = []; watch(pg, bag); await pg.setViewportSize({ width: w, height: h }); await boot(pg, base);
  await pg.evaluate(() => localStorage.removeItem('gk-story-v1')); await pg.reload(); await pg.waitForFunction(() => window.GKStory && document.getElementById('gk-menu')); await sleep(600);
  for (let n = 1; n <= 8; n++) {
    await pg.evaluate(n => GKStory.launch(n, {}), n); await sleep(3800);                // intro lines animate (~3.5 s)
    const fit = await cutFits(pg); ok(fit === '', `${w}x${h} ch${n} intro cutscene fits${fit ? ': ' + fit : ''}`);
    await pg.keyboard.press('Escape');                                                 // Esc = To battle! (router)
    await pg.waitForFunction(() => { const s = window.game.scene.getScene('BattleScene'); return s && s.sys.isActive() && s.sim && s.sim.tick > 20; }, null, { timeout: 20000 });
    if (n === 1) { const tips = await pg.evaluate(async () => { const seen = []; const t0 = performance.now(); while (performance.now() - t0 < 16000) { const e = document.getElementById('gk-toast'); const x = e && e.textContent; if (x && seen.indexOf(x) < 0) seen.push(x); await new Promise(r => setTimeout(r, 250)); } return seen; });
      const ordersHint = tips.filter(t => /Follow|Hold|Charge|Q |E |R |formation|1 =|2 =|3 =/i.test(t));
      ok(ordersHint.length >= 2, `${w}x${h} ch1 order tutorial hints: ${ordersHint.length} (${ordersHint.slice(0, 3).map(t => '"' + t.slice(0, 40) + '"').join(', ')})`); }
    await pg.evaluate(() => { const s = window.game.scene.getScene('BattleScene').sim; s.over = true; s.winner = 0; s.endReason = 'conquest'; });   // force win (UI flow test, sim balance bench-sim karta hai)
    await pg.waitForFunction(() => { const r = document.getElementById('gk-result'); return r && !r.classList.contains('gk-hide'); }, null, { timeout: 10000 });
    await pg.evaluate(() => [...document.querySelectorAll('#gk-result button')].find(b => /Continue/.test(b.textContent)).click()); await sleep(3800);
    const fo = await cutFits(pg); ok(fo === '', `${w}x${h} ch${n} outro cutscene fits${fo ? ': ' + fo : ''}`);
    await pg.keyboard.press('Escape'); await sleep(500);
    const saved = await pg.evaluate(n => { try { return (JSON.parse(localStorage.getItem('gk-story-v1')).done >> (n - 1)) & 1; } catch (e) { return -1; } }, n);
    await pg.reload(); await pg.waitForFunction(() => window.GKStory && document.getElementById('gk-menu')); await sleep(500);
    const persist = await pg.evaluate(n => GKStory.isDone(n) && (n === 8 || GKStory.available(n + 1)), n);
    ok(saved === 1 && persist, `${w}x${h} ch${n} win -> saved -> reload -> done${n < 8 ? ' + ch' + (n + 1) + ' available' : ' (all 8)'}`);
  }
  ok(bag.length === 0, `${w}x${h} chapters flow console errors = ${bag.length}${bag.length ? '\n         ' + bag.slice(0, 6).join('\n         ') : ''}`);
  await pg.close();
}
async function campaignSave(ctx, base) {
  const pg = await ctx.newPage(), bag = []; watch(pg, bag); await pg.setViewportSize({ width: 1280, height: 720 }); await boot(pg, base);
  await pg.evaluate(() => GKUI.newCampaign()); await pg.waitForFunction(() => { const s = window.game.scene.getScene('OverworldScene'); return s && s.sys.isActive() && s.sim; }, null, { timeout: 20000 }); await sleep(1500);
  await pg.keyboard.press('Escape'); await sleep(300);
  const a = await pg.evaluate(() => { const s = window.game.scene.getScene('OverworldScene'); s.sim.pGold[0] = 4321; const r = s.saveTo('1'); return { ok: r.ok, bytes: r.bytes, day: s.sim.day, gold: Math.round(s.sim.pGold[0]), size: s.sim.size(0), h: s.sim.hash() }; });
  await pg.reload(); await boot(pg, base); await pg.evaluate(() => GKUI.continueCampaign('1'));
  await pg.waitForFunction(() => { const s = window.game.scene.getScene('OverworldScene'); return s && s.sys.isActive() && s.sim; }, null, { timeout: 20000 }); await sleep(800);
  const b = await pg.evaluate(() => { const s = window.game.scene.getScene('OverworldScene'); return { day: s.sim.day, gold: Math.round(s.sim.pGold[0]), size: s.sim.size(0) }; });
  ok(a.ok && a.day === b.day && a.gold === b.gold && a.size === b.size, `campaign save (${a.bytes} B) -> reload -> load: day ${a.day}/${b.day} gold ${a.gold}/${b.gold} men ${a.size}/${b.size}`);
  ok(bag.length === 0, `campaign flow console errors = ${bag.length}${bag.length ? '\n         ' + bag.slice(0, 6).join('\n         ') : ''}`);
  await pg.close();
}
async function camFight(ctx, base) {
  const pg = await ctx.newPage(), bag = []; watch(pg, bag); await pg.setViewportSize({ width: 1280, height: 720 }); await boot(pg, base, '?cam=fight');
  await pg.evaluate(() => GKUI.startChapterBattle(GKStory.battleCfg(5, 'high')));
  await pg.waitForFunction(() => { const s = window.game.scene.getScene('BattleScene'); return s && s.sim && s.sim.time > 12; }, null, { timeout: 40000 }); await sleep(1200);
  const r = await pg.evaluate(() => { const s = window.game.scene.getScene('BattleScene'), c = s.cameras.main, v = c.worldView; let inV = 0, n = 0; const sim = s.sim;
    for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) { n++; const x = s.ox + (sim.x[i] - sim.y[i]) * 32, y = s.oy + (sim.x[i] + sim.y[i]) * 16; if (x >= v.x && x <= v.right && y >= v.y && y <= v.bottom) inV++; }
    return { tac: s.tac, zoom: +c.zoom.toFixed(2), inView: inV, alive: n, btn: document.getElementById('gk-tacbtn').textContent, bh: document.getElementById('gk-tacbtn').getBoundingClientRect().height }; });
  ok(r.tac && r.inView > 0, `?cam=fight tactical after 10 s: on=${r.tac} zoom ${r.zoom} units in view ${r.inView}/${r.alive} button "${r.btn}" ${Math.round(r.bh)} px`);
  ok(r.bh >= 44, 'tactical HUD button >= 44 px');
  await pg.keyboard.press('v'); await sleep(300); const off = await pg.evaluate(() => window.game.scene.getScene('BattleScene').tac); ok(off === false, 'V toggles tactical off (commander follow)');
  ok(bag.length === 0, `camera test console errors = ${bag.length}`); await pg.close();
}
async function offline(b, base) {
  const ctx = await b.newContext(), pg = await ctx.newPage(), bag = []; await pg.setViewportSize({ width: 1280, height: 720 });
  await boot(pg, base, '?pwa'); const sw = await pg.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  await pg.waitForFunction(async () => { const ks = await caches.keys(); if (!ks.length) return false; const c = await caches.open(ks[0]); return (await c.keys()).length > 200; }, null, { timeout: 60000, polling: 1000 });
  const nCache = await pg.evaluate(async () => { const ks = await caches.keys(); const c = await caches.open(ks[0]); return ks[0] + ' ' + (await c.keys()).length; });
  await ctx.setOffline(true); watch(pg, bag); await pg.reload(); await pg.waitForFunction(() => window.game && document.getElementById('gk-menu'), null, { timeout: 20000 }); await sleep(800);
  await pg.evaluate(() => GKUI.startChapterBattle(GKStory.battleCfg(1, 'auto'))); await pg.waitForFunction(() => { const s = window.game.scene.getScene('BattleScene'); return s && s.sim && s.sim.tick > 40; }, null, { timeout: 20000 });
  ok(sw && bag.length === 0, `OFFLINE: SW active, cache ${nCache} files, reload offline -> menu + battle run, errors ${bag.length}${bag.length ? '\n         ' + bag.slice(0, 4).join('\n         ') : ''}`);
  await ctx.close();
}
async function shots(b, base, dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [w, h] of [[1280, 720], [844, 390]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 }), pg = await ctx.newPage(), tag = w + 'x' + h; await boot(pg, base, '?cam=fight');   // dsf 1 = exact 1280x720 / 844x390 px (repo size chhota)
    await pg.screenshot({ path: path.join(dir, tag + '-1-menu.png') });
    await pg.evaluate(() => GKStory.launch(1, {})); await sleep(4200); await pg.screenshot({ path: path.join(dir, tag + '-2-story-cutscene.png') }); await pg.keyboard.press('Escape'); await sleep(500);
    for (const [n, name] of [[5, '3-battle-sands-of-ctesiphon'], [3, '4-battle-winter-snow']]) {
      await pg.evaluate(n => { GKUI.toMenu(); GKUI.startChapterBattle(GKStory.battleCfg(n, 'high')); }, n);
      await pg.waitForFunction(() => { const s = window.game.scene.getScene('BattleScene'); return s && s.sim && s.sim.time > 13; }, null, { timeout: 40000 }); await sleep(1500);
      await pg.screenshot({ path: path.join(dir, `${tag}-${name}.png`) });
    }
    await pg.evaluate(() => { GKUI.toMenu(); GKBanner.openEditor(); }); await sleep(800); await pg.screenshot({ path: path.join(dir, tag + '-5-clan-banner.png') }); await pg.keyboard.press('Escape');
    await pg.evaluate(() => GKUI.newCampaign()); await pg.waitForFunction(() => { const s = window.game.scene.getScene('OverworldScene'); return s && s.sim; }, null, { timeout: 20000 }); await sleep(2500);
    await pg.keyboard.press('Escape'); await sleep(300); await pg.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Skip tips/.test(x.textContent)); if (b) b.click(); }); await sleep(2500);
    await pg.screenshot({ path: path.join(dir, tag + '-6-crown-basin.png') }); console.log('  shots ' + tag + ' -> ' + dir); await ctx.close();
  }
}

(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port, b = await chromium.launch(), t0 = Date.now();
  try {
    const ctx = await b.newContext();
    for (const [w, h] of VIEWS) { const pg = await startup(ctx, base, w, h); await pg.close(); }
    if (FULL) { for (const [w, h] of VIEWS) await chapters(ctx, base, w, h); await campaignSave(ctx, base); await camFight(ctx, base); await offline(b, base); }
    await ctx.close();
    if (SHOTS) await shots(b, base, path.resolve(SHOTS));
  } catch (e) { ok(false, 'exception: ' + e.message.split('\n')[0]); }
  await b.close(); srv.close();
  console.log(`smoke-test${FULL ? ' --full' : ''}: ${fails ? 'FAIL (' + fails + ')' : 'OK'} in ${((Date.now() - t0) / 1000).toFixed(0)} s`); process.exit(fails ? 1 : 0);
})();
// end of smoke-test.js -- naya global = GLOBALS, naya script dependency = DEPS, naya viewport = VIEWS. Playwright dev-only (runtime mein kabhi nahi).
