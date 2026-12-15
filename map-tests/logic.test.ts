import { GoogleMapsOverlay } from '@deck.gl/google-maps';
import { VehicleDeckLayer } from '../src/app/vehicle-deck-layer';
import { generateVehicles, stepVehicles, STATUS_META } from '../src/app/vehicle-data';

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -> ' + extra : ''}`); };

// ---- fake google map (web mercator bounds) ----
function fakeMap(center = { lat: 22.5, lng: 80 }, zoom = 5, w = 1280, h = 800) {
  const listeners: Record<string, Function[]> = {};
  const m: any = {
    center, zoom, camera: [] as any[],
    getZoom: () => m.zoom,
    getBounds: () => {
      const scale = 256 * Math.pow(2, m.zoom);
      const lngSpan = (w / scale) * 360;
      const toY = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
      const fromY = (y: number) => (360 / Math.PI) * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - 90;
      const cy = toY(m.center.lat), dy = h / scale / 2;
      const ne = { lat: () => fromY(cy - dy), lng: () => m.center.lng + lngSpan / 2 };
      const sw = { lat: () => fromY(cy + dy), lng: () => m.center.lng - lngSpan / 2 };
      return { getNorthEast: () => ne, getSouthWest: () => sw };
    },
    addListener: (e: string, f: Function) => { (listeners[e] ||= []).push(f); return { remove() { listeners[e] = (listeners[e] || []).filter(x => x !== f); } }; },
    moveCamera: (c: any) => { m.camera.push(c); if (c.zoom) m.zoom = c.zoom; if (c.center) m.center = c.center; },
    fire: (e: string) => (listeners[e] || []).forEach(f => f()),
  };
  return m;
}

const layersOf = () => {
  const ls: any[] = (GoogleMapsOverlay.last.props.layers as any[]);
  const by = (id: string) => ls.find(l => l.props.id === id).props;
  return { clusters: by('vehicle-clusters'), counts: by('vehicle-cluster-count'), icons: by('vehicle-icons'), labels: by('vehicle-labels') };
};

// ---- data generator ----
const v5k = generateVehicles(5000);
t('generator: 5000 vehicles', v5k.length === 5000);
t('generator: deterministic', JSON.stringify(generateVehicles(50).map(v => v.vin + v.gpsLatitude)) === JSON.stringify(generateVehicles(50).map(v => v.vin + v.gpsLatitude)));
t('generator: unique VINs', new Set(v5k.map(v => v.vin)).size === 5000);
t('generator: unique-ish reg numbers', new Set(v5k.map(v => v.registration_number)).size > 4900, String(new Set(v5k.map(v => v.registration_number)).size));
const inIndia = v5k.filter(v => v.gpsLatitude > 5 && v.gpsLatitude < 38 && v.gpsLongitude > 66 && v.gpsLongitude < 98).length;
t('generator: >97% points inside India box', inIndia / 5000 > 0.97, `${inIndia}`);
const dist: Record<string, number> = {}; v5k.forEach(v => dist[v.status] = (dist[v.status] || 0) + 1);
t('generator: all 4 statuses present', ['moving', 'stopped', 'idling', 'offline'].every(s => dist[s] > 300), JSON.stringify(dist));
t('generator: course within 0..359', v5k.every(v => v.gpsCourseInDegrees >= 0 && v.gpsCourseInDegrees < 360));
t('generator: speed only for moving', v5k.every(v => (v.status === 'moving') === (v.speed > 0)));

// ---- layer logic ----
const clicked: any[] = [];
const deck = new VehicleDeckLayer<any>(v => clicked.push(v));
const map = fakeMap();
deck.attach(map as any);
const items = (list: any[]) => list.map(v => ({ vin: v.vin, lat: v.gpsLatitude, lng: v.gpsLongitude, vehicle: v }));
deck.setVehicles(items(v5k));

// zoom 5, whole India visible -> every vehicle accounted for
const vis = (() => { const b = map.getBounds(); return `${b.getSouthWest().lat().toFixed(1)}..${b.getNorthEast().lat().toFixed(1)} / ${b.getSouthWest().lng().toFixed(1)}..${b.getNorthEast().lng().toFixed(1)}`; })();
let L = layersOf();
let total = L.clusters.data.reduce((s: number, f: any) => s + f.properties.point_count, 0) + L.icons.data.length;
const inView = v5k.filter(v => { const b = map.getBounds(); return v.gpsLatitude <= b.getNorthEast().lat() && v.gpsLatitude >= b.getSouthWest().lat() && v.gpsLongitude <= b.getNorthEast().lng() && v.gpsLongitude >= b.getSouthWest().lng(); }).length;
t('cluster z5: clusters+singles >= vehicles in view (padded bbox)', total >= inView && total <= 5000, `rendered=${total} inView=${inView} (view ${vis})`);
t('cluster z5: far fewer drawn objects than 5000', L.clusters.data.length + L.icons.data.length < 600, `${L.clusters.data.length} clusters + ${L.icons.data.length} singles`);

// zoom 18 on a city -> no clusters, only singles near
map.zoom = 18; map.center = { lat: v5k[0].gpsLatitude, lng: v5k[0].gpsLongitude }; map.fire('idle');
L = layersOf();
t('cluster z18: no clusters, vehicle shown as single', L.clusters.data.length === 0 && L.icons.data.length >= 1, `${L.icons.data.length} singles`);

// cluster off -> everything single
map.zoom = 5; map.center = { lat: 22.5, lng: 80 }; deck.setCluster(false);
L = layersOf();
t('cluster OFF: all 5000 drawn as icons, 0 clusters', L.icons.data.length === 5000 && L.clusters.data.length === 0);
deck.setCluster(true);

// rotation
const sample = L.icons.data?.[0];
deck.setCluster(false); L = layersOf();
const d0 = L.icons.data[10];
t('rotation: getAngle = -course (CW heading -> deck CCW)', L.icons.getAngle(d0) === -d0.vehicle.gpsCourseInDegrees);
t('icon: url + size', L.icons.getIcon(d0).url === d0.vehicle.iconUrl && L.icons.getSize === 32 && L.icons.sizeUnits === 'pixels');
t('icon: position is [lng,lat]', JSON.stringify(L.icons.getPosition(d0)) === JSON.stringify([d0.lng, d0.lat]));

// labels
map.zoom = 8; deck.setVehicles(items(v5k.slice(0, 200))); L = layersOf();
t('labels hidden below zoom 9', L.labels.data.length === 0);
map.zoom = 10; deck.render(); L = layersOf();
t('labels shown at zoom>=9 = reg numbers of drawn singles', L.labels.data.length === L.icons.data.length && L.labels.getText(L.labels.data[0]) === L.labels.data[0].vehicle.registration_number);
deck.setLabels(false); L = layersOf();
t('labels OFF toggle', L.labels.data.length === 0);
deck.setLabels(true);

// status color
for (const s of ['moving', 'stopped', 'idling', 'offline', 'all']) { deck.setStatus(s); }
deck.setCluster(true); map.zoom = 5; deck.setVehicles(items(v5k)); deck.setStatus('moving'); L = layersOf();
t('cluster color follows status (moving = green)', JSON.stringify(L.clusters.getFillColor.slice(0, 3)) === JSON.stringify([12, 159, 65]));
deck.setStatus('stopped'); L = layersOf();
t('cluster color follows status (stopped = purple)', JSON.stringify(L.clusters.getFillColor.slice(0, 3)) === JSON.stringify([170, 0, 191]));
deck.setStatus('all');

// filter simulation (like app: status tab -> subset)
const moving = v5k.filter(v => v.status === 'moving');
deck.setVehicles(items(moving)); map.zoom = 5; deck.render(); L = layersOf();
const mv = L.clusters.data.reduce((s: number, f: any) => s + f.properties.point_count, 0) + L.icons.data.length;
t('filter Moving: only moving vehicles drawn', mv <= moving.length && mv > 0 && L.icons.data.every((d: any) => d.vehicle.status === 'moving'), `${mv}/${moving.length}`);
deck.setVehicles(items(v5k));
// focus (popup open)
deck.setFocus(v5k[7].vin); L = layersOf();
t('focus: only selected vehicle visible, no clusters', L.icons.data.length === 1 && L.icons.data[0].vin === v5k[7].vin && L.clusters.data.length === 0);
deck.setFocus(null); L = layersOf();
t('focus cleared: all back', L.icons.data.length + L.clusters.data.length > 1);

// click callbacks
L.icons.onClick({ object: L.icons.data[0] ?? { vehicle: v5k[0] } });
t('vehicle click -> callback receives vehicle', clicked.length === 1);
L.icons.onClick({ object: null });
t('click on empty -> no callback', clicked.length === 1);

// cluster expand
deck.setCluster(true); map.zoom = 5; map.center = { lat: 22.5, lng: 80 }; deck.setVehicles(items(v5k)); L = layersOf();
const big = [...L.clusters.data].sort((a: any, b: any) => b.properties.point_count - a.properties.point_count)[0];
map.camera.length = 0; L.clusters.onClick({ object: big });
t('cluster click -> zoom in towards cluster centre', map.camera.length === 1 && map.camera[0].zoom > 5 && Math.abs(map.camera[0].center.lng - big.geometry.coordinates[0]) < 1e-9, JSON.stringify(map.camera[0]));
t('cluster label = point_count, radius grows with size', L.counts.getText(big) === String(big.properties.point_count) && L.clusters.getRadius(big) >= 16);

// merge mode
deck.setVehicles(items(v5k.slice(0, 100)));
deck.setVehicles(items([{ ...v5k[500] }]), true);
// (private items length indirectly: cluster OFF to count)
deck.setCluster(false); L = layersOf();
t('merge=true keeps previous + adds new (101)', L.icons.data.length === 101);
deck.clear(); L = layersOf();
t('clear() empties layer', L.icons.data.length === 0 && L.clusters.data.length === 0);

// live refresh
const sim = generateVehicles(1000); const before = sim.map(v => [v.gpsLatitude, v.gpsLongitude, v.status]);
stepVehicles(sim);
const movedMoving = sim.every((v, i) => v.status !== 'moving' ? (v.gpsLatitude === before[i][0] && v.gpsLongitude === before[i][1]) : (v.gpsLatitude !== before[i][0]));
t('live step: moving vehicles move, others stay', movedMoving);
t('live step: course stays in 0..360', sim.every(v => v.gpsCourseInDegrees >= 0 && v.gpsCourseInDegrees < 360));

deck.destroy();
t('destroy() does not throw', true);

// ---- timing (pure JS, node) ----
console.log('\n--- JS timings (this sandbox, 2 vCPU) ---');
for (const n of [5000, 20000, 50000, 100000]) {
  const vs = generateVehicles(n); const it = items(vs);
  const d = new VehicleDeckLayer<any>(() => {}); const m = fakeMap(); d.attach(m as any);
  let t0 = performance.now(); d.setVehicles(it); const build = performance.now() - t0;   // index build + first render
  const zs = [4.7, 5, 6, 7, 8, 9, 10, 12, 14]; t0 = performance.now(); let k = 0;
  for (let r = 0; r < 20; r++) for (const z of zs) { m.zoom = z; d.render(); k++; }
  const per = (performance.now() - t0) / k;
  console.log(`n=${String(n).padStart(6)}  index+first render ${build.toFixed(1).padStart(7)} ms   re-render (cluster query) ${per.toFixed(2)} ms/call`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
