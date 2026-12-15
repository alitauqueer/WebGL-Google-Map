const { chromium } = require('playwright'); const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(fs.readFileSync('fake-google.js', 'utf8'));
  await page.addInitScript(() => { window.__long = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ entryTypes: ['longtask'] }); } catch (e) {} });
  await page.goto('http://localhost:4300/index.html'); await page.waitForFunction(() => window.__deck && window.__deck.props.layers.length, null, { timeout: 30000 }); await sleep(800);
  const live = page.locator('label.tool', { hasText: 'Live refresh' }).locator('input'), cluster = page.locator('label.tool', { hasText: 'Cluster' }).locator('input');
  await live.uncheck();
  for (const n of [4000, 5000, 10000]) {
    await page.locator('.chips button', { hasText: new RegExp('^' + n + '$') }).click(); await sleep(1500);
    for (const [mode, zoom] of [['cluster ON z5', 5], ['cluster ON z11 (Delhi)', 11], ['cluster OFF z5', 5]]) {
      if (mode.startsWith('cluster ON')) await cluster.check(); else await cluster.uncheck();
      await page.evaluate((z) => window.__map.moveCamera({ center: { lat: z === 11 ? 28.61 : 22.5, lng: z === 11 ? 77.21 : 80 }, zoom: z }), zoom); await sleep(600);
      await page.evaluate(() => { window.__long.length = 0; }); await live.check();
      const g = await page.evaluate(() => new Promise((res) => { const a = []; let last = performance.now(); const t0 = last; const f = (n) => { a.push(n - last); last = n; if (n - t0 < 11500) requestAnimationFrame(f); else res(a); }; requestAnimationFrame(f); })); // covers 2 ticks (5s each)
      const lt = await page.evaluate(() => window.__long.slice()); await live.uncheck();
      const s = [...g].sort((a, b) => a - b); console.log(JSON.stringify({ n, mode, fps: +(1000 / (g.reduce((a, b) => a + b, 0) / g.length)).toFixed(1), worstFrameMs: Math.round(s[s.length - 1]), longTasks: lt.length, longestMs: lt.length ? Math.round(Math.max(...lt)) : 0 }));
    }
  }
  await browser.close();
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
