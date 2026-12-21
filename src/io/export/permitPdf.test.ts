import { describe, expect, it } from 'vitest';
import { newSheet, pageSize } from '../../domain/permit/sheet';
import { sampleProject } from '../../domain/sampleProject';
import { permitPdf } from './permitPdf';

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
const pages = (bytes: Uint8Array) => (text(bytes).match(/\/Type \/Page\b/g) ?? []).length;
/** Page sizes in mm, from the MediaBox entries. */
const boxes = (bytes: Uint8Array) =>
  [...text(bytes).matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Math.round((Number(m[1]) * 25.4) / 72), Math.round((Number(m[2]) * 25.4) / 72)]);

describe('permit plan PDF', () => {
  it('writes one page in the sheet format for a plan whose list fits', () => {
    const project = sampleProject();
    const sheet = newSheet('s', 'belegung', project, '2026-12-19');
    const bytes = permitPdf({ project, sheet, basemap: [], basemapNote: null, createdAt: new Date(2026, 11, 19) });
    expect(text(bytes.slice(0, 5))).toBe('%PDF-');
    expect(pages(bytes)).toBe(1);
    expect(boxes(bytes)).toEqual([pageSize(sheet.paper, sheet.orientation)]);
  });

  it('continues a long list on A4 pages', () => {
    const project = sampleProject();
    const base = project.footprints[0]!;
    for (let i = 0; i < 120; i++) {
      project.footprints.push({ ...base, id: `extra${i}`, kind: 'pitch', catalogId: 'builtin:pitch-foodtruck', standId: undefined, placement: { center: [base.placement.center[0] + (i % 12) * 4, base.placement.center[1] - 40 - Math.floor(i / 12) * 4], rotation: 0 } });
    }
    const sheet = { ...newSheet('s', 'belegung', project, '2026-12-19'), paper: 'A3' as const, orientation: 'landscape' as const };
    const bytes = permitPdf({ project, sheet, basemap: [], basemapNote: null, createdAt: new Date() });
    expect(pages(bytes)).toBeGreaterThanOrEqual(2);
    expect(boxes(bytes)[0]).toEqual([420, 297]);
    expect(boxes(bytes).slice(1)).toContainEqual([210, 297]);
  });

  it('leaves the list off the outdoor plan', () => {
    const project = sampleProject();
    const sheet = newSheet('s', 'aussen', project, '2026-12-19');
    const bytes = permitPdf({ project, sheet, basemap: [], basemapNote: 'Kataster: © LGL-BW', createdAt: new Date() });
    expect(pages(bytes)).toBe(1);
  });

  it('draws safety objects, the width proof and their legend', () => {
    const project = sampleProject();
    const [cx, cy] = project.footprints[0]!.placement.center;
    project.permit.info.visitors = 800;
    project.safety = [
      { id: 'r', type: 'exit', form: 'corridor', name: 'Notausgang Nord', points: [[cx - 20, cy + 15], [cx + 20, cy + 15]], width: 3, arrow: 0 },
      { id: 'e1', type: 'exit', form: 'fence', name: 'Notausgang 1', runId: 'f', elementIndex: 1, count: 2, side: -1 },
      { id: 'b', type: 'boundary', points: [[cx - 30, cy - 30], [cx + 30, cy - 30]] },
      { id: 'a', type: 'area', kind: 'freihalte', name: 'Feuerwehrzufahrt', points: [[cx - 10, cy - 20], [cx + 10, cy - 20], [cx + 10, cy - 15], [cx - 10, cy - 15]] },
      { id: 's', type: 'symbol', kind: 'extinguisherAbc', position: [cx, cy + 10], note: '6 kg' },
      { id: 'd', type: 'dimension', from: [cx - 20, cy + 18], to: [cx + 20, cy + 18] },
      { id: 'l', type: 'label', position: [cx, cy + 25], text: 'Hauptstraße', size: 'street', rotation: 0 },
    ];
    project.fences = [{ id: 'f', start: [cx - 30, cy + 30], direction: 0, count: 6, rollers: [], boundary: true }];
    project.safety.push({ id: 'att', type: 'symbol', kind: 'extinguisherF', attached: { footprintId: project.footprints[0]!.id, local: [0, 0] }, note: '' });
    const sheet = newSheet('s', 'belegung', project, '2026-12-19');
    const bytes = permitPdf({ project, sheet, basemap: [], basemapNote: null, createdAt: new Date() });
    expect(pages(bytes)).toBe(1);
    // The corridor band is drawn translucent.
    expect(text(bytes)).toMatch(/\/ca 0\.35/);
  });
});
