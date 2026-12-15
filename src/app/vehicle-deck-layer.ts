import { GoogleMapsOverlay } from '@deck.gl/google-maps';
import { IconLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import Supercluster from 'supercluster';

export interface DeckVehicle<T = any> {
  vin: string;
  lat: number;
  lng: number;
  vehicle: T; // original vehicle object
}

type RGB = [number, number, number];
type RGBA = [number, number, number, number];

const STATUS_COLORS: Record<string, RGB> = {
  all: [10, 10, 95],
  moving: [12, 159, 65],
  stopped: [170, 0, 191],
  idling: [255, 161, 0],
  offline: [122, 122, 122],
};

const CLUSTER_RADIUS = 60; // MarkerClusterer ke default ke barabar
const CLUSTER_MAX_ZOOM = 16; // MarkerClusterer ke default ke barabar
const LABEL_MIN_ZOOM = 9; // isse kam zoom pe reg-no label nahi (0 = hamesha)
const ICON_SIZE_PX = 32;

/**
 * Vehicles ko WebGL (deck.gl) se draw karta hai. DOM marker nahi banta,
 * isliye 4k - 50k vehicles par bhi zoom / pan smooth rehta hai.
 */
export class VehicleDeckLayer<T extends { iconUrl: string; gpsCourseInDegrees: number; registration_number: string }> {
  private readonly overlay = new GoogleMapsOverlay({ layers: [] });
  private map: google.maps.Map | null = null;
  private items: DeckVehicle<T>[] = [];
  private index: Supercluster | null = null;
  private indexDirty = true;
  private clusterEnabled = true;
  private labelsEnabled = true;
  private focusVin: string | null = null;
  private status = 'all';
  private idleListener: google.maps.MapsEventListener | null = null;

  constructor(private readonly onVehicleClick: (vehicle: T) => void) {}

  attach(map: google.maps.Map): void {
    this.map = map;
    this.overlay.setMap(map);
    // clusters zoom / pan khatam hone par dobara nikalte hain
    this.idleListener = map.addListener('idle', () => this.render());
  }

  /** merge=true: sirf in vehicles ko add/replace karo, baaki wahi rahein */
  setVehicles(items: DeckVehicle<T>[], merge = false): void {
    if (merge) {
      const byVin = new Map(this.items.map((i) => [i.vin, i] as [string, DeckVehicle<T>]));
      items.forEach((i) => byVin.set(i.vin, i));
      this.items = [...byVin.values()];
    } else {
      this.items = items;
    }
    this.indexDirty = true;
    this.render();
  }

  clear(): void {
    this.items = [];
    this.index = null;
    this.indexDirty = true;
    this.render();
  }

  setCluster(enabled: boolean): void {
    this.clusterEnabled = enabled;
    this.render();
  }

  setLabels(enabled: boolean): void {
    this.labelsEnabled = enabled;
    this.render();
  }

  setStatus(status: string): void {
    this.status = (status || 'all').toLowerCase();
    this.render();
  }

  /** vin do to sirf wahi vehicle dikhega (popup open), null do to sab wapas */
  setFocus(vin: string | null): void {
    this.focusVin = vin;
    this.render();
  }

  destroy(): void {
    this.idleListener?.remove();
    this.idleListener = null;
    this.overlay.setMap(null);
    this.overlay.finalize();
    this.map = null;
    this.items = [];
    this.index = null;
  }

  render(): void {
    const map = this.map;
    if (!map) return;

    const zoom = map.getZoom() ?? 5;
    let singles: DeckVehicle<T>[];
    const clusters: any[] = [];

    if (this.focusVin) {
      singles = this.items.filter((i) => i.vin === this.focusVin);
    } else if (this.clusterEnabled) {
      const index = this.ensureIndex();
      singles = [];
      for (const f of index.getClusters(this.paddedBbox(map), Math.floor(zoom)) as any[]) {
        if (f.properties.cluster) clusters.push(f);
        else singles.push(f.properties.item as DeckVehicle<T>);
      }
    } else {
      singles = this.items; // GPU par sab ek saath, culling ki zaroorat nahi
    }

    const color = STATUS_COLORS[this.status] ?? STATUS_COLORS['all'];
    const showLabels = this.labelsEnabled && zoom >= LABEL_MIN_ZOOM;

    this.overlay.setProps({
      layers: [
        new ScatterplotLayer<any>({
          id: 'vehicle-clusters',
          data: clusters,
          getPosition: (f: any) => f.geometry.coordinates,
          getRadius: (f: any) => 16 + Math.min(14, Math.log2(f.properties.point_count) * 3),
          radiusUnits: 'pixels',
          stroked: true,
          lineWidthUnits: 'pixels',
          getLineWidth: 5,
          getFillColor: [...color, 235] as RGBA,
          getLineColor: [...color, 90] as RGBA,
          pickable: true,
          onClick: (info: any) => {
            if (info.object) this.expandCluster(info.object);
          },
        }),
        new TextLayer<any>({
          id: 'vehicle-cluster-count',
          data: clusters,
          getPosition: (f: any) => f.geometry.coordinates,
          getText: (f: any) => String(f.properties.point_count),
          getSize: 13,
          getColor: [255, 255, 255, 255],
          fontWeight: 700,
          getTextAnchor: 'middle',
          getAlignmentBaseline: 'center',
          pickable: false,
        }),
        new IconLayer<DeckVehicle<T>>({
          id: 'vehicle-icons',
          data: singles,
          getPosition: (d) => [d.lng, d.lat],
          getIcon: (d) => ({
            url: d.vehicle.iconUrl,
            width: 60,
            height: 64,
            anchorX: 30,
            anchorY: 32,
          }),
          // CSS rotate clockwise hota hai, deck.gl angle counter-clockwise
          getAngle: (d) => -(d.vehicle.gpsCourseInDegrees ?? 0),
          getSize: ICON_SIZE_PX,
          sizeUnits: 'pixels',
          // SVG icons: Chrome createImageBitmap() SVG decode nahi karta, isliye <img> se load karwao
          loadOptions: { image: { type: 'image' } },
          pickable: true,
          onClick: (info) => {
            if (info.object) this.onVehicleClick(info.object.vehicle);
          },
        }),
        new TextLayer<DeckVehicle<T>>({
          id: 'vehicle-labels',
          data: showLabels ? singles : [],
          getPosition: (d) => [d.lng, d.lat],
          getText: (d) => d.vehicle.registration_number ?? '',
          getSize: 10,
          getColor: [0, 0, 0, 255],
          fontWeight: 500,
          getPixelOffset: [0, 30],
          background: true,
          getBackgroundColor: [255, 254, 253, 255],
          backgroundPadding: [5, 2],
          getBorderColor: [0, 0, 0, 255],
          getBorderWidth: 1,
          pickable: false,
        }),
      ],
    });
  }

  private ensureIndex(): Supercluster {
    if (!this.indexDirty && this.index) return this.index;
    const index = new Supercluster({ radius: CLUSTER_RADIUS, maxZoom: CLUSTER_MAX_ZOOM });
    index.load(
      this.items.map((item) => ({
        type: 'Feature' as const,
        properties: { item },
        geometry: { type: 'Point' as const, coordinates: [item.lng, item.lat] },
      })),
    );
    this.index = index;
    this.indexDirty = false;
    return index;
  }

  private paddedBbox(map: google.maps.Map): [number, number, number, number] {
    const b = map.getBounds();
    if (!b) return [-180, -85, 180, 85];
    const ne = b.getNorthEast();
    const sw = b.getSouthWest();
    const dLat = (ne.lat() - sw.lat()) * 0.5;
    const dLng = (ne.lng() - sw.lng()) * 0.5;
    return [sw.lng() - dLng, Math.max(-85, sw.lat() - dLat), ne.lng() + dLng, Math.min(85, ne.lat() + dLat)];
  }

  private expandCluster(cluster: any): void {
    if (!this.map || !this.index) return;
    const zoom = Math.min(this.index.getClusterExpansionZoom(cluster.properties.cluster_id), 20);
    const [lng, lat] = cluster.geometry.coordinates;
    this.map.moveCamera({ center: { lat, lng }, zoom });
  }
}
