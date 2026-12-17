import type { ReactNode } from 'react';
import type { Issue } from '../domain/validation';
import { CommitInput } from './CommitInput';
import { LEVEL_TEXT } from './names';

/** Top of the inspector: small label, object name as title, a muted type line. */
export function InspectorHead({
  title,
  type,
  label = 'Ausgewählt',
  testId = 'props-title',
}: {
  title: ReactNode;
  type?: ReactNode;
  label?: string;
  testId?: string;
}) {
  return (
    <div className="inspector-head">
      <span className="label">{label}</span>
      <h2 className="h-title" data-testid={testId}>
        {title}
      </h2>
      {type && <span className="muted">{type}</span>}
    </div>
  );
}

/** Numeric property card (DESIGN.md, "Metric"). */
export function Metric({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="metric">
      <div className="metric__label">{label}</div>
      <div className="metric__value" data-testid={testId}>
        {children}
      </div>
    </div>
  );
}

/** Editable metric: looks like a metric card, the value is a field that commits on Enter or blur. */
export function MetricInput({
  label,
  inputLabel,
  value,
  unit,
  disabled,
  title,
  onCommit,
}: {
  label: string;
  /** Accessible name of the field, e.g. "Breite in Metern". */
  inputLabel: string;
  value: string;
  unit?: string;
  disabled?: boolean;
  title?: string;
  onCommit: (text: string) => boolean | void;
}) {
  return (
    <label className={`metric metric--edit${disabled ? ' is-disabled' : ''}`} title={title}>
      <span className="metric__label">{label}</span>
      <span className="metric__value">
        <CommitInput key={value} className="metric__input" label={inputLabel} inputMode="decimal" value={value} disabled={disabled} title={title} onCommit={onCommit} />
        {unit && <span className="metric__unit">{unit}</span>}
      </span>
    </label>
  );
}

export function MetricGrid({ children }: { children: ReactNode }) {
  return <div className="metric-grid">{children}</div>;
}

const ALERT_CLASS: Record<Issue['level'], string> = { error: 'alert--error', warning: 'alert--warn', info: 'alert--info' };

/** Prüfliste: one alert per issue, a click jumps to it; an "ok" alert when there is nothing. */
export function IssueList({
  issues,
  text,
  onPick,
  empty,
}: {
  issues: Issue[];
  text: (issue: Issue) => string;
  onPick: (issue: Issue) => void;
  empty: string;
}) {
  return (
    <section className="inspector-section" aria-label="Prüfliste">
      <h3 className="section-title">
        Prüfliste{issues.length ? <span className="muted num"> {issues.length}</span> : null}
      </h3>
      {issues.length === 0 ? (
        <p className="alert alert--ok">{empty}</p>
      ) : (
        <ul className="issues">
          {issues.map((issue) => (
            <li key={issue.key}>
              <button type="button" className={`alert ${ALERT_CLASS[issue.level]}`} onClick={() => onPick(issue)}>
                <span className="sr-only">{LEVEL_TEXT[issue.level]}: </span>
                <span>{text(issue)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
