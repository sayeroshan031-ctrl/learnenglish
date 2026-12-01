import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { config } from './config.js';
import { requestPayment as zpRequest, verifyPayment as zpVerify } from './zarinpal.js';

const MIN_PRICE_TOMAN = 1000; // ZarinPal minimum is 1,000 Rial (100 Toman); keep a sane floor.
const MAX_PRICE_TOMAN = 500_000_000;
const BCRYPT_ROUNDS = 10;
// Compared against when the mobile is unknown, so response time does not reveal registered numbers.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Accepts 09xxxxxxxxx, +989xxxxxxxxx, 989xxxxxxxxx and Persian/Arabic digits; returns 09xxxxxxxxx or null. */
export function normalizeMobile(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[\s-]/g, '');
  s = s.replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d))).replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
  if (s.startsWith('+98')) s = `0${s.slice(3)}`;
  else if (s.startsWith('0098')) s = `0${s.slice(4)}`;
  else if (/^98\d{10}$/.test(s)) s = `0${s.slice(2)}`;
  else if (/^9\d{9}$/.test(s)) s = `0${s}`;
  return /^09\d{9}$/.test(s) ? s : null;
}

function validPassword(p) {
  return typeof p === 'string' && p.length >= 6 && p.length <= 72;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function bearer(req) {
  const h = req.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

function frontendRedirect(params) {
  const url = new URL(config.frontendUrl);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
  return url.toString();
}

export function createApp(store) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(express.json({ limit: '10kb' }));
  app.use(
    cors({
      origin(origin, cb) {
        // Requests without Origin (curl, server-to-server, ZarinPal redirect) are allowed;
        // browsers are restricted to the configured frontend origin(s).
        if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      methods: ['GET', 'POST', 'PUT'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  // Separate counters per action, so failed logins never block a payment and vice versa.
  const limiter = (limit, skipSuccessfulRequests = false) =>
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit,
      skipSuccessfulRequests,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'تعداد تلاش‌ها زیاد است؛ چند دقیقه بعد دوباره امتحان کنید.', code: 'RATE_LIMITED' },
    });
  const loginLimiter = limiter(10, true);
  const payLimiter = limiter(10);
  const adminLoginLimiter = limiter(5, true);
  const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'تعداد ثبت‌نام‌ها از این دستگاه زیاد است؛ بعداً امتحان کنید.', code: 'RATE_LIMITED' },
  });

  function signUser(user) {
    return jwt.sign({ sub: user.mobile, role: 'user' }, config.jwtSecret, { expiresIn: config.userTokenTtl });
  }

  async function checkCredentials(body) {
    const mobile = normalizeMobile(body?.mobile);
    const password = body?.password;
    if (!mobile || !validPassword(password)) return { error: 400 };
    const user = store.getUser(mobile);
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) return { error: 401 };
    return { user };
  }

  function requireAdmin(req, res, next) {
    const token = bearer(req);
    try {
      const payload = token ? jwt.verify(token, config.jwtSecret) : null;
      if (payload?.role === 'admin') return next();
    } catch {
      // fall through
    }
    return res.status(401).json({ error: 'نیاز به ورود مدیر', code: 'ADMIN_AUTH_REQUIRED' });
  }

  app.get('/', (_req, res) => res.json({ ok: true, service: 'zaban-yar-paid-login', sandbox: config.sandbox }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, sandbox: config.sandbox }));

  app.get('/api/price', (_req, res) => {
    res.json({ amountToman: store.getPrice(), currency: 'IRT', sandbox: config.sandbox });
  });

  app.post('/api/register', registerLimiter, async (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    const password = req.body?.password;
    if (!mobile) return res.status(400).json({ error: 'شمارهٔ موبایل باید به شکل 09xxxxxxxxx باشد.', code: 'INVALID_MOBILE' });
    if (!validPassword(password)) return res.status(400).json({ error: 'رمز عبور باید بین ۶ تا ۷۲ نویسه باشد.', code: 'INVALID_PASSWORD' });
    if (store.getUser(mobile)) return res.status(409).json({ error: 'این شماره قبلاً ثبت‌نام کرده است؛ وارد شوید.', code: 'ALREADY_REGISTERED' });
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    if (store.getUser(mobile)) return res.status(409).json({ error: 'این شماره قبلاً ثبت‌نام کرده است؛ وارد شوید.', code: 'ALREADY_REGISTERED' });
    store.createUser({ mobile, passwordHash, createdAt: new Date().toISOString(), paid: false, paidAt: null, refId: null });
    return res.status(201).json({ ok: true, mobile, needsPayment: true });
  });

  app.post('/api/login', loginLimiter, async (req, res) => {
    const { user, error } = await checkCredentials(req.body);
    if (error === 400) return res.status(400).json({ error: 'شماره موبایل یا رمز عبور نامعتبر است.', code: 'INVALID_INPUT' });
    if (error) return res.status(401).json({ error: 'شماره موبایل یا رمز عبور اشتباه است.', code: 'BAD_CREDENTIALS' });
    if (!user.paid) {
      return res.status(402).json({ needsPayment: true, error: 'برای ورود، ابتدا اشتراک را پرداخت کنید.', code: 'PAYMENT_REQUIRED' });
    }
    return res.json({ token: signUser(user), mobile: user.mobile, paid: true });
  });

  app.get('/api/me', (req, res) => {
    const token = bearer(req);
    try {
      const payload = token ? jwt.verify(token, config.jwtSecret) : null;
      const user = payload?.role === 'user' ? store.getUser(payload.sub) : null;
      if (user?.paid) return res.json({ mobile: user.mobile, paid: true, paidAt: user.paidAt });
    } catch {
      // fall through
    }
    return res.status(401).json({ error: 'نشست نامعتبر است؛ دوباره وارد شوید.', code: 'AUTH_REQUIRED' });
  });

  app.post('/api/pay', payLimiter, async (req, res) => {
    const { user, error } = await checkCredentials(req.body);
    if (error === 400) return res.status(400).json({ error: 'شماره موبایل یا رمز عبور نامعتبر است.', code: 'INVALID_INPUT' });
    if (error) return res.status(401).json({ error: 'شماره موبایل یا رمز عبور اشتباه است.', code: 'BAD_CREDENTIALS' });
    if (user.paid) return res.status(409).json({ error: 'پرداخت شما قبلاً تأیید شده است؛ وارد شوید.', code: 'ALREADY_PAID' });

    const amount = store.getPrice();
    let result;
    try {
      result = await zpRequest({
        amount,
        description: `اشتراک زبان‌یار - ${user.mobile}`,
        callbackUrl: `${config.publicApiUrl}/api/pay/callback`,
        mobile: user.mobile,
      });
    } catch (err) {
      console.error('[pay] ZarinPal request failed:', err.message);
      return res.status(502).json({ error: 'ارتباط با درگاه زرین‌پال برقرار نشد.', code: 'GATEWAY_UNREACHABLE' });
    }
    if (!result.ok) {
      console.error('[pay] ZarinPal rejected request:', JSON.stringify(result.raw));
      return res.status(502).json({
        error: 'درگاه پرداخت درخواست را نپذیرفت.',
        code: 'GATEWAY_REJECTED',
        gatewayCode: result.code ?? null,
        gatewayMessage: result.message ?? null,
      });
    }
    store.savePayment({
      authority: result.authority,
      mobile: user.mobile,
      amount,
      currency: 'IRT',
      status: 'pending',
      createdAt: new Date().toISOString(),
      refId: null,
    });
    return res.json({ url: result.startPayUrl, authority: result.authority, amountToman: amount });
  });

  app.get('/api/pay/callback', async (req, res) => {
    const authority = typeof req.query.Authority === 'string' ? req.query.Authority : '';
    const status = typeof req.query.Status === 'string' ? req.query.Status : '';
    const payment = authority ? store.getPayment(authority) : null;
    if (!payment) return res.redirect(303, frontendRedirect({ payment: 'failed', reason: 'unknown' }));

    if (payment.status === 'paid') {
      return res.redirect(303, frontendRedirect({ payment: 'success', ref: payment.refId }));
    }
    if (status !== 'OK') {
      store.updatePayment(authority, { status: 'canceled', updatedAt: new Date().toISOString() });
      return res.redirect(303, frontendRedirect({ payment: 'failed', reason: 'canceled' }));
    }

    let result;
    try {
      // Verify with the SAME amount and currency stored when the request was created.
      result = await zpVerify({ amount: payment.amount, authority });
    } catch (err) {
      console.error('[callback] verify failed:', err.message);
      return res.redirect(303, frontendRedirect({ payment: 'failed', reason: 'verify_unreachable' }));
    }
    if (!result.ok) {
      console.error('[callback] verify rejected:', JSON.stringify(result.raw));
      store.updatePayment(authority, { status: 'failed', verifyCode: result.code ?? null, updatedAt: new Date().toISOString() });
      return res.redirect(303, frontendRedirect({ payment: 'failed', reason: 'not_verified' }));
    }

    const now = new Date().toISOString();
    store.updatePayment(authority, { status: 'paid', refId: result.refId, cardPan: result.cardPan, verifyCode: result.code, updatedAt: now });
    const existing = store.getUser(payment.mobile);
    if (existing && !existing.paid) {
      store.updateUser(payment.mobile, { paid: true, paidAt: now, refId: result.refId, paidAmountToman: payment.amount });
    }
    return res.redirect(303, frontendRedirect({ payment: 'success', ref: result.refId }));
  });

  // ---- Admin ----
  app.post('/api/admin/login', adminLoginLimiter, (req, res) => {
    const password = req.body?.password;
    if (typeof password !== 'string' || !safeEqual(password, config.adminPassword)) {
      return res.status(401).json({ error: 'رمز مدیر اشتباه است.', code: 'BAD_CREDENTIALS' });
    }
    const token = jwt.sign({ sub: 'admin', role: 'admin' }, config.jwtSecret, { expiresIn: config.adminTokenTtl });
    return res.json({ token });
  });

  app.get('/api/admin/price', requireAdmin, (_req, res) => res.json({ amountToman: store.getPrice() }));

  app.put('/api/admin/price', requireAdmin, (req, res) => {
    const raw = req.body?.amountToman;
    const amount = typeof raw === 'string' ? Number(raw) : raw;
    if (!Number.isInteger(amount) || amount < MIN_PRICE_TOMAN || amount > MAX_PRICE_TOMAN) {
      return res.status(400).json({ error: `قیمت باید عدد صحیح بین ${MIN_PRICE_TOMAN} و ${MAX_PRICE_TOMAN} تومان باشد.`, code: 'INVALID_PRICE' });
    }
    store.setPrice(amount);
    return res.json({ amountToman: amount });
  });

  app.get('/api/admin/users', requireAdmin, (_req, res) => {
    const users = store
      .listUsers()
      .map((u) => ({ mobile: u.mobile, paid: !!u.paid, refId: u.refId ?? null, createdAt: u.createdAt, paidAt: u.paidAt ?? null }))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    res.json({ users, total: users.length, paid: users.filter((u) => u.paid).length });
  });

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    console.error('[error]', err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
