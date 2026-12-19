import type { Project } from '../domain/types';
import { MigrationError, migrateDocument, type RawDocument } from './migrations';

export const PROJECT_FILE_EXTENSION = '.festplan.json';

export type ProjectFileErrorReason =
  | 'invalid-json'
  | 'not-a-project'
  | 'newer-version'
  | 'unsupported-version';

export class ProjectFileError extends Error {
  readonly reason: ProjectFileErrorReason;

  constructor(reason: ProjectFileErrorReason, detail?: string) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = 'ProjectFileError';
    this.reason = reason;
  }
}

/** Serialises a project document for the file backup. */
export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2);
}

/** File name for the backup, derived from the project name. */
/** File-name friendly form of a project name: "Straßenfest Überlingen" → "strassenfest-ueberlingen". */
export function fileSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // "crêpes" → "crepes"
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'projekt';
}

export function projectFileName(project: Project): string {
  return `${fileSlug(project.name)}${PROJECT_FILE_EXTENSION}`;
}

/** Parses a backup file or stored document: migrates it to the current schema and checks its shape. */
export function parseProjectFile(text: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new ProjectFileError('invalid-json', (e as Error).message);
  }
  return loadProjectDocument(raw);
}

/** Migrates and validates an already parsed document (file, IndexedDB, later Supabase). */
export function loadProjectDocument(raw: unknown): Project {
  if (!isObject(raw)) throw new ProjectFileError('not-a-project', 'not an object');
  let doc: RawDocument;
  try {
    doc = migrateDocument(raw);
  } catch (e) {
    if (e instanceof MigrationError) {
      if (e.reason === 'newer-version') throw new ProjectFileError('newer-version');
      if (e.reason === 'missing-version') throw new ProjectFileError('not-a-project', 'no schemaVersion');
      throw new ProjectFileError('unsupported-version', String(e.version));
    }
    throw e;
  }
  const problem = findShapeProblem(doc);
  if (problem) throw new ProjectFileError('not-a-project', problem);
  return doc as unknown as Project;
}

function isObject(v: unknown): v is RawDocument {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const isVec2 = (v: unknown) =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

const ARRAY_FIELDS = ['footprints', 'stands', 'items', 'nodes', 'segments', 'fences', 'safety'] as const;
const CATALOG_FIELDS = ['footprints', 'items'] as const;

/** Structural check of the top level. Returns a description of the first problem, or null. */
function findShapeProblem(doc: RawDocument): string | null {
  if (typeof doc.id !== 'string' || doc.id === '') return 'id';
  if (typeof doc.name !== 'string') return 'name';
  if (doc.crs !== 'EPSG:25832') return 'crs';

  const s = doc.settings;
  if (!isObject(s)) return 'settings';
  if (typeof s.fenceElementLength !== 'number' || s.fenceElementLength <= 0) return 'settings.fenceElementLength';
  const hv = s.homeView;
  if (!isObject(hv) || !isVec2(hv.center) || typeof hv.resolution !== 'number' || hv.resolution <= 0) {
    return 'settings.homeView';
  }

  const c = doc.catalogs;
  if (!isObject(c)) return 'catalogs';
  for (const f of CATALOG_FIELDS) if (!Array.isArray(c[f])) return `catalogs.${f}`;
  for (const f of ARRAY_FIELDS) if (!Array.isArray(doc[f])) return f;
  const permit = doc.permit;
  if (!isObject(permit) || !isObject(permit.info) || !Array.isArray(permit.sheets)) return 'permit';
  return null;
}
