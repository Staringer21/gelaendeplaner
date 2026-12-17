import { useMemo } from 'react';
import { projectShapeIndex } from '../domain/footprints/shapes';
import { validateProject, type Issue } from '../domain/validation';
import { fitPoints } from '../map/mapBridge';
import { useEditor } from '../editor/editorStore';
import { openStandEditor } from '../store/route';
import { useProjectStore } from '../store/projectStore';
import { targetForFootprint, useSelection, type Target } from '../store/selection';
import { issueText, LEVEL_TEXT } from './names';

/** All rule violations in the plan; a click selects the objects and zooms to them. */
export function ValidationPanel() {
  const project = useProjectStore((s) => s.project);
  const issues = useMemo(() => (project ? validateProject(project) : []), [project]);
  if (!project) return null;

  const jump = (issue: Issue) => {
    if (issue.itemIds?.length && issue.standId) {
      openStandEditor(issue.standId);
      // The editor resets its selection when it opens; select after that.
      setTimeout(() => useEditor.getState().select(issue.itemIds ?? []), 0);
      return;
    }
    if (issue.nodeIds?.length || issue.segmentIds?.length) {
      useSelection.getState().set([
        ...(issue.nodeIds ?? []).map((id) => ({ type: 'node' as const, id })),
        ...(issue.segmentIds ?? []).map((id) => ({ type: 'segment' as const, id })),
      ]);
      fitPoints(issue.points ?? []);
      return;
    }
    if (issue.fenceRunIds?.length && issue.footprintIds.length === 0) {
      useSelection.getState().set([{ type: 'fence', id: issue.fenceRunIds[0]! }]);
      fitPoints(issue.points ?? []);
      return;
    }
    const targets: Target[] = issue.standId
      ? [{ type: 'stand', id: issue.standId }]
      : issue.footprintIds.map((id) => targetForFootprint(project, id));
    // Overlaps inside one stand: select the single tents so both are visible.
    const unique = targets.filter((t, i) => targets.findIndex((x) => x.type === t.type && x.id === t.id) === i);
    useSelection.getState().set(
      issue.code === 'overlap' && unique.length < 2 ? issue.footprintIds.map((id) => ({ type: 'footprint' as const, id })) : unique,
    );
    const index = projectShapeIndex(project);
    fitPoints(issue.footprintIds.flatMap((id) => index.byId.get(id)?.corners ?? []));
  };

  return (
    <section className="panel" aria-label="Prüfliste">
      <h3>Prüfliste{issues.length ? ` (${issues.length})` : ''}</h3>
      {issues.length === 0 ? (
        <p className="muted">Keine Probleme gefunden.</p>
      ) : (
        <ul className="issues">
          {issues.map((issue) => (
            <li key={issue.key}>
              <button type="button" className={`issue issue--${issue.level}`} onClick={() => jump(issue)}>
                <span className="issue-level">{LEVEL_TEXT[issue.level]}</span>
                <span>{issueText(project, issue)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
