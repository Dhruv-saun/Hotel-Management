# Deployment Guide — Hotel Table Manager

This guide deploys **Hotel Table Manager** as a single production container (`Dockerfile`) serving the built React frontend, REST API (`/api`), and realtime Socket.IO (`/socket.io`) from one HTTPS URL, backed by a managed PostgreSQL 16 database (**Supabase**, **Neon**, **Render Postgres**, or **Railway Postgres**).

---

## 1. Required Production Environment Variables

Never commit real secrets. Set these in your hosting platform's environment settings:

| Variable | Example / Notes |
|---|---|
| `NODE_ENV` | `production` (required — disables dev default PIN `1234`) |
| `PORT` | `4000` (or the port injected by your host) |
| `DATABASE_URL` | Managed PostgreSQL 16 connection string (with `?sslmode=require` if required by provider) |
| `AUTH_SECRET` | Random secret string, **minimum 16+ characters** (e.g. `openssl rand -hex 32`) |
| `PUBLIC_URL` | Your final public HTTPS URL (e.g. `https://your-hotel-app.onrender.com`) |
| `CORS_ORIGINS` | Same as `PUBLIC_URL` (comma-separated if using multiple domains) |
| `TRUST_PROXY` | `1` (required behind Render/Railway/Fly/Cloudflare/Nginx so `req.ip` is accurate) |
| `TABLE_CODE_LENGTH` | `4` to `6` (default `4`) |
| `STAFF_LOGIN_MAX_ATTEMPTS` | Default `5` |
| `STAFF_LOGIN_WINDOW_MINUTES` | Default `15` |
| `CALL_ESCALATION_SECONDS` | Default `60` |
| `REBALANCE_AFTER_MINUTES` | Default `5` |

---

## 2. Create the Initial Production Accounts

The schema applies automatically on server startup (`applySchema`). Because `npm run db:seed` **refuses** to seed default PIN `1234` in production, seed with a strong custom PIN:

```bash
NODE_ENV=production \
DATABASE_URL="<your-managed-postgres-url>" \
INITIAL_PIN="<strong-unique-pin-not-1234>" \
node -e "import('./backend/src/seed.js').then(m => m.seedDatabase(undefined, { pin: process.env.INITIAL_PIN }).then(() => process.exit(0)))"
```

> Immediately log in as `Admin`, change the Admin PIN, and update every staff member's PIN (or create staff accounts inside **Admin → Setup**).

---

## 3. Deploy Using Docker (Render / Railway / Fly.io / Cloud Run)

### Option A: Render / Railway (easiest)
1. Push this repository to GitHub.
2. Create a new **Web Service** from the repo and select **Docker** (uses the root `Dockerfile`).
3. Create a managed **PostgreSQL 16** database (or use **Supabase** and copy its Postgres connection string).
4. Set all environment variables from Section 1.
5. Deploy! Health check path: `/api/health`.

### Option B: Build & Run Locally with Docker
```bash
docker build -t hotel-table-manager .
docker run --rm -p 4000:4000 \
  -e NODE_ENV=production \
  -e DATABASE_URL="postgres://..." \
  -e AUTH_SECRET="replace-with-long-random-secret" \
  -e PUBLIC_URL="https://your-domain.com" \
  -e CORS_ORIGINS="https://your-domain.com" \
  -e TRUST_PROXY=1 \
  hotel-table-manager
```

---

## 4. Post-Deploy Verification Checklist

1. `GET https://<your-domain>/api/health` returns `{"status":"ok","env":"production"}`.
2. Verify `Admin` cannot log in with `1234` in production.
3. Open **Admin → Setup**, verify QR links point to `https://<your-domain>/t/T1` etc., and print the QR sheet.
4. Scan `T1` on a real phone over mobile data and complete a full order → cook → helper handoff → deliver → bill → receipt download → UPI auto-close flow.
5. Test wrong staff PIN lockout (5 failed tries → HTTP `429`).
