# Festival-Geländeplaner – Umsetzungsplan

Dec 14, 2026 · @Jannik

## Ziel, Umfang und Annahmen

Gebaut wird eine Web-App auf Basis von OpenLayers, mit der sich ein Festivalgelände maßstabsgetreu auf dem Luftbild planen lässt: Zelte und Stände, Stellplätze, Bühnen, Sonderbauten, Strom- und Wassernetz sowie Bauzäune. Material- und Lastauswertungen kommen direkt aus dem Plan. Für den genehmigungsfähigen Druck gibt es einen Export nach QGIS.

**Im Umfang (Version 1)**

- Zelte und Stellplätze aus einem erweiterbaren Katalog platzieren, mit Fangen und Ausrichtung aneinander
- Sich berührende Zelte zu einem benannten Stand verbinden; Stellplätze (z. B. Foodtrucks) verbinden sich nie
- Benannte Stände optional in einem eigenen Editor mit lokalem Koordinatensystem einrichten (erstes Item: Biertisch)
- Stromnetz nur mit CEE (16 A, 32 A): Steckdosen mit mehreren Anschlüssen, Verbraucher mit Leistung, Kabel als Baum mit Abzweigen, Lastprüfung
- Wassernetz analog zum Stromnetz
- Bauzäune à 3,5 m (ineinander gesteckt, Raster exakt 3,50 m) mit Live-Zählung, Füßen und beweglichen Zaunelementen mit Rolle
- Bühnen wie Stände, mit Pflicht-Stromanschluss
- Sonderbauten (Eingangsschleuse, Kühlanhänger usw.) aus einem Katalog
- Auswertungen (Listen, Lasten, Kabellängen, Zaunmaterial), Speichern als Projektdatei, Export als GeoJSON/CSV

**Zusätzlich in Version 1:** Benutzerkonten mit Rechten pro Projekt (eine Person bearbeitet, alle anderen sehen zu) und eine Tablet-Ansicht für das iPad mit Live-Standort.

**Nicht in Version 1:** gleichzeitiges Bearbeiten desselben Projekts durch mehrere Personen (bewusst ausgeschlossen), Abwasser und Wasser-Kupplungstypen. Maßstäblicher PDF-Druck direkt aus der App war zunächst ausgeschlossen (lief über QGIS) und kommt mit Etappe 11 für die Genehmigungspläne dazu.

**Getroffene Festlegungen**

| Thema | Festlegung |
| --- | --- |
| Bearbeitung | Pro Projekt bearbeitet immer nur eine Person; andere sehen nur zu. Bearbeitungsrechte vergibt der Besitzer. |
| Hosting | App auf GitHub Pages, Daten und Konten in Supabase |
| Hintergrund | Luftbild des LGL Baden-Württemberg: WMS `https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C`, Ebene `IMAGES_DOP_20_RGB`, EPSG:25832, ohne Anmeldung, CORS offen; Lizenz dl-de/by-2-0 mit Quellenvermerk „LGL-BW (Jahr)“ (in Etappe 1 geprüft) |
| Tablet | iPad-Nutzung vor Ort mit Live-Standort |
| Stand-Bildung | Sich berührende Zelte *können* zu einem Stand verbunden werden; alle Zelte eines Stands stehen rechtwinklig zueinander. Die App schlägt das Verbinden vor. |
| Maße | Stellplätze, Bühnen und Sonderbauten bekommen ihre Maße individuell pro Objekt |
| Strom | Nur CEE 400 V (rot), 16 A und 32 A; Lastprüfung über die Gesamtleistung, ohne Phasenaufteilung |
| Kabel | Abzweig über Kabelverteiler *oder* paralleles Kabel bis zum nächsten passenden freien Anschluss; Länge je Kabel exakt auf 0,5 m aufgerundet, ohne Zuschlag und ohne Lagerlängen (Festlegung Etappe 5) |
| Stromobjekte | Anschlüsse werden frei als Anzahl 32 A / 16 A eingegeben, ohne Vorlagen. Verbraucher stehen frei auf der Karte und lassen sich einem Stand zuordnen; Foodtruck-Verbraucher starten ohne Leistung (Warnung, zählt 0 kW) (Festlegung Etappe 5) |
| Wasser | Wie Strom, aber ohne Kupplungstypen, ohne Abwasser, ohne Lastprüfung |
| Bauzaun | Element 3,5 m, die Elemente werden ineinander gesteckt: Raster exakt 3,50 m ohne Spiel (bis Etappe 12: 3,55 m mit 5 cm Spiel am Fuß). „Fuß“ meint den Fuß samt Gewicht (ein Begriff, eine Zahl). Aneinanderliegende Elemente teilen sich einen Fuß; Rolle am freien Ende ersetzt den Fuß; Schellen werden gezählt; kein exaktes Schließen von Lücken. Zäune sind unabhängig von Zelten, ein Zelt oder Stellplatz auf einem Zaun ist ein Fehler (Festlegung vor Etappe 4) |
| Items | Biertisch und Bierzeltgarnitur; Verbraucher (z. B. Kühlschrank) können Items im Stand sein |
| Koordinaten | EPSG:25832 (ETRS89 / UTM 32N), Einheit Meter |
| Startansicht | Jedes Projekt speichert seine Startansicht (`settings.homeView`); neue Projekte starten in Stuttgart als Platzhalter |
| Lokale Projekte | Mehrere Projekte pro Browser in IndexedDB (Liste: neu, öffnen, löschen); „Aus Datei laden“ legt bei gleicher ID eine Kopie an. Ohne Anmeldung arbeitet die App weiter rein lokal; angemeldet lässt sich jedes lokale Projekt „In die Cloud übernehmen“ (Festlegung Etappe 4) |
| Konten | E-Mail und Passwort ohne Bestätigungs-Mail; die App verschickt keine E-Mails (Festlegung Etappe 4) |
| Repository | Öffentliches GitHub-Repo `gelaendeplaner`, App unter `<konto>.github.io/gelaendeplaner/` |

Die Lastprüfung ist eine Planungshilfe und ersetzt keine Prüfung durch eine Elektrofachkraft.

## Technologie-Stack

TypeScript im Browser mit OpenLayers als Kartenkern. Geometrie läuft planar in Metern, deshalb JSTS statt Turf.js: Turf rechnet auf WGS84-Kugelkoordinaten, JSTS dagegen planar und robust (Berühren, Überlappen, Vereinigen).

| Baustein | Wahl | Zweck |
| --- | --- | --- |
| Sprache / Build | TypeScript, Vite | Typsicheres Datenmodell, schneller Dev-Server |
| UI | React | Katalog-, Eigenschafts- und Auswertungs-Panels, Tablet-Ansicht |
| Karte | OpenLayers (aktuelle Version) | Darstellung, Interaktionen, WMS, maßstabsabhängige Layer |
| Projektion | proj4 | EPSG:25832 registrieren, GPS-Position (WGS84) umrechnen |
| Geometrie | JSTS + eigene Vektor-Mathematik | Berühren/Überlappen, Fangen, Transformationen |
| Zustand | Zustand + Immer | Ein zentraler Store; Undo/Redo über Immer-Patches |
| Backend | Supabase: Auth, Postgres, Row Level Security, Realtime | Konten, Rechte, Projektdaten, Bearbeitungssperre, Live-Aktualisierung für Zuschauer |
| Lokaler Speicher | IndexedDB (idb) | Zwischenspeicher, Offline-Ansicht auf dem iPad |
| Hosting | GitHub Pages + GitHub Actions | Statische App, automatischer Build bei Push, HTTPS |
| Tablet | PWA (vite-plugin-pwa), Geolocation-API | Auf den iPad-Home-Bildschirm legen, Live-Standort |
| Hintergrund | WMS Luftbild LGL BW, OSM als Fallback | Kartengrundlage |
| Export | GeoJSON je Layer, CSV; später GeoPackage über sql.js | Weiterarbeit in QGIS, Listen |
| Tests | Vitest, Playwright | Fachlogik und Bedienabläufe |

Die App selbst ist statisch und liegt auf GitHub Pages; Konten, Rechte, Projektdaten und die Bearbeitungssperre liegen in Supabase. Den öffentlichen Supabase-Schlüssel darf die App enthalten, der Schutz läuft über Row Level Security. GitHub Pages liefert HTTPS, was der Browser für den Live-Standort voraussetzt.

## Architektur und Projektstruktur

Die Fachlogik lebt in einem eigenen Modul ohne OpenLayers und ohne React. OpenLayers stellt nur dar und liefert Eingaben. Dadurch lassen sich Fangen, Stand-Bildung, Kabelnetz und Zaunzählung isoliert testen, und die Logik ist später auch in einem Backend oder QGIS-Skript wiederverwendbar.

**Schichten**

1. **Domain** (`src/domain`): Typen, Geometrie, Kataloge, Regeln für Stände, Netze, Zäune, Validierung, Auswertungen. Reine Funktionen.
2. **Store** (`src/store`): Projektzustand als einzige Wahrheit, Befehle (`placeTent`, `addCableSegment` …) und Undo/Redo.
3. **Karte** (`src/map`): OpenLayers-Map, Layer, die sich aus dem Store speisen, Stile und Werkzeuge. Jedes Werkzeug ist eine kleine Zustandsmaschine (z. B. *bereit → zieht → bestätigt*), die Mausereignisse in Store-Befehle übersetzt.
4. **UI** (`src/ui`): Panels für Katalog, Eigenschaften, Validierung und Auswertung.
5. **I/O** (`src/io`): Projektdatei mit Schema-Version und Migrationen, Exporte.

Dazu kommen **Backend** (`src/backend`: Anmeldung, Projekte laden/speichern, Rechte, Bearbeitungssperre) und **Vor-Ort-Ansicht** (`src/field`: Tablet-Oberfläche, Live-Standort).

**Datenfluss:** Werkzeug → Befehl an den Store → Domain-Funktion berechnet den neuen Zustand → Layer aktualisieren nur die betroffenen Features.

```text
src/
  domain/
    types.ts            # project data model
    geometry/           # rect math, transforms, JSTS helpers
    catalog/            # built-in catalogs + user entries
    stands/             # snapping, touch detection, grouping
    network/            # power + water trees, distributors, parallel routing
    fences/             # fence runs, feet, weights, clamps, rollers
    validation/         # rule checks -> issue list
    reports/            # material + load reports
  store/
    projectStore.ts
    commands.ts
    history.ts          # undo/redo via immer patches
  backend/
    supabaseClient.ts
    auth.ts             # magic-link login, session
    projects.ts         # load/save with version check
    members.ts          # roles + invitations
    editLock.ts         # acquire, heartbeat, release, take over
  map/
    MapView.tsx
    projection.ts       # EPSG:25832 + local stand projection
    layers/
    styles/
    tools/              # PlaceTool, SelectTool, CableTool, FenceTool ...
  editor/
    StandEditor.tsx     # separate local-coordinate view
  field/
    FieldView.tsx       # tablet layout, read-only by default
    geolocation.ts      # watchPosition -> EPSG:25832
  ui/
    CatalogPanel.tsx
    PropertiesPanel.tsx
    ValidationPanel.tsx
    ReportsPanel.tsx
  io/
    projectFile.ts
    migrations.ts
    exportGeojson.ts
    exportCsv.ts
```

## Koordinatensystem und Geometrie

Alles wird in EPSG:25832 gespeichert und gerechnet, und auch die Kartenansicht läuft in EPSG:25832. Eine Koordinateneinheit ist damit ein Meter. Die UTM-Verzerrung (Faktor ca. 0,9996) ist auf einem Festivalgelände vernachlässigbar.

**Rechteckobjekte** (Zelte, Stellplätze, Bühnen, Sonderbauten) werden nicht als freie Polygone gespeichert. Gespeichert sind Mittelpunkt, Drehung und Katalog-Maße. Das Polygon wird daraus berechnet. So bleiben Maße exakt, und eine Katalogänderung wirkt auf alle Instanzen.

```ts
type Vec2 = [number, number];

/** Rotated rectangle: centre in EPSG:25832 metres, rotation in radians (counter-clockwise). */
interface Placement {
  center: Vec2;
  rotation: number;
}

/** Corners of a w x d rectangle placed at `p`, counter-clockwise. */
function rectCorners(p: Placement, w: number, d: number): Vec2[] {
  const c = Math.cos(p.rotation), s = Math.sin(p.rotation);
  const hw = w / 2, hd = d / 2;
  return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as Vec2[]).map(([x, y]) => [
    p.center[0] + x * c - y * s,
    p.center[1] + x * s + y * c,
  ]);
}
```

**Lokale Koordinaten für Stände.** Jedes Zelt hat sein eigenes lokales System: Ursprung im Zeltmittelpunkt, x-Achse entlang der Zeltbreite. Items im Stand werden in diesem System gespeichert. Wird ein Zelt verschoben oder gedreht, wandern seine Items automatisch mit.

**Toleranzen** (zentral konfigurierbar):

- Berührung: Abstand ≤ 0,02 m
- Überlappung: Schnittfläche > 0,01 m² gilt als Konflikt
- Fangradius: 12 Bildschirmpixel, umgerechnet in Meter über die aktuelle Auflösung
- Winkelfang: Abweichung < 8° rastet auf den Winkel des Nachbarn ein

## Datenmodell

Ein Projekt ist ein einziges JSON-Dokument mit Schema-Version. Alle Objekte haben stabile IDs (UUID). Beziehungen laufen über IDs, nie über verschachtelte Kopien.

```ts
interface Project {
  schemaVersion: number;
  id: string;
  name: string;
  crs: 'EPSG:25832';
  settings: {
    fenceElementLength: number;       // 3.5
    homeView: { center: Vec2; resolution: number }; // start view of the map (added in stage 1)
  };
  catalogs: Catalogs;                 // built-in + user entries
  footprints: Footprint[];            // tents, pitches, stage parts, special structures
  stands: Stand[];                    // groups of footprints (incl. stages)
  items: ItemInstance[];              // furniture and consumer items inside tents
  nodes: NetworkNode[];               // sources, distributors, consumers
  segments: NetworkSegment[];         // cables / hoses
  fences: FenceRun[];
}

type FootprintKind = 'tent' | 'pitch' | 'stage' | 'special';

interface Footprint {
  id: string;
  kind: FootprintKind;
  catalogId: string;
  size?: { width: number; depth: number }; // per-object override, e.g. one specific food truck
  placement: Placement;
  standId?: string;                   // only tent/stage footprints may have one
  label?: string;                     // pitch: operator; special structure: designation
}

interface Stand {
  id: string;
  kind: 'stand' | 'stage';
  name?: string;                      // detail editor unlocks once set
  footprintIds: string[];             // one touching cluster, rotations equal modulo 90 deg
  referenceFootprintId: string;       // defines the stand's local frame
}

interface ItemInstance {
  id: string;
  catalogId: string;                  // catalog entry may define a consumer (kW, plug)
  footprintId: string;                // the tent the item stands in
  local: Vec2;                        // centre in tent-local metres
  quarterTurns: 0 | 1 | 2 | 3;        // only right angles to the tent
  size?: { width: number; depth: number }; // free areas only (schema 4)
}
// A consumer item has exactly one power consumer with `itemId`; it is anchored at the item
// (anchor = item's tent + local), so its map position follows item and tent.

type Medium = 'power' | 'water';
type CeeRating = 16 | 32;             // always CEE 400 V

interface Outlet { id: string; rating?: CeeRating }  // rating only for power

type NetworkNode =
  | { id: string; medium: Medium; type: 'source'; position: Vec2; name?: string; outlets: Outlet[] }
  | { id: string; medium: Medium; type: 'distributor'; position: Vec2; name?: string; inputRating?: CeeRating; outlets: Outlet[] }
  | { id: string; medium: Medium; type: 'consumer'; name: string;
      position?: Vec2;                // free consumers; omitted when anchored
      anchor?: { footprintId: string; local: Vec2 }; // moves with a tent/pitch; owner stand derived from it
      demandKw?: number; plug?: CeeRating;
      foodTruck?: boolean;            // the consumer a food-truck pitch brings along (only switchable)
      off?: boolean;                  // switched off: no load, no "unconnected" warning
      itemId?: string;
      fromCatalog?: boolean };        // brought along by a stage/special entry (schema 5)

interface NetworkSegment {
  id: string;
  medium: Medium;
  from: { nodeId: string; outletId: string };   // outlet of a source or distributor
  to: { nodeId: string };                         // consumer or distributor input
  vertices: Vec2[];                   // own drawn part of the route
  // Parallel run: along these cables (downstream order, the first leaves the feeding node),
  // joining the last one `at` metres along its route; the own vertices start there.
  follows?: { segmentIds: string[]; at: number };
}

interface FenceRun {
  id: string;
  start: Vec2;
  direction: number;                  // radians
  count: number;                      // number of elements (3.5 m, plugged into each other)
  startJoinsFenceId?: string;         // shares a foot with another run's end
  endJoinsFenceId?: string;
  rollers: { elementIndex: number; side: 'start' | 'end' }[];
  locked?: boolean;                   // position lock, set on all runs of a chain (schema 5)
  boundary?: boolean;                 // Außenbegrenzung: drawn on permit plans (schema 8)
}
```

Seit Schema 5 (Etappe 8) liegen Bühnenflächen und Sonderbauten im selben Flächenkatalog wie Zelte und Stellplätze (`kind: 'stage' | 'special'`); ein Eintrag kann `consumers` (Standard-Verbraucher) und `symbol: 'arrow'` tragen. Die getrennten, nie benutzten Kataloge `stages`/`specials` und die Projekteinstellung `itemMinZoomResolution` entfallen (die Anzeigeschwellen sind jetzt Geräteeinstellungen).

Seit Schema 3 (Etappe 5) trägt ein Katalogeintrag für Stellplätze optional `foodTruck: true`; jeder Stellplatz mit so einem Eintrag hat genau einen Foodtruck-Verbraucher (CEE 16 A, Mitte des Stellplatzes). Die Migration legt ihn für bestehende Stellplätze an.

**Abgeleitete Daten** wie Polygone, Kabellängen, Lasten, Fuß- und Schellenzahlen werden nie gespeichert. Sie werden bei Bedarf berechnet und zwischengespeichert. So kann die Projektdatei nicht in einen widersprüchlichen Zustand geraten.

Ein mehrteiliger Zaunzug (mit Knicken) besteht aus mehreren `FenceRun`s, die über `startJoinsFenceId`/`endJoinsFenceId` verkettet sind.

## Kataloge

Vier Kataloge (technisch zwei: Flächen und Items; Bühnen und Sonderbauten sind Arten im Flächenkatalog mit eigenem Reiter), alle nach demselben Muster: mitgelieferte Standardeinträge, die nicht gelöscht werden können, plus eigene Einträge im Projekt. Eigene Einträge lassen sich zusätzlich als Katalogdatei (JSON) exportieren und in andere Projekte importieren.

| Katalog | Felder | Standardeinträge |
| --- | --- | --- |
| Zelte & Stellplätze | Name, Breite × Tiefe (m), Art (Zelt/Stellplatz), Farbe und Foodtruck ja/nein (nur Stellplätze) | Zelt 3 × 3, 6 × 3, 1,5 × 3, 4 × 8; Stellplatz Foodtruck |
| Items | Name, Breite × Tiefe (m), Symbol, optional Verbraucher (kW, Stecker) | Biertisch 2,20 × 0,50; Bierzeltgarnitur 2,20 × 1,50 (Tisch + 2 Bänke); Kühlschrank 0,60 × 0,60 (0,5 kW, CEE 16 A); Freiraum 1 × 3 (Größe pro Objekt) |
| Bühnen | Name, Breite × Tiefe (m), Farbe, Standard-Verbraucher (Name, Strom/Wasser, kW, Stecker) | Bühne 8 × 6 (Ton 11 kW und Licht 22 kW, je CEE 32 A); Bühnenpodest 2 × 1 |
| Sonderbauten | Name, Breite × Tiefe (m), Farbe, Pfeil ja/nein, optionale Standard-Verbraucher (Strom/Wasser) | Eingangsschleuse 4 × 2 (Pfeil); Kühlanhänger 6 × 2,5 (3 kW, CEE 16 A); Toilettenwagen 6 × 2,5 (2 kW, CEE 16 A, und Wasser) |

**Individuelle Maße:** Stellplätze, Bühnen und Sonderbauten bekommen ihre Maße pro Objekt (Zelte nicht; sie behalten immer ihr Katalogmaß). Beim Setzen schlägt der Katalog Maße vor; im Eigenschafts-Panel lassen sie sich für genau dieses Objekt ändern, ohne neuen Katalogeintrag. So hat jeder Foodtruck seine echte Größe.

**Eigenen Eintrag anlegen:** Im Katalog-Panel „Neu“ wählen, Name und Maße eingeben, fertig. Ändert man später die Maße eines Eintrags, der schon verwendet wird, warnt die App und zeigt, welche Objekte dadurch überlappen würden.

**Bedienung:** Eintrag in der Seitenleiste anklicken oder auf die Karte ziehen. Danach hängt eine Vorschau am Mauszeiger, bis man klickt.

## Zelte, Stellplätze und Stände

Zelte rasten beim Platzieren Kante an Kante und im gleichen Winkel an Nachbarzelte. Sich berührende Zelte verbindet man per Aktion zu einem Stand. Stellplätze fangen ebenfalls an Kanten, werden aber nie Teil eines Stands.

**Platzieren und Bewegen**

- Vorschau am Mauszeiger, Klick setzt das Objekt; das Werkzeug bleibt für weitere Objekte aktiv, `Esc` beendet es
- Drehen: Taste `R` in 15°-Schritten (`Shift + R` in die Gegenrichtung), Griff am ausgewählten Objekt dreht frei (mit `Shift` in 15°-Schritten), Winkel in Grad im Eigenschafts-Panel (Festlegung Etappe 2: freies Drehen mit `Shift + R` entfällt)
- Verschieben per Ziehen; Mehrfachauswahl mit `Shift`- oder `Strg`-Klick oder Rahmen (`Shift` + Ziehen auf freier Fläche). Der Knopf „Mehrfachauswahl“ über der Karte schaltet einen Modus ein, in dem jeder Klick hinzufügt bzw. wieder entfernt und Ziehen auf freier Fläche einen Rahmen aufzieht (Festlegung Etappe 3, auch fürs Tablet)
- Auswahl: Klick auf ein Zelt eines Stands wählt den ganzen Stand, Doppelklick nur das einzelne Zelt
- Fangen vorübergehend aus: `Alt` gedrückt halten
- Konflikte: Überlappt die Vorschau ein anderes Objekt, wird sie rot dargestellt; Setzen ist dann trotzdem möglich, erzeugt aber eine Warnung

**Fang-Algorithmus (pro Mausbewegung)**

1. Kandidaten suchen: Objekte, deren Umriss im Fangradius liegt (räumlicher Index, z. B. `rbush`).
2. Winkelfang: Weicht die Drehung des gezogenen Zelts um weniger als 8° von der Drehung eines Kandidaten ab (modulo 90°), wird sie auf dessen Winkel gesetzt.
3. Kantenfang: Für jedes Kantenpaar (eigene Kante, gegenüberliegende Kante des Kandidaten) mit entgegengesetzter Richtung wird der Versatz berechnet, der die Kanten deckungsgleich legt.
4. Längsfang: Entlang der gemeinsamen Kante rastet das Zelt auf Ecke-an-Ecke oder Mitte-an-Mitte ein, wenn das im Fangradius liegt.
5. Bester Kandidat: der kleinste Gesamtversatz ohne neue Überlappung gewinnt. Die Fanglinie wird kurz hervorgehoben.

**Stand bilden**

- Ein Stand darf aus einem einzigen Zelt bestehen („Als Stand anlegen“); ein Rest aus einem Zelt bleibt nach dem Lösen ein unbenannter Stand.
- Neue Stände brauchen einen Namen: „Als Stand anlegen“ und „Zu Stand verbinden“ fragen ihn direkt ab (Pflichtfeld). Unbenannte Stände entstehen nur noch als Rest beim Lösen und erscheinen als Warnung in der Prüfliste (Festlegung Etappe 3).
- Zelte auswählen → „Zu Stand verbinden“. Gehört ein ausgewähltes Zelt schon zu einem Stand, wird dieser ganze Stand einbezogen. Voraussetzung: Die Auswahl bildet über Berührungen (Abstand ≤ 2 cm) einen zusammenhängenden Verbund, und alle Zelte stehen rechtwinklig zueinander (Drehungen gleich modulo 90°).
- Hinweis-Funktion: Berührt ein frisch gesetztes Zelt einen bestehenden Stand, schlägt die App vor, es hinzuzufügen (ein Klick, kein Zwang). Steht es schief, bietet der Hinweis zusätzlich an, es auf den Standwinkel zu drehen.
- Stellplätze (`kind: 'pitch'`) und Sonderbauten lassen sich nicht verbinden; die Aktion ist für sie ausgegraut.
- „Aus Stand lösen“ entfernt einzelne Zelte. Zerfällt ein Stand dadurch in zwei Teile, behält der größere Teil Name und Items, der kleinere wird ein unbenannter Stand.

**Farben und Sperre** (Festlegung vor Etappe 4)

- Lose Zelte sind einheitlich grau. Jeder Stand hat eine Farbe für alle seine Zelte: Neue Stände bekommen automatisch die am wenigsten benutzte Farbe einer festen Palette, im Eigenschafts-Panel ist sie änderbar (Palette oder eigene Farbe). Stellplätze behalten die Farbe ihres Katalogeintrags.
- Jeder Stand lässt sich sperren („gesperrt (nicht verschieben/drehen)“): Dann lassen sich weder der Stand noch seine einzelnen Zelte verschieben oder drehen, der Drehgriff verschwindet, `R` und das Gradfeld sind aus. Umbenennen, Farbe, Löschen und Lösen bleiben möglich. Ist ein gesperrter Stand Teil einer Mehrfachauswahl, bewegt sich die ganze Auswahl nicht. Auf der Karte trägt der Standname ein Schloss.
- Wird ein Zelt so verschoben, dass der Stand nicht mehr zusammenhängt, erscheint ein Validierungsfehler (siehe Prüfregeln) statt eines stillen Auflösens.
- Zwei benannte Stände zusammenführen: Die App fragt, welcher Name bleibt.

**Name:** Wird beim Anlegen abgefragt und ist im Eigenschafts-Panel änderbar. Zelte selbst haben keine eigene Beschriftung; Stellplätze haben das Feld „Betreiber“. Der Name erscheint als Beschriftung mittig auf dem Stand. Erst mit Name ist „Stand einrichten“ (Detaileditor) aktiv.

**Gruppenbewegung:** Ein ausgewählter Stand bewegt und dreht sich als Ganzes um seinen Schwerpunkt. Items wandern über ihre zeltlokalen Koordinaten automatisch mit.

## Stand-Detaileditor und Items

Ein benannter Stand (oder Sonderbereich, siehe „Genehmigungspläne“, Schema 9) öffnet sich per „Stand einrichten“ in einer eigenen Ansicht. Diese zeigt den Stand geradegerückt in einem lokalen Meter-Koordinatensystem. Items stehen dort rechtwinklig zum Zelt; in Sonderbereichen folgen sie auch schrägen Kanten (Schema 10).

**Ansicht**

- Eigene OpenLayers-Map mit einer lokalen Projektion (`units: 'm'`). Der Ursprung liegt in der Mitte des Referenzzelts, die Drehung ist herausgerechnet, sodass das Referenzzelt achsparallel liegt.
- Angezeigt werden die Zeltumrisse des Stands, ein 10-cm-Raster und Maßketten an den Zeltkanten.
- Darunter liegt blass der Kartenhintergrund der Hauptkarte (Luftbild oder OSM), mitgedreht, sodass die Umgebung und die Ausrichtung des Stands erkennbar sind; ein Nordpfeil zeigt die Himmelsrichtung (Festlegung vor Etappe 8). Technisch ist das eine zweite, gedrehte Karte in EPSG:25832, die der Editor-Ansicht folgt.
- Öffnet als Vollbild-Ansicht mit eigener Adresse (`#/stand/<id>`), „Zurück zur Karte“ kehrt zur letzten Kartenposition zurück.

**Items setzen**

- Item aus dem Item-Katalog wählen, Vorschau am Mauszeiger, Klick setzt.
- Drehen nur in 90°-Schritten (`R`), immer relativ zum Zelt, in dem das Item steht.
- Fangen an Zeltwände, an Kanten anderer Items und ans 10-cm-Raster.
- Zuordnung: Das Item gehört zu dem Zelt, in dem sein Mittelpunkt liegt. Ein Biertisch über einer Zeltgrenze gehört also zum Zelt mit dem größeren Anteil.
- Duplizieren mit `Strg + D`: die Kopie liegt direkt darunter (anliegend). Pfeiltasten verschieben um 10 cm, mit Umschalt um 1 m. Eine Funktion „Reihe…“ gibt es nicht; Items werden frei gesetzt (Festlegung Etappe 7).
- **Freiraum:** eigenes Item, dessen Breite und Tiefe pro Objekt einstellbar ist, z. B. für Gänge. Steht ein Item im Freiraum, gibt es eine Warnung; Freiräume dürfen sich gegenseitig überlappen (Festlegung Etappe 7).
- Items außerhalb der Zeltfläche und sich überlappende Items erzeugen eine Warnung (rot im Editor, in der Prüfliste; ein Klick dort öffnet den Editor mit den Items).
- Eigene Item-Einträge (Name, Maße, optional Verbraucher mit kW und Stecker) legt man im Editor an.
- Auf der Hauptkarte werden Items nur angezeigt, bearbeitet werden sie ausschließlich im Stand-Editor. Ein Item-Verbraucher wird auf der Karte angeschlossen, lässt sich dort aber weder verschieben noch löschen. Im Ansichtsmodus lässt sich der Editor über „Stand ansehen“ öffnen, ohne zu bearbeiten (Festlegung Etappe 7).

**Verbraucher als Item:** Items mit Verbraucher-Angaben im Katalog (z. B. Kühlschrank) legen beim Setzen automatisch einen Strom-Verbraucher an. Dessen Position auf der Hauptkarte ergibt sich aus dem Item; verschiebt man das Item oder das Zelt, wandert der Kabelendpunkt mit. Angeschlossen wird auf der Hauptkarte wie bei jedem anderen Verbraucher.

**Transformation zwischen den Systemen**

```ts
/** Tent-local metres -> EPSG:25832, using the tent's placement. */
function tentToWorld(tent: Placement, local: Vec2): Vec2 {
  const c = Math.cos(tent.rotation), s = Math.sin(tent.rotation);
  return [
    tent.center[0] + local[0] * c - local[1] * s,
    tent.center[1] + local[0] * s + local[1] * c,
  ];
}

/** Item rotation in world terms: tent rotation plus quarter turns. */
const itemWorldRotation = (tent: Placement, q: 0 | 1 | 2 | 3) => tent.rotation + (q * Math.PI) / 2;
```

**Auf der Hauptkarte** erscheinen Items erst ab einem einstellbaren Maßstab (Standard: Auflösung ≤ 0,05 m/px, am Bildschirm etwa 1:200; einstellbar im Reiter „Einstellungen“). Darüber zeigt der Stand nur Umriss und Name. Items sind auf der Hauptkarte nicht beschriftet (Festlegung vor Etappe 8).

## Strom- und Wassernetz

Jeder Anschluss speist genau ein Kabel. Endet ein neues Kabel auf einer bestehenden Leitung, gibt es zwei Wege: einen Kabelverteiler setzen oder das neue Kabel parallel an der Leitung entlang bis zur Steckdose führen, wo es einen eigenen freien Anschluss belegt. Wasser nutzt dieselbe Logik ohne Lastprüfung.

**Objekte**

- **Steckdose / Stromverteiler** (`source`): Position, Name und Anschlüsse, z. B. 2 × CEE 32 A + 4 × CEE 16 A. Die Anzahl wird beim Anlegen angegeben und ist jederzeit änderbar.
- **Kabelverteiler** (`distributor`): eigenes Objekt mit einem Eingang und eigenen Anschlüssen, z. B. 32 A rein, 3 × 16 A raus. Zählt in der Materialliste.
- **Verbraucher** (`consumer`): Name, Leistung in kW, Stecker (CEE 16 / 32). Steht frei auf der Karte, gehört zu einer Bühne oder einem Sonderbau, oder ist ein Item im Stand.
- **Foodtruck-Stellplätze** brauchen alle einen Anschluss CEE 16 A: Jeder Stellplatz der Art Foodtruck bringt einen Verbraucher mit CEE-16-Stecker mit, der sich pro Stellplatz an- und ausschalten lässt (z. B. für einen Truck mit eigenem Aggregat). Ausgeschaltet zählt er weder in der Lastprüfung noch als „nicht angeschlossen“. (Festlegung Etappe 3, Umsetzung in Etappe 5)
- **Kabel** (`segment`): Polylinie von einem Anschluss (Steckdose oder Verteiler) zu einem Verbraucher oder Verteilereingang. Ein Kabel entspricht einem physischen Kabel.

**Zeichenregeln des Kabelwerkzeugs**

| Start | Ende | Ergebnis |
| --- | --- | --- |
| Freier Anschluss (Steckdose oder Verteiler) | Verbraucher oder Verteilereingang | Neues Kabel |
| Verbraucher oder Verteilereingang | Freier Anschluss | Neues Kabel |
| Verbraucher | Bestehende Leitung | Auswahl: **Verteiler setzen** (Leitung wird am Punkt geteilt, Verteiler eingefügt) oder **parallel führen** (neues Kabel läuft an der Leitung entlang bis zur Steckdose) |
| Bestehende Leitung | Verbraucher | Gleiche Auswahl wie in der Zeile darüber |
| Anschluss | Anschluss | Nicht erlaubt |
| Verbraucher | Verbraucher | Nicht erlaubt |
| beliebig | Belegter Anschluss | Nicht erlaubt; Hinweis „Anschluss belegt“ |
| Parallel führen | Steckdose ohne passenden freien Anschluss | Nicht erlaubt; Hinweis mit Vorschlag „Verteiler setzen“ |

**Umsetzung** (Festlegung Etappe 5):

- „Parallel führen“ läuft von der angeklickten Leitung stromaufwärts bis zum ersten Knoten (Steckdose oder Verteiler) mit einem freien Anschluss passender Stärke, nicht zwingend bis zur Steckdose. Gibt es keinen, ist nur „Verteiler setzen“ möglich.
- „Verteiler setzen“ teilt die Leitung am Punkt. Der neue Verteiler bekommt als Eingang die Stärke der Leitung und drei Abgänge: einen in Leitungsstärke (für den bisherigen Rest), einen passend zum neuen Stecker und einen 16 A. Abgänge sind danach frei änderbar.
- Ein Verbraucher, der in einem Zelt oder auf einem Stellplatz gesetzt wird, hängt an dieser Fläche und wandert mit; liegt das Zelt in einem Stand, zählt der Verbraucher zum Stand. Die Zuordnung lässt sich im Eigenschafts-Panel ändern oder lösen.
- Der Foodtruck-Verbraucher eines Stellplatzes lässt sich nicht löschen, nur ausschalten. Ein Klick auf den Stellplatz wählt erst den Stellplatz, ein weiterer Klick auf das Symbol in der Mitte den Verbraucher.
- Verschieben von Steckdosen, Verteilern, Verbrauchern, Zelten und Ständen zieht Kabelenden mit; Stützpunkte eines ausgewählten Kabels lassen sich ziehen, an den Mittelpunkten entstehen neue.

Zwischenpunkte setzt man per Klick, Abschluss per Klick auf den Zielknoten. Endet das Kabel auf einer Leitung, erscheint am Endpunkt ein kleines Menü „Verteiler“ / „Parallel“; die zuletzt gewählte Variante ist vorausgewählt. Ein parallel geführtes Kabel liegt deckungsgleich auf der Leitung und verhält sich im Verlauf wie sie: Es folgt ihr automatisch, wenn sie später verschoben wird, und ein Klick auf das gemeinsame Stück trifft die Leitung (Festlegung nach Etappe 5). Ein Verbraucher hängt an genau einem Kabel.

**Netzlogik**

- Jeder Anschluss speist höchstens ein Kabel; über Verteiler entsteht ein Baum. Zyklen sind ausgeschlossen, weil Verbraucher und Verteilereingänge nur ein Kabel aufnehmen.
- Der Weg vom Verbraucher zur Steckdose ist eindeutig und wird bei Auswahl hervorgehoben.
- Löscht man ein Kabel, werden nachgelagerte Verbraucher als „nicht angeschlossen“ markiert, nicht gelöscht. Folgen ihm parallele Kabel, behalten diese ihre Linie als eigene Stützpunkte.

**Lastprüfung (Strom)**

Die Belastbarkeit eines CEE-Anschlusses wird dreiphasig bei 400 V und cos φ = 1 gerechnet:

```latex
P_{max} = \sqrt{3} \cdot 400\,\mathrm{V} \cdot I \quad\Rightarrow\quad 16\,\mathrm{A} \approx 11{,}1\,\mathrm{kW}, \quad 32\,\mathrm{A} \approx 22{,}2\,\mathrm{kW}
```

- Pro Anschluss (an Steckdose und Verteiler): Summe aller nachgelagerten Verbraucher ≤ P\_max des Anschlusses.
- Pro Verteiler: Summe seiner Abgänge ≤ P\_max seines Eingangs.
- Gerechnet wird mit der Gesamtleistung, ohne Phasenaufteilung.
- Darstellung: Auslastung als Farbe (grün < 80 %, gelb 80–100 %, rot > 100 %).
- Stecker passt nicht zum Anschluss (z. B. 16-A-Verbraucher an 32-A-Leitung): Hinweis „Adapter nötig“, Adapter erscheinen in der Materialliste.

**Kabellänge:** Länge der Linie je Kabel, bei parallel geführten Kabeln inklusive der Strecke entlang der Leitung, auf 0,5 m aufgerundet. Kein Zuschlag.

**Wasser** nutzt dieselben Objekte und Regeln mit `medium: 'water'`: Zapfstelle als Quelle mit Anschlüssen, Verteiler, Verbraucher wie Spüle oder Ausschank, Schläuche statt Kabel. Kupplungstypen und Abwasser werden nicht abgebildet; ausgewertet werden Schlauchlängen und Verteiler.

**Umsetzung Wasser** (Festlegung Etappe 6):

- Eigener Reiter „Wasser“ mit Zapfstelle (Standard 2 Anschlüsse), Wasserverteiler (Standard 2 Abgänge), Verbraucher (nur Name) und „Schlauch ziehen“. Anschlüsse haben keine Stärke; keine Last, keine Stecker, keine Adapter.
- „Verteiler setzen“ auf einem Schlauch fügt ein Y-Stück mit zwei Abgängen ein (Rest der Leitung + neuer Schlauch); „Parallel führen“ wie beim Strom.
- Schlauchlänge wie beim Kabel: exakt, auf 0,5 m aufgerundet, keine Lagerlängen. Die Schlauchliste zeigt jeden Schlauch, die Summe und die Wasserverteiler.
- Strom- und Wasserwerkzeuge treffen nur Objekte ihres eigenen Netzes; Kabel und Schläuche verbinden sich nie.
- Foodtrucks bringen keinen Wasser-Verbraucher mit. Ein Verbraucher (Strom oder Wasser), der in einem Zelt oder auf einem Stellplatz gesetzt wird, gehört dazu und wandert mit; „Gehört zu“ im Eigenschafts-Panel ändert oder löst die Zuordnung. Stände und Stellplätze zeigen ihre Verbraucher in den Eigenschaften.

## Bauzäune

Das Zaunwerkzeug zieht vom Startpunkt eine gerade Linie zur Maus und rastet sie live auf eine ganze Zahl von 3,5-m-Elementen ein. Die Elemente werden ineinander gesteckt und sind exakt 3,50 m lang; ein Abschnitt mit n Elementen ist also `n · 3,50` m lang (Festlegung nach Etappe 12; vorher Raster 3,55 m mit 5 cm Spiel am Fuß). Das Spiel steckt als Konstante `FENCE_JOINT_PLAY = 0` in `config.ts`. Füße (mit Gewicht, in der App nur „Fuß“) werden nicht gezeichnet, aber mitgezählt. Bewegliche Elemente bekommen eine sichtbare Rolle an einem Ende.

**Zeichnen**

1. Klick setzt den Startpunkt. Liegt er im Fangradius eines freien Zaunendes, wird dort angeschlossen (gemeinsamer Fuß) und der Zaunzug fortgesetzt. Zäune verbinden sich nur an ihren Enden, nie mitten auf einem Abschnitt (keine T-Stöße).
2. Beim Bewegen der Maus berechnet das Werkzeug Richtung und Abstand und rundet auf ganze Elemente: `count = max(1, round(abstand / 3,50))`. Der Endpunkt liegt exakt bei `start + count · 3,50 m` in Mausrichtung.
3. Live-Anzeige: die Elemente als Einzelsegmente, daneben „12 Elemente · 42 m · Maus +0,6 m“. Sobald die Maus näher an 13 als an 12 liegt, springt die Vorschau um ein Element weiter.
4. Klick bestätigt den Abschnitt; der nächste Abschnitt beginnt am Endpunkt (Knick mit gemeinsamem Fuß). `Shift` rastet die Richtung auf 15°-Schritte. `Enter` oder Doppelklick beendet, `Esc` verwirft den laufenden Abschnitt.
5. Ein Klick auf den eigenen Startpunkt schließt den Zaun zu einem Ring; ein Klick auf das freie Ende eines anderen Zauns verbindet beide zu einem Zaunzug. Die Verbindung gilt logisch (gemeinsamer Fuß), auch wenn ganze Elemente die Lücke nicht exakt schließen; die Restlücke wird rot mit Maß angezeigt und als Hinweis gelistet.
6. Ein Zaunzug läuft intern immer vom Anfang zum Ende. Wird er an seinem Anfang fortgesetzt, dreht die App seine Richtung um; Rollen bleiben an ihren Elementen.

**Zählung**

- Elemente: Summe aller `count`.
- Füße: Ein Abschnitt mit n Elementen hat n + 1 Füße. Jede Verbindung zu einem anderen Abschnitt spart einen Fuß, ein geschlossener Ring hat also so viele Füße wie Elemente. Eine Rolle an einem freien Zaunende ersetzt dort den Fuß.
- Gewichte: kein eigener Posten; jeder Fuß hat sein Gewicht („Fuß“ steht für beides).
- Schellen: eine pro Stoß zweier Elemente; an einem Stoß mit Rolle entfällt sie, weil das Element dort beweglich bleibt.

```ts
/** Feet and clamps of one fence run. Shared joints are counted once (see below). */
function fenceMaterial(run: FenceRun) {
  const hasRoller = (i: number, side: 'start' | 'end') =>
    run.rollers.some(r => r.elementIndex === i && r.side === side);

  let feet = run.count + 1;
  let clamps = run.count - 1;                    // joints inside the run
  if (run.startJoinsFenceId) { feet -= 1; clamps += 1; } // joint with the previous run

  // Free ends: a wheel replaces the foot.
  if (!run.startJoinsFenceId && hasRoller(0, 'start')) feet -= 1;
  if (!run.endJoinsFenceId && hasRoller(run.count - 1, 'end')) feet -= 1;

  // Inner joints between element i and i + 1.
  for (let i = 0; i < run.count - 1; i++) {
    const a = hasRoller(i, 'end'), b = hasRoller(i + 1, 'start');
    if (a || b) clamps -= 1;  // a movable joint is never clamped
    if (a && b) feet -= 1;    // both sides on wheels: no foot left at this joint
  }
  // Joints to other runs are evaluated the same way in a project-level pass.
  return { feet, clamps };
}
```

Damit jeder gemeinsame Fuß genau einmal zählt, zieht nur das Ende mit `startJoinsFenceId` einen Fuß ab. Das Ende mit `endJoinsFenceId` dient nur der Darstellung und Navigation.

**Bewegliche Elemente (Rollzaun)**

- Zaunabschnitt auswählen, dann das Element anklicken → „Beweglich machen“.
- Die Rolle sitzt an dem Ende, das näher am Klickpunkt liegt; „Seite wechseln“ setzt sie ans andere Ende.
- Darstellung: Das Element wird gestrichelt gezeichnet, die Rolle als kleiner Kreis mit Achse.
- Auswertung: Anzahl Rollen in der Materialliste. Liegt die Rolle an einem freien Zaunende, entfällt dort der Fuß. Liegt sie an einem Stoß mit einem Nachbarelement, behält der Nachbar seinen Fuß, und an diesem Stoß entfällt die Schelle. Hat auch der Nachbar an diesem Stoß eine Rolle, entfällt dort zusätzlich der Fuß (zweiflügeliges Tor).

**Auswahl:** Klick auf einen Zaun wählt den ganzen Zaunzug (Material im Eigenschafts-Panel), ein weiterer Klick oder ein Doppelklick wählt das einzelne Element. `Entf` löscht den Zaunzug bzw. beim gewählten Element dessen Abschnitt.

**Zelte und Zäune** (Festlegung vor Etappe 4): Zäune funktionieren unabhängig von Zelten; zwischen beiden wird nicht gefangen. Steht ein Zelt oder Stellplatz auf einem Zaun, wird die Vorschau rot, Setzen bleibt möglich, und die Prüfliste meldet einen Fehler. Berühren ist erlaubt.

**Nachträgliche Änderungen** (Festlegung Etappe 3): Freie Enden ziehen ändert Richtung und Elementzahl live, das andere Ende bleibt. Knicke ziehen passt beide angrenzenden Abschnitte an; der folgende Abschnitt zielt weiter auf sein altes Ende, das sich durch das Runden um höchstens ein halbes Element verschieben kann. Der ganze Zaunzug lässt sich verschieben, mit dem Griff drehen und mit `Strg+D` duplizieren.

**Lagesperre** (Festlegung vor Etappe 8): Ein Zaunzug lässt sich wie ein Stand sperren („Lage gesperrt“ im Eigenschafts-Panel). Gesperrt lässt er sich weder verschieben noch drehen, und Enden und Knicke lassen sich nicht ziehen; Elemente anklicken, Rollen setzen und Löschen bleiben möglich. Ist ein gesperrter Zaun oder Stand Teil einer Mehrfachauswahl, bewegt sich die ganze Auswahl nicht. Kopien sind nicht gesperrt. `Shift` rastet die Richtung auch beim Ziehen auf 15°-Schritte. Abschnitt löschen trennt die Verbindungen, die Füße der Nachbarn werden neu gezählt.

## Bühnen und Sonderbauten

Bühnen werden genau wie Stände gebaut: Bühnenflächen aus dem Katalog setzen, aneinander fangen, verbinden, benennen. Entscheidend ist der Stromanschluss. Sonderbauten sind Einzelobjekte aus einem eigenen Katalog, die Verbraucher mitbringen können.

**Bühnen**

- Stand mit `kind: 'stage'`, eigene Farbe (Standard Violett, änderbar) und eigenes Symbol (♪ vor dem Namen).
- Bühnenflächen (`kind: 'stage'`) fangen wie Zelte und verbinden sich nur untereinander zu einer Bühne („Als Bühne anlegen“, „Zu Bühne verbinden“, Name Pflicht); Zelte und Bühnenflächen lassen sich nicht mischen (Festlegung Etappe 8).
- Jede Bühne hat mindestens einen Verbraucher (Ton, Licht, Backline) mit Leistung und Stecker. Beim Setzen werden die Standard-Verbraucher aus dem Katalog angelegt und gleichmäßig an der Hinterkante der Fläche platziert (lokal −y; der Pfeil eines Sonderbaus zeigt nach +y).
- Validierung: Bühne ohne angeschlossenen, eingeschalteten Stromverbraucher = Fehler; das gilt für jede Bühne und für jede lose Bühnenfläche. Verbraucher ohne Leistung = Warnung.
- Kein Detaileditor in Version 1 (nicht gefordert).

**Katalog-Verbraucher** (Festlegung Etappe 8): Verbraucher aus dem Katalog gehören fest zu ihrem Objekt (`fromCatalog`). Sie wandern mit, werden mit dem Objekt kopiert und gelöscht und lassen sich keinem anderen Besitzer zuordnen. Name, Leistung und Stecker sind änderbar, einzeln löschen geht auch. Ändert man den Katalogeintrag, behalten schon gesetzte Objekte ihre Verbraucher. Wie beim Foodtruck wählt der erste Klick das Objekt, der zweite den Verbraucher. Freie Verbraucher lassen sich auch Bühnen, losen Bühnenflächen und Sonderbauten zuordnen.

**Sonderbauten**

- Platzieren, drehen und fangen wie Zelte; sie verbinden sich nie zu einem Stand.
- Katalogeinträge können Standard-Verbraucher für Strom und Wasser enthalten. Beispiel: Kühlanhänger mit einem CEE-16-Verbraucher, Toilettenwagen mit Strom und Wasser.
- Eingangsschleuse: als Rechteck mit Durchgangsrichtung (Pfeil), damit die Laufrichtung im Plan erkennbar ist.
- Eigene Sonderbauten legt man wie Zelte im Katalog an.
- Sonderbauten haben das Feld „Bezeichnung“ (z. B. „Eingang Nord“); auf der Karte steht die Bezeichnung, sonst der Katalogname.

## Oberfläche, Darstellung und Validierung

Der Bildschirm ist dreigeteilt: links Kataloge und Werkzeuge, in der Mitte die Karte, rechts die Eigenschaften des ausgewählten Objekts. Ein Prüfpanel listet alle Probleme im Plan; ein Klick springt zur Stelle.

**Aufbau**

Gestaltung nach `docs/DESIGN.md` (Designsystem „Nachtschicht“, Festlegung nach V1.0):

- Ganz links eine Icon-Leiste mit den Reitern Zelte & Stellplätze · Bühnen · Sonderbauten · Zaun · Strom · Wasser und unten „Einstellungen“
- Kopfzeile: Projektname (Projekte über den Pfeil daneben), Undo/Redo, Speicherstand, Menü „Datei“ (Speichern/Öffnen), Auswertungen, Anmelden
- Links: Bibliothek des gewählten Reiters (Suche, Vorlagen als Kacheln); darunter die Ebenen: Hintergrund Luftbild/OSM/Ohne und Schalter für Stände, Items, Strom, Wasser, Zäune, Beschriftungen
- Rechts: ausgewähltes Objekt mit Kennzahlen (Name, Maße, Leistung, Anschlüsse …), darunter die Prüfliste, unten Projektdaten
- Auf der Karte: oben links Maßstab und Mauskoordinate, unten mittig die Werkzeugleiste (Auswahl · Mehrfach · Messen | Vor Ort · Startansicht · Als Bild), unten rechts Zoom. Der Hinweis zum aktiven Werkzeug (z. B. „Klick setzt Startpunkt · Esc bricht ab“) erscheint als Chip über der Werkzeugleiste, nur wenn das Werkzeug etwas zu sagen hat. Die frühere Fußzeile entfällt.
- Messen: Punkte klicken, Teilstrecken und Summe erscheinen live, `Umschalt` rastet auf 15°, `Enter`/Doppelklick beendet, `Esc` löscht. Es wird nichts gespeichert.
- Schmale Fenster: unter 1280 px schiebt sich das Objekt-Panel bei Auswahl über die Karte, unter 1024 px öffnet die Icon-Leiste die Bibliothek als Overlay
- Reiter „Einstellungen“ (links, Festlegung vor Etappe 8): ab welchem Maßstab Namen, Kabellängen, Zaun-Querstreben und Items erscheinen. Die Werte gelten pro Gerät (Browser), nicht pro Projekt, und lassen sich auf die Standardwerte zurücksetzen.

**Tastatur:** `V` Auswahl · `M` Mehrfachauswahl · `D` Messen · `R` drehen · `Entf` löschen · `Esc` abbrechen · `Strg+Z/Y` Undo/Redo · `Alt` Fangen aus · `Strg+D` duplizieren

**Maßstabsabhängige Darstellung**

| Ebene | Sichtbar ab Auflösung | Darstellung |
| --- | --- | --- |
| Zelte, Stände, Bühnen, Sonderbauten | immer | Fläche + Umriss, Namen ab ≤ 0,5 m/px (einstellbar) |
| Items | ≤ 0,05 m/px (einstellbar) | Rechteck mit Symbol, ohne Beschriftung |
| Kabel / Schläuche | immer | Strom orange, Wasser blau, Strichstärke nach Typ (32 A dicker); Wasser-Beschriftungen über dem Punkt, Strom darunter |
| Kabellängen-Beschriftung | ≤ 0,2 m/px (einstellbar) | Länge am Kabelstück |
| Zaun | immer | Linie je Element, Rolle als Kreis |
| Zaun-Querstreben (Fußmarken) | ≤ 0,1 m/px (einstellbar) | kurzer Strich quer zum Zaun an jedem Elementstoß |

**Prüfregeln**

| Regel | Stufe |
| --- | --- |
| Objekte überlappen | Warnung |
| Stand nicht mehr zusammenhängend | Fehler |
| Zelte eines Stands nicht rechtwinklig zueinander | Fehler |
| Verbraucher nicht angeschlossen | Warnung |
| Verbraucher ohne Leistung (zählt mit 0 kW) | Warnung |
| Anschluss / Leitung überlastet | Fehler |
| Adapter nötig (Stecker ≠ Leitung) | Hinweis |
| Bühne (oder lose Bühnenfläche) ohne angeschlossenen Stromverbraucher | Fehler |
| Item außerhalb der Zeltfläche | Warnung |
| Items überlappen / Item steht im Freiraum | Warnung |
| Stand ohne Namen | Warnung |
| Restlücke an einem Zaunstoß (Ring nicht exakt geschlossen) | Hinweis |
| Zelt oder Stellplatz steht auf einem Zaun (Berühren ist erlaubt) | Fehler |

Die Prüfung läuft nach jeder Änderung neu, aber nur für betroffene Objekte.

## Auswertungen, Speicherung und Export

Alle Listen werden live aus dem Plan berechnet und lassen sich als CSV herunterladen. Gespeichert wird in Supabase, mit lokaler Kopie und Datei-Backup. Für den offiziellen Plan geht alles als GeoJSON nach QGIS.

**Auswertungen**

- Eigene Ansicht über den Knopf „Auswertungen“ in der Kopfzeile (Adresse `#/auswertungen`): links die Listen als Reiter, rechts die Tabellen. Je Liste „CSV herunterladen“, oben „Alle Listen (ZIP)“, „Export für QGIS (ZIP)“ und „Zurück zur Karte“. Jede Zeile mit Bezug zum Plan hat „Karte“: zurück zur Karte, Objekt ausgewählt und herangezoomt.
- Die Listen rechnet `src/domain/reports` (reine Funktionen, eine Tabelle je Abschnitt); Ansicht und CSV zeigen dieselben Zahlen.
- CSV für Excel (deutsch): Semikolon, Dezimalkomma, UTF-8 mit BOM, CRLF. Hat eine Liste mehrere Tabellen, steht jede mit Überschrift und Leerzeile darunter in derselben Datei. Zellen, die mit `=`, `+`, `-` oder `@` beginnen, bekommen ein `'` vorangestellt (keine Formeln aus Namen).
- Dateinamen: `<projekt>-<liste>.csv` mit `standliste`, `zeltliste`, `itemliste`, `stromlast`, `kabelliste`, `wasser`, `zaunmaterial`, `sonderbauten`; der Projektname klein, Umlaute umschrieben.
- Festlegungen: Die Standliste enthält Stände und Bühnen (Bühnen ohne Items) und darunter die Stellplätze mit Betreiber. Die Zeltliste zählt nur Zelte (keine Bühnenflächen), lose Zelte eigens. Freiräume zählen in der Itemliste nicht. Leistung zählt nur eingeschaltete Verbraucher. Hinweis bei Strom und Kabeln: Planungshilfe, ersetzt keine Prüfung durch eine Elektrofachkraft.

| Auswertung | Inhalt |
| --- | --- |
| Standliste | Name, Art, Zelte (Typ × Anzahl), Fläche m², Verbraucher, Gesamtleistung |
| Zeltliste | Anzahl je Katalogeintrag, gesamt und je Stand |
| Itemliste | Anzahl je Item (z. B. Biertische), gesamt und je Stand |
| Stromlast | Je Steckdose und Anschluss: Summe kW, Auslastung %, angeschlossene Verbraucher |
| Kabelliste | Je Kabelstück: Typ (CEE 16/32), von → nach, Länge m; Summe je Typ; Anzahl Verteiler und Adapter |
| Wasser | Je Zapfstelle: Verbraucher, Schlauchlängen, Abzweige |
| Zaunmaterial | Elemente, Füße (mit Gewicht), Rollen, Schellen, Länge; gesamt und je Zaunzug |
| Sonderbauten | Liste mit Typ und Position |

**Speicherung**

- Cloud-Projekte liegen in Supabase (siehe „Benutzer, Rechte und Bearbeitungssperre“). Wer die Sperre hält, speichert automatisch etwa 1,5 Sekunden nach jeder Änderung. Lokale Projekte bleiben im Browser (IndexedDB).
- Gespeichert wird mit Versionszähler: Ein Speichern gelingt nur, wenn die Version auf dem Server noch die erwartete ist. So kann nie unbemerkt etwas überschrieben werden.
- IndexedDB hält eine lokale Kopie, damit das iPad den Plan auch ohne Netz anzeigt und ungespeicherte Änderungen einen Verbindungsabbruch überstehen. Von Cloud-Projekten liegt der zuletzt vom Server gesehene Stand als Offline-Kopie vor (siehe „Tablet-Ansicht mit Live-Standort“).
- „Als Datei sichern“ erzeugt eine `.festplan.json` als Backup; „Aus Datei laden“ legt daraus ein Projekt an.
- Jede Datei und jeder Datensatz trägt `schemaVersion`. Beim Laden älterer Stände laufen Migrationen Schritt für Schritt.
- Undo/Redo-Historie bleibt nur während der Sitzung erhalten.

**Export nach QGIS**

- „Export für QGIS (ZIP)“ enthält je Ebene eine GeoJSON-Datei in EPSG:25832 (Koordinaten auf Millimeter gerundet, Attribute flach und deutsch benannt), dazu `festplan.qgz`, alle Listen unter `csv/` und eine `LIESMICH.txt`.
- Ebenen: `planbereich` (Rechteck um alles, 10 m Rand; steuert den Ausschnitt des Gesamtplans), `flaechen` (Zelte, Stellplätze, Bühnenflächen, Sonderbauten), `staende` (Umriss je Stand und Bühne mit Kennzahlen), `items`, `zaun_elemente`, `zaun_fuesse`, `strom_kabel`, `strom_knoten`, `wasser_schlaeuche`, `wasser_knoten`.
- Die QGIS-Vorlage (`src/io/export/festplan.qgs`) wird mit PyQGIS aus einem Beispielprojekt gebaut (`tools/qgis`, siehe `docs/QGIS.md`) und bindet die GeoJSON-Dateien relativ ein. Die App setzt nur den Projekttitel ein. Darin: Stile wie in der App, Beschriftungen mit Maßstabsgrenzen, Luftbild LGL als WMS (OSM als Alternative), Layout „Gesamtplan“ (A3 quer) und Atlas „Atlas Stände“ (A4 quer, eine Seite je benanntem Stand und je Bühne, runder Maßstab ab 1 : 100, Übersichtskarte, Kennzahlen). Beide mit Titel, Datum, Maßstabsleiste, Nordpfeil und Quellenvermerk; der Gesamtplan zusätzlich mit Legende.
- Später: direkter GeoPackage-Export über sql.js.

**Schneller Ausdruck aus der App:** „Ausschnitt als Bild“ auf der Karte speichert den sichtbaren Ausschnitt als PNG (nicht maßstäblich), mit Fußzeile: Projektname, Datum, „Norden oben“, Maßstabsleiste und Quellenvermerk des Hintergrunds. Für Helferbriefings.

## Genehmigungspläne

Grundlage ist `docs/Genehmigungsplan.md` (Leitfaden Stuttgart, VStättVO). Festlegungen nach Version 1.0 (Etappe 11):

- **PDF direkt aus der App**, vektoriell und maßstabsgetreu; kein QGIS nötig. Erzeugt mit jsPDF, das erst beim Export geladen wird.
- **Planblätter** gehören zum Projekt (`permit.sheets`, Schema 6): Planname, Art (Belegungs- und Rettungswegeplan oder Außenanlagenplan), Papier A3–A0 hoch/quer, Maßstab, Mittelpunkt, Plangrundlage, Version, Datum, Änderungsindex. Mehrere Blätter je Projekt sind möglich (z. B. je Nutzungsvariante).
- **Maßstab:** Standard 1:200 (Belegungsplan) bzw. 1:500 (Außenanlagenplan). Er lässt sich frei ändern (Auswahl 1:100 … 1:1000 oder eigene Zahl); weicht er von der Vorgabe des Amts ab, erscheint ein Hinweis.
- **Ausschnitt:** Der Rahmen eines Blatts erscheint im Reiter „Pläne“ auf der Karte und wird dort gezogen; Norden ist immer oben (kein Drehen). Neue Blätter liegen mittig auf dem Plan im kleinsten Format, das alles fasst; „Einpassen“ macht das nachträglich. Liegt etwas außerhalb des Rahmens, erscheint ein Hinweis.
- **Plangrundlage:** ALKIS-Kataster des LGL (Gebäude und Flurstücke mit Nummern, Open Data, dl-de/by-2-0) blass im Hintergrund, oder ohne. Auf der Karte gibt es dazu den Hintergrund „Kataster“. Straßennamen und Hausnummern liefert der Dienst nicht; sie kommen in Etappe 12 als Beschriftungen.
- **Blattaufbau:** Kartenfeld mit Nordpfeil und Maßstabsbalken; daneben (quer) bzw. darunter (hoch) Legende und Aufbautenliste; unten rechts das Planetikett nach Abschnitt 5 des Leitfadens mit Verwendungszweck, Änderungsindex, Genehmigungsfeld und Quellvermerk. Was nicht aufs Blatt passt, geht als „Anlage: Aufbautenliste“ auf A4-Seiten.
- **Planetikett** (`permit.info`) gilt für alle Blätter: Veranstaltung, Datum, Ort, Adresse, Flurstück, Planersteller, beantragte Besucher (von Hand), weitere Mitwirkende (siehe Etappe 12), Zaunhöhe für die Legende (Standard 2,00 m).
- **Nummerierung:** Jede Bühne, jeder Stand und jede Fläche außerhalb eines Stands bekommt eine Nummer: erst Bühnen, dann Stände, einzelne Zelte, Stellplätze, Sonderbauten; innerhalb der Gruppe in Leserichtung auf dem Plan. Die Aufbautenliste zeigt Nr., Bezeichnung, Art, Außenmaße, Fläche, Betreiber und Strombedarf. Bühnen tragen im Plan Namen und Außenmaße.
- **Darstellung im Druck:** Bauzaun rot gestrichelt (bewegliche Elemente gepunktet), Bühnen orange, Stände weiß, Stellplätze grau, Sonderbauten blaugrau. Strom und Wasser erscheinen seit der Anpassung nach Etappe 12 nicht mehr (siehe unten). Möblierung nur im Belegungsplan bis 1:250. Beschriftungen im Plan 10 pt (≈ 2,5 mm Großbuchstaben) mit weißem Rand. Die Legende zeigt nur, was im Plan vorkommt.
- Lädt das Kataster nicht (z. B. offline), entsteht der Plan ohne Plangrundlage, und die App sagt das.

Festlegungen Etappe 12 (Sicherheitsobjekte):

- **Sicherheitsobjekte** gehören zum Projekt (`safety`, Schema 7) und erscheinen auf allen Planblättern; Nutzungsvarianten entstehen als Projektkopien. Arten: Flächen (Besucherfläche, Freihaltefläche Feuerwehr/Rettungsdienst, Halteverbotszone; nur Name und m²), Rettungswege (Linie mit lichter Breite, als grünes Band; Pfeile in Zeichenrichtung = Fluchtrichtung), Ausgänge (Notausgang oder Tor mit lichter Breite und Fluchtrichtung; auf einen Zaun gesetzt öffnen sie ihn, der Pfeil zeigt vom Plan weg), Sicherheitszeichen (vereinfachte Schilder in ISO-7010-Farben: rot Brandschutz, grün Rettung, blau Hinweis, gelb Gefahr), Bemaßungen und freie Beschriftungen (Straße, Hausnummer, Hinweis).
- **Keine Besucherberechnung aus Flächen:** Die Besucherzahl wird von Hand eingetragen. **Mitwirkende** stehen je Stand, Bühne und Fläche außerhalb eines Stands (Feld „Mitwirkende“) plus „weitere Mitwirkende“ im Planetikett; die App zählt sie zusammen (Planetikett, Aufbautenliste-Spalte „Pers.“).
- **Breitennachweis automatisch nach Kapazität** (VStättVO, im Freien): 1,20 m je 600 Personen, mindestens 1,20 m, gezählt in vollen Schritten von 0,60 m (300 Personen je Schritt); mindestens 2 Ausgänge. Alle Personen (Besucher + Mitwirkende) werden im Verhältnis der Kapazität auf die Ausgänge verteilt (größter Rest). Tabelle im Reiter „Sicherheit“ und auf dem Belegungsplan.
- **Prüfregeln:** Rettungsweg oder Ausgang schmaler als 1,20 m (Fehler), Fläche im Rettungsweg (Fehler), Rettungsweg durch einen Zaun ohne Ausgang (Fehler), Fläche in einer Freihaltefläche (Warnung), weniger als 2 Ausgänge sobald Ausgänge, Rettungswege oder Besucher eingetragen sind (Warnung), Ausgänge zu schmal für alle Personen (Fehler), Kabel oder Schlauch quer über einen Rettungsweg ohne Kabelbrücke im Umkreis von 3 m (Warnung), Feuerstelle oder Gas ohne Feuerlöscher im Umkreis von 10 m (Warnung).
- **Bedienung:** eigener Reiter „Sicherheit“ mit den Werkzeugen, Personenzahlen und dem Breitennachweis; Flächen und Rettungswege Punkt für Punkt (Doppelklick oder Enter beendet), Zeichen, Ausgänge und Beschriftungen per Klick. Mit der Auswahl verschieben, R dreht (Ausgänge, Beschriftungen), Ecken ziehen oder auf Kanten einfügen, Entf, Strg+D, Rückgängig. Eigene Ebene „Sicherheit“ im Ebenenwähler.

Anpassung Genehmigungspläne nach Etappe 12 (Schema 8; ersetzt die Punkte oben, wo sie sich widersprechen):

- **Strom und Wasser** sind auf den Planblättern komplett ausgeblendet: keine Leitungen, keine Symbole, keine Legende; die Aufbautenliste hat statt „kW“ die Spalte „Ausstattung“ (WC-Items, angehängte Feuerlöscher).
- **WC-Bereich:** neue Flächenart `wc` (Katalogeintrag „WC-Bereich“ 6 × 4 m, im Reiter „Sonderbauten“). Er wird wie ein Stand benannt und im Stand-Editor mit WC-Items bestückt (WC-Kabine, Barrierefreies WC, Urinal, Handwaschbecken). Im Plan eigene Farbe und Nummerngruppe (nach den Ständen).
- **Notausgänge ersetzen Rettungswege:** Es gibt nur noch das Objekt „Notausgang“ in zwei Formen. (a) Mit Korridor: Linie mit lichter Breite als grünes Band, am Startpunkt das Notausgang-Zeichen, am Ende der Fluchtpfeil; seine Richtung ist in 45°-Schritten einstellbar (Standard: Richtung des letzten Abschnitts). (b) Im Zaun: Ein Klick mit dem Notausgang-Werkzeug auf ein Zaunelement macht es zum Notausgang ohne Korridor; ein Klick auf das Nachbar-Element verbreitert ihn auf höchstens 2 Elemente. Lichte Breite = Elementlänge × Anzahl; der Pfeil zeigt nach außen (umdrehbar). Zaun-Notausgänge hängen am Element und folgen dem Zaun beim Bearbeiten. Ein Korridor durch einen Zaun braucht dort einen Zaun-Notausgang; zusammen zählen sie im Breitennachweis als ein Ausgang (kleinere Breite).
- **Migration 7 → 8:** Rettungswege werden Korridor-Notausgänge; Ausgänge auf einem Zaun werden Zaun-Notausgänge (2 Elemente, wenn sie breiter als eines waren), freie Ausgänge Korridore von 3 m in ihrer Fluchtrichtung. Tore entfallen als eigene Art.
- **Außenbegrenzung:** Zaunabschnitte lassen sich als Außenbegrenzung markieren (Zaunzug oder einzelnes Element). Nur markierte Zäune erscheinen im Genehmigungsplan; bestehende Zäune sind nach der Migration nicht markiert.
- **Begrenzung ohne Zaun:** im Reiter „Zäune“ als freie Linie (ohne Raster, ohne Material) für den Umriss im Genehmigungsplan, gestrichelt in Zaunrot.
- **Feuerlöscher** (ABC, Fettbrand) rasten an Stände, Bühnen, Stellplätze (Foodtrucks) und WC-Bereiche an und bewegen sich mit ihnen. Sie stehen in der Standliste (Spalte „Feuerlöscher“), in der neuen Auswertung „Feuerlöscher“ und in der Aufbautenliste. Ein angehängter Feuerlöscher zählt für die Prüfregel „Feuerstelle ohne Feuerlöscher“.

Sonderbereiche und Notausgang-Schild (Schema 9; ersetzt die Punkte oben, wo sie sich widersprechen):

- **Reiter „Bauten“** hat zwei Teile: die Sonderbauten aus dem Katalog wie bisher und darunter die **Sonderbereiche** Toilettenbereich (`wc`), Lagerbereich (`storage`) und Custom-Bereich (`custom`).
- **Sonderbereich = Fläche mit Polygon:** Ecke für Ecke gezeichnet (Doppelklick oder Enter schließt), gespeichert als Fläche (`Footprint`) mit `outline` in lokalen Metern um `placement`. Die erste Kante gibt die Achsen vor; daran stehen die Items rechtwinklig. Ausgewählt lassen sich die Ecken ziehen, auf Kantenmitten neue Ecken einfügen, und eine Ecke auf ihre Nachbarecke gezogen verschwindet (mindestens 3). Sich kreuzende Kanten werden abgelehnt. Eckenänderungen verschieben keine Items.
- **Jeder Sonderbereich ist ein Stand für sich** (Art = Bereichsart, feste Farbe) mit automatischem Namen „Toilettenbereich 1“, „Lagerbereich 1“ …; er verbindet sich nie mit anderen Flächen und wird wie ein Stand im Editor bestückt.
- **Item-Regeln:** Toilettenbereich nur WC-Items (WC-Kabine, Barrierefreies WC, Urinal, Handwaschbecken) und Freiräume; Stände und Lagerbereiche alles außer WC-Items (Lager also auch Biertische); Custom-Bereich alles. Eigene Items gelten wie Biertische. Der Editor bietet nur passende Items an; ein unpassendes Item (z. B. aus einer alten Datei) erscheint als Warnung in der Prüfliste.
- **Migration 8 → 9:** Die rechteckigen WC-Bereiche werden Toilettenbereiche, ihr Rechteck wird zum Umriss mit 4 Ecken (Items bleiben stehen); WC-Bereiche ohne Stand bekommen einen eigenen, unbenannte einen Standardnamen.
- **Notausgang-Schild:** Statt Zeichen am Start und Pfeil am Ende gibt es nur noch ein Schild am Ende des Korridors: grünes Rettungszeichen mit Figur und Tür plus Richtungspfeil (45°-Schritte); zeigt der Pfeil nach links, stehen Pfeil und Figur links. Keine weiteren Pfeile im Korridor. Beim Zaun-Notausgang steht das Schild außen vor der Öffnung.
- **Keine Beschriftung an Notausgängen**, weder auf der Karte noch im Genehmigungsplan; Namen und Breiten stehen im Breitennachweis.
- **Infobutton:** Längere Erklärtexte in den Panels und Dialogen sind hinter einem kleinen „Info“-Knopf eingeklappt.

Items an schrägen Kanten, zwei Notausgang-Schilder, Aufbautenliste, PDF-Vorschau (Schema 10; ersetzt die Punkte oben, wo sie sich widersprechen):

- **Items folgen allen Kanten:** Im Sonderbereich richtet sich ein Item, das man setzt oder einzeln zieht, an der nächsten Kante aus (Bereichskante oder Seite eines anderen Items, im Fangradius): Es dreht sich um höchstens 45° parallel zu ihr und rastet bündig an. Genau auf halbem Weg (45°-Kante) liegt die lange Seite an der Kante. `R` dreht danach um 90°. Das nächste gesetzte Item startet in derselben Richtung, Strg+D dupliziert in Richtung des Items. Gespeichert wird die Drehung als `quarterTurns` plus `skew` (Rest innerhalb ±45°, nur in Sonderbereichen); in Zelten bleibt alles rechtwinklig. Überlappung und Herausragen werden für gedrehte Items exakt geprüft.
- **Zwei Schilder am Korridor:** Am Anfang steht das Notausgang-Schild (Figur und Tür, läuft in Fluchtrichtung), am Ende das Richtungsschild nur mit Pfeil (45°-Schritte). Beim Zaun-Notausgang steht nur das Notausgang-Schild außen vor der Öffnung, kein Pfeilschild.
- **Begrenzung ohne Zaun fängt an Zäunen:** Beim Zeichnen und beim Ziehen ihrer Punkte rasten diese an Zaunfüßen (Elementstöße, Enden) ein, sonst auf der Zaunlinie (Fangradius 12 px, Alt: ohne Fangen).
- **Kein Breitennachweis im Genehmigungsplan:** Die Tabelle steht nur noch im Reiter „Sicherheit“.
- **Aufbautenliste nur für Bühnen, Stände und Foodtrucks** (in dieser Reihenfolge nummeriert, nur sie tragen eine Nummer im Plan). Spalten: Nr., Bezeichnung, Maße, Betreiber, Sicherheitsausstattung (angehängte Feuerlöscher). Sonderbereiche, einzelne Zelte, andere Stellplätze und Sonderbauten sind im Plan gezeichnet, aber nicht nummeriert.
- **Betreiber:** Stände und Bühnen haben das Feld „Betreiber“ (`operator`), voreingestellt „Eigenbetrieb“ (nicht gespeichert, solange es so bleibt; leer bleibt leer). Beim Foodtruck ist es die Beschriftung des Stellplatzes.
- **PDF-Vorschau:** „PDF-Vorschau“ öffnet den Plan in einem neuen Browser-Tab im PDF-Viewer des Browsers, darüber eine Leiste mit Dateiname, „Herunterladen“ (mit richtigem Dateinamen) und „Schließen“. Blockiert der Browser den Tab, wird das PDF direkt heruntergeladen.
- **Migration 9 → 10:** nur die Versionsnummer; `skew` und `operator` sind optional.

## Benutzer, Rechte und Bearbeitungssperre

Jedes Projekt hat Mitglieder mit Rollen. Bearbeiten kann immer nur eine Person gleichzeitig, und nur wer vom Besitzer das Recht dazu bekommen hat. Alle anderen Mitglieder sehen den Plan nur an und bekommen Änderungen live angezeigt.

| Rolle | Ansehen | Bearbeiten | Mitglieder verwalten |
| --- | --- | --- | --- |
| Besitzer | ja | ja | ja |
| Bearbeiter | ja | ja, wenn die Sperre frei ist | nein |
| Betrachter | ja | nein | nein |

**Ablauf**

1. Anmeldung mit E-Mail und Passwort (Supabase Auth). „Confirm email“ ist abgeschaltet, ein neues Konto ist sofort nutzbar; die App verschickt keine E-Mails, weil der Standard-Mailversand von Supabase nur an Team-Mitglieder geht und auf wenige Mails pro Stunde begrenzt ist (Festlegung Etappe 4).
2. Pro Veranstaltung gibt es ein eigenes Projekt. Wer ein Projekt anlegt oder ein lokales Projekt „In die Cloud übernimmt“, ist dessen Besitzer. Der Besitzer lädt per Adresse ein und vergibt die Rolle: Hat die Adresse schon ein Konto, ist die Person sofort Mitglied; sonst bleibt eine Einladung liegen, die beim ersten Anmelden mit dieser Adresse eingelöst wird. Den Link zur App schickt der Besitzer selbst („Link zur App kopieren“). Rollen sind jederzeit änderbar; jedes Projekt behält mindestens einen Besitzer. Wer kein Besitzer ist, kann ein Projekt verlassen.
3. Ein Bearbeiter klickt „Bearbeiten starten“. Die App holt die Sperre über eine Datenbankfunktion, die das atomar prüft und setzt.
4. Solange bearbeitet wird, meldet sich die App alle 30 Sekunden (Heartbeat). Bleibt die Meldung länger als 2 Minuten aus, verfällt die Sperre.
5. Alle anderen sehen „Wird gerade von … bearbeitet“ und bleiben im Ansichtsmodus. Der Besitzer kann eine Sperre übernehmen.
6. „Bearbeiten beenden“ speichert und gibt die Sperre frei.
7. Wer die Sperre verliert (übernommen oder abgelaufen), fällt sofort in den Ansichtsmodus zurück; nicht gespeicherte Änderungen werden verworfen und ein Hinweis erklärt das. Speichern prüft zusätzlich die Version.

**Umsetzung** (Festlegung Etappe 4): Die App schreibt nie direkt in Tabellen. Alle Änderungen laufen über Datenbankfunktionen (`security definer`), die Rolle, Sperre und Version prüfen; Row Level Security erlaubt Mitgliedern nur das Lesen. Das SQL liegt in `supabase/migrations/`, wird mit PGlite getestet und im SQL-Editor von Supabase ausgeführt; die Einrichtung beschreibt `docs/SUPABASE.md`. Ohne eingetragenes Supabase-Projekt läuft die App rein lokal. Für Tests gibt es ein Test-Backend im Browser (`VITE_BACKEND=fake`), das dieselben Regeln nachbildet. Im Ansichtsmodus sind Werkzeuge, Panels, Undo/Redo und Projektname gesperrt; Auswählen und die Prüfliste gehen weiter.
**Datenbank**

```sql
create table projects (
  id uuid primary key,
  name text not null,
  schema_version int not null,
  version int not null default 1,       -- optimistic concurrency
  data jsonb not null,                  -- the Project document
  updated_at timestamptz default now(),
  updated_by uuid references auth.users
);

create table project_invites (          -- invitations for addresses without an account yet
  project_id uuid references projects on delete cascade,
  email text not null,                  -- lower case
  role text check (role in ('owner', 'editor', 'viewer')),
  primary key (project_id, email)
);

create table project_members (
  project_id uuid references projects on delete cascade,
  user_id uuid references auth.users,
  role text check (role in ('owner', 'editor', 'viewer')),
  primary key (project_id, user_id)
);

create table edit_locks (
  project_id uuid primary key references projects on delete cascade,
  user_id uuid references auth.users,
  heartbeat_at timestamptz not null
);
```

Row Level Security: Lesen dürfen alle Mitglieder. Schreiben auf `projects` darf nur, wer Besitzer oder Bearbeiter ist **und** die gültige Sperre hält (geprüft in der Funktion `save_project`). Mitglieder verwalten darf nur der Besitzer. Zuschauer abonnieren Änderungen an ihrer Projektzeile und an der Sperre über Supabase Realtime und fragen die Sperre zusätzlich alle 30 Sekunden ab.

## Tablet-Ansicht mit Live-Standort

Auf dem iPad läuft dieselbe App in einer vereinfachten Vor-Ort-Ansicht mit dem eigenen Standort auf dem Plan. Sie ist standardmäßig nur zum Ansehen da; wer die Sperre holt, kann auch dort kleine Korrekturen machen.

- **Einstieg:** Auf Touch-Geräten (Media-Query `any-pointer: coarse`) steht über der Karte der Knopf „Vor-Ort-Ansicht“ (Adresse `#/vor-ort`). Er wechselt in die vereinfachte Ansicht und schaltet dabei den Live-Standort ein; „Volle Ansicht“ führt zurück. Am Rechner ohne Touch gibt es den Knopf nicht.
- **Oberfläche:** Kopfleiste mit Projektname, Suche, „Mein Standort“, „Mir folgen“, „Ebenen“, „Luftbild offline …“, Bearbeiten und „Volle Ansicht“; darunter nur die Karte. Touch-Ziele mindestens 44 px, Schrift 16 px. Keine Kataloge und keine Werkzeuge zum Platzieren.
- **Antippen** öffnet rechts das Eigenschaften-Panel des Objekts (Name, Zelte, Anschluss, Last). Der Kabel- bzw. Schlauchweg bis zur Steckdose/Zapfstelle wird hervorgehoben, bei einem Stand oder einer Fläche für alle ihre Verbraucher (gilt auch in der vollen Ansicht).
- **Suche** (`src/domain/search.ts`): Stände und Bühnen mit Namen, Stellplätze, Sonderbauten, Bühnenflächen außerhalb von Bühnen, Steckdosen, Verteiler, Zapfstellen und Verbraucher. Groß-/Kleinschreibung und Akzente egal („crepes“ findet „Crêpes“), jedes Wort muss im Namen oder in der Art vorkommen („strom bierstand“). Namen, die mit dem Suchtext beginnen, stehen vorn. Ein Treffer wählt das Objekt aus und zoomt hin.
- **Bearbeiten (Festlegung Etappe 10):** standardmäßig nur ansehen. Cloud-Projekte: „Bearbeiten starten/beenden“ mit der Sperre. Lokale Projekte: Schalter „Korrigieren“. Erlaubt sind Verschieben/Drehen und Eigenschaften ändern, nichts Neues platzieren.
- **Live-Standort:** `navigator.geolocation.watchPosition` (hohe Genauigkeit), Umrechnung von WGS84 nach EPSG:25832 mit proj4, Punkt mit Genauigkeitskreis, bei Bewegung ein Richtungspfeil (aus GPS, kein Kompass; Karte bleibt nach Norden ausgerichtet). „Mir folgen“ hält den Standort in der Mitte, bis die Karte von Hand verschoben oder ein Suchtreffer gewählt wird. Anzeige unten links: „Standort ± 4 m“, ab ± 30 m mit Hinweis „ungenau (ohne GPS?)“, sonst Meldungen für verweigerte Freigabe, fehlendes Signal oder fehlende Unterstützung.
- **Genauigkeit:** Nur iPads mit Mobilfunk haben GPS. Ein reines WLAN-iPad schätzt den Standort grob und ist für die Orientierung auf dem Gelände kaum brauchbar.
- **Installation:** Als Web-App zum Home-Bildschirm hinzufügen (PWA mit `vite-plugin-pwa`: Manifest, Icons, Service Worker). Die App-Dateien liegen offline vor; neue Versionen werden beim nächsten Start geladen.
- **Offline-Plan:** Von Cloud-Projekten hält das Gerät den zuletzt vom Server gesehenen Stand (nur das zuletzt geöffnete Projekt; bei Abmelden gelöscht). Ist der Server beim Start nicht erreichbar, öffnet sich diese Kopie nur zum Ansehen mit dem Hinweis „Offline · Stand vom …“; Bearbeiten geht offline nicht. Kommt die Verbindung zurück, lädt die App den aktuellen Stand („Neu verbinden“ oder automatisch). Lokale Projekte liegen ohnehin im Browser.
- **Luftbild offline:** Angesehene Luftbild-Kacheln bleiben im Zwischenspeicher des Geräts (bis 6000 Kacheln, 120 Tage). „Luftbild offline …“ lädt vorab alle Kacheln des Planbereichs mit 50 m Rand von etwa 2 m/px bis zur vollen Auflösung, mit Anzeige von Anzahl, Größe und Fortschritt. OpenStreetMap-Kacheln werden nur beim Ansehen zwischengespeichert.

## Etappenplan

Zehn Etappen mit insgesamt grob 40–50 Abenden. Jede Etappe endet mit einer nutzbaren App. Schon nach Etappe 3 lassen sich Stand- und Zaunplanung fürs Festival machen, ab Etappe 4 kann das Orga-Team zusehen. Die Aufwandsangaben sind Schätzungen für Abende à 2–3 Stunden.

1. **Grundgerüst** (2–3 Abende)
   - Vite + React + TypeScript, OpenLayers in EPSG:25832, LGL-Luftbild, Ebenen-Schalter
   - Store mit Undo/Redo, lokales Speichern, Datei-Backup
   - Veröffentlichung auf GitHub Pages über GitHub Actions
   - Fertig, wenn: die App unter ihrer GitHub-Pages-Adresse läuft und ein Plan gespeichert und neu geladen werden kann
2. **Zelte, Stellplätze, Stände** (6–8 Abende)
   - Katalog mit Standardzelten und eigenen Einträgen, individuelle Maße für Stellplätze
   - Platzieren, Drehen, Verschieben, Fangen (Winkel, Kante, Ecke/Mitte), Überlappungsprüfung
   - Stand verbinden/lösen mit Rechtwinkligkeitsprüfung, Verbinden-Hinweis, Namen
   - Fertig, wenn: das Festivalgelände mit allen Ständen planbar ist
3. **Bauzäune** (3–4 Abende)
   - Zaunwerkzeug mit Live-Einrasten, Knicke, Ringe, Anschluss an bestehende Zäune
   - Rollen, Zaunmaterial mit Füßen und Schellen
4. **Konten, Rechte, Bearbeitungssperre** (4–5 Abende)
   - Supabase-Projekt, Tabellen und Row Level Security, Anmeldung mit E-Mail und Passwort
   - Einladen und Rollen, Sperre mit Heartbeat, Live-Aktualisierung für Zuschauer
   - Lokale Projekte in Supabase übernehmen
5. **Stromnetz** (6–8 Abende)
   - Steckdosen und Verteiler mit Anschlüssen, Verbraucher, Kabelwerkzeug mit allen Regeln aus der Tabelle
   - CEE-16-Verbraucher für jeden Foodtruck-Stellplatz, pro Stellplatz an- und ausschaltbar
   - Verteiler setzen oder parallel führen, Wegehervorhebung, Lastprüfung, Kabelliste
6. **Wassernetz** (1–2 Abende), nutzt die Netzlogik aus Etappe 5
7. **Stand-Detaileditor** (5–6 Abende)
   - Lokale Ansicht, Biertisch und Bierzeltgarnitur, rechtwinkliges Setzen, Fangen, Freiraum (statt Reihen-Funktion)
   - Verbraucher-Items mit Anschluss an das Stromnetz
   - Maßstabsabhängige Anzeige der Items auf der Hauptkarte
8. **Bühnen und Sonderbauten** (2–3 Abende)
   - Bühnenflächen und Sonderbauten im Flächenkatalog, Bühnen als eigene Stand-Art, Katalog-Verbraucher, Pflicht-Stromanschluss
   - Vorab: Einstellungen-Reiter für Maßstabsschwellen, Lagesperre für Zäune, Luftbild im Stand-Editor
9. **Auswertungen und Export** (3–4 Abende)
   - Alle Listen als CSV, GeoJSON-ZIP, QGIS-Projektvorlage mit Layout und Atlas
   - Festgelegt: eigene Ansicht „Auswertungen“, CSV für Excel (deutsch), Gesamtplan A3 quer und Atlas A4 quer mit Luftbild, PNG-Ausschnitt aus der Karte
10. **Tablet-Ansicht mit Live-Standort** (3–4 Abende)
    - Vor-Ort-Oberfläche, Suche, Standort mit Genauigkeitskreis, Installation als Web-App, Offline-Ansicht
    - Festgelegt: eigene Ansicht über einen Knopf auf Touch-Geräten (schaltet den Standort ein), Korrekturen = Verschieben + Eigenschaften, Luftbild zum Vorladen, Karte nach Norden ausgerichtet

11. **Genehmigungspläne: Export** (nach Version 1.0)
    - Reiter „Pläne“, Planblätter mit Rahmen auf der Karte, Maßstab und Papierformat, Planetikett, Legende, Aufbautenliste, PDF mit Kataster-Grundlage
    - Festgelegt: PDF direkt aus der App, Norden oben, ALKIS-Kataster des LGL als Plangrundlage (siehe „Genehmigungspläne“)
12. **Genehmigungspläne: Sicherheitsobjekte** (nach Version 1.0)
    - Besucherflächen, Rettungswege mit lichter Breite und Breitennachweis, Notausgänge und Tore mit Fluchtrichtung, Sicherheitszeichen (ISO 7010), Feuerlöscher, Feuerstellen und Gas, Sanitätsstation, Ordnungsdienst, Einlass, Sammelplatz, Feuerwehr-Freihalteflächen, Hydranten, Bemaßungen, Beschriftungen (Straßennamen, Hausnummern, Hauseingänge)
    - Festgelegt: keine Besucherberechnung aus Flächen (Besucher von Hand), Rettungswege als grünes Band mit Breite, Breitennachweis automatisch nach Kapazität, Mitwirkende je Stand/Bühne/Fläche plus Zuschlag (siehe „Genehmigungspläne“)
    - Anpassung danach (Schema 8): Strom/Wasser aus den Plänen, WC-Bereich, Notausgänge mit Korridor oder im Zaun (max. 2 Elemente), Außenbegrenzung, Begrenzung ohne Zaun, Zaunraster exakt 3,50 m, Feuerlöscher an Ständen
    - Danach (Schema 9): Sonderbereiche als Polygon (Toiletten, Lager, Custom) mit Item-Regeln, Notausgang-Schild mit Pfeil am Ende, keine Beschriftung an Notausgängen, Infobutton für lange Erklärungen
    - Danach (Schema 10): Items richten sich an allen Kanten aus, Notausgang-Schild am Anfang und Pfeilschild am Ende, Begrenzung fängt an Zäunen, Breitennachweis raus aus dem Plan, Aufbautenliste nur Bühnen/Stände/Foodtrucks mit Betreiber und Sicherheitsausstattung, PDF-Vorschau im neuen Tab

**Danach (optional):** GeoPackage-Export, Versionsvergleich zwischen Planständen, Projektvorlagen für das nächste Jahr.

**Reihenfolge begründet:** Zelte und Zäune sind am sichtbarsten und am frühesten nötig. Strom kommt vor dem Stand-Editor, weil die Lastprüfung für die Genehmigung wichtiger ist als die Biertisch-Aufstellung.

## Tests und Risiken

Die Fachlogik bekommt früh Unit-Tests, weil Fangen, Stand-Bildung, Netz und Zaunzählung voller Randfälle stecken. Das größte Risiko ist nicht die Technik, sondern dass sich das Fangen im Alltag hakelig anfühlt.

**Tests**

- Vitest für `src/domain`: Rechteck-Transformationen, Berührungs- und Überlappungstests, Stand-Zusammenhang nach Verschieben/Lösen, Kabelregeln (jede Zeile der Regeltabelle als Testfall), Lastsummen, Fuß- und Schellenzählung inkl. Ring und Verkettung, Datenbankfunktionen (PGlite).
- Playwright für Kernabläufe: Zelt setzen und andocken, Stand verbinden und benennen, Kabel vom Verbraucher auf eine Leitung ziehen, Zaun mit Knick zeichnen, zwei Personen mit Sperre im selben Cloud-Projekt (Test-Backend).
- Testprojekt mit realistischer Größe (ca. 60 Stände, 40 Verbraucher, 300 Zaunelemente) für Performance-Checks.

| Risiko | Auswirkung | Gegenmaßnahme |
| --- | --- | --- |
| Fangen springt unerwartet | Planen frustriert | Früher Prototyp nur mit Fangen, Toleranzen konfigurierbar, `Alt` zum Abschalten |
| Luftbild-WMS nicht in EPSG:25832 oder lizenzrechtlich unklar | Kein brauchbarer Hintergrund | LGL-Dienst und Nutzungsbedingungen in Etappe 1 prüfen, OSM als Fallback |
| Kostenloses Supabase-Projekt wird bei längerer Inaktivität pausiert | App lädt plötzlich keine Daten | Aktuelle Bedingungen prüfen; regelmäßiger Ping per GitHub Action oder kleiner Bezahltarif während der heißen Phase; Datei-Backup |
| Sperre bleibt hängen (Browser zu, Netz weg) | Niemand kann bearbeiten | Verfall nach 2 Minuten ohne Heartbeat, Besitzer kann übernehmen |
| WLAN-iPad ohne GPS | Standort ungenau | Vor Ort ein iPad mit Mobilfunk nutzen oder externen GPS-Empfänger koppeln |
| Stand-Identität beim Teilen/Zusammenführen | Namen oder Items gehen verloren | Feste Regeln (größerer Teil behält Name), Nachfrage beim Zusammenführen, Undo |
| Schema ändert sich während der Entwicklung | Alte Projektstände laden nicht | `schemaVersion` + Migrationen ab dem ersten Tag |
| Umfang wächst während der Planung | Festival-Termin rückt näher ohne nutzbares Tool | Etappen strikt nacheinander, jede nutzbar; Ausbauideen in eine Liste statt in die aktuelle Etappe |
| Lastprüfung wird als verbindlich missverstanden | Falsche Sicherheit bei der Elektroplanung | Hinweis in der App: Planungshilfe, ersetzt keine Prüfung durch eine Elektrofachkraft |

## Offene Fragen

Die mit (E1) bis (E8) markierten Fragen müssen spätestens vor der jeweiligen Etappe geklärt sein.

**Nutzung und Betrieb**

- [ ] Wer arbeitet mit der App, und wird gleichzeitig bearbeitet? Bestimmt, ob und wann ein Backend mit Login nötig ist. (E1) -> Die Daten zu einem Projekt sollen nur von einer Person zeitgleich bearbeitet werden können. Andere Nutzer können solange nur betrachten. Rechte für Bearbeitung müssen erst erteilt werden
- [ ] Wo soll die App laufen (eigener Webspace, GitHub Pages, nur lokal)? (E1) -> GitHub Pages
- [ ] Liegt das Gelände in Baden-Württemberg, und ist das LGL-Luftbild als Hintergrund in Ordnung? (E1) -> LGL ist in Ordnung
- [ ] Wie wichtig ist eine Tablet-Ansicht für den Aufbautag? (danach) -> Tablet Nutzung durchaus sinnvoll, da später auch auf einem IPad das genutzt werden soll. Wenn möglich dann mit live Standort

**Stände**

- [ ] Dürfen Zelte mit unterschiedlichem Winkel zu einem Stand gehören, oder müssen alle Zelte eines Stands gleich ausgerichtet sein? (E2) -> Zelte sollten rechtwinklig zueinander sein
- [ ] Soll der Hinweis „an bestehenden Stand anhängen?“ kommen, oder bleibt das Verbinden rein manuell? (E2) -> Baue den Hinweis ein
- [ ] Echte Maße für Foodtruck-Stellplätze, Bühnen und Sonderbauten. (E2, E7) -> Maße sollen individuell vergeben werden können

**Bauzaun**

- [ ] Entfällt am Rollenende eines beweglichen Elements der Fuß (und damit das Gewicht)? (E3) -> Ja
- [ ] Sollen Schellen mitgezählt werden? (E3) -> Ja
- [ ] Muss ein Zaun eine Lücke exakt schließen können, z. B. durch überlappende Elemente? (E3) -> Nein

**Strom und Wasser**

- [ ] Ist CEE immer die rote 400-V-Variante, oder kommt auch die blaue 230-V-CEE vor? Ändert die Lastgrenzen deutlich. (E4) -> nur die 400V Variante
- [ ] Soll die Lastprüfung einphasige Verbraucher einer Phase zuordnen (Phasensymmetrie), oder reicht die Gesamtleistung? (E4) -> Gesamtleistung reicht
- [ ] Gibt es eine bekannte Einspeiseleistung je Steckdose/Verteiler, die geprüft werden soll? (E4) -> Verstehe die Frage nicht
- [ ] Ist ein Abzweig physisch ein Kabelverteiler, der in der Materialliste zählen soll? (E4) -> Baue die Möglichkeit eines Verteilers ein, jedoch soll auch die Möglichkeit bestehen, das andere Kabel einfach direkt an dem bestehenden lang zu führen bis zur Steckdose
- [ ] Pauschaler Längenzuschlag für Kabel (z. B. +2 m je Stück)? (E4) -> Nein
- [ ] Wasser: welche Kupplungstypen, und soll Abwasser ebenfalls geplant werden? (E5) -> Ist egal und kann ignoriert werden

**Items**

- [ ] Biertisch allein (2,20 × 0,50 m) oder als Garnitur mit Bänken (Tiefe ca. 1,50 m)? (E6) -> Beides einmal umsetzen
- [ ] Sollen Verbraucher wie Kühlschränke als Item im Stand-Editor platziert werden können, statt nur auf der Karte? (E6) -> Ja

**Neue offene Fragen**

- [ ] Einspeisung: Eine Steckdose bzw. ein Stromverteiler hängt selbst an einer Zuleitung, z. B. ein Baustromverteiler mit 4 × 32 A Abgängen, der aber nur mit 63 A angeschlossen ist. Dann können alle Abgänge einzeln im grünen Bereich sein und der Verteiler insgesamt trotzdem überlastet. Soll man pro Steckdose/Verteiler eine solche Zuleitung (z. B. 63 A) eintragen können, die mitgeprüft wird? (E5) -> Irrelevant
- [ ] Rolle an einem Stoß: Stimmt die Annahme, dass dort der Nachbar seinen Fuß behält und nur die Schelle entfällt? (E3) -> Ja, wenn jedoch der Nachbar auch eine Rolle bekommt verliert dieser auch den Fuß
- [ ] Soll es mehrere Projekte geben (z. B. pro Jahr oder pro Veranstaltung), und dürfen Bearbeiter selbst neue Projekte anlegen? (E4) -> pro Veranstaltung
- [ ] Hat das iPad für den Aufbautag Mobilfunk/GPS? (E10) -> Ja

**Anpassung Genehmigungspläne (nach Etappe 12)**

- [ ] WC-Bereich: eigene Fläche mit WC-Items oder nur ein Zeichen? -> Rechteckfläche + WC-Items
- [ ] Pfeil am Ende eines Notausgangs: frei drehbar oder in Stufen? -> Winkel sollen einstellbar sein in 45 grad Schritten
- [ ] Welche Zäune kommen in den Genehmigungsplan? -> Immer nur markierte (Außenbegrenzung)
- [ ] Strom und Wasser im Plan: nur ausblenden oder samt kW-Spalte raus? -> Komplett raus

**Sonderbereiche und Notausgang-Schild (Schema 9)**

- [ ] Was passiert mit dem rechteckigen WC-Bereich? -> Ersetzen + umwandeln (Polygon-Toilettenbereich, Items bleiben)
- [ ] Was darf in den Lagerbereich, wohin dürfen eigene Items? -> Lager: alles außer WC; eigene Items überall außer im Toilettenbereich
- [ ] Wie sieht ein Korridor-Notausgang mit nur einem Pfeil aus? -> Nur das Schild mit Pfeil am Ende, kein Zeichen am Start
- [ ] Gilt „keine Beschriftung“ auch im PDF? -> Überall weg

**Items an Kanten, Schilder, Aufbautenliste, PDF-Vorschau (Schema 10)**

- [ ] Was passiert in der Aufbautenliste mit Bühnen, Sonderbereichen, Einzelzelten, normalen Stellplätzen und Sonderbauten? -> Stände + Foodtrucks + Bühnen (der Rest ohne Nummer)
- [ ] Betreiber für Stände? -> Neues Feld, aber standardmäßig soll dort „Eigenbetrieb“ stehen
- [ ] Wie soll die PDF-Vorschau aussehen? -> Neuer Browser-Tab
