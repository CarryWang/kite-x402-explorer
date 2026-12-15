# Proof record detail disclosure

Each proof card had an unnamed chevron button with no exposed expansion state or
relationship to the rendered detail panel. Pointer expansion worked, but an
assistive client could not identify the record-specific action or its state.
This is separate from #294, which addresses the outer modal's focus and close
behavior, #279 search normalization, and #296 cross-tab updates.

Name each existing native button by service and endpoint, expose aria-expanded,
and bind the expanded panel with a drawer-local React-generated ID. Collapsed
panels remain unmounted and have no dangling aria-controls. Keep the existing
summary click handler, focus, filtering, selected-record state, storage, receipt
semantics, callbacks and styles unchanged.

The same six-case actual-App callback passes two ordinary pointer/reopen controls
and fails four disclosure cases on original main. It covers named collapsed
controls, Enter and Space, exact visible panel relationships, switching records,
and filtering an expanded record. Every scenario checks byte-identical synthetic
stored records. The default production browser suite runs the same callback.

Run npm ci, npm test, npm run build and npm run test:e2e. For development, start
npm run dev -- --host 127.0.0.1 and invoke runProofRecordDetails(page, baseURL)
from tests/browser/proof-record-details.mjs in an isolated Playwright context.
The same callback also supports the built Vite preview. Install the matching
Chromium first and close the context/browser and server afterward.

Only HTTP and disposable synthetic localStorage are fixtures; App, drawer,
React state, CSS and browser keyboard handling are real. The empty official
directory avoids mounting the payment playground. No real user records,
wallet, RPC, signing, payments, import/export, clipboard or deletion are used.
Simulated records do not establish settlement. Chromium DOM/keyboard evidence
does not claim a physical assistive device test or a complete accessibility audit.
