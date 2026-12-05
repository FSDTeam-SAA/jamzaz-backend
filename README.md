# TrendBurst API

Node.js (plain JavaScript, ES modules) · Express 5 · MongoDB Atlas (Mongoose) · Zod.

## Setup

```bash
npm install
cp .env.example .env          # then fill it in (see below)
npm run seed:admin            # creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD
npm run seed:demo             # optional: demo users, products, payments for the admin dashboard
npm run dev                   # http://localhost:4000/api/health
```

Required in `.env`:

| Variable | What |
|---|---|
| `MONGODB_URI` | Atlas connection string, with the database name before the `?` |
| `JWT_ACCESS_SECRET`, `OTP_SECRET` | 32+ random characters each: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `CLIENT_URL` | Allowed browser origins, comma-separated: the website (`http://localhost:3000`) and the admin app (`http://localhost:3001`) |
| `SMTP_*` | Needed in production for OTP emails. Empty locally: codes are printed in the API console. |

In Atlas, allow the server's IP under **Network Access**, and give the app a database user with access to this database only.

The frontend needs `NEXT_PUBLIC_API_URL=http://localhost:4000/api`.

## Auth model

- Login sets two **httpOnly cookies**: `tb_access` (JWT, 15 min) and `tb_refresh` (opaque, 7 days, stored hashed).
- `POST /api/auth/refresh` rotates the refresh token. Reusing an old one (after a 30 s grace for parallel tabs) ends every session of that user.
- Every authenticated request reloads the user, so a ban takes effect immediately.
- Signup requires email verification with a 6-digit code (10 min, 5 attempts, 1 resend per minute).
- Admins are created only with `npm run seed:admin`; there is no public way to become admin.
- **Production:** frontend and API must share a parent domain (e.g. `trendburst.io` + `api.trendburst.io`) and `COOKIE_DOMAIN=.trendburst.io`, otherwise the browser will not send the cookies and the frontend route guard cannot see them.

## Response format

```json
{ "success": true, "message": "OK", "data": {} }
{ "success": true, "message": "OK", "data": [], "pagination": { "page": 1, "limit": 10, "total": 24, "pages": 3 } }
{ "success": false, "message": "Incorrect code. 4 attempts left.", "code": "OTP_INCORRECT", "errors": { "otp": "Incorrect code" } }
```

## Endpoints

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/signup` | `{firstName, lastName, email, password, confirmPassword}` → sends verify code |
| POST | `/api/auth/login` | `{email, password}` → 403 `EMAIL_NOT_VERIFIED` if not verified (a new code is sent) |
| POST | `/api/auth/verify-otp` | `{email, otp, purpose: "verify"}` → logs in · `purpose: "reset"` → `{resetToken}` |
| POST | `/api/auth/resend-otp` | `{email, purpose}` |
| POST | `/api/auth/forgot-password` | `{email}` — same answer whether or not the email exists |
| POST | `/api/auth/reset-password` | `{email, token, newPassword, confirmPassword}` |
| POST | `/api/auth/refresh` · `/api/auth/logout` | cookie based |
| GET | `/api/auth/me` | current user |
| PATCH | `/api/users/me` | `{firstName, lastName}` |
| PATCH | `/api/users/me/password` | `{currentPassword, newPassword}` — signs out other devices |
| GET | `/api/admin/stats` | revenue / products / clicks cards with sparklines |
| GET | `/api/admin/revenue-trend?range=daily\|weekly\|monthly\|yearly` | last 24 h / 7 d / 30 d / 12 months |
| GET | `/api/admin/users-chart?months=6` | sign-ups per month, % change vs previous month |
| GET | `/api/admin/recent-activity?days=7&limit=10` | |
| GET | `/api/admin/users?search=&status=&page=&limit=` | includes plan and usage (High ≥ 50, Medium ≥ 10 actions in 7 days) |
| PATCH | `/api/admin/users/:id/ban` · `/unban` | ban ends the user's sessions |
| GET | `/api/admin/products?search=&marketplace=&page=` | |
| PATCH | `/api/admin/products/:id` | `{name, category}` — stored as admin overrides, the 48 h refresh will not undo them |
| GET | `/api/admin/categories` | |
| GET | `/api/admin/subscriptions?search=&plan=&status=&page=` | |

Not built yet: subscription block/unblock (decided later with Stripe), Stripe billing, marketplace ingestion + trending score, user-dashboard endpoints (trending, wishlist, activity logs).

## Tests

```bash
npm test
```

Uses an in-memory MongoDB, which on Windows needs the
[Microsoft Visual C++ Redistributable (x64)](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist).
Alternatively run against a separate Atlas test cluster: `TEST_MONGODB_URI=<uri> npm test`
(each test file creates and drops its own temporary database — never point this at production).

## Demo data

`npm run seed:demo` inserts clearly marked fake data (users on the reserved `@demo.trendburst.test` domain, products with `DEMO-` ids, placeholder payment amounts). Run it again to regenerate, or `npm run seed:demo -- --clear` to remove it. It refuses to run with `NODE_ENV=production`.
