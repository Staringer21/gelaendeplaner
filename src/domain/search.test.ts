import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './project';
import { planExtent } from './planExtent';
import { sampleProject } from './sampleProject';
import { fold, searchPlan } from './search';

const p = sampleProject();
const labels = (q: string) => searchPlan(p, q).map((h) => h.label);

describe('searchPlan', () => {
  it('finds stands, stages and their consumers without accents', () => {
    expect(labels('crepes')).toEqual(['Crêpes', 'Crêpes-Platte (Stand „Crêpes“)']);
    expect(searchPlan(p, 'Hauptbühne')[0]).toEqual({ ref: { type: 'stand', id: 'buehne' }, label: 'Hauptbühne', kind: 'Bühne' });
  });

  it('needs every word, also from the kind', () => {
    expect(labels('strom bierstand')).toEqual(['Kühlschrank (Stand „Bierstand“)', 'Zapfanlage (Stand „Bierstand“)']);
    expect(labels('verteiler')).toEqual(['Verteiler 1', 'Hauptverteiler']);
  });

  it('finds pitches and specials by label, not tents', () => {
    expect(labels('burger')).toEqual(['Foodtruck „Burger Bros“', 'Stellplatz Foodtruck „Burger Bros“']);
    expect(labels('eingang')).toEqual(['Eingangsschleuse „Eingang Süd“']);
    expect(labels('Zelt')).toEqual([]);
  });

  it('ranks names starting with the text first', () => {
    expect(labels('toilettenwagen')[0]).toBe('Toilettenwagen');
  });

  it('returns nothing for an empty text', () => {
    expect(searchPlan(p, '  ')).toEqual([]);
    expect(fold('Straße Crêpes')).toBe('strasse crepes');
  });
});

describe('planExtent', () => {
  it('frames everything with a margin', () => {
    const [x0, y0, x1, y1] = planExtent(p, 0);
    expect(x0).toBeCloseTo(513224 - 35, 1); // fence start
    expect(y0).toBeCloseTo(5402838 - 10, 1);
    expect(x1).toBeGreaterThan(513224 + 27);
    expect(y1).toBeCloseTo(5402838 + 33, 1); // back edge of the stage
    expect(planExtent(p)[0]).toBeCloseTo(x0 - 10, 6);
  });

  it('falls back to the start view', () => {
    const e = createEmptyProject('e', 'Leer');
    const [cx, cy] = e.settings.homeView.center;
    expect(planExtent(e, 0)).toEqual([cx - 50, cy - 50, cx + 50, cy + 50]);
  });
});
