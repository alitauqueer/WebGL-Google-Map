// TEST-ONLY shim: @deck.gl/google-maps ki jagah real deck.gl `Deck` ko fake map ke upar chalata hai.
import { Deck, MapView } from '@deck.gl/core';

export class GoogleMapsOverlay {
  private deck: any = null;
  private map: any = null;
  private props: any;
  private listeners: any[] = [];

  constructor(props: any) {
    this.props = { ...props };
  }

  private viewState() {
    const c = this.map.getCenter();
    return { longitude: c.lng, latitude: c.lat, zoom: this.map.getZoom() - 1, pitch: 0, bearing: 0 };
  }

  setMap(map: any) {
    if (!map) {
      this.finalize();
      return;
    }
    this.map = map;
    const canvas = document.createElement('canvas');
    canvas.id = 'deck-canvas';
    canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;';
    map.__el.appendChild(canvas);
    this.deck = new Deck({
      canvas,
      views: new MapView({ repeat: false }),
      viewState: this.viewState(),
      controller: false,
      layers: this.props.layers ?? [],
      useDevicePixels: 1,
    } as any);
    (window as any).__deck = this.deck;
    this.listeners.push(map.addListener('view_changed', () => this.deck?.setProps({ viewState: this.viewState() })));
  }

  setProps(p: any) {
    Object.assign(this.props, p);
    this.deck?.setProps({ layers: this.props.layers });
  }

  finalize() {
    this.listeners.forEach((l) => l.remove());
    this.listeners = [];
    this.deck?.finalize();
    this.deck = null;
  }
}
