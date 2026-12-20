import { useId, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { ICON } from './libraryStore';

/**
 * Long explanations stay folded behind a small "Info" button (DESIGN.md: keep panels short).
 * The text opens below the button and stays open until the button is pressed again.
 */
export function InfoHint({ children, label = 'Info' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="info-hint">
      <button
        type="button"
        className="btn btn--ghost info-hint__toggle"
        aria-expanded={open}
        aria-controls={id}
        title={open ? 'Erklärung ausblenden' : 'Erklärung anzeigen'}
        onClick={() => setOpen((o) => !o)}
      >
        <Info {...ICON} size={14} />
        {label}
      </button>
      {open && (
        <div id={id} className="hint info-hint__text">
          {children}
        </div>
      )}
    </div>
  );
}
