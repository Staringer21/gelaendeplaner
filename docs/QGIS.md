# QGIS-Vorlage pflegen

Der Export für QGIS (`src/io/export/archive.ts`) packt die GeoJSON-Ebenen, die Listen und ein
QGIS-Projekt in eine ZIP-Datei. Das QGIS-Projekt ist eine feste Vorlage,
`src/io/export/festplan.qgs`. Die App setzt nur den Projekttitel für den Platzhalter
`__FESTPLAN_TITEL__` ein (`src/io/export/qgis.ts`).

Die Vorlage wird nicht von Hand bearbeitet, sondern mit PyQGIS aus dem Beispielprojekt gebaut
(`src/domain/sampleProject.ts`, „Sommerfest 2026“ auf dem Stuttgarter Schlossplatz).

## Was die Vorlage enthält

- Ebenen mit relativen Pfaden (`./flaechen.geojson` usw.), Stile wie in der App: Flächen in der
  Farbe des Stands (Feld `farbe`), Pfeil für Laufrichtung (Feld `pfeil`), Kabel orange (32 A
  dicker), Schläuche blau, Knoten nach Typ, Zaun mit Toren gestrichelt.
- Beschriftungen mit Maßstabsgrenzen; Items und Zaunfüße erst ab 1 : 1000.
- Luftbild LGL (WMS `IMAGES_DOP_20_RGB`) und OpenStreetMap (ausgeblendet) als Hintergrund.
- Layout „Gesamtplan“, A3 quer: Ausschnitt aus der Ebene `planbereich` (datendefiniert, passt
  also auch nach einem neuen Export), Titel, Datum, Nordpfeil, Maßstabsleiste mit runden
  Abschnitten, Legende, Quellenvermerk.
- Layout „Atlas Stände“, A4 quer: eine Seite je benanntem Stand und je Bühne (Ebene `staende`),
  sortiert nach Art und Name. Maßstab rund (1 : 100, 150, 200, 250, 500 …) und nie größer als
  1 : 100, da das Luftbild 20 cm Bodenauflösung hat. Übersichtskarte, Kennzahlen des Stands,
  Seitenzahl.

## Neu bauen

Benötigt QGIS 3.40 mit Python. Ohne installiertes QGIS geht es mit conda-forge:

```sh
conda create -p <env> -c conda-forge qgis=3.40
```

1. Beispiel-Export schreiben (entpackt die ZIP des Beispielprojekts in den Ordner):

   ```sh
   EXPORT_SAMPLE_DIR=<ordner> npx vitest run tools/qgis
   ```

2. Vorlage bauen (speichert das Projekt neben den GeoJSON-Dateien, damit die Pfade relativ
   werden, entfernt Rechnername und Zeitstempel und prüft, dass kein absoluter Pfad übrig ist):

   ```sh
   QT_QPA_PLATFORM=offscreen python tools/qgis/build_template.py <ordner> src/io/export/festplan.qgs
   ```

3. Prüfen: neuen Export schreiben (Schritt 1 in einen leeren Ordner) und die Layouts als PNG
   ausgeben:

   ```sh
   QT_QPA_PLATFORM=offscreen python tools/qgis/render_check.py <export-ordner> <png-ordner>
   ```

   Unter Windows ohne Schriften im conda-Qt zusätzlich `QT_QPA_FONTDIR=C:/Windows/Fonts`
   setzen, sonst erscheinen Texte als Kästchen. Das Luftbild braucht Netz.

4. `npx vitest run src/io/export` prüft, dass die Vorlage alle Ebenen relativ einbindet und der
   Titel eingesetzt wird.

## Wenn sich der Export ändert

Neue oder umbenannte Ebenen und Attribute (`src/io/export/geojson.ts`) müssen auch im Skript
nachgezogen werden: Stile und Ausdrücke beziehen sich auf die Feldnamen (`farbe`, `pfeil`,
`drehung`, `tiefe`, `art`, `name`, `ampere`, `laenge_m`, `typ`, `aus`, `angeschlossen`,
`freiraum`, `beweglich`, …). Danach die Vorlage neu bauen und die PNGs ansehen.
