import { useCableChoice, type LineChoice } from '../store/cableChoice';
import { showNotice } from './notices';

/** "Verteiler setzen" or "Parallel führen" after a cable ended on an existing cable. */
export function CableChoiceCard() {
  const pending = useCableChoice((s) => s.pending);
  const last = useCableChoice((s) => s.last);
  if (!pending) return null;
  const parallelOk = pending.plan.parallel.ok;
  const hose = pending.plan.medium === 'water';
  const cable = hose ? 'Schlauch' : 'Kabel';
  const preselected: LineChoice = last === 'parallel' && parallelOk ? 'parallel' : 'distributor';

  const choose = (choice: LineChoice) => {
    if (!useCableChoice.getState().choose(choice)) {
      showNotice({ kind: 'error', text: `${hose ? 'Der Schlauch' : 'Das Kabel'} konnte nicht angeschlossen werden.` });
    }
  };

  return (
    <div className="suggestion" role="group" aria-label={`${cable} an Leitung anschließen`} data-testid="cable-choice">
      <span>{hose ? 'Der Schlauch' : 'Das Kabel'} endet auf einer Leitung.</span>
      <button
        type="button"
        className={preselected === 'distributor' ? 'primary' : undefined}
        autoFocus={preselected === 'distributor'}
        onClick={() => choose('distributor')}
        title={`Leitung an diesem Punkt teilen und einen ${hose ? 'Wasserverteiler' : 'Kabelverteiler'} einfügen`}
      >
        Verteiler setzen
      </button>
      <button
        type="button"
        className={preselected === 'parallel' ? 'primary' : undefined}
        autoFocus={preselected === 'parallel'}
        disabled={!parallelOk}
        onClick={() => choose('parallel')}
        title={
          parallelOk
            ? `${hose ? 'Neuen Schlauch' : 'Neues Kabel'} an der Leitung entlang bis zu einem freien Anschluss führen`
            : 'Kein passender freier Anschluss an der Leitung entlang: bitte Verteiler setzen'
        }
      >
        Parallel führen
      </button>
      <button type="button" onClick={() => useCableChoice.getState().dismiss()} aria-label="Abbrechen">
        ✕
      </button>
      {!parallelOk && <span className="muted">Parallel geht nicht: kein passender freier Anschluss.</span>}
    </div>
  );
}
