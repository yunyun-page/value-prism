import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { loadLocaleDictionary, resolveInitialLocale } from './lib/i18n';
import { prefetchInitialRoute } from './lib/routePrefetch';
import './index.css';

async function bootstrap() {
  prefetchInitialRoute(window.location.pathname);

  const initialLocale = resolveInitialLocale();
  try {
    await loadLocaleDictionary(initialLocale);
  } catch {
    // Continue mounting with fallback keys if the locale chunk fails to load.
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App initialLocale={initialLocale} />
      </BrowserRouter>
    </StrictMode>,
  );
}

void bootstrap();
