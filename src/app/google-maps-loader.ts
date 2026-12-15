import { Injectable } from '@angular/core';
import { environment } from '../environments/environment';

/** Google Maps JS API ek hi baar load karta hai (loading=async + importLibrary style). */
@Injectable({ providedIn: 'root' })
export class GoogleMapsLoader {
  private promise?: Promise<void>;

  load(): Promise<void> {
    if (this.promise) return this.promise;

    this.promise = new Promise<void>((resolve, reject) => {
      const w = window as unknown as Record<string, unknown>;
      if ((w['google'] as typeof google | undefined)?.maps?.importLibrary) {
        resolve();
        return;
      }
      const callbackName = '__gmapsReady';
      w[callbackName] = () => resolve();

      const script = document.createElement('script');
      script.src =
        `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(environment.googleMapsApiKey)}` +
        `&v=weekly&loading=async&callback=${callbackName}`;
      script.async = true;
      script.onerror = () => reject(new Error('Google Maps script load nahi hua (API key / network check karo).'));
      document.head.appendChild(script);
    });

    return this.promise;
  }
}
