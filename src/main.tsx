// Styles first: the map reads its colours from the design tokens when its modules load.
import 'ol/ol.css'; // before the tokens, which restyle the OpenLayers controls
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-600.css';
import './styles/design-tokens.css';
import './ui/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBackend } from './backend';
import { createLocalProjectRepository } from './io/localProjects';
import { createCloudSession, type CloudSession } from './store/cloud';
import { createSession, useSessionStore } from './store/session';
import { App } from './ui/App';
import { showNotice } from './ui/notices';

const session = createSession({ repo: createLocalProjectRepository() });

const backend = await createBackend().catch((e: unknown) => {
  console.error('Cloud backend could not be loaded', e);
  return null;
});
const cloud: CloudSession | null = backend
  ? createCloudSession({ backend, session, notify: (kind, text) => showNotice({ kind, text }) })
  : null;

/** Signs in from the stored session; the app keeps working locally without the server. */
const initCloud = async () => {
  try {
    await cloud?.init();
  } catch (e) {
    console.error('Cloud not available', e);
    showNotice({ kind: 'error', text: 'Der Cloud-Server ist nicht erreichbar. Lokale Projekte funktionieren weiter.' });
  }
};

// Write pending edits when the tab is hidden or closed.
const flush = () => {
  void session.flush();
  void cloud?.flush();
};
window.addEventListener('pagehide', () => {
  void session.flush();
  cloud?.onPageHide();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush();
  else void cloud?.reconnect();
});
// An offline copy is replaced by the server state as soon as the connection is back.
window.addEventListener('online', () => void cloud?.reconnect());

initCloud()
  .then(() => session.start(cloud ? (id) => cloud.reopen(id) : undefined))
  .then(({ failedId }) => {
    if (failedId) {
      showNotice({
        kind: 'error',
        text: 'Das zuletzt geöffnete Projekt konnte nicht gelesen werden. Es wurde ein anderes Projekt geöffnet.',
      });
    }
  })
  .catch((e: unknown) => {
    console.error(e);
    useSessionStore.setState({
      fatalError:
        'Der lokale Speicher des Browsers ist nicht verfügbar. Bitte den privaten Modus beenden oder einen anderen Browser verwenden.',
    });
  });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App session={session} cloud={cloud} />
  </StrictMode>,
);
