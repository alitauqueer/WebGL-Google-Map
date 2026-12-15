# Vehicle Map Demo (Angular 20 + deck.gl / WebGL)

5,000 vehicles (1k / 4k / 5k / 10k / 20k switch), clustering, reg-no label, heading ke hisaab se rotation,
status filter, live refresh simulation, vehicle popup.

## Run
1. `npm install`
2. `src/environments/environment.ts` me `googleMapsApiKey` aur (vector) `mapId` daalo
3. `npm start` -> http://localhost:4200

## Files
- `src/app/vehicle-deck-layer.ts`  - WebGL layer (icons, rotation, labels, supercluster clustering). Apne project me yehi file copy karni hai.
- `src/app/vehicle-data.ts`        - demo data generator + icon SVGs + live simulation
- `src/app/app.ts / app.html`      - map init (zone ke bahar), filters, popup
- `src/app/google-maps-loader.ts`  - Maps JS API loader
