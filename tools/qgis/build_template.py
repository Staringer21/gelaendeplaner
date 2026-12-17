"""
Builds the QGIS project template of the export (src/io/export/festplan.qgs).

Usage (PyQGIS 3.40, headless; see docs/QGIS.md):
    python build_template.py <export-dir> <output.qgs>

<export-dir> holds the GeoJSON files of an app export (e.g. the sample export written by
`EXPORT_SAMPLE_DIR=<dir> npx vitest run src/io/export`). The project is saved next to them so
the layer paths become relative ("./flaechen.geojson"), then copied to <output.qgs>.
The project title is the placeholder __FESTPLAN_TITEL__, filled in by the app.
"""

import os
import re
import sys

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from qgis.core import (  # noqa: E402
    Qgis,
    QgsApplication,
    QgsArrowSymbolLayer,
    QgsCoordinateReferenceSystem,
    QgsFillSymbol,
    QgsGeometryGeneratorSymbolLayer,
    QgsLayoutItemLabel,
    QgsLayoutItemLegend,
    QgsLegendStyle,
    QgsLayoutItemMap,
    QgsLayoutItemPage,
    QgsLayoutItemPicture,
    QgsLayoutItemScaleBar,
    QgsLayoutObject,
    QgsLayoutPoint,
    QgsLayoutSize,
    QgsLineSymbol,
    QgsMarkerSymbol,
    QgsPalLayerSettings,
    QgsPrintLayout,
    QgsProject,
    QgsProperty,
    QgsRasterLayer,
    QgsRuleBasedRenderer,
    QgsSingleSymbolRenderer,
    QgsSymbolLayer,
    QgsTextBufferSettings,
    QgsTextFormat,
    QgsVectorLayer,
    QgsVectorLayerSimpleLabeling,
)
from qgis.PyQt.QtGui import QColor, QFont  # noqa: E402

TITLE = "__FESTPLAN_TITEL__"
LGL_WMS = (
    "contextualWMSLegend=0&crs=EPSG:25832&dpiMode=7&featureCount=10&format=image/jpeg"
    "&layers=IMAGES_DOP_20_RGB&styles&tilePixelRatio=0"
    "&url=https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C"
)
OSM_XYZ = "type=xyz&url=https://tile.openstreetmap.org/{z}/{x}/{y}.png&zmax=19&zmin=0"
SOURCE_TEXT = (
    "Luftbild: © LGL-BW ([% year(now()) %]) Datenlizenz Deutschland – Namensnennung – Version 2.0, "
    "www.lgl-bw.de · Plan: Festival-Geländeplaner"
)
POWER = "#f57c00"
WATER = "#1e88e5"
DARK = "#1f2a24"


def text_format(size, bold=False, color=DARK, buffer=True):
    fmt = QgsTextFormat()
    font = QFont("Arial")
    font.setBold(bold)
    fmt.setFont(font)
    fmt.setSize(size)
    fmt.setColor(QColor(color))
    if buffer:
        b = QgsTextBufferSettings()
        b.setEnabled(True)
        b.setSize(0.8)
        b.setColor(QColor(255, 255, 255, 230))
        fmt.setBuffer(b)
    return fmt


def labels(layer, expression, size, placement, bold=False, max_scale=None, color=DARK, offset=None):
    s = QgsPalLayerSettings()
    s.fieldName = expression
    s.isExpression = True
    s.placement = placement
    s.setFormat(text_format(size, bold, color))
    if offset is not None:
        s.dist = offset
    if max_scale:
        s.scaleVisibility = True
        s.minimumScale = max_scale  # most zoomed-out scale denominator that still shows labels
        s.maximumScale = 0
    layer.setLabeling(QgsVectorLayerSimpleLabeling(s))
    layer.setLabelsEnabled(True)


def rules(layer, items):
    """items: (label, filter expression or None, symbol)"""
    root = QgsRuleBasedRenderer.Rule(None)
    for label, expr, symbol in items:
        root.appendChild(QgsRuleBasedRenderer.Rule(symbol, 0, 0, expr or "", label))
    layer.setRenderer(QgsRuleBasedRenderer(root))


def main(src_dir, out_path):
    app = QgsApplication([], False)
    app.initQgis()
    project = QgsProject.instance()
    project.setCrs(QgsCoordinateReferenceSystem("EPSG:25832"))
    project.setTitle(TITLE)
    project.setFilePathStorage(Qgis.FilePathType.Relative)

    def vector(file, name):
        layer = QgsVectorLayer(os.path.join(src_dir, file + ".geojson"), name, "ogr")
        assert layer.isValid(), file
        project.addMapLayer(layer, False)
        return layer

    root = project.layerTreeRoot()

    # --- Layers, top to bottom --------------------------------------------------------------
    strom_knoten = vector("strom_knoten", "Strom: Steckdosen, Verteiler, Verbraucher")
    wasser_knoten = vector("wasser_knoten", "Wasser: Zapfstellen, Verteiler, Verbraucher")
    strom_kabel = vector("strom_kabel", "Strom: Kabel")
    wasser_schlaeuche = vector("wasser_schlaeuche", "Wasser: Schläuche")
    zaun_fuesse = vector("zaun_fuesse", "Zaun: Füße")
    zaun = vector("zaun_elemente", "Zaun: Elemente")
    items = vector("items", "Items")
    staende = vector("staende", "Stände und Bühnen")
    flaechen = vector("flaechen", "Zelte, Stellplätze, Bühnenflächen, Sonderbauten")
    planbereich = vector("planbereich", "Planbereich")

    luftbild = QgsRasterLayer(LGL_WMS, "Luftbild (LGL)", "wms")
    osm = QgsRasterLayer(OSM_XYZ, "OpenStreetMap", "wms")
    for raster in (luftbild, osm):
        if not raster.isValid():
            print("warning: raster layer not valid (offline?)", raster.name(), file=sys.stderr)
        project.addMapLayer(raster, False)

    for layer in (strom_knoten, wasser_knoten, strom_kabel, wasser_schlaeuche, zaun_fuesse, zaun, items, staende, flaechen,
                  planbereich, luftbild, osm):
        root.addLayer(layer)
    root.findLayer(planbereich.id()).setItemVisibilityChecked(False)
    root.findLayer(osm.id()).setItemVisibilityChecked(False)
    luftbild.renderer().setOpacity(0.85)

    # --- Footprints: colour from the plan, arrow for entrances, labels for pitches/specials ---
    fill = QgsFillSymbol.createSimple({"color": "#9e9e9e", "outline_color": "#333333", "outline_width": "0.25"})
    fill.symbolLayer(0).setDataDefinedProperty(QgsSymbolLayer.Property.FillColor, QgsProperty.fromField("farbe"))
    fill.setOpacity(0.8)
    arrow = QgsArrowSymbolLayer.create(
        {"arrow_width": "0.5", "arrow_start_width": "0.5", "head_length": "2.2", "head_thickness": "1.6",
         "is_curved": "0", "is_repeated": "0", "arrow_type": "0", "head_type": "0"}
    )
    arrow.subSymbol().setColor(QColor(DARK))
    arrow_line = QgsLineSymbol()
    arrow_line.changeSymbolLayer(0, arrow)
    # Walking direction: the footprint's local +y axis (rotation counter-clockwise from east).
    generator = QgsGeometryGeneratorSymbolLayer.create({
        "geometryModifier": (
            "CASE WHEN \"pfeil\" = 1 THEN make_line("
            "project(centroid($geometry), \"tiefe\" * 0.35, radians(180 - \"drehung\")), "
            "project(centroid($geometry), \"tiefe\" * 0.35, radians(-\"drehung\"))) END"
        ),
        "SymbolType": "Line",
    })
    generator.setSubSymbol(arrow_line)
    fill.appendSymbolLayer(generator)
    flaechen.setRenderer(QgsSingleSymbolRenderer(fill))
    labels(flaechen,
           "CASE WHEN \"art\" = 'Sonderbau' THEN coalesce(\"bezeichnung\", \"katalog\") "
           "WHEN \"art\" = 'Stellplatz' THEN coalesce(\"bezeichnung\", \"katalog\") END",
           7, Qgis.LabelPlacement.OverPoint, max_scale=2500)

    outline = QgsFillSymbol.createSimple({"style": "no", "outline_color": DARK, "outline_width": "0.6"})
    staende.setRenderer(QgsSingleSymbolRenderer(outline))
    labels(staende, "CASE WHEN \"art\" = 'Bühne' THEN '♪ ' ELSE '' END || \"name\"", 9,
           Qgis.LabelPlacement.OverPoint, bold=True, max_scale=5000)

    # --- Items: furniture filled, free areas dashed --------------------------------------
    rules(items, [
        ("Freiraum", "\"freiraum\" = 1",
         QgsFillSymbol.createSimple({"style": "no", "outline_color": "#6d4c41", "outline_width": "0.2",
                                     "outline_style": "dash"})),
        ("Items", "ELSE",
         QgsFillSymbol.createSimple({"color": "#d7b98e", "outline_color": "#5d4037", "outline_width": "0.15"})),
    ])
    items.setScaleBasedVisibility(True)
    items.setMinimumScale(1000)
    items.setMaximumScale(0)

    # --- Fences ---------------------------------------------------------------------------
    rules(zaun, [
        ("bewegliches Element (Tor)", "\"beweglich\" = 1",
         QgsLineSymbol.createSimple({"line_color": "#263238", "line_width": "0.5", "line_style": "dash"})),
        ("Zaunelement", "ELSE", QgsLineSymbol.createSimple({"line_color": "#263238", "line_width": "0.5"})),
    ])
    zaun_fuesse.setRenderer(QgsSingleSymbolRenderer(
        QgsMarkerSymbol.createSimple({"name": "square", "color": "#263238", "outline_style": "no", "size": "1"})))
    zaun_fuesse.setScaleBasedVisibility(True)
    zaun_fuesse.setMinimumScale(1000)
    zaun_fuesse.setMaximumScale(0)

    # --- Networks -------------------------------------------------------------------------
    cable = QgsLineSymbol.createSimple({"line_color": POWER, "line_width": "0.5", "capstyle": "round"})
    cable.symbolLayer(0).setDataDefinedProperty(
        QgsSymbolLayer.Property.StrokeWidth, QgsProperty.fromExpression("CASE WHEN \"ampere\" = 32 THEN 0.8 ELSE 0.5 END"))
    strom_kabel.setRenderer(QgsSingleSymbolRenderer(cable))
    labels(strom_kabel, "format_number(\"laenge_m\", 1) || ' m'", 6.5, Qgis.LabelPlacement.Line, max_scale=1000,
           color=POWER)
    wasser_schlaeuche.setRenderer(QgsSingleSymbolRenderer(
        QgsLineSymbol.createSimple({"line_color": WATER, "line_width": "0.5", "capstyle": "round"})))
    labels(wasser_schlaeuche, "format_number(\"laenge_m\", 1) || ' m'", 6.5, Qgis.LabelPlacement.Line,
           max_scale=1000, color=WATER)

    def node_rules(layer, color, source_name, distributor_name):
        rules(layer, [
            (source_name, f"\"typ\" = '{source_name}'",
             QgsMarkerSymbol.createSimple({"name": "square", "color": "white", "outline_color": color,
                                           "outline_width": "0.6", "size": "3.2"})),
            (distributor_name, f"\"typ\" = '{distributor_name}'",
             QgsMarkerSymbol.createSimple({"name": "diamond", "color": "white", "outline_color": color,
                                           "outline_width": "0.6", "size": "3.2"})),
            ("Verbraucher ausgeschaltet", "\"typ\" = 'Verbraucher' AND \"aus\" = 1",
             QgsMarkerSymbol.createSimple({"name": "circle", "color": "#bdbdbd", "outline_color": "#757575",
                                           "outline_width": "0.3", "size": "2.2"})),
            ("Verbraucher nicht angeschlossen", "\"typ\" = 'Verbraucher' AND \"angeschlossen\" = 0",
             QgsMarkerSymbol.createSimple({"name": "circle", "color": color, "outline_color": "#d32f2f",
                                           "outline_width": "0.6", "size": "2.4"})),
            ("Verbraucher", "\"typ\" = 'Verbraucher'",
             QgsMarkerSymbol.createSimple({"name": "circle", "color": color, "outline_color": "white",
                                           "outline_width": "0.3", "size": "2.2"})),
        ])

    node_rules(strom_knoten, POWER, "Steckdose", "Verteiler")
    node_rules(wasser_knoten, WATER, "Zapfstelle", "Wasserverteiler")
    labels(strom_knoten, "\"name\"", 6.5, Qgis.LabelPlacement.AroundPoint, max_scale=1500)
    labels(wasser_knoten, "\"name\"", 6.5, Qgis.LabelPlacement.AroundPoint, max_scale=1500, color=WATER)

    initial = planbereich.extent()

    # --- Layout "Gesamtplan", A3 landscape --------------------------------------------------
    plan = QgsPrintLayout(project)
    plan.initializeDefaults()
    plan.setName("Gesamtplan")
    plan.pageCollection().page(0).setPageSize("A3", QgsLayoutItemPage.Orientation.Landscape)

    plan_map = QgsLayoutItemMap(plan)
    plan_map.attemptMove(QgsLayoutPoint(10, 20))
    plan_map.attemptResize(QgsLayoutSize(305, 267))
    plan_map.setFrameEnabled(True)
    plan_map.zoomToExtent(initial)  # keeps the item size
    # The extent follows the plan area layer, so a re-exported plan fits again.
    for prop, fn in ((QgsLayoutObject.DataDefinedProperty.MapXMin, "x_min"),
                     (QgsLayoutObject.DataDefinedProperty.MapYMin, "y_min"),
                     (QgsLayoutObject.DataDefinedProperty.MapXMax, "x_max"),
                     (QgsLayoutObject.DataDefinedProperty.MapYMax, "y_max")):
        plan_map.dataDefinedProperties().setProperty(
            prop, QgsProperty.fromExpression(f"{fn}(layer_property('Planbereich', 'extent'))"))
    plan.addLayoutItem(plan_map)

    add_frame_items(plan, plan_map, title="[% @project_title %] – Gesamtplan", right=322, width=88, top=20)
    legend = QgsLayoutItemLegend(plan)
    legend.setTitle("Legende")
    legend.setLinkedMap(plan_map)
    legend.setAutoUpdateModel(False)
    for layer in (planbereich, luftbild, osm, zaun_fuesse):
        legend.model().rootGroup().removeLayer(layer)
    for style, size, bold in ((QgsLegendStyle.Style.Title, 12, True), (QgsLegendStyle.Style.Group, 8.5, True),
                              (QgsLegendStyle.Style.Subgroup, 8.5, True), (QgsLegendStyle.Style.SymbolLabel, 8, False)):
        legend.rstyle(style).setTextFormat(text_format(size, bold, buffer=False))
    legend.setResizeToContents(True)
    legend.attemptMove(QgsLayoutPoint(322, 50))
    plan.addLayoutItem(legend)
    project.layoutManager().addLayout(plan)

    # --- Atlas "Stände", A4 landscape: one page per named stand and stage -------------------
    atlas_layout = QgsPrintLayout(project)
    atlas_layout.initializeDefaults()
    atlas_layout.setName("Atlas Stände")
    atlas_layout.pageCollection().page(0).setPageSize("A4", QgsLayoutItemPage.Orientation.Landscape)
    atlas = atlas_layout.atlas()
    atlas.setCoverageLayer(staende)
    atlas.setEnabled(True)
    atlas.setFilterFeatures(True)
    atlas.setFilterExpression("\"name\" IS NOT NULL")
    atlas.setPageNameExpression("\"name\"")
    atlas.setSortFeatures(True)
    atlas.setSortExpression("\"art\" || ' ' || \"name\"")

    atlas_map = QgsLayoutItemMap(atlas_layout)
    atlas_map.attemptMove(QgsLayoutPoint(10, 20))
    atlas_map.attemptResize(QgsLayoutSize(200, 180))
    atlas_map.setFrameEnabled(True)
    atlas_map.zoomToExtent(initial)  # keeps the item size
    atlas_map.setAtlasDriven(True)
    # Centred on the stand at a round scale that fits it with a margin; never larger than 1:100,
    # since the 20 cm aerial image carries no more detail. (Predefined scales would depend on the
    # QGIS installation's settings.)
    atlas_map.setAtlasScalingMode(QgsLayoutItemMap.AtlasScalingMode.Fixed)
    atlas_map.dataDefinedProperties().setProperty(
        QgsLayoutObject.DataDefinedProperty.MapScale,
        QgsProperty.fromExpression(
            "with_variable('need', 1.4 * max(bounds_width(@atlas_geometry) / 0.200, "
            "bounds_height(@atlas_geometry) / 0.180), "
            "coalesce(array_first(array_filter(array(100, 150, 200, 250, 500, 750, 1000, 1500, 2000, 2500, 5000), "
            "@element >= @need)), @need))"))
    atlas_layout.addLayoutItem(atlas_map)

    overview = QgsLayoutItemMap(atlas_layout)
    overview.attemptMove(QgsLayoutPoint(215, 20))
    overview.attemptResize(QgsLayoutSize(72, 55))
    overview.setFrameEnabled(True)
    overview.zoomToExtent(initial)  # keeps the item size
    for prop, fn in ((QgsLayoutObject.DataDefinedProperty.MapXMin, "x_min"),
                     (QgsLayoutObject.DataDefinedProperty.MapYMin, "y_min"),
                     (QgsLayoutObject.DataDefinedProperty.MapXMax, "x_max"),
                     (QgsLayoutObject.DataDefinedProperty.MapYMax, "y_max")):
        overview.dataDefinedProperties().setProperty(
            prop, QgsProperty.fromExpression(f"{fn}(layer_property('Planbereich', 'extent'))"))
    overview.setLayers([zaun, flaechen, luftbild])  # few labels: it is only for orientation
    overview.setKeepLayerSet(True)
    overview.overview().setLinkedMap(atlas_map)
    overview.overview().frameSymbol().setColor(QColor(211, 47, 47, 120))
    atlas_layout.addLayoutItem(overview)

    info = QgsLayoutItemLabel(atlas_layout)
    info.setText(
        "[% \"art\" %]: [% \"name\" %]\n"
        "Fläche: [% format_number(\"flaeche\", 1) %] m²\n"
        "[% CASE WHEN \"art\" = 'Bühne' THEN 'Flächen' ELSE 'Zelte' END %]: [% \"zelte\" %]\n"
        "[% CASE WHEN \"items\" <> '' THEN 'Items: ' || \"items\" || '\\n' ELSE '' END %]"
        "Stromverbraucher: [% \"verbraucher\" %] ([% format_number(\"leistung_kw\", 1) %] kW)\n"
        "Wasseranschlüsse: [% \"wasser\" %]"
    )
    info.setTextFormat(text_format(9, buffer=False))
    info.attemptMove(QgsLayoutPoint(215, 80))
    info.attemptResize(QgsLayoutSize(72, 60))
    atlas_layout.addLayoutItem(info)

    add_frame_items(atlas_layout, atlas_map,
                    title="[% @project_title %] – [% \"art\" %] „[% \"name\" %]“",
                    right=215, width=72, top=145, page_numbers=True)
    project.layoutManager().addLayout(atlas_layout)

    # --- Save next to the data (relative paths), then copy -------------------------------
    local = os.path.join(src_dir, "festplan-template.qgs")
    assert project.write(local), "project could not be written"
    with open(local, encoding="utf-8") as f:
        xml = f.read()
    # No machine-specific details in the template.
    xml = re.sub(r' saveUser(Full)?="[^"]*"', "", xml)
    xml = re.sub(r' saveDateTime="[^"]*"', "", xml)
    # The atlas stores its coverage layer source absolutely; the layer id is what counts.
    for variant in {os.path.abspath(src_dir), os.path.abspath(src_dir).replace("\\", "/")}:
        xml = xml.replace(variant + os.sep, "./").replace(variant + "/", "./")
    if re.search(r"(?<![A-Za-z])[A-Za-z]:\\|/Users/|/home/", xml):
        raise SystemExit("absolute path left in template")
    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(xml)
    print("written", out_path, len(xml), "bytes")
    app.exitQgis()


def add_frame_items(layout, map_item, title, right, width, top, page_numbers=False):
    head = QgsLayoutItemLabel(layout)
    head.setText(title)
    head.setTextFormat(text_format(16, bold=True, buffer=False))
    head.attemptMove(QgsLayoutPoint(10, 6))
    head.attemptResize(QgsLayoutSize(260, 10))
    layout.addLayoutItem(head)

    page_width = layout.pageCollection().page(0).pageSize().width()
    date = QgsLayoutItemLabel(layout)
    date.setText("Stand: [% format_date(now(), 'dd.MM.yyyy') %]"
                 + ("   ·   Seite [% @atlas_featurenumber %] von [% @atlas_totalfeatures %]" if page_numbers else ""))
    date.setTextFormat(text_format(9, buffer=False))
    date.setHAlign(2)  # Qt.AlignRight
    date.attemptMove(QgsLayoutPoint(page_width - 110, 9))
    date.attemptResize(QgsLayoutSize(100, 6))
    layout.addLayoutItem(date)

    north = QgsLayoutItemPicture(layout)
    north.setPicturePath(":/images/north_arrows/layout_default_north_arrow.svg")
    north.setLinkedMap(map_item)
    north.attemptMove(QgsLayoutPoint(right, top))
    north.attemptResize(QgsLayoutSize(12, 18))
    layout.addLayoutItem(north)

    scale = QgsLayoutItemScaleBar(layout)
    scale.setStyle("Single Box")
    scale.setLinkedMap(map_item)
    scale.setUnits(Qgis.DistanceUnit.Meters)
    scale.setUnitLabel("m")
    scale.setNumberOfSegments(4)
    scale.setNumberOfSegmentsLeft(0)
    scale.setUnitsPerSegment(5)
    scale.setSegmentSizeMode(Qgis.ScaleBarSegmentSizeMode.Fixed)
    # A round segment length that keeps the bar within the side column.
    map_item.setId("Karte")
    segment_mm = (width - 24) / 4
    scale.dataDefinedProperties().setProperty(
        QgsLayoutObject.DataDefinedProperty.ScalebarSegmentWidth,
        QgsProperty.fromExpression(
            "coalesce(array_last(array_filter(array(0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500), "
            f"@element <= map_get(item_variables('Karte'), 'map_scale') * {segment_mm / 1000:.4f})), 0.5)"))
    scale.setTextFormat(text_format(8, buffer=False))
    scale.attemptMove(QgsLayoutPoint(right + 16, top + 4))
    layout.addLayoutItem(scale)

    source = QgsLayoutItemLabel(layout)
    source.setText(SOURCE_TEXT)
    source.setTextFormat(text_format(6.5, color="#555555", buffer=False))
    page_height = layout.pageCollection().page(0).pageSize().height()
    source.attemptMove(QgsLayoutPoint(right, page_height - 22))
    source.attemptResize(QgsLayoutSize(width, 14))
    layout.addLayoutItem(source)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
