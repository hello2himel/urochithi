// ============================================================
// HTTP helpers shared by every function
// ============================================================

import { createHmac } from 'node:crypto';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff'
};

export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {Record<string,string>=} fields
   * @param {Record<string,string>=} headers
   */
  constructor(status, code, message, fields, headers) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.headers = headers || {};
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...headers }
  });
}

export function fail(status, code, message, fields, headers) {
  const error = { code, message };
  if (fields && Object.keys(fields).length) error.fields = fields;
  return json({ error }, status, headers);
}

export function noContent(headers = {}) {
  return new Response(null, {
    status: 204,
    headers: { 'cache-control': 'no-store', ...headers }
  });
}

export function methodNotAllowed(allow) {
  return fail(405, 'method_not_allowed', 'Method not allowed.', undefined, {
    allow: allow.join(', ')
  });
}

/**
 * Parse a JSON request body with a size ceiling. Returns {} for empty bodies.
 */
export async function readJson(req, { maxBytes = 1_000_000 } = {}) {
  const type = (req.headers.get('content-type') || '').toLowerCase();
  if (!type.includes('application/json')) {
    throw new HttpError(415, 'unsupported_media_type', 'Send JSON with Content-Type: application/json.');
  }

  const declared = Number(req.headers.get('content-length') || 0);
  if (declared && declared > maxBytes) {
    throw new HttpError(413, 'payload_too_large', 'That request is too large.');
  }

  const text = await req.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new HttpError(413, 'payload_too_large', 'That request is too large.');
  }
  if (!text.trim()) return {};

  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object');
    }
    return parsed;
  } catch {
    throw new HttpError(400, 'invalid_json', 'The request body is not valid JSON.');
  }
}

/**
 * CSRF defence: SameSite=Lax already blocks cross-site cookie submission.
 * This additionally rejects a browser request whose Origin is not us.
 * Requests without an Origin (curl, server-to-server, smoke tests) are allowed.
 */
export function assertSameOrigin(req) {
  const origin = req.headers.get('origin');
  if (!origin) return;

  const allowed = new Set([new URL(req.url).origin]);
  if (process.env.SITE_URL) {
    try {
      allowed.add(new URL(process.env.SITE_URL).origin);
    } catch {
      // Ignore a malformed SITE_URL; the request origin still applies.
    }
  }

  if (!allowed.has(origin)) {
    throw new HttpError(403, 'bad_origin', 'Cross-origin request blocked.');
  }
}

export function clientIp(req, context) {
  return (
    (context && context.ip) ||
    req.headers.get('x-nf-client-connection-ip') ||
    (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    req.headers.get('x-real-ip') ||
    '0.0.0.0'
  );
}

/**
 * Salted, non-reversible IP hash used only for rate limiting.
 * Raw IPs are never written to the database.
 */
export function ipHash(ip) {
  const secret = process.env.IP_HASH_SECRET;
  if (!secret) {
    throw new Error('IP_HASH_SECRET is not set. Add it in Netlify env vars or .env');
  }
  return createHmac('sha256', secret).update(String(ip)).digest('hex').slice(0, 32);
}

/**
 * Wrap an API handler with origin checking and clean error responses.
 */
export function handle(handler) {
  return async (req, context) => {
    try {
      assertSameOrigin(req);
      return await handler(req, context);
    } catch (error) {
      if (error instanceof HttpError) {
        return fail(error.status, error.code, error.message, error.fields, error.headers);
      }
      console.error('Unhandled API error:', error);
      return fail(500, 'internal_error', 'Something went wrong. Please try again.');
    }
  };
}
