/**
 * Project data model (see docs/PLAN.md, "Datenmodell").
 *
 * Only source data lives here. Polygons, lengths, loads, feet/clamps are derived on demand.
 * Any change to these types needs a new schema version and a migration in src/io/migrations.ts.
 */

export type Vec2 = [number, number];

/** Rotated rectangle: centre in EPSG:25832 metres, rotation in radians (counter-clockwise). */
export interface Placement {
  center: Vec2;
  rotation: number;
}

/** A map view: centre in EPSG:25832 metres and resolution in metres per pixel. */
export interface MapViewState {
  center: Vec2;
  resolution: number;
}

export interface ProjectSettings {
  /** Length of one construction-fence element in metres (3.5). */
  fenceElementLength: number;
  /** View the map opens with. Addition to PLAN.md, agreed in stage 1. */
  homeView: MapViewState;
}

export interface Project {
  schemaVersion: number;
  id: string;
  name: string;
  crs: 'EPSG:25832';
  settings: ProjectSettings;
  /** User-defined catalog entries only; built-in entries live in code. */
  catalogs: Catalogs;
  footprints: Footprint[];
  stands: Stand[];
  items: ItemInstance[];
  nodes: NetworkNode[];
  segments: NetworkSegment[];
  fences: FenceRun[];
  /** Permit plans: title block data and plan sheets (stage 11). Schema 6. */
  permit: Permit;
  /** Safety objects and plan annotations of the permit plans (stage 12). Schema 7. */
  safety: SafetyObject[];
}

// ---------------------------------------------------------------------------------------------
// Catalogs

export type CeeRating = 16 | 32; // always CEE 400 V
export type Medium = 'power' | 'water';

/** Consumer a catalog entry brings along when placed (stage, special structure, item). */
export interface ConsumerTemplate {
  name: string;
  medium: Medium;
  demandKw?: number; // power only
  plug?: CeeRating; // power only
}

/** Map symbol drawn on a footprint: `arrow` shows the walking direction (local +y). Schema 5. */
export type FootprintSymbol = 'arrow';

export interface FootprintCatalogEntry {
  id: string;
  name: string;
  /** Stages and special structures share this catalog since schema 5; zones since schema 8/9 (built-in only). */
  kind: FootprintKind;
  width: number;
  depth: number;
  color: string;
  /** Pitches only: brings an automatic CEE 16 A consumer (food truck). Schema 3. */
  foodTruck?: boolean;
  /** Stages and special structures: consumers created with every placed object. Schema 5. */
  consumers?: ConsumerTemplate[];
  /** Special structures: symbol on the map. Schema 5. */
  symbol?: FootprintSymbol;
}

export interface ItemCatalogEntry {
  id: string;
  name: string;
  width: number;
  depth: number;
  symbol: string;
  consumer?: { demandKw: number; plug: CeeRating };
  /** A free area (e.g. an aisle) that items must keep clear; sized per object. Schema 4. */
  clearance?: boolean;
  /** Sanitary item (WC cabin, urinal, sink): only in Toilettenbereiche and Custom-Bereiche. */
  wc?: boolean;
}

export interface Catalogs {
  /** Tents, pitches, stages and special structures. */
  footprints: FootprintCatalogEntry[];
  items: ItemCatalogEntry[];
}

// ---------------------------------------------------------------------------------------------
// Footprints and stands

/**
 * Sonderbereiche (schema 9): areas drawn as an editable polygon (`Footprint.outline`) and fitted
 * out with items like a stand. `wc`: Toilettenbereich, `storage`: Lagerbereich, `custom`: any item.
 */
export type ZoneKind = 'wc' | 'storage' | 'custom';

export type FootprintKind = 'tent' | 'pitch' | 'stage' | 'special' | ZoneKind;

export interface Footprint {
  id: string;
  kind: FootprintKind;
  catalogId: string;
  /** Per-object override, e.g. one specific food truck. */
  size?: { width: number; depth: number };
  placement: Placement;
  /**
   * Zones only (schema 9): the polygon in footprint-local metres (around `placement`, axes along
   * its rotation). Items stand in the same frame, so editing corners never moves them.
   */
  outline?: Vec2[];
  /** Tents, stage areas and zones have one; kinds never share a stand, a zone is a stand of its own. */
  standId?: string;
  /** E.g. food truck operator on a pitch. */
  label?: string;
  /** Mitwirkende of a single area outside a stand (pitch, stage, special structure). Schema 7. */
  staff?: number;
}

export interface Stand {
  id: string;
  /** Tents form a stand, stage areas a stage; every zone is a stand of its kind (schema 9). */
  kind: 'stand' | 'stage' | ZoneKind;
  /** Detail editor unlocks once set. */
  name?: string;
  /** One touching cluster, rotations equal modulo 90 deg. */
  footprintIds: string[];
  /** Defines the stand's local frame. */
  referenceFootprintId: string;
  /** Fill colour of all its tents (#rrggbb). Added in schema 2. */
  color: string;
  /** Position lock: the stand cannot be moved or rotated. Added in schema 2. */
  locked?: boolean;
  /** Mitwirkende: staff working in this stand or on this stage. Schema 7. */
  staff?: number;
  /** Betreiber of a stand or stage; missing means "Eigenbetrieb". Schema 10. */
  operator?: string;
}

export interface ItemInstance {
  id: string;
  catalogId: string;
  /** The tent or zone the item stands in. */
  footprintId: string;
  /** Centre in tent-local (zone-local) metres. */
  local: Vec2;
  /** Right angles to the tent (or zone). */
  quarterTurns: 0 | 1 | 2 | 3;
  /**
   * Extra turn (radians, within ±45°) on top of the quarter turns: only in zones, where items
   * follow slanted edges. Schema 10.
   */
  skew?: number;
  /** Per-object size, only for free areas (`clearance` entries). Schema 4. */
  size?: { width: number; depth: number };
}

// ---------------------------------------------------------------------------------------------
// Power and water networks

export interface Outlet {
  id: string;
  /** Power only. */
  rating?: CeeRating;
}

export interface SourceNode {
  id: string;
  medium: Medium;
  type: 'source';
  position: Vec2;
  name?: string;
  outlets: Outlet[];
}

export interface DistributorNode {
  id: string;
  medium: Medium;
  type: 'distributor';
  position: Vec2;
  name?: string;
  inputRating?: CeeRating;
  outlets: Outlet[];
}

/** A consumer anchored to a footprint moves with it (stand consumers, food trucks). Schema 3. */
export interface ConsumerAnchor {
  footprintId: string;
  /** Position in the footprint's local frame (metres). */
  local: Vec2;
}

export interface ConsumerNode {
  id: string;
  medium: Medium;
  type: 'consumer';
  /** Empty for the automatic consumer of a food-truck pitch (its name is derived). */
  name: string;
  /** Free consumers only; anchored consumers derive their position. */
  position?: Vec2;
  /** Owner: the stand of this footprint, or the pitch itself. Replaces PLAN's `ownerId`. */
  anchor?: ConsumerAnchor;
  demandKw?: number;
  plug?: CeeRating;
  /** The automatic CEE 16 A consumer of a food-truck pitch (one per pitch). */
  foodTruck?: boolean;
  /** Switched off: no load, not reported as unconnected (e.g. truck with its own generator). */
  off?: boolean;
  itemId?: string;
  /**
   * Created from the catalog entry of its footprint (stage, special structure): belongs to that
   * object, is copied and deleted with it, cannot change owner. Schema 5.
   */
  fromCatalog?: boolean;
}

export type NetworkNode = SourceNode | DistributorNode | ConsumerNode;

export interface NetworkSegment {
  id: string;
  medium: Medium;
  /** Outlet of a source or distributor. */
  from: { nodeId: string; outletId: string };
  /** Consumer or distributor input. */
  to: { nodeId: string };
  /** Own drawn part of the route, in power-flow order (without the end points). */
  vertices: Vec2[];
  /**
   * Parallel run: the cable first follows these cables (power-flow order, the first one leaves the
   * same node) up to `at` metres along the last one, then its own vertices. Schema 3.
   */
  follows?: { segmentIds: string[]; at: number };
}

// ---------------------------------------------------------------------------------------------
// Construction fences

export type FenceSide = 'start' | 'end';

/** A wheel at one end of an element; at most one per element. */
export interface FenceRoller {
  elementIndex: number;
  side: FenceSide;
}

/**
 * A straight fence run. Its end is derived: start + count · element length in `direction`.
 * Runs of one fence chain are oriented in drawing order: a run's end joins the next run's start.
 */
export interface FenceRun {
  id: string;
  start: Vec2;
  /** Radians. */
  direction: number;
  /** Number of fence elements. */
  count: number;
  /** Shares a foot with the end of that run. This side owns the shared foot when counting. */
  startJoinsFenceId?: string;
  /** Mirror of the next run's `startJoinsFenceId`, for display and navigation. */
  endJoinsFenceId?: string;
  rollers: FenceRoller[];
  /** Position lock, set on all runs of a chain: no moving, rotating or reshaping. Schema 5. */
  locked?: boolean;
  /** Außenbegrenzung: only these runs appear on the permit plans. Schema 8. */
  boundary?: boolean;
}

// ---------------------------------------------------------------------------------------------
// Permit plans (stage 11, docs/Genehmigungsplan.md)

export type PaperFormat = 'A3' | 'A2' | 'A1' | 'A0';
export type PaperOrientation = 'landscape' | 'portrait';

/** "belegung": Belegungs- und Rettungswegeplan (1:200); "aussen": Außenanlagenplan (1:500). */
export type SheetKind = 'belegung' | 'aussen';

/** Background of a printed plan: the LGL cadastre (buildings, parcels) or none. */
export type SheetBasemap = 'kataster' | 'none';

/** One printable plan: a north-up map frame at a fixed scale on one paper format. */
export interface PlanSheet {
  id: string;
  /** Plan title in the title block, e.g. "Belegungs- und Rettungswegeplan". */
  name: string;
  kind: SheetKind;
  paper: PaperFormat;
  orientation: PaperOrientation;
  /** Scale denominator: 200 means 1:200. */
  scale: number;
  /** Centre of the map field in EPSG:25832 metres. */
  center: Vec2;
  basemap: SheetBasemap;
  /** Version number shown in the title block, e.g. "1" or "2a". */
  version: string;
  /** Date of this version (YYYY-MM-DD). */
  date: string;
  /** Änderungsindex: one change per line. */
  changes: string;
}

/** Title block data shared by all plans of a project (docs/Genehmigungsplan.md, section 5). */
export interface PermitInfo {
  eventName: string;
  /** Free text, e.g. "12.–14.06.2027". */
  eventDate: string;
  venue: string;
  /** Street, number, postcode and town. */
  address: string;
  /** Flurstück, e.g. "4400/5". */
  parcel: string;
  authorName: string;
  authorAddress: string;
  authorPhone: string;
  authorEmail: string;
  /** Applied-for number of visitors; entered by hand (no computation from areas). */
  visitors?: number;
  /**
   * Further Mitwirkende not counted at a stand or stage (helpers, security, organisers). The plan
   * shows the sum of these and the staff of all stands and areas (stage 12).
   */
  staff?: number;
  /** Height of the construction fence in metres, shown in the legend. */
  fenceHeight: number;
}

export interface Permit {
  info: PermitInfo;
  sheets: PlanSheet[];
}

// ---------------------------------------------------------------------------------------------
// Safety objects and plan annotations (stage 12, docs/Genehmigungsplan.md sections 3–4)

/** Besucherfläche, Freihaltefläche (fire brigade, rescue), Halteverbotszone. */
export type SafetyAreaKind = 'besucher' | 'freihalte' | 'halteverbot';

export interface SafetyArea {
  id: string;
  type: 'area';
  kind: SafetyAreaKind;
  name: string;
  /** Outline without repeating the first point. */
  points: Vec2[];
}

/**
 * Notausgang with a corridor: a polyline with a clear width, drawn as a green band, from the exit
 * sign at its first point to the escape arrow at its last point (the former Rettungsweg, schema 8).
 */
export interface CorridorExit {
  id: string;
  type: 'exit';
  form: 'corridor';
  name: string;
  /** At least two points, in escape direction. */
  points: Vec2[];
  /** Clear width in metres. */
  width: number;
  /** Direction of the arrow at the end: radians, counter-clockwise from east, a multiple of 45°. */
  arrow: number;
}

/**
 * Notausgang in a fence: one or two neighbouring elements of a run open, without a corridor. It
 * follows the run when the fence is edited; its width is the length of its elements (schema 8).
 */
export interface FenceExit {
  id: string;
  type: 'exit';
  form: 'fence';
  name: string;
  runId: string;
  /** First element of the opening. */
  elementIndex: number;
  count: 1 | 2;
  /** The arrow points to the left (1) or right (-1) of the run direction. */
  side: 1 | -1;
}

export type SafetyExit = CorridorExit | FenceExit;

export type SafetySymbolKind =
  | 'extinguisherAbc'
  | 'extinguisherF'
  | 'extinguisherCo2'
  | 'hydrant'
  | 'firstAid'
  | 'assembly'
  | 'emergencyLight'
  | 'ambulance'
  | 'handover'
  | 'security'
  | 'eventControl'
  | 'entry'
  | 'houseEntrance'
  | 'wheelchair'
  | 'toilet'
  | 'toiletAccessible'
  | 'cableBridge'
  | 'fireplace'
  | 'gas';

/** A sign attached to a footprint: it moves, is copied and deleted with it (schema 8). */
export interface SymbolAttachment {
  footprintId: string;
  /** Position in the footprint's local frame (metres). */
  local: Vec2;
}

export interface SafetySymbol {
  id: string;
  type: 'symbol';
  kind: SafetySymbolKind;
  /** World position of a free sign; absent while attached. */
  position?: Vec2;
  /** Extinguishers snapped to a stand tent, stage, pitch or zone. */
  attached?: SymbolAttachment;
  /** Free note, e.g. "6 kg" or "2 × 11 kg". */
  note: string;
}

/** Bemaßung: distance between two points with its length. */
export interface DimensionLine {
  id: string;
  type: 'dimension';
  from: Vec2;
  to: Vec2;
}

/** Text size class of a plan label: street names, house numbers, small notes. */
export type PlanLabelSize = 'street' | 'number' | 'note';

export interface PlanLabel {
  id: string;
  type: 'label';
  position: Vec2;
  text: string;
  size: PlanLabelSize;
  /** Radians, counter-clockwise. */
  rotation: number;
}

/**
 * Begrenzung ohne Zaun: an outline of the site where no fence stands. It appears on the permit
 * plans like an outer fence, without the element raster and without material (schema 8).
 */
export interface BoundaryLine {
  id: string;
  type: 'boundary';
  /** At least two points. */
  points: Vec2[];
}

export type SafetyObject = SafetyArea | SafetyExit | SafetySymbol | DimensionLine | PlanLabel | BoundaryLine;
