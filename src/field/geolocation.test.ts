import { describe, expect, it } from 'vitest';
import { accuracyText, readingToState, startLocation, stopLocation, useLocation } from './geolocation';

const reading = (over: Partial<{ heading: number | null; speed: number | null; accuracy: number }> = {}) => ({
  // Stuttgart, Schlossplatz (Jubiläumssäule)
  coords: { longitude: 9.179342, latitude: 48.778315, accuracy: 4, heading: null, speed: null, ...over },
});

describe('geolocation', () => {
  it('converts WGS84 to EPSG:25832', () => {
    // On the central meridian of zone 32 (9° E) the easting is 500 000 m; the equator is northing 0.
    const at = (longitude: number, latitude: number) => readingToState({ coords: { ...reading().coords, longitude, latitude } }).position!;
    expect(at(9, 0)[0]).toBeCloseTo(500000, 3);
    expect(at(9, 0)[1]).toBeCloseTo(0, 3);
    expect(at(9, 48)[0]).toBeCloseTo(500000, 3);
    // One degree of latitude at 48° N is about 111.2 km.
    expect(at(9, 48.5)[1] - at(9, 47.5)[1]).toBeCloseTo(111_200, -3);
    // Stuttgart lies about 13 km east of the meridian.
    expect(readingToState(reading()).position![0]).toBeGreaterThan(513_000);
  });

  it('keeps the heading only while moving', () => {
    expect(readingToState(reading({ heading: 90, speed: 1.2 })).heading).toBe(90);
    expect(readingToState(reading({ heading: 90, speed: 0.1 })).heading).toBeNull();
    expect(readingToState(reading({ heading: NaN, speed: 2 })).heading).toBeNull();
  });

  it('formats the accuracy', () => {
    expect(accuracyText(4.26)).toBe('± 4,3 m');
    expect(accuracyText(42.6)).toBe('± 43 m');
  });

  it('watches positions and reports a refused permission', () => {
    let ok: PositionCallback = () => {};
    let fail: PositionErrorCallback = () => {};
    let cleared = false;
    const geo = {
      watchPosition: (s: PositionCallback, e: PositionErrorCallback) => {
        ok = s;
        fail = e;
        return 7;
      },
      clearWatch: (id: number) => {
        cleared = id === 7;
      },
      getCurrentPosition: () => {},
    } as unknown as Geolocation;
    startLocation(geo);
    expect(useLocation.getState()).toMatchObject({ status: 'waiting', following: true });
    ok(reading() as unknown as GeolocationPosition);
    expect(useLocation.getState()).toMatchObject({ status: 'ok', accuracy: 4 });
    fail({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
    expect(cleared).toBe(true);
    expect(useLocation.getState()).toMatchObject({ status: 'denied', position: null });
    stopLocation(geo);
    expect(useLocation.getState().status).toBe('off');
  });

  it('says when the browser has no geolocation', () => {
    startLocation(undefined);
    expect(useLocation.getState().status).toBe('unsupported');
  });
});
