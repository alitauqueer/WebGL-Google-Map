const { chromium } = require('playwright');
const fs = require('fs');
const fakeGoogle = fs.readFileSync(__dirname + '/fake-google.js', 'utf8');
let pass = 0, fail = 0;
const t = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra !== '' ? '  -> ' + extra : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  await page.addInitScript(fakeGoogle);
  await page.goto('http://localhost:4300/index.html');
  await page.waitForFunction(() => window.__deck && window.__deck.props.layers && window.__deck.props.layers.length, null, { timeout: 30000 });
  await sleep(800);
  await page.locator('label.tool', { hasText: 'Live refresh' }).locator('input').uncheck(); // deterministic comparisons
  await sleep(500);

  const gl = await page.evaluate(() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); return g ? g.getParameter(g.VERSION) + ' | ' + (g.getExtension('WEBGL_debug_renderer_info') ? g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) : '') : null; });
  console.log('WebGL:', gl);
  t('WebGL2 available in headless chrome', !!gl);

  const info = () => page.evaluate(() => {
    const ls = window.__deck.props.layers.flat(); const g = (id) => ls.find((l) => l.id === id).props;
    const cl = g('vehicle-clusters').data, ic = g('vehicle-icons').data, lb = g('vehicle-labels').data;
    return { clusters: cl.length, clusterPts: cl.reduce((s, f) => s + f.properties.point_count, 0), icons: ic.length, labels: lb.length,
      iconStatuses: [...new Set(ic.map((d) => d.vehicle.status))], zoom: window.__map.getZoom() };
  });
  const counts = async () => page.$$eval('.status-item .count', (els) => els.map((e) => +e.textContent));
  const mapBox = async () => page.$eval('#deck-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const project = (lng, lat) => page.evaluate(([lng, lat]) => window.__deck.getViewports()[0].project([lng, lat]), [lng, lat]);
  const settle = async (ms = 400) => { await sleep(ms); };

  // 1. initial render
  let c = await counts();
  t('status bar counts: All=5000 and sum of 4 statuses = 5000', c[0] === 5000 && c[1] + c[2] + c[3] + c[4] === 5000, JSON.stringify(c));
  let i0 = await info();
  t('initial: clustered view draws far fewer objects than 5000', i0.clusters + i0.icons < 1500 && i0.clusters > 0, JSON.stringify(i0));
  t('initial: every in-view vehicle accounted (clusterPts + singles = 5000)', i0.clusterPts + i0.icons === 5000, `${i0.clusterPts + i0.icons}`);
  await page.screenshot({ path: 'shots/01-initial-clusters.png' });

  // 2. zoom in via mouse wheel (real wheel events on map), then out
  const mb = await mapBox();
  await page.mouse.move(mb.x + mb.w / 2, mb.y + mb.h / 2);
  const zoomSeq = [];
  for (let k = 0; k < 4; k++) { await page.mouse.wheel(0, -100); await settle(350); zoomSeq.push((await info()).zoom); }
  const iz = await info();
  t('wheel zoom IN works (5 -> 9)', zoomSeq.join() === '6,7,8,9', zoomSeq.join());
  t('zoom in: clusters split into more/smaller groups', iz.clusters + iz.icons !== i0.clusters + i0.icons || iz.clusterPts < i0.clusterPts, `z9 -> clusters=${iz.clusters} singles=${iz.icons} (in padded view ${iz.clusterPts + iz.icons})`);
  for (let k = 0; k < 4; k++) { await page.mouse.wheel(0, 100); await settle(350); }
  const iback = await info();
  t('wheel zoom OUT returns to same zoom + identical cluster set', iback.zoom === 5 && iback.clusters === i0.clusters && iback.icons === i0.icons && iback.clusterPts === i0.clusterPts, `z${iback.zoom} clusters=${iback.clusters}`);

  // 3. drag pan
  const cBefore = await page.evaluate(() => window.__map.getCenter());
  await page.mouse.move(mb.x + 400, mb.y + 300); await page.mouse.down(); await page.mouse.move(mb.x + 200, mb.y + 250, { steps: 8 }); await page.mouse.up(); await settle(500);
  const cAfter = await page.evaluate(() => window.__map.getCenter());
  t('drag pan moves map centre', Math.abs(cAfter.lng - cBefore.lng) > 1, `${cBefore.lng.toFixed(2)} -> ${cAfter.lng.toFixed(2)}`);
  await page.evaluate(() => window.__map.moveCamera({ center: { lat: 22.5, lng: 80 }, zoom: 5 })); await settle(400);

  // 4. cluster click -> expand
  const bigCl = await page.evaluate(() => { const d = window.__deck.props.layers.flat().find((l) => l.id === 'vehicle-clusters').props.data; return d.sort((a, b) => b.properties.point_count - a.properties.point_count)[0].geometry.coordinates; });
  const p = await project(bigCl[0], bigCl[1]);
  const z0 = (await info()).zoom;
  await page.mouse.click(mb.x + p[0], mb.y + p[1]); await settle(500);
  const zc = (await info()).zoom;
  t('click on biggest cluster zooms in', zc > z0, `${z0} -> ${zc}`);
  await page.evaluate(() => window.__map.moveCamera({ center: { lat: 22.5, lng: 80 }, zoom: 5 })); await settle(400);

  // 5. status filter
  for (const [idx, name] of [[1, 'moving'], [2, 'stopped'], [3, 'idling'], [4, 'offline']]) {
    await page.click(`.status-item:nth-child(${idx + 1})`); await settle(500);
    const inf = await info(); const cc = await counts();
    t(`filter ${name}: draws only ${name} (${cc[idx]}), cluster color applied`, inf.clusterPts + inf.icons === cc[idx] && inf.iconStatuses.every((s) => s === name), `drawn=${inf.clusterPts + inf.icons}`);
    if (idx === 1) await page.screenshot({ path: 'shots/02-filter-moving.png' });
  }
  await page.click('.status-item:nth-child(1)'); await settle(500);
  t('filter All restores 5000', (await info()).clusterPts + (await info()).icons === 5000);

  // 6. cluster toggle
  const clusterBox = page.locator('label.tool', { hasText: 'Cluster' }).locator('input');
  await clusterBox.uncheck(); await settle(400);
  let io = await info();
  t('cluster OFF: 5000 single icons, 0 clusters', io.icons === 5000 && io.clusters === 0, JSON.stringify(io));
  await page.screenshot({ path: 'shots/03-cluster-off.png' });
  await clusterBox.check(); await settle(400);
  io = await info();
  t('cluster ON again: clustered', io.clusters > 0 && io.icons < 1000);

  // 7. vehicle click -> popup -> focus -> close (zoomed-in, real mouse picking)
  // choose a stopped vehicle from layer data after zooming close to a city
  await page.evaluate(() => window.__map.moveCamera({ center: { lat: 28.61, lng: 77.21 }, zoom: 11 })); await settle(600);
  const visiblePick = (status) => page.evaluate((status) => { const vp = window.__deck.getViewports()[0]; const d = window.__deck.props.layers.flat().find((l) => l.id === 'vehicle-icons').props.data; for (const o of d) { if (status && o.vehicle.status !== status) continue; const [x, y] = vp.project([o.lng, o.lat]); if (x > 380 && x < 980 && y > 120 && y < 640) return { lng: o.lng, lat: o.lat, reg: o.vehicle.registration_number, vin: o.vehicle.vin }; } return null; }, status);
  const near = await visiblePick();
  const pp = await project(near.lng, near.lat);
  await page.screenshot({ path: 'shots/04-zoom11-delhi.png' });
  await page.mouse.click(mb.x + pp[0], mb.y + pp[1]); await settle(600);
  const popupVisible = await page.locator('.popup').count();
  const popupReg = popupVisible ? await page.locator('.popup .reg').textContent() : '';
  t('click on vehicle opens popup with its reg number', popupVisible === 1 && popupReg.trim() === near.reg, `${popupReg.trim()} vs ${near.reg}`);
  const inf2 = await info();
  t('popup open: only the selected vehicle is drawn (focus mode)', inf2.icons === 1 && inf2.clusters === 0, JSON.stringify({ icons: inf2.icons, clusters: inf2.clusters }));
  t('popup open: map recentered/zoomed >= 12', inf2.zoom >= 12, `zoom ${inf2.zoom}`);
  await page.screenshot({ path: 'shots/05-popup-focus.png' });
  await page.click('.popup .close'); await settle(500);
  const inf3 = await info();
  t('close popup: popup gone and vehicles restored', (await page.locator('.popup').count()) === 0 && inf3.icons + inf3.clusters > 1, `icons=${inf3.icons} clusters=${inf3.clusters}`);

  // 8. reg-no label threshold + toggle
  await page.evaluate(() => window.__map.moveCamera({ center: { lat: 28.61, lng: 77.21 }, zoom: 11 })); await settle(500);
  let il = await info();
  t('labels visible at zoom 11 and = singles', il.labels === il.icons && il.labels > 0, `${il.labels}/${il.icons}`);
  await page.locator('label.tool', { hasText: 'Reg. No.' }).locator('input').uncheck(); await settle(300);
  t('label toggle OFF hides labels', (await info()).labels === 0);
  await page.locator('label.tool', { hasText: 'Reg. No.' }).locator('input').check(); await settle(300);
  await page.evaluate(() => window.__map.moveCamera({ center: { lat: 22.5, lng: 80 }, zoom: 5 })); await settle(400);
  t('labels hidden at zoom 5', (await info()).labels === 0);

  // 9. rotation visual: cluster OFF, zoom 14 around a vehicle
  await clusterBox.uncheck(); await settle(300);
  await page.evaluate(() => window.__map.moveCamera({ center: { lat: 19.07, lng: 72.87 }, zoom: 13 })); await settle(700);
  await page.screenshot({ path: 'shots/06-rotation-labels-z13.png' });
  const { execSync } = require('child_process');
  const pix = JSON.parse(execSync(`python3 -c "
from PIL import Image; import json
im=Image.open('shots/06-rotation-labels-z13.png').convert('RGB'); px=im.load(); w,h=im.size
cols={'moving':(12,159,65),'stopped':(170,0,191),'idling':(255,161,0),'offline':(122,122,122)}
print(json.dumps({k:sum(1 for x in range(w) for y in range(60,h) if all(abs(px[x,y][i]-c[i])<6 for i in range(3))) for k,c in cols.items()}))"`).toString());
  t('icons actually painted on canvas in all 4 status colours', Object.values(pix).every((n) => n > 150), JSON.stringify(pix));
  await clusterBox.check(); await settle(300);

  // 10. vehicle count switch
  await page.evaluate(() => window.__map.moveCamera({ center: { lat: 22.5, lng: 80 }, zoom: 5 })); await settle(500);
  for (const n of [1000, 20000, 4000]) {
    await page.locator('.chips button', { hasText: new RegExp('^' + n + '$') }).click(); await settle(1200);
    const cc = await counts(); const inf = await info();
    t(`switch to ${n} vehicles: counts + layer consistent`, cc[0] === n && cc[1] + cc[2] + cc[3] + cc[4] === n && inf.clusterPts + inf.icons >= 0.99 * n, `all=${cc[0]} drawn=${inf.clusterPts + inf.icons}`);
  }
  await page.locator('.chips button', { hasText: /^5000$/ }).click(); await settle(800);

  // 11. live refresh moves vehicles (cluster OFF so singles carry positions)
  await clusterBox.uncheck(); await settle(300);
  await page.locator('label.tool', { hasText: 'Live refresh' }).locator('input').check();
  const snap = () => page.evaluate(() => { const d = window.__deck.props.layers.flat().find((l) => l.id === 'vehicle-icons').props.data; const m = d.filter((x) => x.vehicle.status === 'moving').slice(0, 50), s = d.filter((x) => x.vehicle.status === 'stopped').slice(0, 50); return { m: m.map((x) => [x.vin, x.lat, x.lng]), s: s.map((x) => [x.vin, x.lat, x.lng]) }; });
  const a = await snap(); await sleep(5600); const b = await snap();
  const movedM = a.m.filter((x, i) => b.m[i] && (b.m[i][1] !== x[1] || b.m[i][2] !== x[2])).length;
  const movedS = a.s.filter((x, i) => b.s[i] && (b.s[i][1] !== x[1] || b.s[i][2] !== x[2])).length;
  t('live refresh (5s): moving vehicles moved, stopped did not', movedM === a.m.length && movedS === 0, `moving moved ${movedM}/${a.m.length}, stopped moved ${movedS}`);
  await page.locator('label.tool', { hasText: 'Live refresh' }).locator('input').uncheck();
  const a2 = await snap(); await sleep(5600); const b2 = await snap();
  t('live refresh OFF: nothing moves', JSON.stringify(a2) === JSON.stringify(b2));
  await page.locator('label.tool', { hasText: 'Live refresh' }).locator('input').check();
  await clusterBox.check();

  // 12. popup follows live data
  await page.evaluate(() => window.__map.moveCamera({ center: { lat: 28.61, lng: 77.21 }, zoom: 11 })); await settle(600);
  const mv = await visiblePick('moving');
  if (mv) {
    const q = await project(mv.lng, mv.lat); await page.mouse.click(mb.x + q[0], mb.y + q[1]); await settle(500);
    const loc1 = await page.locator('.popup dd').nth(3).textContent(); await sleep(5600); const loc2 = await page.locator('.popup dd').nth(3).textContent();
    t('popup location text updates on live refresh', loc1 !== loc2, `${loc1.trim()} -> ${loc2.trim()}`);
    await page.click('.popup .close');
  } else t('popup live-update (no moving vehicle in view?)', false);

  t('no console errors / page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('E2E CRASH', e); process.exit(2); });
