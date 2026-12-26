import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ErrorBoundary, boundaryErrorMessage } from '../src/components/common/ErrorBoundary.tsx';

test('error boundary formats Error instances and non-Error thrown values', () => {
  assert.equal(boundaryErrorMessage(new Error('render failed')), 'render failed');
  assert.equal(boundaryErrorMessage('plain failure'), 'plain failure');
  assert.equal(boundaryErrorMessage({ code: 500 }), '{"code":500}');
  assert.equal(boundaryErrorMessage(null), 'null');
  assert.equal(boundaryErrorMessage(42), '42');
});

test('error boundary fallback renders a thrown string instead of an empty message', () => {
  const boundary = new ErrorBoundary({ children: null });
  boundary.state = ErrorBoundary.getDerivedStateFromError('plain failure');
  const html = renderToStaticMarkup(boundary.render() as React.ReactElement);
  assert.match(html, /Component Render Exception/);
  assert.match(html, />plain failure</);
});
