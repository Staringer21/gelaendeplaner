import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../domain/project';
import { DEG } from '../../domain/testUtils';
import type { Vec2 } from '../../domain/types';
import { joinStand, placeFootprint, renameStand, setStandLocked } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import { useSelection } from '../../store/selection';
import { useAttachSuggestion } from '../../store/suggestion';
import { fenceChains } from '../../domain/fences/chains';
import { fenceMaterial } from '../../domain/fences/material';
import { FenceTool } from './FenceTool';
import { PlaceTool } from './PlaceTool';
import { SafetyTool } from './SafetyTool';
import { SelectTool } from './SelectTool';
import type { Tool, ToolEnv, ToolPointer } from './types';

const RES = 0.05; // 12 px snap radius = 0.6 m
const ptr = (x: number, y: number, mods: Partial<ToolPointer> = {}): ToolPointer => ({
  coordinate: [x, y] as Vec2,
  resolution: RES,
  shift: false,
  ctrl: false,
  alt: false,
  ...mods,
});
const key = (k: string, mods: { shift?: boolean; ctrl?: boolean } = {}) => ({
  key: k,
  shift: !!mods.shift,
  ctrl: !!mods.ctrl,
  alt: false,
});

let toSelectCalls = 0;
const env: ToolEnv = {
  render: () => {},
  toSelect: () => toSelectCalls++,
  suggestAttach: (id) => useAttachSuggestion.getState().offer(id),
};

const p = () => useProjectStore.getState().project!;
const centers = () => p().footprints.map((f) => f.placement.center.map((v) => Math.round(v * 1000) / 1000));

beforeEach(() => {
  useProjectStore.getState().load(createEmptyProject('p', 'Test'));
  useSelection.getState().clear();
  useSelection.getState().setMulti(false);
  toSelectCalls = 0;
});

/** Click = down, up, click as OpenLayers delivers it. */
function click(tool: Tool, e: ToolPointer) {
  tool.down(e);
  tool.up(e);
  tool.click(e);
}

describe('PlaceTool', () => {
  it('places with snapping and stays active', () => {
    const tool = new PlaceTool(env, 'builtin:tent-3x3');
    tool.move(ptr(0, 0));
    click(tool, ptr(0, 0));
    tool.move(ptr(3.3, 0.2));
    expect(tool.preview(RES).lines.length).toBeGreaterThan(0);
    click(tool, ptr(3.3, 0.2));
    expect(centers()).toEqual([
      [0, 0],
      [3, 0],
    ]);
  });

  it('places without snapping while Alt is held', () => {
    const tool = new PlaceTool(env, 'builtin:tent-3x3');
    click(tool, ptr(0, 0));
    click(tool, ptr(3.3, 0.2, { alt: true }));
    expect(centers()[1]).toEqual([3.3, 0.2]);
  });

  it('rotates in 15° steps with R', () => {
    const tool = new PlaceTool(env, 'builtin:tent-6x3');
    tool.move(ptr(0, 0));
    tool.key(key('r'));
    tool.key(key('r'));
    click(tool, ptr(0, 0));
    expect(p().footprints[0]!.placement.rotation).toBeCloseTo(30 * DEG, 12);
  });

  it('shows a conflict when the preview overlaps', () => {
    placeFootprint('builtin:tent-3x3', { center: [0, 0], rotation: 0 });
    const tool = new PlaceTool(env, 'builtin:tent-3x3');
    tool.move(ptr(1, 0, { alt: true }));
    expect(tool.preview(RES).rects[0]!.conflict).toBe(true);
  });

  it('suggests joining a touching stand', () => {
    const a = placeFootprint('builtin:tent-3x3', { center: [0, 0], rotation: 0 })!;
    const s = joinStand([a])!;
    renameStand(s, 'Crêpes');
    const tool = new PlaceTool(env, 'builtin:tent-3x3');
    click(tool, ptr(3.2, 0));
    expect(useAttachSuggestion.getState().current).toMatchObject({ standId: s, rotationDelta: 0 });
  });

  it('returns to the selection tool on Esc', () => {
    new PlaceTool(env, 'builtin:tent-3x3').key(key('Escape'));
    expect(toSelectCalls).toBe(1);
  });
});

describe('SelectTool', () => {
  function standOfTwo() {
    const a = placeFootprint('builtin:tent-3x3', { center: [0, 0], rotation: 0 })!;
    const b = placeFootprint('builtin:tent-3x3', { center: [3, 0], rotation: 0 })!;
    const s = joinStand([a, b])!;
    return { a, b, s };
  }

  it('selects the stand on click and the single tent on double click', () => {
    const { b, s } = standOfTwo();
    const tool = new SelectTool(env);
    click(tool, ptr(3, 0));
    expect(useSelection.getState().targets).toEqual([{ type: 'stand', id: s }]);
    tool.dblclick(ptr(3, 0));
    expect(useSelection.getState().targets).toEqual([{ type: 'footprint', id: b }]);
  });

  it('clears the selection on a click into empty space', () => {
    standOfTwo();
    const tool = new SelectTool(env);
    click(tool, ptr(0, 0));
    expect(tool.down(ptr(50, 50))).toBe(false); // the map pans
    tool.click(ptr(50, 50));
    expect(useSelection.getState().targets).toEqual([]);
  });

  it('moves a whole stand with snapping in one undo step', () => {
    standOfTwo();
    const c = placeFootprint('builtin:tent-3x3', { center: [20, 0], rotation: 0 })!;
    const tool = new SelectTool(env);
    const before = useProjectStore.getState().history.past.length;
    tool.down(ptr(0, 0));
    tool.drag(ptr(10, 0));
    tool.drag(ptr(14.3, 0.2)); // the stand's right tent nearly touches c
    tool.up(ptr(14.3, 0.2));
    expect(centers().slice(0, 2)).toEqual([
      [14, 0],
      [17, 0],
    ]);
    expect(useProjectStore.getState().history.past.length).toBe(before + 1);
    expect(p().footprints.find((f) => f.id === c)!.placement.center).toEqual([20, 0]);
  });

  it('does not move on a plain click', () => {
    standOfTwo();
    const tool = new SelectTool(env);
    const rev = useProjectStore.getState().revision;
    click(tool, ptr(0.01, 0));
    expect(useProjectStore.getState().revision).toBe(rev);
  });

  it('adds to the selection with Shift and selects by box', () => {
    const { s } = standOfTwo();
    const loose = placeFootprint('builtin:tent-3x3', { center: [10, 0], rotation: 0 })!;
    const tool = new SelectTool(env);
    click(tool, ptr(0, 0));
    click(tool, ptr(10, 0, { shift: true }));
    expect(useSelection.getState().targets).toEqual([
      { type: 'stand', id: s },
      { type: 'footprint', id: loose },
    ]);
    useSelection.getState().clear();
    tool.down(ptr(-5, -5, { shift: true }));
    tool.drag(ptr(5, 5, { shift: true }));
    tool.up(ptr(5, 5, { shift: true }));
    expect(useSelection.getState().targets).toEqual([{ type: 'stand', id: s }]);
  });

  it('neither moves nor rotates a stand with position lock', () => {
    const { s } = standOfTwo();
    setStandLocked(s, true);
    const tool = new SelectTool(env);
    click(tool, ptr(0, 0));
    expect(tool.preview(RES).handle).toBeUndefined();
    const rev = useProjectStore.getState().revision;
    tool.down(ptr(0, 0));
    tool.drag(ptr(10, 0));
    tool.up(ptr(10, 0));
    tool.key(key('r'));
    expect(useProjectStore.getState().revision).toBe(rev);
    expect(centers()).toEqual([
      [0, 0],
      [3, 0],
    ]);
  });

  it('rotates with the handle around the centre', () => {
    placeFootprint('builtin:tent-6x3', { center: [0, 0], rotation: 0 });
    const tool = new SelectTool(env);
    click(tool, ptr(0, 0));
    const handle = tool.preview(RES).handle!;
    tool.down(ptr(...handle.at));
    // Drag the handle from straight up to straight left: +90°.
    tool.drag(ptr(-5, 0, { shift: true }));
    tool.up(ptr(-5, 0));
    const f = p().footprints[0]!;
    expect(f.placement.rotation).toBeCloseTo(90 * DEG, 9);
    expect(f.placement.center[0]).toBeCloseTo(0, 9);
  });

  it('deletes, rotates by key and duplicates the selection', () => {
    placeFootprint('builtin:tent-3x3', { center: [0, 0], rotation: 0 });
    const tool = new SelectTool(env);
    click(tool, ptr(0, 0));
    tool.key(key('r'));
    expect(p().footprints[0]!.placement.rotation).toBeCloseTo(15 * DEG, 12);
    tool.key(key('d', { ctrl: true }));
    expect(p().footprints).toHaveLength(2);
    expect(useSelection.getState().targets).toEqual([{ type: 'footprint', id: p().footprints[1]!.id }]);
    tool.key(key('Delete'));
    expect(p().footprints).toHaveLength(1);
  });
});

describe('FenceTool', () => {
  const total = () => fenceMaterial(p()).total;

  it('draws a fence with a kink, one undo step per run', () => {
    const tool = new FenceTool(env);
    const before = useProjectStore.getState().history.past.length;
    click(tool, ptr(0, 0));
    tool.move(ptr(42.6, 0));
    expect(tool.preview().texts[0]!.text).toBe('12 Elemente · 42,00 m · Maus +0,6 m');
    click(tool, ptr(42.8, 0.1));
    click(tool, ptr(42, 10.6));
    tool.key(key('Enter'));
    expect(p().fences.map((r) => r.count)).toEqual([12, 3]);
    expect(total()).toMatchObject({ elements: 15, feet: 16, clamps: 14 });
    expect(useProjectStore.getState().history.past.length).toBe(before + 2);
    expect(useSelection.getState().targets).toEqual([{ type: 'fence', id: p().fences[0]!.id }]);
  });

  it('closes a ring with a click on its own start', () => {
    const tool = new FenceTool(env);
    click(tool, ptr(0, 0));
    click(tool, ptr(14, 0));
    click(tool, ptr(14, 7));
    click(tool, ptr(0, 7));
    tool.move(ptr(0.2, 0.1));
    expect(tool.preview().texts[0]!.text).toContain('schließt an');
    click(tool, ptr(0.2, 0.1));
    const chains = fenceChains(p());
    expect(chains).toHaveLength(1);
    expect(chains[0]!.closed).toBe(true);
    expect(total()).toMatchObject({ elements: 12, feet: 12, clamps: 12 });
    // The tool is idle again: the next click starts a new fence.
    click(tool, ptr(50, 50));
    tool.key(key('Escape'));
    expect(p().fences).toHaveLength(4);
  });

  it('continues an existing fence from a free end', () => {
    const tool = new FenceTool(env);
    click(tool, ptr(0, 0));
    click(tool, ptr(7, 0));
    tool.key(key('Escape'));
    click(tool, ptr(7.1, 0.1)); // snaps to the free end
    click(tool, ptr(7, 7));
    tool.dblclick(ptr(7, 7));
    expect(fenceChains(p())).toHaveLength(1);
    expect(total()).toMatchObject({ elements: 4, feet: 5 });
  });

  it('ignores the second click of a double click and snaps to 15° with Shift', () => {
    const tool = new FenceTool(env);
    click(tool, ptr(0, 0));
    click(tool, ptr(10, 1, { shift: true }));
    click(tool, ptr(10, 1));
    tool.dblclick(ptr(10, 1));
    expect(p().fences).toHaveLength(1);
    expect(p().fences[0]!.direction).toBe(0);
  });

  it('discards the running run on Esc and returns to selection on a second Esc', () => {
    const tool = new FenceTool(env);
    click(tool, ptr(0, 0));
    tool.key(key('Escape'));
    expect(p().fences).toHaveLength(0);
    expect(toSelectCalls).toBe(0);
    tool.key(key('Escape'));
    expect(toSelectCalls).toBe(1);
  });
});

describe('SelectTool with fences', () => {
  function drawFence(points: [number, number][]) {
    const tool = new FenceTool(env);
    for (const pt of points) click(tool, ptr(...pt));
    tool.key(key('Enter'));
    useSelection.getState().clear();
  }

  it('selects the chain, then an element, and makes it movable', () => {
    drawFence([
      [0, 0],
      [7, 0],
      [7, 7],
    ]);
    const tool = new SelectTool(env);
    click(tool, ptr(5, 0.05));
    expect(useSelection.getState().targets).toEqual([{ type: 'fence', id: p().fences[0]!.id }]);
    click(tool, ptr(5, 0.05));
    expect(useSelection.getState().targets).toEqual([{ type: 'fenceElement', id: p().fences[0]!.id, index: 1, side: 'start' }]);
  });

  it('drags a free end and a kink', () => {
    drawFence([
      [0, 0],
      [7, 0],
      [7, 7],
    ]);
    const tool = new SelectTool(env);
    click(tool, ptr(3, 0));
    // Free end of the second run at (7, 7): drag it up to 14 m.
    tool.down(ptr(7, 7));
    tool.drag(ptr(7, 10));
    tool.drag(ptr(7, 14.2));
    tool.up(ptr(7, 14.2));
    expect(p().fences[1]!.count).toBe(4);
    // Kink at (7, 0): drag it to (10.5, 0); the second run follows.
    tool.down(ptr(7, 0));
    tool.drag(ptr(10.5, 0));
    tool.up(ptr(10.5, 0));
    expect(p().fences[0]!.count).toBe(3);
    expect(p().fences[1]!.start[0]).toBeCloseTo(10.5, 9);
  });

  it('moves a whole chain and deletes it', () => {
    drawFence([
      [0, 0],
      [7, 0],
      [7, 7],
    ]);
    const tool = new SelectTool(env);
    click(tool, ptr(3, 0));
    tool.down(ptr(3, 0));
    tool.drag(ptr(3, 5));
    tool.up(ptr(3, 5));
    expect(p().fences[0]!.start).toEqual([0, 5]);
    expect(p().fences[1]!.start[1]).toBeCloseTo(5, 9);
    tool.key(key('Delete'));
    expect(p().fences).toHaveLength(0);
  });

  it('adds with Ctrl-click and in multi-select mode, where dragging on empty map draws a box', () => {
    const a = placeFootprint('builtin:tent-3x3', { center: [0, 0], rotation: 0 })!;
    const b = placeFootprint('builtin:tent-3x3', { center: [3, 0], rotation: 0 })!;
    const c = placeFootprint('builtin:tent-3x3', { center: [20, 0], rotation: 0 })!;
    const tool = new SelectTool(env);
    click(tool, ptr(0, 0));
    click(tool, ptr(3, 0, { ctrl: true }));
    expect(useSelection.getState().targets.map((t) => t.id)).toEqual([a, b]);
    click(tool, ptr(3, 0, { ctrl: true })); // again: removes it
    expect(useSelection.getState().targets.map((t) => t.id)).toEqual([a]);

    useSelection.getState().setMulti(true);
    click(tool, ptr(20, 0));
    expect(useSelection.getState().targets.map((t) => t.id)).toEqual([a, c]);
    tool.click(ptr(50, 50)); // a click into empty space keeps the selection
    expect(useSelection.getState().targets).toHaveLength(2);
    expect(tool.down(ptr(2, -2))).toBe(true);
    tool.drag(ptr(4, 2));
    tool.up(ptr(4, 2));
    expect(useSelection.getState().targets.map((t) => t.id)).toEqual([a, c, b]);
  });
});

describe('SafetyTool', () => {
  const addFence = () => {
    const project = createEmptyProject('p', 'Test');
    project.fences = [{ id: 'f', start: [0, 0], direction: 0, count: 6, rollers: [] }];
    project.footprints = [{ id: 't', kind: 'tent', catalogId: 'builtin:tent-3x3', placement: { center: [10, 10], rotation: 0 } }];
    useProjectStore.getState().load(project);
  };

  it('opens a fence element as exit and widens it with the neighbour', () => {
    addFence();
    const tool = new SafetyTool(env, { type: 'exit' });
    tool.move(ptr(5, 0.2));
    expect(tool.preview().safety?.[0]).toMatchObject({ form: 'fence', elementIndex: 1 });
    click(tool, ptr(5, 0.2));
    // Outwards is south: the plan lies north of the fence.
    expect(p().safety).toEqual([expect.objectContaining({ form: 'fence', name: 'Notausgang 1', elementIndex: 1, count: 1, side: -1 })]);
    click(tool, ptr(8, -0.2));
    expect(p().safety).toEqual([expect.objectContaining({ elementIndex: 1, count: 2 })]);
    expect(useSelection.getState().targets).toEqual([{ type: 'safety', id: p().safety[0]!.id }]);
  });

  it('draws a corridor away from fences, the arrow along its last section', () => {
    addFence();
    const tool = new SafetyTool(env, { type: 'exit' });
    click(tool, ptr(10, 5));
    click(tool, ptr(10, 1.5));
    tool.dblclick();
    expect(p().safety).toEqual([expect.objectContaining({ form: 'corridor', points: [[10, 5], [10, 1.5]], width: 3 })]);
    const exit = p().safety[0]!;
    expect(exit.type === 'exit' && exit.form === 'corridor' && exit.arrow).toBeCloseTo((3 * Math.PI) / 2);
  });

  it('snaps an extinguisher to a tent and drops it off again when dragged away', () => {
    addFence();
    const tool = new SafetyTool(env, { type: 'symbol', kind: 'extinguisherAbc' });
    click(tool, ptr(11.7, 10.3));
    expect(p().safety[0]).toMatchObject({ attached: { footprintId: 't', local: [1.5, expect.closeTo(0.3, 9)] } });
    expect(p().safety[0]).not.toHaveProperty('position');
    // Signs that are no extinguishers stay free.
    new SafetyTool(env, { type: 'symbol', kind: 'firstAid' }).click(ptr(11.7, 10.3));
    expect(p().safety[1]).toMatchObject({ position: [11.7, 10.3] });

    const select = new SelectTool(env);
    useSelection.getState().set([{ type: 'safety', id: p().safety[0]!.id }]);
    select.down(ptr(11.5, 10.3));
    select.drag(ptr(15, 10.3));
    select.drag(ptr(20, 10.3));
    select.up(ptr(20, 10.3));
    expect(p().safety[0]).toMatchObject({ position: [20, 10.3] });
    expect(p().safety[0]).not.toHaveProperty('attached');
  });
});
