import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, formatToman, type AdminUser } from './api';
import { getAdminToken, isTokenFresh, setAdminToken } from './session';

const inputClass =
  'w-full border rounded px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-400';

function formatDate(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('fa-IR');
}

function AdminPage() {
  const [token, setToken] = useState<string | null>(() => {
    const t = getAdminToken();
    return isTokenFresh(t) ? t : null;
  });
  const [password, setPassword] = useState('');
  const [price, setPrice] = useState('');
  const [currentPrice, setCurrentPrice] = useState<number | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const logout = useCallback(() => {
    setAdminToken(null);
    setToken(null);
  }, []);

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) logout();
      setError(err instanceof Error ? err.message : 'خطای ناشناخته');
    },
    [logout],
  );

  const load = useCallback(
    async (t: string) => {
      try {
        const [p, u] = await Promise.all([api.adminGetPrice(t), api.adminUsers(t)]);
        setCurrentPrice(p.amountToman);
        setPrice(String(p.amountToman));
        setUsers(u.users);
      } catch (err) {
        handleError(err);
      }
    },
    [handleError],
  );

  useEffect(() => {
    if (token) load(token);
  }, [token, load]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.adminLogin(password);
      setAdminToken(res.token);
      setToken(res.token);
      setPassword('');
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  const savePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const digits = price.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[,٬\s]/g, '');
    const amount = Number(digits);
    if (!Number.isInteger(amount) || amount < 1000) {
      setError('قیمت را به تومان و به‌صورت عدد صحیح (حداقل ۱۰۰۰) وارد کنید.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.adminSetPrice(token, amount);
      setCurrentPrice(res.amountToman);
      setNotice(`قیمت به ${formatToman(res.amountToman)} تغییر کرد.`);
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <div className="p-6 max-w-md mx-auto" dir="rtl">
        <h1 className="text-2xl font-bold mb-4 text-blue-700">🔐 پنل مدیریت زبان‌یار</h1>
        <form onSubmit={login} className="bg-white p-5 rounded-lg shadow flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm font-bold">
            رمز مدیر
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              dir="ltr"
              className={inputClass}
            />
          </label>
          <button
            type="submit"
            disabled={busy || !password}
            className="bg-blue-600 text-white px-4 py-3 rounded hover:bg-blue-700 font-bold disabled:opacity-50"
          >
            {busy ? 'لطفاً صبر کنید…' : 'ورود'}
          </button>
        </form>
        {error && <div className="mt-4 bg-red-50 border border-red-300 text-red-800 rounded-lg p-3 text-sm">{error}</div>}
      </div>
    );
  }

  const paidCount = users.filter((u) => u.paid).length;

  return (
    <div className="p-6 max-w-4xl mx-auto" dir="rtl">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-blue-700">🔐 پنل مدیریت زبان‌یار</h1>
        <button onClick={logout} className="text-sm text-red-600 hover:underline">
          خروج
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-white p-4 rounded-lg shadow">
          <h3 className="text-gray-500 text-sm">قیمت فعلی</h3>
          <p className="text-2xl font-bold">{currentPrice !== null ? formatToman(currentPrice) : '…'}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow">
          <h3 className="text-gray-500 text-sm">کاربران ثبت‌نام‌شده</h3>
          <p className="text-2xl font-bold">{users.length.toLocaleString('fa-IR')}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow">
          <h3 className="text-gray-500 text-sm">پرداخت‌شده</h3>
          <p className="text-2xl font-bold">{paidCount.toLocaleString('fa-IR')}</p>
        </div>
      </div>

      <form onSubmit={savePrice} className="bg-white p-4 rounded-lg shadow mb-6 flex flex-col md:flex-row gap-3 md:items-end">
        <label className="flex flex-col gap-1 text-sm font-bold flex-1">
          قیمت اشتراک (تومان)
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" dir="ltr" className={inputClass} />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="bg-green-600 text-white px-5 py-2 rounded hover:bg-green-700 font-bold disabled:opacity-50"
        >
          ذخیرهٔ قیمت
        </button>
      </form>

      {notice && <div className="mb-4 bg-green-50 border border-green-300 text-green-800 rounded-lg p-3 text-sm">{notice}</div>}
      {error && <div className="mb-4 bg-red-50 border border-red-300 text-red-800 rounded-lg p-3 text-sm">{error}</div>}

      <div className="bg-white p-4 rounded-lg shadow overflow-x-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold">کاربران</h2>
          <button onClick={() => token && load(token)} className="text-sm text-blue-600 hover:underline">
            به‌روزرسانی
          </button>
        </div>
        {users.length === 0 ? (
          <p className="text-gray-500 text-sm">هنوز کاربری ثبت‌نام نکرده است.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-gray-500 border-b">
                <th className="text-right py-2">موبایل</th>
                <th className="text-right py-2">وضعیت</th>
                <th className="text-right py-2">کد پیگیری</th>
                <th className="text-right py-2">ثبت‌نام</th>
                <th className="text-right py-2">پرداخت</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.mobile} className="border-b last:border-0">
                  <td className="py-2 font-mono" dir="ltr">{u.mobile}</td>
                  <td className="py-2">
                    {u.paid ? <span className="text-green-700 font-bold">پرداخت‌شده</span> : <span className="text-gray-500">پرداخت‌نشده</span>}
                  </td>
                  <td className="py-2 font-mono" dir="ltr">{u.refId ?? '—'}</td>
                  <td className="py-2">{formatDate(u.createdAt)}</td>
                  <td className="py-2">{formatDate(u.paidAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export default AdminPage;
