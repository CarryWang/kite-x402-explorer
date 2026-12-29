/**
 * Application entrypoint for the Kite x402 Explorer frontend.
 *
 * Mounts the React `App` into the `#root` element declared in `index.html`,
 * wrapped in a top-level `ErrorBoundary` so render-time failures are caught
 * and surfaced instead of blanking the page. Global stylesheets and the
 * testnet e2e suite styles are imported here so they are bundled once at
 * startup.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.js';
import { ErrorBoundary } from './components/common/ErrorBoundary.js';
import './styles/index.css';
import './components/e2e/testnet-e2e-suite.css';

// Guard against a missing root node (e.g. when the bundle is loaded in a
// context without the expected HTML shell) so the app fails silently rather
// than throwing during bootstrap.
const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}
