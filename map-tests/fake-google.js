// Fake google.maps: real web-mercator zoom/pan math, wheel zoom, drag pan, 'view_changed' + 'idle' events.
(() => {
  const T = 256;
  const mercY = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
  const latFromY = (y) => (360 / Math.PI) * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - 90;
  class FakeMap {
    constructor(el, opts) {
      this.__el = el; this.opts = opts; this._c = { ...opts.center }; this._z = opts.zoom; this._l = {};
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative'; el.style.overflow = 'hidden'; el.style.background = '#dfe8ee';
      window.__map = this;
      let drag = null, idleT = null;
      const idleSoon = () => { clearTimeout(idleT); idleT = setTimeout(() => this.fire('idle'), 120); };
      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        this._z = Math.min(opts.maxZoom ?? 20, Math.max(opts.minZoom ?? 3, this._z + (e.deltaY < 0 ? 1 : -1)));
        this.fire('view_changed'); idleSoon();
      }, { passive: false });
      el.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY }; });
      window.addEventListener('mouseup', () => { drag = null; });
      window.addEventListener('mousemove', (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY };
        const s = T * Math.pow(2, this._z);
        this._c = { lat: latFromY(mercY(this._c.lat) - dy / s), lng: this._c.lng - (dx / s) * 360 };
        this.fire('view_changed'); idleSoon();
      });
      setTimeout(() => this.fire('idle'), 50);
    }
    getZoom() { return this._z; }
    getCenter() { return { ...this._c, lat: this._c.lat, lng: this._c.lng }; }
    getBounds() {
      const w = this.__el.clientWidth, h = this.__el.clientHeight, s = T * Math.pow(2, this._z);
      const cy = mercY(this._c.lat), dy = h / s / 2, dlng = (w / s) * 180;
      const ne = { lat: () => latFromY(cy - dy), lng: () => this._c.lng + dlng };
      const sw = { lat: () => latFromY(cy + dy), lng: () => this._c.lng - dlng };
      return { getNorthEast: () => ne, getSouthWest: () => sw };
    }
    moveCamera(c) { if (c.center) this._c = { ...c.center }; if (c.zoom != null) this._z = c.zoom; this.fire('view_changed'); clearTimeout(this._it); this._it = setTimeout(() => this.fire('idle'), 60); }
    addListener(e, f) { (this._l[e] ||= []).push(f); return { remove: () => { this._l[e] = (this._l[e] || []).filter((x) => x !== f); } }; }
    fire(e) { (this._l[e] || []).slice().forEach((f) => f()); }
  }
  window.google = { maps: { importLibrary: async () => ({ Map: FakeMap }), RenderingType: { VECTOR: 'VECTOR' } } };
})();
