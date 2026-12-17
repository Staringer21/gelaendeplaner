import { describe, expect, it } from 'vitest';
import { createEmptyProject, SCHEMA_VERSION } from '../domain/project';
import { fileSlug, ProjectFileError, parseProjectFile, projectFileName, serializeProject } from './projectFile';

const project = () => createEmptyProject('3f1c2a4e-0000-4000-8000-000000000001', 'Sommerfest 2027');

const reasonOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ProjectFileError) return e.reason;
    throw e;
  }
  return 'no error';
};

describe('project file', () => {
  it('round-trips a project', () => {
    const p = project();
    p.settings.homeView = { center: [500000.5, 5400000.25], resolution: 0.3 };
    expect(parseProjectFile(serializeProject(p))).toEqual(p);
  });

  it('writes the schema version', () => {
    expect(JSON.parse(serializeProject(project())).schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('rejects invalid JSON', () => {
    expect(reasonOf(() => parseProjectFile('{nope'))).toBe('invalid-json');
  });

  it('rejects documents that are not projects', () => {
    expect(reasonOf(() => parseProjectFile('[]'))).toBe('not-a-project');
    expect(reasonOf(() => parseProjectFile('{"hello":1}'))).toBe('not-a-project');
  });

  it('rejects documents from a newer app version', () => {
    const doc = { ...project(), schemaVersion: SCHEMA_VERSION + 1 };
    expect(reasonOf(() => parseProjectFile(JSON.stringify(doc)))).toBe('newer-version');
  });

  it.each(['crs', 'settings', 'catalogs', 'footprints', 'fences'])('rejects a document without %s', (field) => {
    const doc: Record<string, unknown> = { ...project() };
    delete doc[field];
    expect(reasonOf(() => parseProjectFile(JSON.stringify(doc)))).toBe('not-a-project');
  });

  it('rejects a broken home view', () => {
    const p = project();
    (p.settings.homeView as unknown as { center: unknown }).center = [1];
    expect(reasonOf(() => parseProjectFile(JSON.stringify(p)))).toBe('not-a-project');
  });
});

describe('projectFileName', () => {
  it('builds an ASCII slug with the extension', () => {
    const p = project();
    p.name = 'Straßenfest Überlingen 2027!';
    expect(projectFileName(p)).toBe('strassenfest-ueberlingen-2027.festplan.json');
  });

  it('falls back for empty names', () => {
    const p = project();
    p.name = '  ';
    expect(projectFileName(p)).toBe('projekt.festplan.json');
  });

  it('drops accents', () => {
    expect(fileSlug('Crêpes & Café')).toBe('crepes-cafe');
  });
});
