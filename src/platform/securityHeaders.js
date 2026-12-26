/**
 * What the browser is told about these pages: load and call nothing that does not come from here, never show
 * them inside another site, and do not tell other sites which page somebody came from.
 *
 * Styles may be written in the page because React sets widths and colours on the elements; scripts may not.
 */
const POLICY = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'",
  "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

export function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', POLICY);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  // An answer of the API is about one person at one moment: no copy of it stays in the browser.
  if (/^\/api(\/|$)/i.test(req.path)) res.setHeader('Cache-Control', 'no-store');
  next();
}

/**
 * `ISL_TRUST_PROXY`: how many proxies stand in front of ISL (`1`), or their addresses (`loopback`, `10.0.0.0/8`).
 * Without it the address of a request is the one of the proxy, and all the people behind it count as one.
 */
export function trustedProxies(value = process.env.ISL_TRUST_PROXY) {
  const v = String(value || '').trim();
  return !v ? false : /^\d+$/.test(v) ? Number(v) : v.split(',').map((x) => x.trim()).filter(Boolean);
}
