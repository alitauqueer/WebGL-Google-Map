const { chromium } = require('playwright'); const fs = require('fs');
const fakeGoogle = fs.readFileSync(__dirname + '/fake-google.js', 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stats = (a) => { const s = [...a].sort((x, y) => x - y); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; const avg = a.reduce((x, y) => x + y, 0) / a.length; return { frames: a.length, avg: +avg.toFixed(1), p95: +q(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1), fps: +(1000 / avg).toFixed(1) }; };
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(fakeGoogle);
  await page.addInitScript(() => {
    window.__long = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ entryTypes: ['longtask'] }); } catch (e) {}
    window.__sweep = (kind, ms) => new Promise((res) => {
      const times = []; let last = performance.now(); const t0 = last; const m = window.__map;
      const f = (now) => { const p = (now - t0) / ms; if (p >= 1) { res(times); return; }
        if (kind === 'zoom') m.moveCamera({ center: { lat: 28.6, lng: 77.2 }, zoom: 5 + 6 * (0.5 - 0.5 * Math.cos(2 * Math.PI * p)) });
        else m.moveCamera({ center: { lat: 28.6, lng: 77.2 + 3 * Math.sin(2 * Math.PI * p) }, zoom: 8 });
        times.push(now - last); last = now; requestAnimationFrame(f); };
      requestAnimationFrame(f); });
    window.__twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now()))));
  });
  await page.goto('http://localhost:4300/index.html');
  await page.waitForFunction(() => window.__deck && window.__deck.props.layers.length, null, { timeout: 30000 });
  await sleep(1000);
  const live = page.locator('label.tool', { hasText: 'Live refresh' }).locator('input');
  const cluster = page.locator('label.tool', { hasText: 'Cluster' }).locator('input');
  await live.uncheck();
  const setN = async (n) => { await page.locator('.chips button', { hasText: new RegExp('^' + n + '$') }).click(); await sleep(1800); };
  const reset = async () => { await page.evaluate(() => window.__map.moveCamera({ center: { lat: 22.5, lng: 80 }, zoom: 5 })); await sleep(500); };

  const rows = [];
  for (const n of [1000, 5000, 10000, 20000]) {
    await setN(n);
    for (const mode of ['cluster ON', 'cluster OFF']) {
      if (mode === 'cluster ON') await cluster.check(); else await cluster.uncheck();
      await reset(); await page.evaluate(() => window.__sweep('zoom', 800)); // warm-up
      await reset();
      const z = stats(await page.evaluate(() => window.__sweep('zoom', 4000)));
      await sleep(400); await reset();
      const pn = stats(await page.evaluate(() => { window.__map.moveCamera({ center: { lat: 28.6, lng: 77.2 }, zoom: 8 }); return window.__sweep('pan', 4000); }));
      // idle-time work (cluster query + layer rebuild) at zoom 8 Delhi
      await page.evaluate(() => window.__map.moveCamera({ center: { lat: 28.6, lng: 77.2 }, zoom: 8 })); await sleep(300);
      const idle = await page.evaluate(async () => { const out = []; for (let i = 0; i < 12; i++) { const t0 = performance.now(); window.__map.fire('idle'); const sync = performance.now() - t0; const t1 = await window.__twoFrames(); out.push([sync, t1 - t0]); await new Promise((r) => setTimeout(r, 80)); } return out; });
      const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
      rows.push({ n, mode, zoom: z, pan: pn, idleSyncMs: +med(idle.map((x) => x[0])).toFixed(1), idleToFrameMs: +med(idle.map((x) => x[1])).toFixed(1) });
      console.log(JSON.stringify(rows[rows.length - 1]));
    }
  }

  // filter switch latency at 20k (cluster ON)
  await setN(20000); await cluster.check(); await reset();
  const filt = [];
  for (const idx of [2, 1, 3, 1, 4, 1, 5, 1]) {
    const dt = await page.evaluate(async (idx) => { const t0 = performance.now(); document.querySelector(`.status-item:nth-child(${idx})`).click(); const t1 = await window.__twoFrames(); return t1 - t0; }, idx);
    filt.push({ to: ['All', 'Moving', 'Stopped', 'Idling', 'Offline'][idx - 1], ms: +dt.toFixed(0) }); await sleep(300);
  }
  console.log('FILTER_SWITCH_20k', JSON.stringify(filt));

  // live refresh tick at 20k (cluster ON and OFF): longest long-task + frame gaps over 6.5s
  for (const mode of ['cluster ON', 'cluster OFF']) {
    if (mode === 'cluster ON') await cluster.check(); else await cluster.uncheck();
    await page.evaluate(() => { window.__long.length = 0; }); await live.check();
    const gaps = await page.evaluate(() => new Promise((res) => { const g = []; let last = performance.now(); const t0 = last; const f = (n) => { g.push(n - last); last = n; if (n - t0 < 6500) requestAnimationFrame(f); else res(g); }; requestAnimationFrame(f); }));
    const lt = await page.evaluate(() => window.__long.slice());
    await live.uncheck();
    console.log('LIVE_TICK_20k ' + mode, JSON.stringify({ ...stats(gaps), longTasks: lt.length, longestLongTaskMs: lt.length ? Math.round(Math.max(...lt)) : 0 }));
  }
  fs.writeFileSync('perf-webgl.json', JSON.stringify(rows, null, 1));
  await browser.close();
})().catch((e) => { console.error('PERF CRASH', e); process.exit(2); });
