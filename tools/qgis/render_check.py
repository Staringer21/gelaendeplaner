"""
Renders the layouts of an exported QGIS project to PNG, to check the template visually.

Usage (PyQGIS 3.40, headless; see docs/QGIS.md):
    python render_check.py <extracted-export-dir> <png-dir>

<extracted-export-dir> holds festplan.qgz and the GeoJSON files of an app export.
Writes gesamtplan.png and one atlas_<n>.png per stand/stage page.
"""

import os
import sys

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from qgis.core import QgsApplication, QgsLayoutExporter, QgsProject  # noqa: E402


def main(src_dir, out_dir):
    app = QgsApplication([], False)
    app.initQgis()
    project = QgsProject.instance()
    assert project.read(os.path.join(src_dir, "festplan.qgz")), "project could not be read"
    print("title:", project.title())
    for layer in project.mapLayers().values():
        print(" layer", layer.name(), "valid" if layer.isValid() else "INVALID",
              getattr(layer, "featureCount", lambda: "")())
    os.makedirs(out_dir, exist_ok=True)
    settings = QgsLayoutExporter.ImageExportSettings()
    settings.dpi = 110

    plan = project.layoutManager().layoutByName("Gesamtplan")
    result = QgsLayoutExporter(plan).exportToImage(os.path.join(out_dir, "gesamtplan.png"), settings)
    print("Gesamtplan:", result)

    atlas_layout = project.layoutManager().layoutByName("Atlas Stände")
    atlas = atlas_layout.atlas()
    atlas.beginRender()
    count = atlas.count()
    print("atlas pages:", count)
    exporter = QgsLayoutExporter(atlas_layout)
    for i in range(count):
        atlas.seekTo(i)
        result = exporter.exportToImage(os.path.join(out_dir, f"atlas_{i + 1}.png"), settings)
        print(" page", i + 1, atlas.nameForPage(i), result)
    atlas.endRender()
    app.exitQgis()


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
