# سرور ورود پولی زبان‌یار | Zaban-Yar paid-login server

سرور کوچک و قابل‌حمل Node.js (Express) برای ثبت‌نام، ورود و پرداخت با **درگاه زرین‌پال**. به Firebase یا هیچ سرویس خارجی دیگری وابسته نیست و روی هر میزبان Node (لیارا، پارس‌پک، آروان، VPS، Docker) اجرا می‌شود. داده‌ها در یک فایل JSON ذخیره می‌شوند.

A small portable Node.js (Express) backend for sign-up, login and **ZarinPal** payments. No Firebase or other foreign service; runs on any Node host (Liara, Docker, a VPS). Data lives in a single JSON file.

## چطور کار می‌کند | How it works

1. کاربر با موبایل (`09xxxxxxxxx`) و رمز ثبت‌نام می‌کند (`POST /api/register`، رمز با bcrypt هش می‌شود).
2. ورود (`POST /api/login`) فقط وقتی توکن JWT می‌دهد که پرداخت کاربر تأیید شده باشد؛ وگرنه `402 {needsPayment:true}`.
3. صفحهٔ پرداخت قیمت را از `GET /api/price` می‌خواند؛ دکمهٔ «پرداخت با زرین‌پال» `POST /api/pay` را صدا می‌زند ← سرور درخواست v4 (`/pg/v4/payment/request.json`، واحد `IRT` = تومان) می‌سازد، مبلغ را کنار Authority ذخیره می‌کند و آدرس `StartPay` را برمی‌گرداند.
4. زرین‌پال کاربر را به `GET {PUBLIC_API_URL}/api/pay/callback?Authority=…&Status=…` برمی‌گرداند. اگر `Status=OK` باشد، سرور با **همان مبلغ ذخیره‌شده** `verify.json` را صدا می‌زند؛ کد `100` یا `101` یعنی پرداخت موفق: `ref_id` ذخیره و کاربر «پرداخت‌شده» می‌شود.
5. کاربر به `FRONTEND_URL?payment=success&ref=…` (یا `?payment=failed`) برمی‌گردد و وارد می‌شود.

English: register → login returns 402 until paid → `/api/pay` creates a v4 payment request (amount in Toman, `IRT`) and returns the StartPay URL → ZarinPal redirects to `/api/pay/callback` → the server verifies with the amount stored at request time (code 100/101 = paid), saves `ref_id`, marks the user paid, and redirects to the frontend with `?payment=success&ref=…` or `?payment=failed`. Callbacks are idempotent (a repeated callback for a paid authority just redirects to success).

## API

| Method | Path | Body / notes |
|---|---|---|
| GET | `/api/price` | public → `{amountToman, currency:"IRT", sandbox}` |
| POST | `/api/register` | `{mobile, password}` → 201 / 400 / 409 |
| POST | `/api/login` | `{mobile, password}` → `{token}` if paid, **402** `{needsPayment:true}` if not, 401 wrong password. Rate-limited (10 failures / 15 min / IP) |
| GET | `/api/me` | `Authorization: Bearer <token>` → 200 if the token is valid and user is paid |
| POST | `/api/pay` | `{mobile, password}` → `{url, authority, amountToman}` (redirect the browser to `url`) |
| GET | `/api/pay/callback` | ZarinPal redirect target (`Authority`, `Status`) → 303 to the frontend |
| POST | `/api/admin/login` | `{password}` → admin JWT (12h). Rate-limited (5 failures / 15 min) |
| GET / PUT | `/api/admin/price` | admin token; PUT `{amountToman}` (integer ≥ 1000) |
| GET | `/api/admin/users` | admin token → `{users:[{mobile, paid, refId, createdAt, paidAt}], total, paid}` |

## متغیرهای محیطی | Environment variables

| Variable | Default | Description |
|---|---|---|
| `ZARINPAL_MERCHANT_ID` | — | مرچنت کد ۳۶ نویسه‌ای زرین‌پال (UUID) |
| `ZARINPAL_SANDBOX` | `true` | `true` → `https://sandbox.zarinpal.com` ، `false` → `https://payment.zarinpal.com` |
| `ADMIN_PASSWORD` | — (required, ≥ 8 chars) | رمز پنل مدیریت |
| `JWT_SECRET` | — (required, ≥ 32 chars) | کلید امضای توکن‌ها؛ تغییرش همه را خارج می‌کند |
| `FRONTEND_URL` | `http://localhost:5173/learnenglish/` | آدرس برنامه؛ بعد از پرداخت به این‌جا برمی‌گردد. مثال: `https://sayeroshan031-ctrl.github.io/learnenglish/` |
| `PUBLIC_API_URL` | `http://localhost:$PORT` | آدرس عمومی همین سرور (برای ساخت callback) |
| `CORS_ORIGIN` | origin of `FRONTEND_URL` | originهای مجاز، با کاما جدا. مثال: `https://sayeroshan031-ctrl.github.io` |
| `DEFAULT_PRICE_TOMAN` | `100000` | قیمت اولیه تا وقتی مدیر قیمت را تغییر دهد |
| `DATA_FILE` | `./data/db.json` | محل فایل داده؛ باید روی دیسک ماندگار باشد |
| `PORT` | `3000` | |
| `TRUST_PROXY` | `1` | تعداد پراکسی‌های جلوی برنامه (برای IP درست در محدودیت تلاش) |

نمونه: [`.env.example`](./.env.example)

## اجرای محلی و تست Sandbox | Local run & sandbox test

```bash
cd server
npm ci
export ZARINPAL_SANDBOX=true
export ZARINPAL_MERCHANT_ID=$(node -e "console.log(crypto.randomUUID())")   # sandbox accepts any UUID
export ADMIN_PASSWORD=local-admin-pass-123
export JWT_SECRET=local-secret-0123456789abcdef0123456789
export FRONTEND_URL=http://localhost:5173/learnenglish/
export PUBLIC_API_URL=http://localhost:3000
npm start
# in another terminal
ADMIN_PASSWORD=local-admin-pass-123 npm run smoke     # register / 402 login / price / admin endpoints / pay request
```

سپس در ریشهٔ پروژه یک `.env.local` با `VITE_PAID_LOGIN=true` و `VITE_API_URL=http://localhost:3000` بسازید و `npm run dev` را اجرا کنید. در صفحهٔ sandbox زرین‌پال دکمهٔ «پرداخت» را بزنید؛ به برنامه با `?payment=success&ref=…` برمی‌گردید و می‌توانید وارد شوید. پنل مدیریت: `http://localhost:5173/learnenglish/admin`.

Then create `.env.local` in the repo root with `VITE_PAID_LOGIN=true` and `VITE_API_URL=http://localhost:3000`, run `npm run dev`, register, press «پرداخت با زرین‌پال», press «پرداخت» on the sandbox page, and you land back with `?payment=success&ref=…`. Admin panel: `/learnenglish/admin`.

## رفتن به حالت واقعی | Switching to live

1. وقتی مرچنت کد زرین‌پال تأیید شد، آن را در `ZARINPAL_MERCHANT_ID` بگذارید.
2. `ZARINPAL_SANDBOX=false` کنید و سرور را ری‌استارت کنید (در لاگ: `ZarinPal LIVE mode`).
3. دامنهٔ `PUBLIC_API_URL` باید در پنل زرین‌پال به‌عنوان دامنهٔ درگاه ثبت شده باشد (زرین‌پال callback را فقط برای دامنهٔ ثبت‌شده قبول می‌کند).
4. یک پرداخت کوچک واقعی انجام دهید و در `/admin` کد پیگیری را ببینید.

English: put the approved merchant ID in `ZARINPAL_MERCHANT_ID`, set `ZARINPAL_SANDBOX=false`, restart, make sure the callback domain (`PUBLIC_API_URL`) is the domain registered for your terminal in the ZarinPal panel, then make one small real payment and check `/admin`.

## استقرار | Deploy

### لیارا (Liara) — نمونه
1. در لیارا یک برنامهٔ **NodeJS** و یک **دیسک** به نام `data` بسازید (فایل [`liara.json`](./liara.json) دیسک را به پوشهٔ `data` وصل می‌کند).
2. متغیرهای محیطی بالا را در بخش «تنظیمات ← متغیرها» وارد کنید؛ `DATA_FILE=./data/db.json` و `PUBLIC_API_URL=https://<app>.liara.run`.
3. از داخل پوشهٔ `server`:
   ```bash
   npm i -g @liara/cli
   liara login
   liara deploy --app <app-name> --port 3000
   ```
4. آدرس `https://<app>.liara.run/api/health` باید `{"ok":true}` بدهد.

### Docker (any host / VPS)
```bash
cd server
docker build -t zabanyar-api .
docker run -d --name zabanyar-api -p 3000:3000 --env-file .env -v zabanyar-data:/app/data zabanyar-api
```
Put it behind HTTPS (nginx/Caddy). Back up the `data` volume (`db.json`) regularly — it holds users and payment records.

## امنیت | Security notes
- رمزها با bcrypt هش می‌شوند؛ رمز مدیر با مقایسهٔ زمان‌ثابت چک می‌شود.
- ورود، پرداخت و ورود مدیر محدودیت تلاش دارند؛ ثبت‌نام هم ۱۰ بار در ساعت برای هر IP.
- مبلغ verify همیشه از رکورد ذخیره‌شده خوانده می‌شود، نه از کاربر.
- فایل داده با اجازهٔ `600` و نوشتن اتمی (temp + rename) ذخیره می‌شود؛ اگر فایل خراب باشد سرور بالا نمی‌آید تا داده رونویسی نشود.
