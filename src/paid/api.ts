import { API_URL } from './config';

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(method: string, path: string, body?: unknown, token?: string | null): Promise<T> {
  if (!API_URL) throw new ApiError(0, 'آدرس سرور (VITE_API_URL) تنظیم نشده است.', {});
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'ارتباط با سرور برقرار نشد؛ اتصال اینترنت را بررسی کنید.', {});
  }
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    // Non-JSON body
  }
  if (!res.ok) {
    const message = typeof data.error === 'string' ? data.error : `خطای سرور (${res.status})`;
    throw new ApiError(res.status, message, data);
  }
  return data as T;
}

export interface Credentials {
  mobile: string;
  password: string;
}

export interface AdminUser {
  mobile: string;
  paid: boolean;
  refId: string | null;
  createdAt: string;
  paidAt: string | null;
}

export const api = {
  price: () => request<{ amountToman: number; sandbox?: boolean }>('GET', '/api/price'),
  register: (c: Credentials) => request<{ ok: true; mobile: string }>('POST', '/api/register', c),
  login: (c: Credentials) => request<{ token: string; mobile: string }>('POST', '/api/login', c),
  me: (token: string) => request<{ mobile: string; paid: boolean }>('GET', '/api/me', undefined, token),
  pay: (c: Credentials) => request<{ url: string; authority: string; amountToman: number }>('POST', '/api/pay', c),
  adminLogin: (password: string) => request<{ token: string }>('POST', '/api/admin/login', { password }),
  adminGetPrice: (token: string) => request<{ amountToman: number }>('GET', '/api/admin/price', undefined, token),
  adminSetPrice: (token: string, amountToman: number) =>
    request<{ amountToman: number }>('PUT', '/api/admin/price', { amountToman }, token),
  adminUsers: (token: string) =>
    request<{ users: AdminUser[]; total: number; paid: number }>('GET', '/api/admin/users', undefined, token),
};

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Normalizes Persian/Arabic digits and +98 prefixes to 09xxxxxxxxx; returns null if invalid. */
export function normalizeMobile(input: string): string | null {
  let s = input.trim().replace(/[\s-]/g, '');
  s = s
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
  if (s.startsWith('+98')) s = `0${s.slice(3)}`;
  else if (s.startsWith('0098')) s = `0${s.slice(4)}`;
  else if (/^98\d{10}$/.test(s)) s = `0${s.slice(2)}`;
  else if (/^9\d{9}$/.test(s)) s = `0${s}`;
  return /^09\d{9}$/.test(s) ? s : null;
}

export const formatToman = (n: number) => `${n.toLocaleString('fa-IR')} تومان`;
