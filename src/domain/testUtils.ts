/** Builders for unit tests. Not used by the app. */
import { createEmptyProject } from './project';
import type { Footprint, Project, Stand } from './types';

export const DEG = Math.PI / 180;

let counter = 0;

export function tent(
  x: number,
  y: number,
  opts: Partial<Omit<Footprint, 'placement'>> & { rotation?: number; catalogId?: string } = {},
): Footprint {
  const { rotation = 0, ...rest } = opts;
  return {
    id: rest.id ?? `fp${++counter}`,
    kind: rest.kind ?? 'tent',
    catalogId: rest.catalogId ?? 'builtin:tent-3x3',
    placement: { center: [x, y], rotation },
    ...rest,
  };
}

export function stand(id: string, footprintIds: string[], name?: string): Stand {
  return { id, kind: 'stand', footprintIds, referenceFootprintId: footprintIds[0]!, color: '#e07a5f', ...(name ? { name } : {}) };
}

/** Project with the given footprints and stands; footprint standIds are set from the stands. */
export function projectWith(footprints: Footprint[], stands: Stand[] = []): Project {
  const p = createEmptyProject('test', 'Test');
  p.footprints = footprints.map((f) => ({ ...f }));
  p.stands = stands.map((s) => ({ ...s, footprintIds: [...s.footprintIds] }));
  for (const s of p.stands) for (const f of p.footprints) if (s.footprintIds.includes(f.id)) f.standId = s.id;
  return p;
}
