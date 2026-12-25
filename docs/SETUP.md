# Setup & Deployment Guide

This guide covers Firebase console configuration, local development, rule testing, and deployment. Keep real credentials and `<ADMIN_UID>` values out of version control.

## 1. Prerequisites

- **Node.js 20+**
- **Firebase project** (Spark / Starter tier works; no Firebase Admin SDK or custom claims are required)
- **Java JRE 11+** (only for `npm run test:rules` local emulator tests)
- Optional: **Gemini API key** for live server-side classification (falls back to heuristics when omitted)
- Optional: **Upstash Redis REST** URL and token for distributed rate limiting

## 2. Firebase Console Setup

1. **Create or select a Firebase project** and register a **Web app** to obtain your client config values.
2. **Create a Firestore database** (note the database ID if it is not `(default)`).
3. **Authentication → Sign-in method**:
   - Enable **Anonymous** (used silently by students on public pages).
   - Enable **Email/Password** (used by the single administrator).
4. **Authentication → Settings → User actions**:
   - Ensure **Enable create (sign-up)** is enabled if anonymous sign-in fails with `auth/admin-restricted-operation`.
5. **Authentication → Settings → Authorized domains**:
   - Add `localhost`, plus your preview and production hostnames.
6. **Create the single administrator account**:
   - Under **Authentication → Users**, add one Email/Password user with a strong password.
   - Copy that user's **User UID**. Treat it as `<ADMIN_UID>`.

## 3. Configure Environment & Rules

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Set the required Firebase client variables (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_DOMAIN`, and `VITE_FIREBASE_FIRESTORE_DATABASE_ID` if non-default).
3. Set `VITE_ADMIN_UID=<ADMIN_UID>` in `.env`.
4. Confirm `isAdmin()` in `firestore.rules` matches the same `<ADMIN_UID>` value:
   ```text
   request.auth.uid == '<ADMIN_UID>'
   ```
   *(If you change the admin UID, update both `VITE_ADMIN_UID` and `firestore.rules`, then redeploy rules.)*
5. Optionally set `GEMINI_API_KEY` (server-side only, **no** `VITE_` prefix), `VITE_INSTITUTION_NAME`, `VITE_CAMPUS_LOCATIONS`, `VITE_EMERGENCY_PHONE`, `VITE_CAMPUS_SECURITY_PHONE`, and `VITE_REVIEW_TARGET_HOURS`.

## 4. Deploy Firestore Rules & Indexes

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes --project <your-firebase-project-id>
```

After deploying:
1. Open the app and click the **Administrator** sign-in option.
2. Sign in with the admin email and password.
3. If the email is not yet verified, click **Send verification email**, verify it via the inbox link, and sign in again.

## 5. Run Locally

```bash
npm install
# or: bun install --frozen-lockfile

npm run dev
```

Open `http://localhost:3000`. The health check endpoints are `GET /health` and `GET /api/health`.

## 6. Verification & Rule Tests

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

To run the Firestore Emulator security rule tests (requires **Java JRE 11+** on `PATH`):

```bash
npm run test:rules
```

Emulator ports configured in `firebase.json`: Firestore `127.0.0.1:8080`, Auth `127.0.0.1:9099`.

## 7. Deployment

### Full-Stack Node Server (Recommended)
1. Build both the client and Express server:
   ```bash
   npm run build
   ```
   This outputs `dist/client/` (Vite SPA) and `dist/server/server.cjs` (bundled Express server).
2. Configure environment variables on your host:
   - All required `VITE_*` variables at **build time**
   - `PORT` (defaults to `3000`), `NODE_ENV=production`, `APP_URL`, optional `ALLOWED_ORIGINS`, `GEMINI_API_KEY`, and optional Upstash Redis credentials at **runtime**
3. Start the server:
   ```bash
   npm run start
   ```

### Static SPA Config (`vercel.json`)
The repository includes `vercel.json` targeting `dist/client` with SPA fallback rewrites (excluding `/api/`, `/assets/`, and favicon/OG image files). If you host only the static client bundle, you must separately deploy the Express server (or compatible backend) for `/api/v1/ai/classify-incident` and `/api/v1/ai/analyze-image`; otherwise the client cannot reach Gemini endpoints.
