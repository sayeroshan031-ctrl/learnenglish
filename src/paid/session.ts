/*
 * Auth storage for the paid-login gate.
 *
 * These keys deliberately do NOT start with "zabanyar-" / "zaban-yar-" and are not
 * "zaban-yar-store", so isAppStorageKey() in src/utils/backup.ts never exports the
 * token in a backup file, and restoring a backup never overwrites or deletes it.
 * Logging in/out only touches these keys; IndexedDB and the app's own local data
 * (onboarding profile, progress, flashcards) are left exactly as they are.
 */
const USER_TOKEN_KEY = 'learnenglish-paid-auth-token';
const ADMIN_TOKEN_KEY = 'learnenglish-paid-admin-token';
const LAST_MOBILE_KEY = 'learnenglish-paid-last-mobile';

function read(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function write(storage: Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Storage may be unavailable (private mode); the user simply logs in again.
  }
}

/** Reads the `exp` claim without verifying the signature (the server verifies it). */
export function tokenExpiresAt(token: string): number | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isTokenFresh(token: string | null): token is string {
  if (!token) return false;
  const exp = tokenExpiresAt(token);
  return exp !== null && exp > Date.now();
}

export const getUserToken = () => read(localStorage, USER_TOKEN_KEY);
export const setUserToken = (token: string | null) => write(localStorage, USER_TOKEN_KEY, token);

// Admin sessions last only for the browser tab.
export const getAdminToken = () => read(sessionStorage, ADMIN_TOKEN_KEY);
export const setAdminToken = (token: string | null) => write(sessionStorage, ADMIN_TOKEN_KEY, token);

// Only the mobile number is remembered across the payment redirect, never the password.
export const getLastMobile = () => read(sessionStorage, LAST_MOBILE_KEY) ?? '';
export const setLastMobile = (mobile: string) => write(sessionStorage, LAST_MOBILE_KEY, mobile);
