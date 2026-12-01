// Central configuration, read once from environment variables.
function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return !['false', '0', 'no', 'off'].includes(String(value).trim().toLowerCase());
}

function trimSlash(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

const sandbox = bool(process.env.ZARINPAL_SANDBOX, true);
const frontendUrl = String(process.env.FRONTEND_URL || 'http://localhost:5173/learnenglish/').trim();

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export const config = {
  port: Number(process.env.PORT) || 3000,
  merchantId: String(process.env.ZARINPAL_MERCHANT_ID || '').trim(),
  sandbox,
  zarinpalBase: sandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com',
  adminPassword: String(process.env.ADMIN_PASSWORD || ''),
  jwtSecret: String(process.env.JWT_SECRET || ''),
  frontendUrl,
  publicApiUrl: trimSlash(process.env.PUBLIC_API_URL || `http://localhost:${Number(process.env.PORT) || 3000}`),
  corsOrigins: String(process.env.CORS_ORIGIN || originOf(frontendUrl))
    .split(',')
    .map((s) => trimSlash(s))
    .filter(Boolean),
  defaultPriceToman: Number(process.env.DEFAULT_PRICE_TOMAN) || 100000,
  dataFile: process.env.DATA_FILE || './data/db.json',
  trustProxy: process.env.TRUST_PROXY === undefined ? 1 : Number(process.env.TRUST_PROXY) || 0,
  userTokenTtl: process.env.USER_TOKEN_TTL || '30d',
  adminTokenTtl: process.env.ADMIN_TOKEN_TTL || '12h',
};

/** Fail fast on settings that would make the server insecure. */
export function assertConfig() {
  const problems = [];
  if (config.jwtSecret.length < 32) problems.push('JWT_SECRET must be at least 32 characters.');
  if (config.adminPassword.length < 8) problems.push('ADMIN_PASSWORD must be at least 8 characters.');
  if (problems.length) {
    throw new Error(`Invalid configuration:\n - ${problems.join('\n - ')}`);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(config.merchantId)) {
    console.warn('[config] ZARINPAL_MERCHANT_ID is missing or not a UUID; /api/pay will fail until it is set.');
  }
  if (!config.sandbox) console.log('[config] ZarinPal LIVE mode (payment.zarinpal.com).');
  else console.log('[config] ZarinPal SANDBOX mode (sandbox.zarinpal.com) - no real money.');
}
