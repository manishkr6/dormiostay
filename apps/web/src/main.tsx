import './lib/zod-config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app/App';
import { waitForInitialRoute } from './app/route-preload';
import './styles/globals.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element is missing');

// Render once the entry route chunk is available, so a prompt load skips the route fallback.
// The wait is bounded: a stalled chunk still mounts the app with its loading UI.
void waitForInitialRoute(window.location.pathname).then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
