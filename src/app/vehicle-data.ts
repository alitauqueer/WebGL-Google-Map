export type VehicleStatus = 'moving' | 'stopped' | 'idling' | 'offline';
export type StatusKey = 'all' | VehicleStatus;

export interface Vehicle {
  vin: string;
  registration_number: string;
  status: VehicleStatus;
  gpsLatitude: number;
  gpsLongitude: number;
  /** 0-360, north se clockwise (icon isi hisaab se rotate hota hai) */
  gpsCourseInDegrees: number;
  speed: number;
  iconUrl: string;
}

export const STATUS_META: { key: StatusKey; label: string; color: string }[] = [
  { key: 'all', label: 'All', color: '#0a0a5f' },
  { key: 'moving', label: 'Moving', color: '#0c9f41' },
  { key: 'stopped', label: 'Stopped', color: '#aa00bf' },
  { key: 'idling', label: 'Idling', color: '#ffa100' },
  { key: 'offline', label: 'Offline', color: '#999999' },
];

/** Truck ka top-view SVG (north ki taraf muh), status ke color me. */
function truckIcon(color: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="64" viewBox="0 0 60 64">` +
    `<rect x="14" y="20" width="32" height="40" rx="4" fill="${color}" stroke="#fff" stroke-width="2.5"/>` +
    `<rect x="16" y="3" width="28" height="19" rx="6" fill="${color}" stroke="#fff" stroke-width="2.5"/>` +
    `<rect x="20" y="7" width="20" height="7" rx="2" fill="#ffffff" opacity="0.85"/>` +
    `</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
const movingV = "https://d1mk50hnhgdjj6.cloudfront.net/production/assets/vehicle/vehicle_images/MovingTruckV2.svg";
const BASE = 'https://d1mk50hnhgdjj6.cloudfront.net/production/assets/vehicle/vehicle_images/';

const ICONS: Record<VehicleStatus, string> = {
  moving: `${BASE}MovingTruckV2.svg`,
  // moving : truckIcon('#0c9f41'),
  stopped: truckIcon('#aa00bf'),
  idling: truckIcon('#ffa100'),
  offline: truckIcon('#7a7a7a'),
};

export function iconFor(status: VehicleStatus): string {
  return ICONS[status];
}

// ---- demo data generator (seeded, har baar same data) ----

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CITIES: [number, number, number][] = [
  // lat, lng, weight
  [28.61, 77.21, 14], // Delhi
  [19.07, 72.87, 14], // Mumbai
  [12.97, 77.59, 10], // Bengaluru
  [13.08, 80.27, 8], // Chennai
  [22.57, 88.36, 8], // Kolkata
  [17.38, 78.48, 8], // Hyderabad
  [18.52, 73.85, 6], // Pune
  [23.02, 72.57, 6], // Ahmedabad
  [26.91, 75.79, 5], // Jaipur
  [21.14, 79.08, 5], // Nagpur
  [26.85, 80.95, 5], // Lucknow
];
const STATE_CODES = ['DL', 'MH', 'KA', 'TN', 'WB', 'TS', 'GJ', 'RJ', 'UP', 'MP'];

export function generateVehicles(count: number, seed = 42): Vehicle[] {
  const rnd = mulberry32(seed);
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) / 2; // approx normal, -1..1
  const totalWeight = CITIES.reduce((s, c) => s + c[2], 0);
  const out: Vehicle[] = [];

  for (let i = 0; i < count; i++) {
    let lat: number;
    let lng: number;

    if (rnd() < 0.8) {
      // kisi shehar ke aas-paas (cluster dikhane ke liye)
      let pick = rnd() * totalWeight;
      let city = CITIES[0];
      for (const c of CITIES) {
        pick -= c[2];
        if (pick <= 0) {
          city = c;
          break;
        }
      }
      lat = city[0] + gauss() * 1.4;
      lng = city[1] + gauss() * 1.4;
    } else {
      // highways par idhar-udhar
      lat = 9 + rnd() * 23;
      lng = 71 + rnd() * 21;
    }

    const r = rnd();
    const status: VehicleStatus = r < 0.4 ? 'moving' : r < 0.65 ? 'stopped' : r < 0.8 ? 'idling' : 'offline';
    const reg =
      STATE_CODES[Math.floor(rnd() * STATE_CODES.length)] +
      String(Math.floor(rnd() * 99)).padStart(2, '0') +
      String.fromCharCode(65 + Math.floor(rnd() * 26)) +
      String.fromCharCode(65 + Math.floor(rnd() * 26)) +
      String(Math.floor(rnd() * 9999)).padStart(4, '0');

    out.push({
      vin: 'VIN' + String(i + 1).padStart(6, '0'),
      registration_number: reg,
      status,
      gpsLatitude: lat,
      gpsLongitude: lng,
      gpsCourseInDegrees: Math.floor(rnd() * 360),
      speed: status === 'moving' ? Math.round(20 + rnd() * 60) : 0,
      iconUrl: ICONS[status],
    });
  }
  console.log('All vehicles generated:', out);
  return out;
}

/** Live refresh ka simulation: moving vehicles apni direction me aage badhte hain. */
export function stepVehicles(vehicles: Vehicle[]): void {
  for (const v of vehicles) {
    if (v.status !== 'moving') continue;
    v.gpsCourseInDegrees = (v.gpsCourseInDegrees + (Math.random() * 20 - 10) + 360) % 360;
    const rad = (v.gpsCourseInDegrees * Math.PI) / 180;
    const step = 0.004 + Math.random() * 0.004; // degrees
    v.gpsLatitude += Math.cos(rad) * step;
    v.gpsLongitude += (Math.sin(rad) * step) / Math.cos((v.gpsLatitude * Math.PI) / 180);
  }
}
