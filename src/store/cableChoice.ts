import { create } from 'zustand';
import type { LinePlan } from '../domain/network/cables';
import { connectCable } from './commands';
import { useProjectStore } from './projectStore';
import { useSelection } from './selection';

export type LineChoice = 'distributor' | 'parallel';

/**
 * A cable ended on an existing cable: the user picks "Verteiler setzen" or "Parallel führen".
 * The last choice is preselected next time. The offer belongs to one project revision.
 */
export interface CableChoiceState {
  pending: { plan: LinePlan; revision: number } | null;
  last: LineChoice;
  offer: (plan: LinePlan) => void;
  choose: (choice: LineChoice) => string | null;
  dismiss: () => void;
}

export const useCableChoice = create<CableChoiceState>()((set, get) => ({
  pending: null,
  last: 'distributor',
  offer: (plan) => set({ pending: { plan, revision: useProjectStore.getState().revision } }),
  choose: (choice) => {
    const pending = get().pending;
    if (!pending) return null;
    if (choice === 'parallel' && !pending.plan.parallel.ok) return null;
    set({ pending: null, last: choice });
    const id = connectCable(pending.plan, choice);
    if (id) useSelection.getState().set([{ type: 'segment', id }]);
    return id;
  },
  dismiss: () => set({ pending: null }),
}));

useProjectStore.subscribe((state) => {
  const p = useCableChoice.getState().pending;
  if (p && p.revision !== state.revision) useCableChoice.setState({ pending: null });
});
