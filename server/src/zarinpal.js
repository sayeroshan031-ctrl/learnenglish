// ZarinPal REST v4 client (https://www.zarinpal.com/docs/paymentGateway/)
import { config } from './config.js';

const TIMEOUT_MS = 15000;

async function post(pathname, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${config.zarinpalBase}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text.slice(0, 500) };
    }
    return { httpStatus: res.status, body: json };
  } finally {
    clearTimeout(timer);
  }
}

/** Returns { ok, authority, startPayUrl, code, message, raw } */
export async function requestPayment({ amount, description, callbackUrl, mobile }) {
  const { httpStatus, body } = await post('/pg/v4/payment/request.json', {
    merchant_id: config.merchantId,
    amount,
    currency: 'IRT', // Toman
    description,
    callback_url: callbackUrl,
    metadata: { mobile },
  });
  const data = body && !Array.isArray(body.data) ? body.data : null;
  if (data && data.code === 100 && data.authority) {
    return {
      ok: true,
      authority: data.authority,
      startPayUrl: `${config.zarinpalBase}/pg/StartPay/${data.authority}`,
      code: data.code,
      raw: body,
    };
  }
  const err = body?.errors && !Array.isArray(body.errors) ? body.errors : {};
  return { ok: false, httpStatus, code: err.code ?? data?.code, message: err.message ?? data?.message, raw: body };
}

/** Returns { ok, code, refId, cardPan, raw }. Codes 100 (verified) and 101 (already verified) are success. */
export async function verifyPayment({ amount, authority }) {
  const { httpStatus, body } = await post('/pg/v4/payment/verify.json', {
    merchant_id: config.merchantId,
    amount,
    currency: 'IRT',
    authority,
  });
  const data = body && !Array.isArray(body.data) ? body.data : null;
  if (data && (data.code === 100 || data.code === 101)) {
    return { ok: true, code: data.code, refId: data.ref_id != null ? String(data.ref_id) : null, cardPan: data.card_pan ?? null, raw: body };
  }
  const err = body?.errors && !Array.isArray(body.errors) ? body.errors : {};
  return { ok: false, httpStatus, code: err.code ?? data?.code, message: err.message ?? data?.message, raw: body };
}
