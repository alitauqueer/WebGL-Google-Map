import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  AfterViewInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { environment } from '../environments/environment';
import { GoogleMapsLoader } from './google-maps-loader';
import { VehicleDeckLayer } from './vehicle-deck-layer';
import { STATUS_META, StatusKey, Vehicle, generateVehicles, stepVehicles } from './vehicle-data';

const INDIA_CENTER = { lat: 22.5, lng: 80 };

@Component({
  selector: 'app-root',
  imports: [DecimalPipe],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements AfterViewInit, OnDestroy {
  private readonly zone = inject(NgZone);
  private readonly loader = inject(GoogleMapsLoader);
  private readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>('mapEl');

  readonly statusMeta = STATUS_META;
  readonly countOptions = [1000, 4000, 5000, 10000, 20000];

  // ---- state ----
  readonly vehicleCount = signal(5000);
  readonly vehicles = signal<Vehicle[]>(generateVehicles(5000));
  readonly status = signal<StatusKey>('all');
  readonly clusterOn = signal(true);
  readonly labelsOn = signal(true);
  readonly live = signal(true);
  readonly selected = signal<Vehicle | null>(null);
  readonly mapReady = signal(false);
  readonly error = signal<string | null>(null);
  private readonly tick = signal(0);

  readonly counts = computed(() => {
    const c: Record<StatusKey, number> = { all: 0, moving: 0, stopped: 0, idling: 0, offline: 0 };
    for (const v of this.vehicles()) {
      c[v.status]++;
      c.all++;
    }
    return c;
  });

  readonly filtered = computed(() => {
    const s = this.status();
    const all = this.vehicles();
    return s === 'all' ? all : all.filter((v) => v.status === s);
  });

  /** popup ke liye live copy (refresh pe numbers update hote rahein) */
  readonly popup = computed(() => {
    this.tick();
    const v = this.selected();
    return v ? { ...v } : null;
  });

  // ---- map ----
  private map: google.maps.Map | null = null;
  private liveTimer: ReturnType<typeof setInterval> | null = null;
  private readonly deck = new VehicleDeckLayer<Vehicle>((v) => this.zone.run(() => this.select(v)));

  constructor() {
    // data / filter badla -> sirf layer ko naya data do
    effect(() => {
      console.log('effect: filtered() vehicles changed, count=', this.filtered().length);
      const list = this.filtered();
      if (!this.mapReady()) return;
      this.deck.setVehicles(list.map((v) => ({ vin: v.vin, lat: v.gpsLatitude, lng: v.gpsLongitude, vehicle: v })));
    });
    effect(() => {
      console.log('effect: clusterOn() changed, on=', this.clusterOn());
      
      const on = this.clusterOn();
      if (this.mapReady()) this.deck.setCluster(on);
    });
    effect(() => {
      console.log('effect: labelsOn() changed, on=', this.labelsOn());
      
      const on = this.labelsOn();
      if (this.mapReady()) this.deck.setLabels(on);
    });
    effect(() => {
      console.log('effect: status() changed, status=', this.status());
      
      const s = this.status();
      if (this.mapReady()) this.deck.setStatus(s);
    });
    effect(() => {
      console.log('effect: live() changed, on=', this.live());
      
      const on = this.live();
      this.stopLive();
      if (on) this.startLive();
    });
  }

  async ngAfterViewInit(): Promise<void> {
    if (environment.googleMapsApiKey.startsWith('YOUR_')) {
      this.error.set('src/environments/environment.ts me apni Google Maps API key daalo.');
      return;
    }
    try {
      // map ke events Angular change detection ko trigger na karein
      await this.zone.runOutsideAngular(async () => {
        await this.loader.load();
        const { Map } = (await google.maps.importLibrary('maps')) as google.maps.MapsLibrary;

        this.map = new Map(this.mapEl().nativeElement, {
          center: INDIA_CENTER,
          zoom: 5,
          minZoom: 4.64,
          maxZoom: 20,
          mapId: environment.mapId,
          renderingType: google.maps.RenderingType.VECTOR,
          zoomControl: true,
          mapTypeControl: true,
          streetViewControl: false,
          fullscreenControl: false,
          scaleControl: false,
          clickableIcons: false,
          gestureHandling: 'greedy',
          isFractionalZoomEnabled: false,
        });
        this.deck.attach(this.map);
      });
      this.mapReady.set(true);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  ngOnDestroy(): void {
    this.stopLive();
    this.deck.destroy();
  }

  // ---- actions ----
  setStatus(key: StatusKey): void {
    this.status.set(key);
    this.closePopup();
    this.map?.moveCamera({ center: INDIA_CENTER, zoom: 5 });
  }

  setCount(n: number): void {
    this.vehicleCount.set(n);
    this.closePopup();
    this.vehicles.set(generateVehicles(n));
  }

  select(v: Vehicle): void {
    this.selected.set(v);
    this.deck.setFocus(v.vin); // popup open: sirf yahi vehicle dikhao (purane behaviour jaisa)
    this.map?.moveCamera({ center: { lat: v.gpsLatitude, lng: v.gpsLongitude }, zoom: Math.max(this.map.getZoom() ?? 5, 12) });
  }

  closePopup(): void {
    if (!this.selected()) return;
    this.selected.set(null);
    this.deck.setFocus(null);
  }

  private startLive(): void {
    this.zone.runOutsideAngular(() => {
      this.liveTimer = setInterval(() => {
        const list = this.vehicles();
        stepVehicles(list);
        this.zone.run(() => {
          this.vehicles.set([...list]); // naya array -> layer refresh
          this.tick.update((t) => t + 1);
        });
      }, 5000); // demo: 5 sec. Real app me 60 sec
    });
  }

  private stopLive(): void {
    if (this.liveTimer) clearInterval(this.liveTimer);
    this.liveTimer = null;
  }
}
