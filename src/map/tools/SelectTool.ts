import { NETWORK, snapRadiusMetres } from '../../domain/config';
import { cableHandles, hitNetwork } from '../../domain/network/hit';
import { networkIndex } from '../../domain/network/graph';
import { chainOf, fenceIndex } from '../../domain/fences/chains';
import { dragFreeEnd, dragKink, transformRuns, withGeometry, type RunGeometry } from '../../domain/fences/editing';
import { runEnd, runLength } from '../../domain/fences/geometry';
import { fencesCrossingShape } from '../../domain/fences/crossings';
import { fenceHandles, hitFence, hitHandle, runMidpoint, snapToFence, type FenceHandle } from '../../domain/fences/hit';
import { overlaps } from '../../domain/geometry/polygons';
import { add, bbox, degToRad, distance, length, rotate, sub } from '../../domain/geometry/vec';
import { hitFootprints, projectShapeIndex, shapePolygon, type Shape } from '../../domain/footprints/shapes';
import { hasLockedPosition } from '../../domain/stands/grouping';
import { centroidOf, snapRotationDelta, snapShapes, transformShapes } from '../../domain/stands/snapping';
import { localToWorld } from '../../domain/geometry/rect';
import { attachAt, isAttachable, symbolPosition } from '../../domain/safety/attach';
import {
  hitSafety,
  movesFreely,
  rotateSafety,
  safetyAnchor,
  safetyMidpoints,
  safetyPoints,
  safetyVertices,
  translateSafety,
  withVertices,
} from '../../domain/safety/geometry';
import type { FenceRun, Footprint, Placement, Project, SafetyObject, SafetySymbol, Vec2 } from '../../domain/types';
import { isSimpleRing, isZoneKind, outlineWorld } from '../../domain/zones/zones';
import { deleteSelection, duplicateSelection, setFenceGeometry, setNetworkGeometry, setZoneOutline, transformSelection, type NetworkGeometry } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import {
  sameTarget,
  selectedFenceRunIds,
  selectedFootprintIds,
  selectedNodeIds,
  selectedSafetyIds,
  selectedSegmentIds,
  targetForFootprint,
  useSelection,
  type Target,
} from '../../store/selection';
import { formatFixed } from '../../ui/names';
import { cableVertexAt, hasNetwork, networkOriginals, networkPreview, translated, type NetworkOriginals } from './networkSelect';
import { ROTATE_STEP } from './PlaceTool';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

/** Pointer travel (px) before a press becomes a drag. */
const DRAG_THRESHOLD_PX = 3;
/** Distance (px) of the rotation handle beyond the selection, and its hit radius. */
const HANDLE_OFFSET_PX = 28;
const HANDLE_HIT_PX = 10;
/** A click this close (px) to a fence line hits the fence. */
const FENCE_HIT_PX = 7;
/** Shift while dragging fence ends: direction in 15° steps. */
const FENCE_ANGLE_STEP = degToRad(15);

type State =
  | { kind: 'idle' }
  | {
      kind: 'pressed';
      start: Vec2;
      originals: Shape[];
      fenceOriginals: FenceRun[];
      moved: Shape[] | null;
      fencesMoved: Map<string, RunGeometry> | null;
      netOriginals: NetworkOriginals;
      netMoved: NetworkGeometry | null;
      /** Selected safety objects that move; attached signs are lifted off as free ones. */
      safetyOriginals: SafetyObject[];
      safetyMoved: SafetyObject[] | null;
      /** Signs attached to moving footprints: they follow (preview only, they stay attached). */
      attachedFollow: SafetySymbol[];
      followMoved: SafetyObject[] | null;
      resolution: number;
      lines: [Vec2, Vec2][];
      /** The selection contains a stand with position lock: it does not move. */
      locked: boolean;
      /** Selection after a click without drag (an element of a selected fence, or removal). */
      onClick?: Target[];
    }
  | {
      kind: 'rotating';
      pivot: Vec2;
      startAngle: number;
      originals: Shape[];
      rotated: Shape[];
      fenceOriginals: FenceRun[];
      fencesRotated: Map<string, RunGeometry> | null;
    }
  | {
      kind: 'fenceHandle';
      handle: FenceHandle;
      changes: Map<string, RunGeometry> | null;
      start: Vec2;
      pointer: Vec2;
      /** A press without drag selects the element under the handle. */
      onClick?: Target;
    }
  | { kind: 'box'; start: Vec2; end: Vec2 }
  | { kind: 'cableVertex'; segmentId: string; index: number; vertices: Vec2[]; start: Vec2; moved: boolean }
  | { kind: 'safetyVertex'; original: SafetyObject; index: number; vertices: Vec2[]; start: Vec2; moved: boolean }
  | { kind: 'zoneVertex'; footprintId: string; index: number; vertices: Vec2[]; start: Vec2; moved: boolean };

const project = () => useProjectStore.getState().project;
const targets = () => useSelection.getState().targets;
const readOnly = () => useProjectStore.getState().readOnly;
/**
 * Network object under the pointer. A consumer anchored in a tent or pitch under the pointer
 * (e.g. the food-truck consumer in the pitch centre) only counts once that footprint is selected:
 * the first click selects the footprint, the next one the consumer.
 */
function netHit(p: Project, e: ToolPointer) {
  const under = new Set(hitFootprints(p, e.coordinate));
  const selected = new Set(selectedFootprintIds(p, targets()));
  const ignore = new Set<string>();
  for (const n of p.nodes) {
    if (n.type !== 'consumer' || !n.anchor) continue;
    if (under.has(n.anchor.footprintId) && !selected.has(n.anchor.footprintId)) ignore.add(n.id);
  }
  return hitNetwork(p, e.coordinate, NETWORK.hitPx * e.resolution, ignore);
}
const netTarget = (h: NonNullable<ReturnType<typeof hitNetwork>>): Target =>
  h.kind === 'node' ? { type: 'node', id: h.nodeId } : { type: 'segment', id: h.segmentId };

/** Safety object under the pointer (areas on their outline or name only). */
function safetyHit(p: Project, e: ToolPointer): Target | null {
  const id = hitSafety(p, e.coordinate, e.resolution);
  return id ? { type: 'safety', id } : null;
}

function selectedSafety(p: Project): SafetyObject[] {
  const ids = new Set(selectedSafetyIds(targets()));
  return p.safety.filter((o) => ids.has(o.id));
}

/** An attached sign as a free one at its current place (to drag it off or along its footprint). */
function lift(p: Project, o: SafetyObject): SafetyObject | null {
  if (o.type !== 'symbol' || !o.attached) return o;
  const at = symbolPosition(p, o);
  if (!at) return null;
  const { attached: _attached, ...free } = o;
  void _attached;
  return { ...free, position: at };
}

/** Safety objects a drag moves: free ones, plus attached signs whose footprint stays. */
function movingSafety(p: Project, footprintIds: ReadonlySet<string>): SafetyObject[] {
  return selectedSafety(p)
    .filter((o) => movesFreely(o) || (o.type === 'symbol' && o.attached && !footprintIds.has(o.attached.footprintId)))
    .map((o) => lift(p, o))
    .filter((o): o is SafetyObject => !!o);
}

/** A dragged extinguisher snaps to the stand, stage, pitch or zone it is dropped at. */
function resnap(p: Project, o: SafetyObject, resolution: number): SafetyObject {
  if (o.type !== 'symbol' || !isAttachable(o.kind) || !o.position) return o;
  const snap = attachAt(p, o.position, snapRadiusMetres(resolution));
  if (!snap) return o;
  const { position: _position, ...rest } = o;
  void _position;
  return { ...rest, attached: snap.attachment };
}

/** The one selected area, route or dimension (for vertex handles). */
function singleShaped(p: Project): SafetyObject | null {
  const t = targets();
  if (t.length !== 1 || t[0]!.type !== 'safety') return null;
  const o = p.safety.find((x) => x.id === t[0]!.id);
  return o && safetyVertices(o).length > 0 ? o : null;
}

/** The one selected zone (selected as its stand or as the area), unless its position is locked. */
function singleZone(p: Project): Footprint | null {
  const t = targets();
  if (t.length !== 1) return null;
  const target = t[0]!;
  let id: string | undefined;
  if (target.type === 'footprint') id = target.id;
  else if (target.type === 'stand') {
    const stand = p.stands.find((s) => s.id === target.id);
    if (stand && !stand.locked && stand.footprintIds.length === 1) id = stand.footprintIds[0];
  }
  const fp = id ? p.footprints.find((f) => f.id === id) : undefined;
  if (!fp || !isZoneKind(fp.kind) || !fp.outline || fp.outline.length < 3) return null;
  return hasLockedPosition(p, [fp.id]) ? null : fp;
}

/** Edge midpoints of a closed polygon, with the index a new corner gets. */
function ringMidpoints(points: Vec2[]): { at: Vec2; index: number }[] {
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length]!;
    return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], index: i + 1 };
  });
}

/** The one selected cable (for vertex handles), if exactly one cable is selected. */
function singleCable(): string | null {
  const t = targets();
  return t.length === 1 && t[0]!.type === 'segment' ? t[0]!.id : null;
}

function selectedShapes(p: Project): Shape[] {
  const index = projectShapeIndex(p);
  return selectedFootprintIds(p, targets())
    .map((id) => index.byId.get(id))
    .filter((s): s is Shape => !!s);
}

/** Runs of all selected fence chains (an element selection counts as its chain for moving). */
/** Selection contains a locked stand or a locked fence chain: no moving or rotating. */
function selectionLocked(p: Project): boolean {
  return hasLockedPosition(p, selectedFootprintIds(p, targets())) || selectedRuns(p, true).some((r) => r.locked);
}

function selectedRuns(p: Project, withElements = false): FenceRun[] {
  const ids = selectedFenceRunIds(p, targets());
  if (withElements) {
    for (const t of targets()) {
      if (t.type === 'fenceElement') for (const id of chainOf(p, t.id)?.runIds ?? []) ids.add(id);
    }
  }
  return p.fences.filter((r) => ids.has(r.id));
}

/** Runs addressed by Delete: whole chains, and the run of a selected element. */
function runsToDelete(p: Project): string[] {
  const ids = selectedFenceRunIds(p, targets());
  for (const t of targets()) if (t.type === 'fenceElement') ids.add(t.id);
  return [...ids];
}

const toPlacements = (shapes: Shape[]) => new Map<string, Placement>(shapes.map((s) => [s.id, s.placement]));

/** One target per chain for the given runs. */
export function fenceTargets(p: Project, runIds: string[]): Target[] {
  const chains = new Set<string>();
  const out: Target[] = [];
  for (const id of runIds) {
    const chain = chainOf(p, id);
    if (!chain || chains.has(chain.id)) continue;
    chains.add(chain.id);
    out.push({ type: 'fence', id: chain.id });
  }
  return out;
}

/** The selected target that covers the chain of `runId`, if any. */
function chainTargetIn(p: Project, list: Target[], runId: string): Target | undefined {
  const chain = chainOf(p, runId);
  return list.find((t) => t.type === 'fence' && chain?.runIds.includes(t.id));
}

/** Shift, Ctrl or the "Mehrfachauswahl" mode: clicks add to the selection. */
const additive = (e: ToolPointer) => e.shift || e.ctrl || useSelection.getState().multi;

/**
 * Selecting, moving and rotating plan objects and fences.
 * idle --down on object--> pressed --drag--> (moving with snapping) --up--> idle (one undo step)
 * idle --down on rotation handle--> rotating --up--> idle
 * idle --down on fence end or kink--> fenceHandle --up--> idle
 * idle --additive down on empty map--> box --up--> idle (selection extended)
 * A click on a tent of a stand selects the stand, a double click the single tent. A click on a
 * fence selects its chain, a further click (or a double click) one element.
 */
export class SelectTool implements Tool {
  readonly name = 'select';
  private state: State = { kind: 'idle' };
  private readonly env: ToolEnv;
  /** Resolution of the last corner drag, for merging a corner into its neighbour. */
  private zoneResolution = 1;

  constructor(env: ToolEnv) {
    this.env = env;
  }

  hint() {
    switch (this.state.kind) {
      case 'pressed':
        return 'Ziehen verschiebt · Alt: ohne Fangen · Esc bricht ab';
      case 'rotating':
        return 'Ziehen dreht · Umschalt: 15°-Schritte · Alt: ohne Fangen';
      case 'fenceHandle':
        return 'Ziehen ändert Richtung und Elementzahl · Umschalt: 15°-Schritte · Esc bricht ab';
      case 'box':
        return 'Rahmen aufziehen wählt aus';
      case 'cableVertex':
        return 'Ziehen verschiebt den Stützpunkt · Esc bricht ab';
      case 'safetyVertex':
        return 'Ziehen verschiebt den Punkt · Esc bricht ab';
      case 'zoneVertex':
        return 'Ziehen verschiebt die Ecke · auf die Nachbarecke ziehen entfernt sie · Esc bricht ab';
    }
    const t = targets();
    const multi = useSelection.getState().multi;
    // Idle selection or view mode: nothing to say; the toolbar tooltips explain the basics.
    if (readOnly()) return '';
    if (t.length === 0) {
      return multi ? 'Mehrfachauswahl: Klick fügt hinzu oder entfernt · Ziehen auf freier Fläche wählt per Rahmen' : '';
    }
    const pr = project();
    const locked = !!pr && selectionLocked(pr);
    if (locked && t.every((x) => x.type === 'fence' || x.type === 'fenceElement')) {
      return 'Lage gesperrt: Verschieben, Drehen und Ziehen an Enden sind aus · Entf löscht';
    }
    if (t.every((x) => x.type === 'fence')) {
      return 'Ziehen verschiebt · Enden und Knicke ziehen ändert den Zaun · Klick auf ein Element wählt es · Entf löscht';
    }
    if (t.length === 1 && t[0]!.type === 'fenceElement') return 'Element: Eigenschaften rechts · Entf löscht den Abschnitt';
    if (t.length === 1 && t[0]!.type === 'segment') return 'Leitung: Stützpunkte ziehen · Punkte auf Kanten ziehen fügt Stützpunkte ein · Entf löscht';
    if (t.length === 1 && t[0]!.type === 'node') return 'Ziehen verschiebt · der Weg zur Einspeisung ist hervorgehoben · Entf löscht';
    if (t.every((x) => x.type === 'safety')) {
      return pr && singleShaped(pr)
        ? 'Ziehen verschiebt · Punkte ziehen ändert die Form, Punkte auf den Kanten fügen Ecken ein · Entf löscht · Strg+D dupliziert'
        : 'Ziehen verschiebt · R dreht 15° · Entf löscht · Strg+D dupliziert';
    }
    if (locked) {
      return 'Position gesperrt: Verschieben und Drehen sind aus · Entf löscht · Strg+D dupliziert';
    }
    if (pr && singleZone(pr)) return 'Ziehen verschiebt · Ecken ziehen ändert die Form, Punkte auf den Kanten fügen Ecken ein · R dreht 15° · Entf löscht';
    return 'Ziehen verschiebt · Griff dreht · R dreht 15° · Entf löscht · Strg+D dupliziert · Doppelklick wählt ein Zelt';
  }

  cursor(e: ToolPointer) {
    const p = project();
    if (!p) return '';
    if (this.state.kind === 'rotating' || this.state.kind === 'fenceHandle') return 'grabbing';
    if (this.state.kind === 'safetyVertex' || this.state.kind === 'zoneVertex') return 'grabbing';
    if (this.onHandle(p, e) || this.fenceHandleAt(p, e) || this.cableVertex(p, e) || this.safetyVertex(p, e) || this.zoneVertex(p, e)) return 'grab';
    const nh = netHit(p, e);
    if (nh) return readOnly() || nh.kind === 'segment' ? 'pointer' : 'move';
    if (safetyHit(p, e)) return readOnly() ? 'pointer' : 'move';
    if (hitFence(p, e.coordinate, FENCE_HIT_PX * e.resolution)) return 'pointer';
    const hit = hitFootprints(p, e.coordinate)[0];
    if (!hit) return '';
    return readOnly() || hasLockedPosition(p, [hit]) ? 'pointer' : 'move';
  }

  /** Rotation handle above the selection, or null without selection or with a locked stand. */
  private handle(p: Project, resolution: number): { at: Vec2; pivot: Vec2 } | null {
    const shapes = selectedShapes(p);
    const runs = selectedRuns(p);
    if (shapes.length === 0 && runs.length === 0) return null;
    if (readOnly() || selectionLocked(p)) return null;
    const L = p.settings.fenceElementLength;
    const fencePoints = runs.flatMap((r) => [r.start, runEnd(r, L)]);
    const pivot = shapes.length ? centroidOf(shapes) : centre(fencePoints);
    const points = [...shapes.flatMap((s) => s.corners), ...fencePoints];
    const radius = Math.max(...points.map((c) => distance(c, pivot)));
    const t = targets();
    let rotation = 0;
    if (shapes.length) {
      const standId = t.length === 1 && t[0]!.type === 'stand' ? t[0]!.id : undefined;
      const refId = standId ? p.stands.find((s) => s.id === standId)?.referenceFootprintId : shapes[0]!.id;
      rotation = (shapes.find((s) => s.id === refId) ?? shapes[0]!).placement.rotation;
    }
    const at = add(pivot, rotate([0, radius + HANDLE_OFFSET_PX * resolution], rotation));
    return { at, pivot };
  }

  private onHandle(p: Project, e: ToolPointer) {
    const h = this.handle(p, e.resolution);
    return !!h && distance(h.at, e.coordinate) <= HANDLE_HIT_PX * e.resolution;
  }

  /** Ends and kinks of the selected fence chains (also of the chain of a selected element). */
  private fenceHandles(p: Project): FenceHandle[] {
    if (readOnly()) return [];
    const ids = new Set(selectedRuns(p, true).filter((r) => !r.locked).map((r) => r.id));
    return ids.size ? fenceHandles(p, ids) : [];
  }

  private fenceHandleAt(p: Project, e: ToolPointer): FenceHandle | null {
    return hitHandle(this.fenceHandles(p), e.coordinate, HANDLE_HIT_PX * e.resolution);
  }

  /** Vertex or midpoint handle of the selected cable under the pointer. */
  private cableVertex(p: Project, e: ToolPointer) {
    const id = singleCable();
    if (!id || readOnly()) return null;
    const h = cableVertexAt(p, id, e.coordinate, e.resolution);
    return h ? { id, ...h } : null;
  }

  /** Corner or edge midpoint of the selected area, route or dimension under the pointer. */
  private safetyVertex(p: Project, e: ToolPointer): { o: SafetyObject; index: number; insert: boolean } | null {
    if (readOnly()) return null;
    const o = singleShaped(p);
    if (!o) return null;
    const r = NETWORK.hitPx * e.resolution;
    const vi = safetyVertices(o).findIndex((v) => distance(v, e.coordinate) <= r);
    if (vi >= 0) return { o, index: vi, insert: false };
    const mid = safetyMidpoints(o).find((m) => distance(m.at, e.coordinate) <= r);
    return mid ? { o, index: mid.index, insert: true } : null;
  }

  /** Corner or edge midpoint of the selected zone under the pointer. */
  private zoneVertex(p: Project, e: ToolPointer): { fp: Footprint; index: number; insert: boolean } | null {
    if (readOnly()) return null;
    const fp = singleZone(p);
    if (!fp) return null;
    const r = NETWORK.hitPx * e.resolution;
    const corners = outlineWorld(fp);
    const vi = corners.findIndex((v) => distance(v, e.coordinate) <= r);
    if (vi >= 0) return { fp, index: vi, insert: false };
    const mid = ringMidpoints(corners).find((m) => distance(m.at, e.coordinate) <= r);
    return mid ? { fp, index: mid.index, insert: true } : null;
  }

  down(e: ToolPointer): boolean {
    const p = project();
    if (!p) return false;

    const h = this.handle(p, e.resolution);
    if (h && distance(h.at, e.coordinate) <= HANDLE_HIT_PX * e.resolution) {
      const originals = selectedShapes(p);
      const v = sub(e.coordinate, h.pivot);
      this.state = {
        kind: 'rotating',
        pivot: h.pivot,
        startAngle: Math.atan2(v[1], v[0]),
        originals,
        rotated: originals,
        fenceOriginals: selectedRuns(p),
        fencesRotated: null,
      };
      return true;
    }

    const cv = this.cableVertex(p, e);
    if (cv) {
      const seg = networkIndex(p).segments.get(cv.id)!;
      const vertices = seg.vertices.map((v): Vec2 => [v[0], v[1]]);
      if (cv.insert) vertices.splice(cv.index, 0, [e.coordinate[0], e.coordinate[1]]);
      this.state = { kind: 'cableVertex', segmentId: cv.id, index: cv.index, vertices, start: e.coordinate, moved: cv.insert };
      return true;
    }

    const zv = this.zoneVertex(p, e);
    if (zv) {
      const vertices = outlineWorld(zv.fp);
      if (zv.insert) vertices.splice(zv.index, 0, [e.coordinate[0], e.coordinate[1]]);
      this.state = { kind: 'zoneVertex', footprintId: zv.fp.id, index: zv.index, vertices, start: e.coordinate, moved: zv.insert };
      return true;
    }

    const sv = this.safetyVertex(p, e);
    if (sv) {
      const vertices = safetyVertices(sv.o).map((v): Vec2 => [v[0], v[1]]);
      if (sv.insert) vertices.splice(sv.index, 0, [e.coordinate[0], e.coordinate[1]]);
      this.state = { kind: 'safetyVertex', original: sv.o, index: sv.index, vertices, start: e.coordinate, moved: sv.insert };
      return true;
    }

    const fh = this.fenceHandleAt(p, e);
    if (fh) {
      const under = hitFence(p, e.coordinate, HANDLE_HIT_PX * e.resolution);
      this.state = {
        kind: 'fenceHandle',
        handle: fh,
        changes: null,
        start: e.coordinate,
        pointer: e.coordinate,
        ...(under && !additive(e)
          ? { onClick: { type: 'fenceElement', id: under.runId, index: under.elementIndex, side: under.side } as const }
          : {}),
      };
      return true;
    }

    const current = targets();
    const nh = netHit(p, e);
    const sh = nh ? null : safetyHit(p, e);
    const fenceHit = nh || sh ? null : hitFence(p, e.coordinate, FENCE_HIT_PX * e.resolution);
    const fpHit = nh || sh || fenceHit ? undefined : hitFootprints(p, e.coordinate)[0];
    let onClick: Target[] | undefined;

    if (nh || sh) {
      const target = nh ? netTarget(nh) : sh!;
      const isSelected = current.some((t) => sameTarget(t, target));
      if (additive(e)) {
        if (isSelected) onClick = current.filter((t) => !sameTarget(t, target));
        else useSelection.getState().set([...current, target]);
      } else if (!isSelected) {
        useSelection.getState().set([target]);
      }
    } else if (fenceHit) {
      const chainTarget: Target = { type: 'fence', id: chainOf(p, fenceHit.runId)!.id };
      const element: Target = { type: 'fenceElement', id: fenceHit.runId, index: fenceHit.elementIndex, side: fenceHit.side };
      const selectedChain = chainTargetIn(p, current, fenceHit.runId);
      const chainIds = new Set(chainOf(p, fenceHit.runId)?.runIds);
      const elementOfChain = current.some((t) => t.type === 'fenceElement' && chainIds.has(t.id));
      if (additive(e)) {
        if (selectedChain) onClick = current.filter((t) => t !== selectedChain);
        else useSelection.getState().set([...current, chainTarget]);
      } else if (selectedChain || elementOfChain) {
        // Second click on a selected fence: pick the element (unless the press becomes a drag).
        onClick = [element];
      } else {
        useSelection.getState().set([chainTarget]);
      }
    } else if (fpHit) {
      const tentTarget: Target = { type: 'footprint', id: fpHit };
      const target = current.some((t) => sameTarget(t, tentTarget)) ? tentTarget : targetForFootprint(p, fpHit);
      const isSelected = selectedFootprintIds(p, current).includes(fpHit);
      if (additive(e)) {
        if (current.some((t) => sameTarget(t, target))) onClick = current.filter((t) => !sameTarget(t, target));
        else useSelection.getState().set([...current, target]);
      } else if (!isSelected) {
        useSelection.getState().set([target]);
      }
    } else {
      if (additive(e)) {
        this.state = { kind: 'box', start: e.coordinate, end: e.coordinate };
        return true;
      }
      return false;
    }

    this.state = {
      kind: 'pressed',
      start: e.coordinate,
      originals: selectedShapes(p),
      fenceOriginals: selectedRuns(p, true),
      moved: null,
      fencesMoved: null,
      netOriginals: networkOriginals(p, targets()),
      netMoved: null,
      safetyOriginals: movingSafety(p, new Set(selectedShapes(p).map((x) => x.id))),
      safetyMoved: null,
      attachedFollow: attachedTo(p, new Set(selectedShapes(p).map((x) => x.id))),
      followMoved: null,
      resolution: e.resolution,
      lines: [],
      locked: readOnly() || selectionLocked(p),
      ...(onClick ? { onClick } : {}),
    };
    this.env.render();
    return true;
  }

  drag(e: ToolPointer) {
    const p = project();
    if (!p) return;
    const s = this.state;
    if (s.kind === 'pressed') {
      if (s.locked) return;
      const delta = sub(e.coordinate, s.start);
      if (!s.moved && !s.fencesMoved && !s.netMoved && !s.safetyMoved && length(delta) < DRAG_THRESHOLD_PX * e.resolution) return;
      const raw = transformShapes(s.originals, [0, 0], 0, delta);
      let offset = delta;
      if (e.alt || raw.length === 0) {
        s.moved = raw;
        s.lines = [];
      } else {
        const r = snapShapes({
          moving: raw,
          index: projectShapeIndex(p),
          radius: snapRadiusMetres(e.resolution),
          allowRotation: raw.length === 1 && s.fenceOriginals.length === 0,
        });
        s.moved = r.shapes;
        s.lines = r.lines;
        offset = sub(r.shapes[0]!.placement.center, s.originals[0]!.placement.center);
      }
      s.fencesMoved = transformRuns(s.fenceOriginals, [0, 0], 0, offset);
      if (hasNetwork(s.netOriginals)) s.netMoved = translated(s.netOriginals, offset);
      if (s.safetyOriginals.length) s.safetyMoved = s.safetyOriginals.map((o) => translateSafety(o, offset));
      if (s.attachedFollow.length) s.followMoved = followed(s.attachedFollow, s.moved);
      s.resolution = e.resolution;
    } else if (s.kind === 'cableVertex' || s.kind === 'safetyVertex' || s.kind === 'zoneVertex') {
      if (!s.moved && distance(e.coordinate, s.start) < DRAG_THRESHOLD_PX * e.resolution) return;
      s.moved = true;
      const fenceSnap = s.kind === 'safetyVertex' && s.original.type === 'boundary' && !e.alt ? snapToFence(p, e.coordinate, snapRadiusMetres(e.resolution)) : null;
      s.vertices[s.index] = fenceSnap ?? [e.coordinate[0], e.coordinate[1]];
      if (s.kind === 'zoneVertex') this.zoneResolution = e.resolution;
    } else if (s.kind === 'rotating') {
      const v = sub(e.coordinate, s.pivot);
      let angle = Math.atan2(v[1], v[0]) - s.startAngle;
      if (e.shift) {
        angle = Math.round(angle / ROTATE_STEP) * ROTATE_STEP;
      } else if (!e.alt && s.originals.length === 1 && s.fenceOriginals.length === 0) {
        const rotated = transformShapes(s.originals, s.pivot, angle, [0, 0]);
        const radius = snapRadiusMetres(e.resolution);
        const neighbours = projectShapeIndex(p)
          .search(rotated[0]!.bbox, radius)
          .filter((n) => n.id !== rotated[0]!.id);
        angle += snapRotationDelta(rotated[0]!, neighbours, radius);
      }
      s.rotated = transformShapes(s.originals, s.pivot, angle, [0, 0]);
      s.fencesRotated = transformRuns(s.fenceOriginals, s.pivot, angle, [0, 0]);
    } else if (s.kind === 'fenceHandle') {
      const L = p.settings.fenceElementLength;
      const step = e.shift ? FENCE_ANGLE_STEP : undefined;
      const { byId } = fenceIndex(p);
      const h = s.handle;
      if (!s.changes && distance(e.coordinate, s.start) < DRAG_THRESHOLD_PX * e.resolution) return;
      s.pointer = e.coordinate;
      if (h.kind === 'end') {
        const run = byId.get(h.runId);
        if (run) s.changes = new Map([[run.id, dragFreeEnd(run, h.side, e.coordinate, L, step)]]);
      } else {
        const prev = byId.get(h.prevId);
        const next = byId.get(h.nextId);
        if (prev && next) s.changes = dragKink(prev, next, e.coordinate, L, step);
      }
    } else if (s.kind === 'box') {
      s.end = e.coordinate;
    } else {
      return;
    }
    this.env.render();
  }

  up(_e?: ToolPointer) {
    const p = project();
    const s = this.state;
    this.state = { kind: 'idle' };
    if (!p) return;
    if (s.kind === 'cableVertex') {
      if (s.moved) setNetworkGeometry({ nodes: new Map(), segments: new Map([[s.segmentId, s.vertices]]) }, 'Leitung ändern');
    } else if (s.kind === 'safetyVertex') {
      if (s.moved) transformSelection(new Map(), new Map(), 'Form ändern', undefined, new Map([[s.original.id, withVertices(s.original, s.vertices)]]));
    } else if (s.kind === 'zoneVertex') {
      if (s.moved) setZoneOutline(s.footprintId, dropMergedCorner(s.vertices, s.index, NETWORK.hitPx * this.zoneResolution));
    } else if (s.kind === 'pressed') {
      if (s.moved || s.fencesMoved || s.netMoved || s.safetyMoved) {
        const safety = s.safetyMoved ? new Map(s.safetyMoved.map((o) => [o.id, resnap(p, o, s.resolution)])) : undefined;
        transformSelection(toPlacements(s.moved ?? []), s.fencesMoved ?? new Map(), 'Verschieben', s.netMoved ?? undefined, safety);
        if (s.moved?.length === 1 && s.fenceOriginals.length === 0 && !s.netMoved && !s.safetyMoved) this.env.suggestAttach(s.moved[0]!.id);
      } else if (s.onClick) {
        useSelection.getState().set(s.onClick);
      }
    } else if (s.kind === 'rotating' && (s.rotated !== s.originals || s.fencesRotated)) {
      transformSelection(toPlacements(s.rotated), s.fencesRotated ?? new Map(), 'Drehen');
    } else if (s.kind === 'fenceHandle') {
      if (s.changes) setFenceGeometry(s.changes, 'Zaun ändern');
      else if (s.onClick) useSelection.getState().set([s.onClick]);
    } else if (s.kind === 'box') {
      const [x0, y0, x1, y1] = bbox([s.start, s.end]);
      const inBox = ([x, y]: Vec2) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
      const inside = p.footprints.filter((f) => inBox(f.placement.center));
      const L = p.settings.fenceElementLength;
      const runs = p.fences.filter((r) => inBox(runMidpoint(r, L))).map((r) => r.id);
      const fences = fenceTargets(p, runs).filter((t) => !chainTargetIn(p, targets(), t.id));
      const nodes = [...networkIndex(p).positions].filter(([, at]) => inBox(at)).map(([id]): Target => ({ type: 'node', id }));
      const safety = p.safety
        .filter((o) => {
          const at = safetyAnchor(p, o);
          return !!at && inBox(at);
        })
        .map((o): Target => ({ type: 'safety', id: o.id }));
      useSelection.getState().set([...targets(), ...inside.map((f) => targetForFootprint(p, f.id)), ...fences, ...nodes, ...safety]);
    }
    this.env.render();
  }

  move() {}

  click(e: ToolPointer) {
    const p = project();
    if (!p || additive(e)) return;
    const empty =
      !netHit(p, e) &&
      !safetyHit(p, e) &&
      !this.safetyVertex(p, e) &&
      !this.cableVertex(p, e) &&
      hitFootprints(p, e.coordinate).length === 0 &&
      !hitFence(p, e.coordinate, FENCE_HIT_PX * e.resolution) &&
      !this.onHandle(p, e) &&
      !this.fenceHandleAt(p, e);
    if (empty) {
      useSelection.getState().clear();
      this.env.render();
    }
  }

  dblclick(e: ToolPointer) {
    const p = project();
    if (!p) return false;
    // Adding to the selection: both clicks already toggled; keep the selection (and do not zoom).
    if (additive(e)) return true;
    const nh = netHit(p, e);
    if (nh) {
      useSelection.getState().set([netTarget(nh)]);
      this.env.render();
      return true;
    }
    const sh = safetyHit(p, e);
    if (sh) {
      useSelection.getState().set([sh]);
      this.env.render();
      return true;
    }
    const fence = hitFence(p, e.coordinate, FENCE_HIT_PX * e.resolution);
    if (fence) {
      useSelection.getState().set([{ type: 'fenceElement', id: fence.runId, index: fence.elementIndex, side: fence.side }]);
      this.env.render();
      return true;
    }
    const hit = hitFootprints(p, e.coordinate)[0];
    if (!hit) return false;
    useSelection.getState().set([{ type: 'footprint', id: hit }]);
    this.env.render();
    return true;
  }

  key(e: ToolKey) {
    const p = project();
    if (!p) return false;
    const ids = selectedFootprintIds(p, targets());
    const runIds = runsToDelete(p);
    const k = e.key.toLowerCase();

    if (e.key === 'Escape') {
      if (this.state.kind !== 'idle') this.cancel();
      else useSelection.getState().clear();
      this.env.render();
      return true;
    }
    const nodeIds = selectedNodeIds(targets());
    const segmentIds = selectedSegmentIds(targets());
    const safetyIds = selectedSafetyIds(targets());
    if (ids.length === 0 && runIds.length === 0 && nodeIds.length === 0 && segmentIds.length === 0 && safetyIds.length === 0) return false;
    if (readOnly()) return false;

    if (e.key === 'Delete' || e.key === 'Backspace') {
      deleteSelection(ids, runIds, nodeIds, segmentIds, safetyIds);
      this.env.render();
      return true;
    }
    const shapes = selectedShapes(p);
    const runs = selectedRuns(p);
    const safety = selectedSafety(p);
    if (shapes.length === 0 && runs.length === 0 && safety.length === 0) return false;
    const L = p.settings.fenceElementLength;
    if (k === 'r' && !e.ctrl) {
      if (selectionLocked(p)) return true;
      const pivot = shapes.length
        ? centroidOf(shapes)
        : runs.length
          ? centre(runs.flatMap((r) => [r.start, runEnd(r, L)]))
          : centre(safety.flatMap((o) => safetyPoints(p, o)));
      const angle = e.shift ? -ROTATE_STEP : ROTATE_STEP;
      transformSelection(
        toPlacements(transformShapes(shapes, pivot, angle, [0, 0])),
        transformRuns(runs, pivot, angle, [0, 0]),
        'Drehen',
        undefined,
        new Map(safety.map((o) => [o.id, rotateSafety(o, pivot, angle)])),
      );
      this.env.render();
      return true;
    }
    if (k === 'd' && e.ctrl) {
      const [x0, , x1] = bbox([
        ...shapes.flatMap((s) => s.corners),
        ...runs.flatMap((r) => [r.start, runEnd(r, L)]),
        ...safety.flatMap((o) => safetyPoints(p, o)),
      ]);
      const copies = duplicateSelection(
        shapes.map((s) => s.id),
        runs.map((r) => r.id),
        [Math.max(x1 - x0, 1) + 1, 0],
        safety.map((o) => o.id),
      );
      const after = project();
      if (after) {
        useSelection.getState().set([
          ...copies.footprints.map((id) => targetForFootprint(after, id)),
          ...fenceTargets(after, copies.fences),
          ...copies.safety.map((id): Target => ({ type: 'safety', id })),
        ]);
      }
      this.env.render();
      return true;
    }
    return false;
  }

  leave() {}

  cancel() {
    this.state = { kind: 'idle' };
  }

  preview(resolution: number): Preview {
    const pv = emptyPreview();
    const p = project();
    if (!p) return pv;
    const s = this.state;
    const L = p.settings.fenceElementLength;
    const index = projectShapeIndex(p);
    const conflictRects = (shapes: Shape[]) => {
      const ids = new Set(shapes.map((x) => x.id));
      return shapes.map((sh) => ({
        corners: sh.corners,
        conflict:
          index.search(sh.bbox).some((n) => !ids.has(n.id) && overlaps(shapePolygon(sh), shapePolygon(n))) ||
          fencesCrossingShape(sh, p.fences, L).length > 0,
      }));
    };
    const showFences = (originals: FenceRun[], changes: Map<string, RunGeometry> | null) => {
      if (!changes) return;
      pv.fences = { runs: withGeometry(originals, changes), elementLength: L };
      pv.fadedFenceIds = [...changes.keys()];
    };
    if (s.kind === 'pressed' && (s.moved || s.fencesMoved || s.netMoved || s.safetyMoved)) {
      pv.rects = conflictRects(s.moved ?? []);
      pv.lines = s.lines;
      pv.movingIds = (s.moved ?? []).map((x) => x.id);
      const safety = [...(s.safetyMoved ?? []), ...(s.followMoved ?? [])];
      if (safety.length) {
        pv.safety = safety;
        pv.movingIds.push(...safety.map((o) => o.id));
      }
      showFences(s.fenceOriginals, s.fencesMoved);
      if (s.netMoved) {
        const np = networkPreview(p, s.netMoved);
        pv.cables = np.cables.map((points) => ({ points }));
        pv.nodes = np.nodes;
        pv.movingIds.push(...np.faded);
      }
    } else if (s.kind === 'cableVertex') {
      const np = networkPreview(p, { nodes: new Map(), segments: new Map([[s.segmentId, s.vertices]]) });
      pv.cables = np.cables.map((points) => ({ points }));
      pv.movingIds = np.faded;
      pv.points = s.vertices.map((at, i) => ({ at, active: i === s.index }));
    } else if (s.kind === 'safetyVertex') {
      pv.safety = [withVertices(s.original, s.vertices)];
      pv.movingIds = [s.original.id];
      pv.points = s.vertices.map((at, i) => ({ at, active: i === s.index }));
    } else if (s.kind === 'zoneVertex') {
      const corners = dropMergedCorner(s.vertices, s.index, NETWORK.hitPx * this.zoneResolution);
      pv.rects = [{ corners, conflict: !isSimpleRing(corners) }];
      pv.movingIds = [s.footprintId];
      pv.points = s.vertices.map((at, i) => ({ at, active: i === s.index }));
    } else if (s.kind === 'rotating') {
      pv.rects = conflictRects(s.rotated);
      pv.movingIds = s.rotated.map((x) => x.id);
      pv.handle = { at: s.pivot, pivot: s.pivot };
      showFences(s.fenceOriginals, s.fencesRotated);
    } else if (s.kind === 'fenceHandle') {
      const { byId } = fenceIndex(p);
      const originals = [...(s.changes?.keys() ?? [])].map((id) => byId.get(id)!).filter(Boolean);
      showFences(originals, s.changes);
      if (s.changes) {
        const counts = [...s.changes.values()].map((g) => g.count);
        const total = counts.reduce((a, b) => a + b, 0);
        const lengths = [...s.changes.values()].reduce((a, g) => a + runLength(g.count, L), 0);
        const text =
          counts.length === 1
            ? `${total} ${total === 1 ? 'Element' : 'Elemente'} · ${formatFixed(lengths, 2)} m`
            : `${counts.join(' + ')} Elemente`;
        pv.texts = [{ at: s.pointer, text }];
      }
    } else if (s.kind === 'box') {
      pv.box = [s.start, s.end];
    } else {
      pv.handle = this.handle(p, resolution) ?? undefined;
      pv.points = this.fenceHandles(p).map((h) => ({ at: h.point }));
      const cable = singleCable();
      if (cable && !readOnly()) {
        const h = cableHandles(p, cable);
        pv.points.push(...h.vertices.map((at) => ({ at })));
        pv.midpoints = h.midpoints.map((m) => m.at);
      }
      const shaped = readOnly() ? null : singleShaped(p);
      if (shaped) {
        pv.points.push(...safetyVertices(shaped).map((at) => ({ at })));
        pv.midpoints.push(...safetyMidpoints(shaped).map((m) => m.at));
      }
      const zone = readOnly() ? null : singleZone(p);
      if (zone) {
        const corners = outlineWorld(zone);
        pv.points.push(...corners.map((at) => ({ at })));
        pv.midpoints.push(...ringMidpoints(corners).map((m) => m.at));
      }
    }
    return pv;
  }
}

/** A dragged corner dropped onto a neighbour merges with it (a zone keeps at least three corners). */
function dropMergedCorner(vertices: Vec2[], index: number, radius: number): Vec2[] {
  if (vertices.length <= 3) return vertices;
  const n = vertices.length;
  const v = vertices[index]!;
  const near = [vertices[(index + n - 1) % n]!, vertices[(index + 1) % n]!].some((w) => distance(v, w) <= radius);
  return near ? vertices.filter((_, i) => i !== index) : vertices;
}

/** Signs attached to any of these footprints. */
function attachedTo(p: Project, footprintIds: ReadonlySet<string>): SafetySymbol[] {
  return p.safety.filter((o): o is SafetySymbol => o.type === 'symbol' && !!o.attached && footprintIds.has(o.attached.footprintId));
}

/** Attached signs at the new places of their moving footprints, as free signs for the preview. */
function followed(signs: SafetySymbol[], moved: Shape[] | null): SafetyObject[] {
  const at = new Map((moved ?? []).map((x) => [x.id, x.placement]));
  return signs.flatMap((o) => {
    const pl = at.get(o.attached!.footprintId);
    if (!pl) return [];
    const { attached, ...free } = o;
    return [{ ...free, position: localToWorld(pl, attached!.local) }];
  });
}

function centre(points: Vec2[]): Vec2 {
  const [x0, y0, x1, y1] = bbox(points);
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}
