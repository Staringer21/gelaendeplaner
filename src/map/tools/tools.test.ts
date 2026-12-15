import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../domain/project';
import { DEG } from '../../domain/testUtils';
import type { Vec2 } from '../../domain/types';
import { joinStand, placeFootprint, renameStand } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import { useSelection } from '../../store/selection';
import { useAttachSuggestion } from '../../store/suggestion';
import { PlaceTool } from './PlaceTool';
import { SelectTool } from './SelectTool';
import type { Tool, ToolEnv, ToolPointer } from './types';

const RES = 0.05; // 12 px snap radius = 0.6 m
const ptr = (x: number, y: number, mods: Partial<ToolPointer> = {}): ToolPointer => ({
  coordinate: [x, y] as Vec2,
  resolution: RES,
  shift: false,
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
