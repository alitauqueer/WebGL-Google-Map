export class GoogleMapsOverlay {
  static last: GoogleMapsOverlay;
  props: any = {};
  constructor() { GoogleMapsOverlay.last = this; }
  setMap() {}
  setProps(p: any) { this.props = { ...this.props, ...p }; }
  finalize() {}
}
