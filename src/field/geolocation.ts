import { create } from 'zustand';
import type { Vec2 } from '../domain/types';
import { lonLatToMap } from '../map/projection';

/**
 * Live position of the device for the on-site view (PLAN, "Tablet-Ansicht"): the browser's
 * geolocation (GPS on iPads with cellular) converted to EPSG:25832.
 */
export type LocationStatus = 'off' | 'waiting' | 'ok' | 'denied' | 'unavailable' | 'unsupported';

export interface LocationState {
  status: LocationStatus;
  position: Vec2 | null;
  /** Radius in metres within which the device is with 68 % probability. */
  accuracy: number | null;
  /** Direction of movement in degrees clockwise from north, only while moving. */
  heading: number | null;
  /** The map keeps the position in its centre until the map is moved by hand. */
  following: boolean;
}

export const useLocation = create<LocationState>()(() => ({
  status: 'off',
  position: null,
  accuracy: null,
  heading: null,
  following: false,
}));

/** Accuracy worse than this is pointed out (WLAN-only iPads estimate roughly). */
export const COARSE_ACCURACY = 30;

/** Minimal shape of a GeolocationPosition, for tests. */
export interface PositionReading {
  coords: { longitude: number; latitude: number; accuracy: number; heading: number | null; speed: number | null };
}

export function readingToState(p: PositionReading): Pick<LocationState, 'position' | 'accuracy' | 'heading'> {
  const { longitude, latitude, accuracy, heading, speed } = p.coords;
  const moving = speed !== null && speed > 0.5 && heading !== null && Number.isFinite(heading);
  return { position: lonLatToMap(longitude, latitude), accuracy, heading: moving ? heading : null };
}

/** "± 4 m" */
export const accuracyText = (m: number) => `± ${m < 10 ? Math.round(m * 10) / 10 : Math.round(m)} m`.replace('.', ',');

let watchId: number | null = null;

export function startLocation(geolocation: Geolocation | undefined = globalThis.navigator?.geolocation): void {
  if (watchId !== null) return;
  if (!geolocation) {
    useLocation.setState({ status: 'unsupported' });
    return;
  }
  useLocation.setState((s) => ({ status: s.position ? s.status : 'waiting', following: true }));
  watchId = geolocation.watchPosition(
    (p) => useLocation.setState({ status: 'ok', ...readingToState(p) }),
    (e) => {
      if (e.code === e.PERMISSION_DENIED) {
        stopLocation(geolocation);
        useLocation.setState({ status: 'denied' });
      } else if (!useLocation.getState().position) {
        // No fix yet (no signal, timeout): keep watching.
        useLocation.setState({ status: 'unavailable' });
      }
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 30_000 },
  );
}

export function stopLocation(geolocation: Geolocation | undefined = globalThis.navigator?.geolocation): void {
  if (watchId !== null) geolocation?.clearWatch(watchId);
  watchId = null;
  useLocation.setState({ status: 'off', position: null, accuracy: null, heading: null, following: false });
}

export const setFollowing = (following: boolean) => useLocation.setState({ following });
