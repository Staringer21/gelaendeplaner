import { alignToStand } from '../domain/stands/grouping';
import { attachToStand } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { useSelection } from '../store/selection';
import { useAttachSuggestion } from '../store/suggestion';
import { standName } from './names';
import { showNotice } from './notices';

/** "Add to stand?" card after a loose tent was placed or moved against a stand. */
export function AttachSuggestionCard() {
  const current = useAttachSuggestion((s) => s.current);
  const project = useProjectStore((s) => s.project);
  if (!current || !project) return null;
  const stand = project.stands.find((s) => s.id === current.standId);
  if (!stand) return null;
  const skewed = current.rotationDelta !== 0;
  const stage = stand.kind === 'stage';
  const what = stage ? 'Die Fläche' : 'Das Zelt';
  const target = stage ? 'Bühne' : 'Stand';

  const attach = () => {
    const placement = skewed
      ? alignToStand(project, current.footprintId, current.standId, current.rotationDelta) ?? undefined
      : undefined;
    const ok = attachToStand(current.footprintId, current.standId, placement);
    useAttachSuggestion.getState().dismiss();
    if (ok) useSelection.getState().set([{ type: 'stand', id: current.standId }]);
    else showNotice({ kind: 'error', text: `${what} berührt ${stage ? 'die Bühne' : 'den Stand'} nach dem Drehen nicht mehr. Bitte von Hand andocken.` });
  };

  return (
    <div className="suggestion" role="status" data-testid="attach-suggestion">
      <span>
        {what} berührt {target} {standName(stand)}
        {skewed ? ', steht aber nicht rechtwinklig dazu.' : '.'}
      </span>
      <button type="button" onClick={attach}>
        {skewed ? 'Drehen und hinzufügen' : stage ? 'Zur Bühne hinzufügen' : 'Zum Stand hinzufügen'}
      </button>
      <button type="button" onClick={() => useAttachSuggestion.getState().dismiss()} aria-label="Hinweis schließen">
        ✕
      </button>
    </div>
  );
}
