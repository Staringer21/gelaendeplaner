import { create } from 'zustand';
import { ProjectFileError, type ProjectFileErrorReason } from '../io/projectFile';
import { BackendError, type BackendErrorCode } from '../backend/types';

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

const BACKEND_ERROR_TEXT: Record<BackendErrorCode, string> = {
  'invalid-credentials': 'E-Mail-Adresse oder Passwort stimmen nicht.',
  'email-taken': 'Für diese E-Mail-Adresse gibt es schon ein Konto. Bitte anmelden.',
  'weak-password': 'Das Passwort ist zu kurz (mindestens 8 Zeichen).',
  'invalid-email': 'Die E-Mail-Adresse ist ungültig.',
  'not-allowed': 'Dafür fehlt dir die Berechtigung.',
  'not-found': 'Das Projekt gibt es nicht mehr oder du bist kein Mitglied.',
  exists: 'Das gibt es schon.',
  'last-owner': 'Ein Projekt braucht mindestens einen Eigentümer.',
  invalid: 'Die Eingabe ist ungültig.',
  'confirmation-required':
    'Das Konto wurde angelegt, muss aber erst bestätigt werden. In Supabase „Confirm email“ ausschalten (siehe docs/SUPABASE.md).',
  network: 'Keine Verbindung zum Server. Bitte später erneut versuchen.',
  unknown: 'Unerwarteter Serverfehler. Details stehen in der Browser-Konsole.',
};

/** German message for errors of the cloud backend (falls back to project file errors). */
export function backendErrorText(e: unknown): string {
  if (e instanceof BackendError) return BACKEND_ERROR_TEXT[e.code];
  return projectErrorText(e);
}
