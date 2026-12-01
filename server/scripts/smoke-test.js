// Smoke test against a running server: node scripts/smoke-test.js [baseUrl]
// Requires ADMIN_PASSWORD in the environment (same value as the server).
const base = (process.argv[2] || process.env.API_URL || 'http://localhost:3000').replace(/\/+$/, '');
const adminPassword = process.env.ADMIN_PASSWORD;
const mobile = `0912${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const password = 'test-pass-123';

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* redirects have no JSON */ }
  console.log(`${method} ${path} -> ${res.status}`, json ?? res.headers.get('location') ?? '');
  return { status: res.status, json, location: res.headers.get('location') };
}

const expect = (cond, msg) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exitCode = 1; } else console.log(`ok: ${msg}`); };

const price = await call('GET', '/api/price');
expect(price.status === 200 && Number.isInteger(price.json.amountToman), 'public price');
expect((await call('POST', '/api/register', { mobile: '12345', password })).status === 400, 'reject bad mobile');
expect((await call('POST', '/api/register', { mobile, password: '123' })).status === 400, 'reject short password');
expect((await call('POST', '/api/register', { mobile, password })).status === 201, 'register');
expect((await call('POST', '/api/register', { mobile, password })).status === 409, 'duplicate register');
expect((await call('POST', '/api/login', { mobile, password: 'wrong-pass' })).status === 401, 'wrong password 401');
const login = await call('POST', '/api/login', { mobile, password });
expect(login.status === 402 && login.json.needsPayment === true, 'unpaid login 402 needsPayment');
expect((await call('GET', '/api/admin/users')).status === 401, 'admin users need token');
expect((await call('POST', '/api/admin/login', { password: 'nope' })).status === 401, 'bad admin password');
if (adminPassword) {
  const admin = await call('POST', '/api/admin/login', { password: adminPassword });
  expect(admin.status === 200 && admin.json.token, 'admin login');
  const t = admin.json.token;
  expect((await call('PUT', '/api/admin/price', { amountToman: 50 }, t)).status === 400, 'reject too-low price');
  expect((await call('PUT', '/api/admin/price', { amountToman: 149000 }, t)).status === 200, 'set price');
  const p2 = await call('GET', '/api/price');
  expect(p2.json.amountToman === 149000, 'public price reflects admin change');
  expect((await call('GET', '/api/admin/price', null, t)).json.amountToman === 149000, 'admin get price');
  const users = await call('GET', '/api/admin/users', null, t);
  expect(users.json.users.some((u) => u.mobile === mobile && u.paid === false), 'admin users list includes new unpaid user');
}
const cb = await call('GET', '/api/pay/callback?Authority=A000000000000000000000000000unknown&Status=OK');
expect(cb.status === 303 && /payment=failed/.test(cb.location || ''), 'unknown authority callback redirects to failed');
const pay = await call('POST', '/api/pay', { mobile, password });
console.log('pay result (sandbox):', JSON.stringify(pay.json));
