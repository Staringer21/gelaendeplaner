import type { Draft } from 'immer';
import { create } from 'zustand';
import type { Project } from '../domain/types';
import { applyChange, emptyHistory, redo, undo, type History } from './history';

export interface ProjectStoreState {
  /** The open project; null until the session has loaded one. */
  project: Project | null;
  history: History;
  /** Increments on every edit, undo and redo; autosave watches it. Not bumped by `load`. */
  revision: number;

  /** Replaces the open project and clears the undo history. */
  load: (project: Project) => void;
  /** Applies one undoable edit. Use the commands in commands.ts instead of calling this directly. */
  execute: (label: string, recipe: (draft: Draft<Project>) => void) => void;
  undo: () => void;
  redo: () => void;
}

export const useProjectStore = create<ProjectStoreState>()((set, get) => ({
  project: null,
  history: emptyHistory(),
  revision: 0,

  load: (project) => set({ project, history: emptyHistory() }),

  execute: (label, recipe) => {
    const { project, history, revision } = get();
    if (!project) return;
    const next = applyChange({ state: project, history }, label, recipe);
    if (next.state === project) return;
    set({ project: next.state, history: next.history, revision: revision + 1 });
  },

  undo: () => {
    const { project, history, revision } = get();
    if (!project || history.past.length === 0) return;
    const next = undo({ state: project, history });
    set({ project: next.state, history: next.history, revision: revision + 1 });
  },

  redo: () => {
    const { project, history, revision } = get();
    if (!project || history.future.length === 0) return;
    const next = redo({ state: project, history });
    set({ project: next.state, history: next.history, revision: revision + 1 });
  },
}));
