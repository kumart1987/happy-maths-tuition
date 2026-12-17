# Happy Maths Tuition (HMT)

Mobile-first installable PWA (React + TypeScript + Vite) backed by a portable Node.js/Express REST API and PostgreSQL (Supabase or any PostgreSQL instance).

## Project structure

- `server/` — Portable REST API (`Express + TypeScript + pg`) with JWT auth, role-based access control, file uploads, and idempotent SQL migrations.
- `web/` — Mobile-first PWA frontend (`React 18 + TypeScript + TanStack Query + vite-plugin-pwa`) matching `HMT_Design_Prototype_v14.html`.

## Quick start (any machine)

1. Configure environment variables:
   - Copy `server/.env.example` to `server/.env` and set `DATABASE_URL` and `JWT_SECRET`.
2. Install dependencies:
   ```bash
   npm run install:all
   ```
3. Apply SQL migrations and seed default templates + initial admin login (`9000000001`):
   ```bash
   npm run migrate
   npm run seed
   ```
4. Run API and mobile web app in development:
   ```bash
   npm run dev:server
   npm run dev:web
   ```
   Open `http://localhost:5173` on desktop or mobile (or install as a PWA from the browser).

## Build & Test

```bash
npm run build
npm test
```

## Deploy to Vercel (Frontend + API)

1. Push this repository to GitHub (`server/.env` is gitignored and never uploaded).
2. Import the GitHub repository in Vercel (keep the Root Directory as `.` — `vercel.json` configures both the `frontend` (`web`) and `backend` (`server`) Vercel Services).
3. Add these **Environment Variables** in Vercel Project Settings:
   - `DATABASE_URL` = your PostgreSQL connection string
   - `JWT_SECRET` = a long random secret string
   - `DB_SCHEMA` = `hmt`
   - `DB_SSL` = `auto`
4. Deploy. All `/api/*` requests are routed to the `backend` Express service (`server/src/index.ts`) and the PWA frontend is served from the `frontend` Vite service (`web`).

> Note: On serverless platforms like Vercel, `/tmp` is ephemeral for uploaded homework files; for long-term file persistence, pair with object storage or run `server/` on a persistent host/Docker.

## Docker (optional)

```bash
docker compose up --build
```
