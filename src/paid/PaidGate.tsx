import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import AuthScreen from './AuthScreen';
import AdminPage from './AdminPage';
import { api, ApiError } from './api';
import { API_URL } from './config';
import { getUserToken, isTokenFresh, setUserToken } from './session';

/**
 * Wraps the whole app when VITE_PAID_LOGIN=true.
 * - /admin shows the admin panel (no app onboarding involved).
 * - Without a valid token, shows login/register/pay instead of the app.
 * - With a token, renders the app unchanged; local IndexedDB data is never touched.
 */
function PaidGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [token, setToken] = useState<string | null>(() => {
    const t = getUserToken();
    return isTokenFresh(t) ? t : null;
  });

  // Read the ZarinPal redirect result once, then clean it from the address bar.
  const [paymentResult] = useState(() => {
    const params = new URLSearchParams(location.search);
    const status = params.get('payment');
    if (status !== 'success' && status !== 'failed') return null;
    return { status, ref: params.get('ref') ?? undefined, reason: params.get('reason') ?? undefined } as const;
  });
  useEffect(() => {
    if (!paymentResult) return;
    // Keep the exact current path (including the trailing slash of the Pages base) and drop only the query.
    const params = new URLSearchParams(window.location.search);
    ['payment', 'ref', 'reason'].forEach((k) => params.delete(k));
    const query = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  }, [paymentResult]);

  // Re-check the session with the server when online. Network errors are ignored so
  // the app keeps working offline until the token expires.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api.me(token).catch((err) => {
      if (!cancelled && err instanceof ApiError && err.status === 401) {
        setUserToken(null);
        setToken(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const isAdminRoute = useMemo(() => /^\/admin\/?$/.test(location.pathname), [location.pathname]);

  if (!API_URL) {
    return (
      <div className="p-6 max-w-md mx-auto" dir="rtl">
        <div className="bg-red-50 border border-red-300 text-red-800 rounded-lg p-4 text-sm">
          ورود پولی فعال است اما آدرس سرور (VITE_API_URL) هنگام ساخت برنامه تنظیم نشده است.
        </div>
      </div>
    );
  }

  if (isAdminRoute) return <AdminPage />;

  if (!token) {
    return (
      <AuthScreen
        paymentResult={paymentResult}
        onLoggedIn={() => {
          const t = getUserToken();
          setToken(isTokenFresh(t) ? t : null);
        }}
      />
    );
  }

  return (
    <>
      {children}
      <button
        type="button"
        onClick={() => {
          setUserToken(null);
          setToken(null);
        }}
        className="fixed bottom-3 left-3 text-xs bg-white/90 border rounded px-2 py-1 text-gray-500 hover:text-red-600 shadow"
        title="خروج از حساب (داده‌های این دستگاه حفظ می‌شود)"
      >
        خروج
      </button>
    </>
  );
}

export default PaidGate;
