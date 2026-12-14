import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createLocalProjectRepository } from './io/localProjects';
import { createSession, useSessionStore } from './store/session';
import { App } from './ui/App';
import { showNotice } from './ui/notices';
import './ui/styles.css';

const session = createSession({ repo: createLocalProjectRepository() });

// Write pending edits when the tab is hidden or closed.
const flush = () => void session.flush();
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());

session
  .start()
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
    <App session={session} />
  </StrictMode>,
);
