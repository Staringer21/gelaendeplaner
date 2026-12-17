import template from './festplan.qgs?raw';

/**
 * QGIS project template (built with tools/qgis/build_template.py, see docs/QGIS.md). It refers to
 * the GeoJSON files next to it; only the project title is filled in here.
 */
export const TITLE_PLACEHOLDER = '__FESTPLAN_TITEL__';

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function qgisProject(projectName: string): string {
  return template.split(TITLE_PLACEHOLDER).join(escapeXml(projectName));
}
