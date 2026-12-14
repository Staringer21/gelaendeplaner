import { create } from 'zustand';
import { ProjectFileError, type ProjectFileErrorReason } from '../io/projectFile';

export interface Notice {
  kind: 'error' | 'info';
  text: string;
}

/** One dismissable message bar below the header. */
export const useNotice = create<{ notice: Notice | null }>()(() => ({ notice: null }));

export const showNotice = (notice: Notice) => useNotice.setState({ notice });
export const clearNotice = () => useNotice.setState({ notice: null });

const FILE_ERROR_TEXT: Record<ProjectFileErrorReason, string> = {
  'invalid-json': 'Die Datei ist keine gültige JSON-Datei.',
  'not-a-project': 'Die Datei ist keine Projektdatei des Geländeplaners.',
  'newer-version': 'Die Datei stammt aus einer neueren Version der App. Bitte die Seite neu laden.',
  'unsupported-version': 'Die Projektversion der Datei wird nicht unterstützt.',
};

/** German message for errors while reading a project. */
export function projectErrorText(e: unknown): string {
  if (e instanceof ProjectFileError) return FILE_ERROR_TEXT[e.reason];
  return 'Unerwarteter Fehler. Details stehen in der Browser-Konsole.';
}
