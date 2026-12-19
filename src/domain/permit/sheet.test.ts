import { describe, expect, it } from 'vitest';
import { projectWith, tent } from '../testUtils';
import type { PlanSheet } from '../types';
import {
  basemapTiles,
  contentOutside,
  fitPaper,
  fitSheetToContent,
  groundSize,
  newSheet,
  pageSize,
  scaleBar,
  scaleLabel,
  scaleWarning,
  sheetExtent,
  sheetLayout,
  toPaper,
} from './sheet';

const sheet = (over: Partial<PlanSheet> = {}): PlanSheet => ({
  id: 's',
  name: 'Plan',
  kind: 'belegung',
  paper: 'A1',
  orientation: 'landscape',
  scale: 200,
  center: [1000, 2000],
  basemap: 'kataster',
  version: '1',
  date: '2026-12-19',
  changes: '',
  ...over,
});

describe('sheet layout', () => {
  it('turns the paper for landscape', () => {
    expect(pageSize('A3', 'portrait')).toEqual([297, 420]);
    expect(pageSize('A3', 'landscape')).toEqual([420, 297]);
  });

  it('keeps map, legend column and title block inside the margins without overlap', () => {
    for (const orientation of ['landscape', 'portrait'] as const) {
      for (const paper of ['A3', 'A2', 'A1', 'A0'] as const) {
        const { page, map, info, title } = sheetLayout({ paper, orientation });
        for (const r of [map, info, title]) {
          expect(r.x).toBeGreaterThanOrEqual(20);
          expect(r.y).toBeGreaterThanOrEqual(10);
          expect(r.x + r.w).toBeLessThanOrEqual(page.w - 10 + 1e-9);
          expect(r.y + r.h).toBeLessThanOrEqual(page.h - 10 + 1e-9);
          expect(r.w).toBeGreaterThan(100);
        }
        const apart = (a: typeof map, b: typeof map) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart(map, info) && apart(map, title) && apart(info, title)).toBe(true);
      }
    }
  });

  it('puts the title block bottom right', () => {
    const { page, title } = sheetLayout({ paper: 'A1', orientation: 'landscape' });
    expect(title.x + title.w).toBe(page.w - 10);
    expect(title.y + title.h).toBe(page.h - 10);
  });
});

describe('map frame', () => {
  it('measures the map field on the ground', () => {
    const s = sheet();
    const { map } = sheetLayout(s);
    expect(groundSize(s)).toEqual([(map.w * 200) / 1000, (map.h * 200) / 1000]);
    const [x0, y0, x1, y1] = sheetExtent(s);
    expect((x0 + x1) / 2).toBeCloseTo(1000);
    expect((y0 + y1) / 2).toBeCloseTo(2000);
  });

  it('maps ground points to paper: north is up, 1 m is 5 mm at 1:200', () => {
    const s = sheet();
    const { map } = sheetLayout(s);
    const [x0, , , y1] = sheetExtent(s);
    expect(toPaper(s, [x0, y1])).toEqual([map.x, map.y]);
    const [a, b] = [toPaper(s, [1000, 2000]), toPaper(s, [1001, 2001])];
    expect(b[0] - a[0]).toBeCloseTo(5);
    expect(b[1] - a[1]).toBeCloseTo(-5);
  });
});

describe('paper fitting', () => {
  it('picks the smallest paper and the orientation that holds the extent', () => {
    // 80 × 40 m at 1:200 = 400 × 200 mm: A3 is too small, the A2 landscape map field is 419 × 400 mm.
    const wide = fitPaper([0, 0, 80, 40], 200);
    expect(wide).toEqual({ paper: 'A2', orientation: 'landscape' });
    const tall = fitPaper([0, 0, 40, 100], 200);
    expect(tall?.orientation).toBe('portrait');
    expect(fitPaper([0, 0, 1000, 1000], 200)).toBeNull();
  });

  it('places a new sheet on the plan content with the default scale of its kind', () => {
    const p = projectWith([tent(500, 500), tent(560, 520)]);
    const s = newSheet('n', 'aussen', p, '2026-12-19');
    expect(s).toMatchObject({ kind: 'aussen', scale: 500, name: 'Außenanlagenplan', paper: 'A3', version: '1', basemap: 'kataster' });
    expect(s.center[0]).toBeCloseTo(530);
    expect(s.center[1]).toBeCloseTo(510);
    expect(contentOutside(p, s)).toBe(false);
    expect(contentOutside(p, { ...s, center: [800, 800] })).toBe(true);
  });

  it('re-fits a sheet after the plan grew', () => {
    // 113 m wide with margins: the A1 landscape map field holds 127 m at 1:200.
    const p = projectWith([tent(0, 0), tent(100, 0)]);
    const fit = fitSheetToContent(p, sheet({ paper: 'A3' }));
    expect(fit).toMatchObject({ paper: 'A1', orientation: 'landscape' });
    expect(fit.center[0]).toBeCloseTo(50);
  });
});

describe('scale', () => {
  it('labels scale with paper format', () => {
    expect(scaleLabel({ scale: 200, paper: 'A1' })).toBe('1:200 @ A1');
    expect(scaleLabel({ scale: 1000, paper: 'A0' })).toBe('1:1.000 @ A0');
  });

  it('warns when the scale is not what the office asks for', () => {
    expect(scaleWarning({ kind: 'belegung', scale: 250 })).toMatch(/1:200/);
    expect(scaleWarning({ kind: 'belegung', scale: 100 })).toBeNull();
    expect(scaleWarning({ kind: 'aussen', scale: 1000 })).toMatch(/1:500/);
    expect(scaleWarning({ kind: 'aussen', scale: 500 })).toBeNull();
  });

  it('chooses a round scale bar that fits', () => {
    expect(scaleBar(200, 80)).toEqual({ metres: 10, mm: 50, parts: 5 });
    expect(scaleBar(500, 80)).toEqual({ metres: 20, mm: 40, parts: 4 });
    expect(scaleBar(250, 100)).toEqual({ metres: 20, mm: 80, parts: 4 });
  });
});

describe('background tiles', () => {
  it('covers the map field without gaps, each tile within the pixel limit', () => {
    const s = sheet({ paper: 'A0' });
    const { map } = sheetLayout(s);
    const tiles = basemapTiles(s, 150, 2048);
    // 964 × 821 mm at 150 dpi is 5693 × 4848 px: 3 × 3 tiles.
    expect(tiles.length).toBe(9);
    for (const t of tiles) expect(Math.max(t.width, t.height)).toBeLessThanOrEqual(2048);
    expect(tiles.reduce((a, t) => a + t.rect.w * t.rect.h, 0)).toBeCloseTo(map.w * map.h);
    // Ground extents line up with the paper rectangles.
    for (const t of tiles) {
      expect(toPaper(s, [t.extent[0], t.extent[3]])[0]).toBeCloseTo(t.rect.x);
      expect(toPaper(s, [t.extent[0], t.extent[3]])[1]).toBeCloseTo(t.rect.y);
      expect(toPaper(s, [t.extent[2], t.extent[1]])[0]).toBeCloseTo(t.rect.x + t.rect.w);
    }
  });
});
