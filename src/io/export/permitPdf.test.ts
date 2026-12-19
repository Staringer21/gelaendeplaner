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
      project.footprints.push({ ...base, id: `extra${i}`, standId: undefined, placement: { center: [base.placement.center[0] + (i % 12) * 4, base.placement.center[1] - 40 - Math.floor(i / 12) * 4], rotation: 0 } });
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
});
