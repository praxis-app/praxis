import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import '@livekit/components-styles';
import './locales/i18n.config';
import { LocalStorageKeys } from './constants/shared.constants';
import { initPwa } from './lib/pwa.utils';
import { appRouter } from './routes/app.router';
import './styles/globals.css';

// TODO: Remove this if it doesn't actually resolve issue with suspended Chrome tabs
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    window.location.reload();
  }
});

window.addEventListener('storage', (event) => {
  if (event.key === LocalStorageKeys.AccessToken && event.oldValue !== null) {
    window.location.reload();
  }
});

initPwa();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={appRouter} />
  </StrictMode>,
);
