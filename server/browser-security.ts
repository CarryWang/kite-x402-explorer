import type { RequestHandler } from 'express';
import { KITE_TESTNET } from '../src/types/kite.js';

const documentPolicy = [
  "default-src 'none'",
  // The manifest validator currently compiles its Ajv schema in the browser.
  "script-src 'self' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  `connect-src 'self' ${new URL(KITE_TESTNET.rpcUrl).origin} ${new URL(KITE_TESTNET.facilitatorUrl).origin}`,
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const apiPolicy = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; sandbox";

export const browserSecurityHeaders: RequestHandler = (_request, response, next) => {
  response.setHeader('Content-Security-Policy', documentPolicy);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
};

export const apiContentPolicy: RequestHandler = (_request, response, next) => {
  response.setHeader('Content-Security-Policy', apiPolicy);
  next();
};
