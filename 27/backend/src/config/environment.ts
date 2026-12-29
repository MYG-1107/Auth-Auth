import { URL } from 'node:url';

export function validateEnvironment(
  environment: Record<string, unknown>,
): Record<string, unknown> {
  const required = [
    'MONGODB_URI',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'FRONTEND_BASE_URL',
    'FRONTEND_ALLOWED_ORIGINS',
  ];

  for (const key of required) {
    if (typeof environment[key] !== 'string' || !String(environment[key]).trim()) {
      throw new Error('Missing required environment variable: ' + key);
    }
  }

  const frontendBaseUrl = String(environment.FRONTEND_BASE_URL);
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(frontendBaseUrl);
  } catch {
    throw new Error('FRONTEND_BASE_URL must be a valid absolute URL.');
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('FRONTEND_BASE_URL must use HTTP or HTTPS.');
  }

  const sameSite = String(environment.AUTH_COOKIE_SAME_SITE || 'lax').toLowerCase();
  if (!['lax', 'strict', 'none'].includes(sameSite)) {
    throw new Error('AUTH_COOKIE_SAME_SITE must be lax, strict, or none.');
  }

  const secure = String(environment.AUTH_COOKIE_SECURE || 'false').toLowerCase() === 'true';
  if (sameSite === 'none' && !secure) {
    throw new Error('AUTH_COOKIE_SECURE=true is required when AUTH_COOKIE_SAME_SITE=none.');
  }
  if (String(environment.NODE_ENV || 'development') === 'production' && !secure) {
    throw new Error('AUTH_COOKIE_SECURE=true is required in production.');
  }

  return environment;
}
