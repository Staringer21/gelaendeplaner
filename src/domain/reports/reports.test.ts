import { describe, expect, it } from 'vitest';
import { fenceMaterial, footPositions } from '../fences/material';
import { footPoints } from '../fences/geometry';
import { createEmptyProject } from '../project';
import { sampleProject } from '../sampleProject';
import type { Project } from '../types';
import { buildReports, consumerLabel, countText, ownerTotals } from './reports';
import type { Report, ReportId, ReportTable } from './table';

const reports = buildReports(sampleProject());
const report = (id: ReportId): Report => reports.find((r) => r.id === id)!;
const table = (id: ReportId, title: string): ReportTable => report(id).tables.find((t) => t.title === title)!;
const rowOf = (t: ReportTable, first: string) => t.rows.find((r) => r.cells[0] === first)?.cells;

describe('reports', () => {
  it('has every list with its file name', () => {
    expect(reports.map((r) => [r.id, r.file])).toEqual([
      ['stands', 'standliste'],
      ['tents', 'zeltliste'],
      ['items', 'itemliste'],
      ['power', 'stromlast'],
      ['cables', 'kabelliste'],
      ['water', 'wasser'],
      ['fences', 'zaunmaterial'],
      ['extinguishers', 'feuerloescher'],
      ['specials', 'sonderbauten'],
    ]);
    for (const r of reports) for (const t of r.tables) for (const row of t.rows) expect(row.cells).toHaveLength(t.columns.length);
  });

  it('lists stands before stages, with area, consumers and demand', () => {
    const t = table('stands', 'Stände, Sonderbereiche und Bühnen');
    expect(t.rows.map((r) => r.cells[0])).toEqual(['Bierstand', 'Crêpes', 'Hauptbühne']);
    expect(rowOf(t, 'Bierstand')).toEqual(['Bierstand', 'Stand', '1 × Zelt 6 × 3, 1 × Zelt 3 × 3', 27, 3, 2, 2.5, 1, '']);
    expect(rowOf(t, 'Hauptbühne')).toEqual(['Hauptbühne', 'Bühne', '1 × Bühne 8 × 6, 1 × Bühnenpodest 2 × 1', 50, null, 2, 33, 0, '']);
    expect(t.rows[0]!.ref).toEqual({ type: 'stand', id: 'bier' });
    expect(rowOf(table('stands', 'Stellplätze'), 'Stellplatz Foodtruck')?.[1]).toBe('Burger Bros');
  });

  it('counts tents in stands and loose ones, without stage floors', () => {
    const t = table('tents', 'Gesamt');
    expect(rowOf(t, 'Zelt 3 × 3')).toEqual(['Zelt 3 × 3', 4, 3, 1]);
    expect(t.rows.at(-1)).toMatchObject({ cells: ['Gesamt', 5, 4, 1], total: true });
  });

  it('counts items but not free areas', () => {
    const t = table('items', 'Gesamt');
    expect(t.rows.map((r) => r.cells[0])).toEqual(['Biertisch', 'Bierzeltgarnitur', 'Kühlschrank', 'Gesamt']);
    expect(t.rows.at(-1)!.cells).toEqual(['Gesamt', 4]);
  });

  it('shows the load per outlet and the consumers behind it', () => {
    const t = table('power', 'Je Anschluss');
    const third = t.rows.find((r) => r.cells[1] === '3: CEE 16 A')!.cells;
    expect(third.slice(0, 5)).toEqual(['Hauptverteiler', '3: CEE 16 A', 'Verteiler 1', 6, 54]);
    expect(third[5]).toContain('Kühlschrank (Stand „Bierstand“)');
    const totals = table('power', 'Verbraucher');
    expect(rowOf(totals, 'nicht angeschlossen')).toEqual(['nicht angeschlossen', 1, 2]);
  });

  it('sums cables by type and lists distributors', () => {
    const sum = table('cables', 'Summe');
    expect(rowOf(sum, 'CEE 32 A')).toEqual(['CEE 32 A', 2, 31.5]);
    expect(sum.rows.at(-1)!.cells).toEqual(['Gesamt', 7, 108.5]);
    expect(table('cables', 'Kabelverteiler').rows[0]!.cells).toEqual(['CEE 16 A', '3×16 A', 1]);
  });

  it('lists hoses per tap', () => {
    const t = table('water', 'Je Zapfstelle');
    expect(t.rows.map((r) => r.cells[2])).toEqual(['Toilettenwagen', 'Spüle Bierstand (Stand „Bierstand“)']);
  });

  it('sums fence material per chain', () => {
    const t = report('fences').tables[0]!;
    expect(t.rows[0]!.cells).toEqual(['Zaunzug 1', 'offen', 2, 18, 63, 19, 1, 16, 'ja', '']);
    expect(t.rows[0]!.ref).toEqual({ type: 'fence', id: 'z1' });
  });

  it('counts extinguishers in total and per stand they hang at', () => {
    const project = sampleProject();
    const tentId = project.stands.find((s) => s.id === 'bier')!.footprintIds[0]!;
    project.safety = [
      { id: 'x1', type: 'symbol', kind: 'extinguisherAbc', attached: { footprintId: tentId, local: [1, 0] }, note: '' },
      { id: 'x2', type: 'symbol', kind: 'extinguisherF', attached: { footprintId: tentId, local: [-1, 0] }, note: '' },
      { id: 'x3', type: 'symbol', kind: 'extinguisherAbc', position: [0, 0], note: '' },
    ];
    const r = buildReports(project).find((x) => x.id === 'extinguishers')!;
    expect(r.tables[0]!.rows.map((row) => row.cells)).toEqual([
      ['Fettbrandlöscher (Klasse F)', 1],
      ['Feuerlöscher ABC', 2],
      ['Gesamt', 3],
    ]);
    expect(r.tables[1]!.rows.map((row) => row.cells)).toEqual([
      ['Bierstand', 'Fettbrandlöscher (Klasse F)', 1],
      ['Bierstand', 'Feuerlöscher ABC', 1],
    ]);
    const stands = buildReports(project).find((x) => x.id === 'stands')!.tables[0]!;
    expect(stands.rows.find((row) => row.cells[0] === 'Bierstand')!.cells.at(-1)).toBe('1 × Feuerlöscher ABC, 1 × Fettbrandlöscher (Klasse F)');
  });

  it('gives specials with their position', () => {
    const t = report('specials').tables[0]!;
    expect(rowOf(t, 'Eingangsschleuse')).toEqual(['Eingangsschleuse', 'Eingang Süd', 4, 2, 513194, 5402833, 0, '']);
  });

  it('says what an empty list means', () => {
    const empty = buildReports(createEmptyProject('e', 'Leer'));
    expect(empty.find((r) => r.id === 'tents')!.tables[0]!.rows).toEqual([]);
    expect(empty.find((r) => r.id === 'tents')!.tables[0]!.empty).toBe('Keine Zelte.');
  });
});

describe('report helpers', () => {
  const p = sampleProject();
  const node = (id: string) => p.nodes.find((n) => n.id === id)!;

  it('names consumers with their owner', () => {
    expect(consumerLabel(p, node('ton'))).toBe('Ton (Bühne „Hauptbühne“)');
    expect(consumerLabel(p, node('truck'))).toBe('Foodtruck „Burger Bros“');
    expect(consumerLabel(p, node('S'))).toBe('Hauptverteiler');
  });

  it('counts names', () => {
    expect(countText(['a', 'b', 'a'])).toBe('2 × a, 1 × b');
    expect(countText([])).toBe('');
  });

  it('sums switched-on consumers of an owner', () => {
    expect(ownerTotals(p, 'buehne', 'power')).toEqual({ count: 2, kw: 33 });
    (node('licht') as { off?: boolean }).off = true;
    expect(ownerTotals(p, 'buehne', 'power')).toEqual({ count: 1, kw: 11 });
  });
});

describe('fence foot positions', () => {
  it('places one foot per joint, as many as the material list counts', () => {
    const p = sampleProject();
    const feet = footPositions(p);
    expect(feet).toHaveLength(fenceMaterial(p).total.feet);
    expect(new Set(feet.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)).size).toBe(feet.length);
  });

  it('puts the feet of a straight run at its ends and joints', () => {
    const p: Project = createEmptyProject('f', 'Zaun');
    p.fences = [{ id: 'r', start: [0, 0], direction: 0, count: 3, rollers: [] }];
    const feet = footPositions(p);
    expect(feet).toHaveLength(4);
    expect(feet[0]).toEqual([0, 0]);
    expect(feet).toEqual(footPoints(p.fences[0]!, p.settings.fenceElementLength));
  });
});
