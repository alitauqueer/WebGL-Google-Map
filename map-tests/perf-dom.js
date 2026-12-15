// Baseline: "naive DOM marker" model (jaise AdvancedMarkerElement): N div+img+label, har frame har marker ka transform update.
const { chromium } = require('playwright');
const stats = (a) => { const s = [...a].sort((x, y) => x - y); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; const avg = a.reduce((x, y) => x + y, 0) / a.length; return { frames: a.length, avg: +avg.toFixed(1), p95: +q(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1), fps: +(1000 / avg).toFixed(1) }; };
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.setContent(`<style>body{margin:0}#map{position:relative;width:1280px;height:720px;overflow:hidden;background:#dfe8ee}
   .m{position:absolute;left:0;top:0;will-change:auto}.m img{width:30px;height:32px;display:block}
   .m .l{position:absolute;top:34px;left:-20px;font:10px monospace;background:#fffefd;border:1px solid #000;border-radius:10px;padding:2px;white-space:nowrap;box-shadow:0 4px 4px rgba(0,0,0,.25);display:none}
   #map.labels .l{display:block}</style><div id="map"></div>`);
  const out = [];
  for (const n of [1000, 5000, 10000, 20000]) {
    const res = await page.evaluate(async (n) => {
      const map = document.getElementById('map'); map.innerHTML = ''; map.className = '';
      const svg = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="64" viewBox="0 0 60 64"><rect x="14" y="20" width="32" height="40" rx="4" fill="#0c9f41"/><rect x="16" y="3" width="28" height="19" rx="6" fill="#0c9f41"/></svg>');
      let a = 12345; const rnd = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const cities = [[28.61, 77.21], [19.07, 72.87], [12.97, 77.59], [13.08, 80.27], [22.57, 88.36], [17.38, 78.48], [18.52, 73.85]];
      const wx = (lng) => (lng + 180) / 360, wy = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
      const pts = []; const els = [];
      const frag = document.createDocumentFragment();
      for (let i = 0; i < n; i++) {
        const c = cities[Math.floor(rnd() * cities.length)]; const lat = c[0] + (rnd() + rnd() + rnd() + rnd() - 2) * 1.4, lng = c[1] + (rnd() + rnd() + rnd() + rnd() - 2) * 1.4;
        pts.push([wx(lng), wy(lat)]);
        const d = document.createElement('div'); d.className = 'm'; const img = document.createElement('img'); img.src = svg; img.style.transform = `rotate(${Math.floor(rnd() * 360)}deg)`;
        const l = document.createElement('div'); l.className = 'l'; l.textContent = 'MH12AB' + (1000 + i); d.appendChild(l); d.appendChild(img); frag.appendChild(d); els.push(d);
      }
      map.appendChild(frag);
      const place = (lat, lng, z) => { const s = 256 * Math.pow(2, z), cx = wx(lng) * s, cy = wy(lat) * s; map.classList.toggle('labels', z >= 9);
        for (let i = 0; i < n; i++) { els[i].style.transform = `translate(${(pts[i][0] * s - cx + 640) | 0}px,${(pts[i][1] * s - cy + 360) | 0}px)`; } };
      const sweep = (kind, ms) => new Promise((res) => { const times = []; let last = performance.now(); const t0 = last;
        const f = (now) => { const p = (now - t0) / ms; if (p >= 1) { res(times); return; }
          if (kind === 'zoom') place(28.6, 77.2, 5 + 6 * (0.5 - 0.5 * Math.cos(2 * Math.PI * p))); else place(28.6, 77.2 + 3 * Math.sin(2 * Math.PI * p), 8);
          times.push(now - last); last = now; requestAnimationFrame(f); }; requestAnimationFrame(f); });
      await sweep('zoom', 600); // warm-up
      const z = await sweep('zoom', 4000), p = await sweep('pan', 4000);
      return { z, p, dom: document.getElementsByTagName('*').length };
    }, n);
    const row = { n, domNodes: res.dom, zoom: stats(res.z), pan: stats(res.p) }; out.push(row); console.log(JSON.stringify(row));
  }
  await browser.close();
})().catch((e) => { console.error('DOM PERF CRASH', e); process.exit(2); });
