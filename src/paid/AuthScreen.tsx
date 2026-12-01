import { useEffect, useState } from 'react';
import { api, ApiError, formatToman, normalizeMobile, type Credentials } from './api';
import { getLastMobile, setLastMobile, setUserToken } from './session';

type Mode = 'login' | 'register' | 'pay';

interface Props {
  onLoggedIn: () => void;
  /** Result of a ZarinPal redirect (?payment=success|failed), if any. */
  paymentResult: { status: 'success' | 'failed'; ref?: string; reason?: string } | null;
}

const inputClass =
  'w-full border rounded px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-400';

function AuthScreen({ onLoggedIn, paymentResult }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [mobile, setMobile] = useState(getLastMobile());
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [sandbox, setSandbox] = useState(false);
  const [creds, setCreds] = useState<Credentials | null>(null);

  useEffect(() => {
    api
      .price()
      .then((p) => {
        setPrice(p.amountToman);
        setSandbox(!!p.sandbox);
      })
      .catch(() => setPrice(null));
  }, []);

  const validate = (): Credentials | null => {
    const m = normalizeMobile(mobile);
    if (!m) {
      setError('شمارهٔ موبایل را به شکل ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید.');
      return null;
    }
    if (password.length < 6) {
      setError('رمز عبور باید دست‌کم ۶ نویسه باشد.');
      return null;
    }
    return { mobile: m, password };
  };

  const handleLogin = async (c: Credentials) => {
    try {
      const res = await api.login(c);
      setUserToken(res.token);
      setLastMobile(res.mobile);
      onLoggedIn();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        setCreds(c);
        setMode('pay');
        setError(null);
        return;
      }
      throw err;
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const c = validate();
    if (!c) return;
    setBusy(true);
    try {
      setLastMobile(c.mobile);
      if (mode === 'register') {
        await api.register(c);
        setCreds(c);
        setMode('pay');
      } else {
        await handleLogin(c);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای ناشناخته');
    } finally {
      setBusy(false);
    }
  };

  const startPayment = async () => {
    if (!creds || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.pay(creds);
      window.location.assign(res.url);
    } catch (err) {
      if (err instanceof ApiError && err.data.code === 'ALREADY_PAID') {
        try {
          await handleLogin(creds);
          return;
        } catch (loginErr) {
          setError(loginErr instanceof Error ? loginErr.message : 'خطای ناشناخته');
        }
      } else {
        setError(err instanceof Error ? err.message : 'خطای ناشناخته');
      }
      setBusy(false);
    }
  };

  return (
    <div className="p-6 max-w-md mx-auto min-h-screen" dir="rtl">
      <h1 className="text-3xl font-bold mb-2 text-blue-700">🎓 زبان‌یار</h1>
      <p className="text-gray-500 text-sm mb-6">
        برای استفاده از برنامه وارد حساب خود شوید. پیشرفت و فلش‌کارت‌هایت روی همین دستگاه می‌ماند.
      </p>

      {paymentResult?.status === 'success' && (
        <div className="bg-green-50 border border-green-300 text-green-800 rounded-lg p-3 mb-4 text-sm">
          ✅ پرداخت با موفقیت انجام شد.
          {paymentResult.ref && (
            <>
              {' '}کد پیگیری: <span dir="ltr" className="font-mono font-bold">{paymentResult.ref}</span>
            </>
          )}
          <br />
          حالا با شماره و رمز خود وارد شوید.
        </div>
      )}
      {paymentResult?.status === 'failed' && (
        <div className="bg-red-50 border border-red-300 text-red-800 rounded-lg p-3 mb-4 text-sm">
          ❌ پرداخت انجام نشد یا لغو شد. اگر مبلغی از حسابتان کم شده، طی ۷۲ ساعت به‌صورت خودکار بازمی‌گردد.
          دوباره وارد شوید تا پرداخت را تکرار کنید.
        </div>
      )}

      {mode === 'pay' ? (
        <div className="bg-white p-5 rounded-lg shadow flex flex-col gap-4">
          <h2 className="text-xl font-bold">💳 فعال‌سازی اشتراک</h2>
          <p className="text-gray-600 text-sm">
            حساب <span dir="ltr" className="font-mono">{creds?.mobile}</span> ساخته شده است. برای ورود، یک بار
            هزینهٔ اشتراک را پرداخت کنید.
          </p>
          <div className="bg-gray-50 rounded p-4 text-center">
            <div className="text-gray-500 text-sm">مبلغ قابل پرداخت</div>
            <div className="text-2xl font-bold text-blue-700">
              {price !== null ? formatToman(price) : '…'}
            </div>
            {sandbox && <div className="text-xs text-orange-600 mt-1">حالت آزمایشی (Sandbox) — پول واقعی کسر نمی‌شود</div>}
          </div>
          <button
            type="button"
            onClick={startPayment}
            disabled={busy || price === null}
            className="bg-yellow-500 text-gray-900 px-4 py-3 rounded hover:bg-yellow-600 font-bold disabled:opacity-50"
          >
            {busy ? 'در حال انتقال به درگاه…' : 'پرداخت با زرین‌پال'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className="text-blue-600 hover:underline text-sm"
          >
            بازگشت به ورود
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="bg-white p-5 rounded-lg shadow flex flex-col gap-4">
          <div className="flex gap-2 bg-gray-100 rounded p-1">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={`flex-1 py-2 rounded font-bold text-sm ${
                  mode === m ? 'bg-white shadow text-blue-700' : 'text-gray-500'
                }`}
              >
                {m === 'login' ? 'ورود' : 'ثبت‌نام'}
              </button>
            ))}
          </div>

          <label className="flex flex-col gap-1 text-sm font-bold">
            شمارهٔ موبایل
            <input
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="09123456789"
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            رمز عبور
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              dir="ltr"
              className={inputClass}
            />
          </label>

          {mode === 'register' && price !== null && (
            <p className="text-gray-500 text-xs">
              هزینهٔ اشتراک: <span className="font-bold">{formatToman(price)}</span> — پس از ثبت‌نام به درگاه
              زرین‌پال می‌روید.
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="bg-blue-600 text-white px-4 py-3 rounded hover:bg-blue-700 font-bold disabled:opacity-50"
          >
            {busy ? 'لطفاً صبر کنید…' : mode === 'login' ? 'ورود' : 'ثبت‌نام و ادامه'}
          </button>
        </form>
      )}

      {error && (
        <div className="mt-4 bg-red-50 border border-red-300 text-red-800 rounded-lg p-3 text-sm">{error}</div>
      )}
    </div>
  );
}

export default AuthScreen;
