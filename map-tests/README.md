# Map tests

Real Google Maps / API key ki zaroorat nahi: `fake-google.js` ek fake google.maps deta hai (real mercator zoom/pan math),
aur `src/e2e-shim/google-maps-overlay.ts` real deck.gl `Deck` ko us par chalata hai.

## 1. Logic tests (node, ~1s)
    npx esbuild map-tests/logic.test.ts --bundle --platform=node --format=cjs --outfile=map-tests/logic.bundle.js \
      --alias:@deck.gl/google-maps=./map-tests/stub-overlay.ts --alias:@deck.gl/layers=./map-tests/stub-layers.ts
    node map-tests/logic.bundle.js

## 2. Browser tests + performance (Playwright + Chrome)
    npm i -D playwright
    npx ng build --configuration e2e --output-path dist-e2e
    (cd dist-e2e/browser && python3 -m http.server 4300) &
    node map-tests/e2e.js          # 31 functional checks (zoom, pan, cluster, filters, popup, labels, rotation, live refresh)
    node map-tests/perf-webgl.js   # zoom/pan sweeps, filter switch, live tick
    node map-tests/perf-live.js
    node map-tests/perf-dom.js     # naive DOM-marker baseline
Scripts me Chrome path `/usr/bin/google-chrome` hai; apne system ke hisaab se `executablePath` badlo.
Asli GPU wali machine par chalao to WebGL ke numbers is sandbox (software GL) se kaafi behtar aayenge.
