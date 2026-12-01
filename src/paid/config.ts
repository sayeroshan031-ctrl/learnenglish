/** Feature flag: the paid-login gate is active only when VITE_PAID_LOGIN is exactly "true" at build time. */
export const PAID_LOGIN_ENABLED = import.meta.env.VITE_PAID_LOGIN === 'true';

/** Base URL of the paid-login API server (no trailing slash). */
export const API_URL = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
