import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { it } from 'vitest';
import { qgisZip } from '../../src/io/export/archive';
import { sampleProject } from '../../src/domain/sampleProject';

// Writes the export of the sample project for the QGIS scripts (docs/QGIS.md):
//   EXPORT_SAMPLE_DIR=<dir> npx vitest run tools/qgis
it.runIf(!!process.env.EXPORT_SAMPLE_DIR)('writes the sample export', () => {
  const dir = process.env.EXPORT_SAMPLE_DIR!;
  for (const [name, data] of Object.entries(unzipSync(qgisZip(sampleProject())))) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), data);
  }
});
