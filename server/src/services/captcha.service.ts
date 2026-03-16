/**
 * Server-side CAPTCHA verification.
 *
 * Supported providers:
 * - reCAPTCHA (Google): https://www.google.com/recaptcha/api/siteverify
 * - Turnstile (Cloudflare): https://challenges.cloudflare.com/turnstile/v0/siteverify
 *
 * Verification is enforced only when CAPTCHA_SECRET is configured.
 */

type CaptchaProvider = 'recaptcha' | 'turnstile';

export class CaptchaError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

interface CaptchaResponse {
  success: boolean;
  score?: number;
  action?: string;
  hostname?: string;
  challenge_ts?: string;
  'error-codes'?: string[];
}

function getProvider(): CaptchaProvider {
  const provider = (process.env.CAPTCHA_PROVIDER || 'recaptcha').toLowerCase();
  return provider === 'turnstile' ? 'turnstile' : 'recaptcha';
}

function getCaptchaSecret(): string {
  return process.env.CAPTCHA_SECRET || '';
}

export function isCaptchaEnabled(): boolean {
  return Boolean(getCaptchaSecret());
}

async function verifyRecaptcha(token: string, remoteIp?: string): Promise<CaptchaResponse> {
  const params = new URLSearchParams();
  params.set('secret', getCaptchaSecret());
  params.set('response', token);
  if (remoteIp) params.set('remoteip', remoteIp);

  const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!response.ok) {
    throw new CaptchaError('Captcha verification service unavailable', 503);
  }

  return (await response.json()) as CaptchaResponse;
}

async function verifyTurnstile(token: string, remoteIp?: string): Promise<CaptchaResponse> {
  const params = new URLSearchParams();
  params.set('secret', getCaptchaSecret());
  params.set('response', token);
  if (remoteIp) params.set('remoteip', remoteIp);

  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!response.ok) {
    throw new CaptchaError('Captcha verification service unavailable', 503);
  }

  return (await response.json()) as CaptchaResponse;
}

/**
 * Verify captcha token against provider API.
 * Throws CaptchaError on invalid verification.
 */
export async function verifyCaptchaToken(
  captchaToken: string | undefined,
  remoteIp?: string,
  expectedAction?: string,
): Promise<void> {
  if (!isCaptchaEnabled()) return;

  if (!captchaToken) {
    throw new CaptchaError('Captcha token missing', 400);
  }

  const provider = getProvider();
  const result =
    provider === 'turnstile'
      ? await verifyTurnstile(captchaToken, remoteIp)
      : await verifyRecaptcha(captchaToken, remoteIp);

  if (!result.success) {
    throw new CaptchaError('Captcha verification failed', 401);
  }

  // reCAPTCHA v3 action + score checks when available
  if (provider === 'recaptcha') {
    const threshold = Number(process.env.CAPTCHA_MIN_SCORE || '0.5');
    if (typeof result.score === 'number' && result.score < threshold) {
      throw new CaptchaError('Captcha risk score too low', 401);
    }
    if (expectedAction && result.action && result.action !== expectedAction) {
      throw new CaptchaError('Captcha action mismatch', 401);
    }
  }
}

