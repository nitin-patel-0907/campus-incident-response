# Campus Incident Response AI

A full-stack campus safety and emergency incident reporting platform built with **React 18**, **TypeScript**, **Vite**, **Tailwind CSS**, **Express**, **Cloud Firestore**, and **server-side Gemini classification** via `@google/genai`.

## Requirements

- **Node.js `>= 20.0.0`**
- **Firebase project** with Cloud Firestore and Authentication enabled
- **Java (JRE 11+)** only if running the local Firestore Rules Emulator tests (`npm run test:rules`)

## Repository Structure

```text
.
├── docs/
│   └── SECURITY.md                 # Security model, privacy separation, and rules reference
├── firebase/
│   └── firestore.indexes.json      # Composite indexes for ownerId + createdAt queries
├── firestore.rules                 # Default-deny Firestore security rules (single admin line 34)
├── public/
│   ├── favicon.ico
│   ├── favicon.svg
│   └── og-image.svg
├── scripts/
│   └── set-admin-claim.mjs         # ADC script to attach { admin: true } custom claim
├── server/
│   ├── config/env.ts               # Env validation and CORS allowlist loader
│   ├── middleware/
│   │   ├── appCheck.ts             # Optional Firebase App Check verification
│   │   ├── errorHandler.ts         # Sanitized JSON API error handler
│   │   └── rateLimit.ts            # Upstash Redis REST fixed-window + in-memory fallback
│   ├── routes/
│   │   ├── aiRoutes.ts             # POST /api/v1/ai/classify-incident, analyze-image
│   │   ├── healthRoutes.ts         # GET /health ({ status, timestamp })
│   │   └── trackingRoutes.ts       # POST /api/v1/tracking/lookup (honest 503 without Admin SDK)
│   ├── services/
│   │   ├── geminiService.ts        # Server-side @google/genai classification with XML fencing
│   │   ├── trackingService.ts      # Tracking code normalization and timing-safe hash verifier
│   │   └── uploadService.ts        # Multer memory-only upload validation (10 MB max)
│   └── index.ts                    # Express app factory (serves dist/client in production)
├── src/
│   ├── app/
│   │   ├── App.tsx                 # Route definitions and admin route guard
│   │   └── main.tsx                # App entry point, ThemeProvider, QueryClient, ErrorBoundary
│   ├── components/
│   │   ├── layout/                 # AppShell, Sidebar, AdminLoginDialog, SessionStatusBanner
│   │   ├── shared/                 # ConfirmDialog, DashboardPrimitives, EmergencyBar, ErrorBoundary
│   │   └── ui/                     # Reusable UI primitives
│   ├── features/
│   │   ├── admin/                  # AdminPanelPage (adminDb, CSV export, resolve/reopen/spam)
│   │   ├── analytics/              # DashboardPage, InsightsPage
│   │   ├── auth/                   # FirebaseProvider (isolated guest/admin apps), authErrors
│   │   ├── history/                # IncidentHistoryPage (same-browser report tracking)
│   │   ├── incidents/              # reportSchema, useIncidentSubmission, ReportFormFields, ReportConfirmationCard, ReportIncidentPage
│   │   └── review/                 # HumanReviewPage
│   ├── lib/
│   │   ├── firebase/               # appCheck, client, types, incident/review/audit/analytics repos
│   │   ├── utils/                  # cn, csvExport, tracking
│   │   └── validation/             # heuristics, imageValidation, incidentEngine
│   └── index.css                   # Tailwind CSS theme tokens (warm ivory / charcoal / burnt orange / olive)
├── tests/
│   ├── firestore-emulator/         # @firebase/rules-unit-testing suite (11 scenarios)
│   └── unit/                       # Vitest unit, static rules, and Express API tests
├── firebase.json                   # Points Firebase CLI to firestore.rules and firebase/firestore.indexes.json
├── vercel.json                     # Static SPA hosting config (outputDirectory: dist/client)
├── vite.config.ts                  # Client build output: dist/client (no sourcemaps)
└── vitest.config.ts                # Unit & API test runner config
```

## Access Model

### Public Visitors (No Login Required)

- Opens directly to the **Command Center (`/`)** with no login screen or registration form.
- Uses **silent Firebase Anonymous Authentication** on the default Firebase app instance to create a browser-scoped session UID.
- **Identified Report (Default)**: Requires **Full Name** (min 2 chars) and **University ID / Roll Number** (min 2 chars), plus optional role and phone/email. Stored separately in `/incidents/{id}/private/reporter` (enforced by both client validation and `firestore.rules`).
- **Stay Anonymous**: Hides and clears identity fields and blocks `/incidents/{id}/private/reporter` creation in Firestore rules (`anonymous == false` check).
- Unsent report drafts stay strictly in React memory — never persisted to `localStorage`.
- **End Guest Session** (with confirmation dialog) clears the anonymous session and React Query cache for shared computers.
- Cross-device lookup (`POST /api/v1/tracking/lookup`) is intentionally locked (`503` + `incidentTracking` default-deny) until a trusted Admin SDK backend is configured.

### Single Authorized Administrator

- Visible lock entry in the sidebar opens the **Administrator Login** dialog (no self-registration).
- Uses an isolated named Firebase app instance (`campus-admin-session`) with `browserSessionPersistence` so signing in/out never interrupts the visitor's guest session.
- Enforces **all three checks** in both UI and `firestore.rules`:
  1. Verified email (`request.auth.token.email_verified == true`)
  2. Email/Password provider (`request.auth.token.firebase.sign_in_provider == 'password'`)
  3. Exact email match (`request.auth.token.email == 'nkp.main8946@gmail.com'` at **`firestore.rules` line 34** and `VITE_ADMIN_EMAIL`)

## Required Firebase Console Setup (Manual)

1. **Enable Anonymous Sign-In & Allow Account Creation**:
   - Firebase Console → **Authentication** → **Sign-in method** → enable **Anonymous**.
   - To resolve `auth/admin-restricted-operation`, open **Authentication** → **Settings** → **User actions** and turn ON **Enable create (sign-up)**.
2. **Enable Email/Password Sign-In**:
   - Firebase Console → **Authentication** → **Sign-in method** → enable **Email/Password**.
3. **Authorized Domains**:
   - Firebase Console → **Authentication** → **Settings** → **Authorized domains** → add your dev, preview, and production hostnames.
4. **Create & Verify the Single Admin Account**:
   - Create `nkp.main8946@gmail.com` under **Authentication** → **Users** with a strong unique password (do not reuse any password shown in screenshots).
   - Click **Send Verification Email** in the app's Admin Login dialog, open the verification link, and confirm it is verified.
5. **Deploy Firestore Rules & Indexes**:
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules,firestore:indexes --project your-project-id
   ```
   If you change the admin email, update both `VITE_ADMIN_EMAIL` and **`firestore.rules` line 34**, then redeploy rules.
6. **Optional — Custom Claim Hardening**:
   If you later migrate off Starter Tier to a project where you manage IAM, you can optionally attach a server-issued `{ admin: true }` claim via `FIREBASE_PROJECT_ID=your-project-id npm run set-admin-claim` and re-add `request.auth.token.admin == true` to `firestore.rules`.
7. **Optional — Firebase App Check**:
   - Enable **App Check** with reCAPTCHA v3, set `VITE_FIREBASE_APP_CHECK_SITE_KEY` on the client, and set `APP_CHECK_ENFORCED=true` on the server once ready.

## Environment Variables

See `.env.example` for the complete template:

- **Client (`VITE_*`)**: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_FIRESTORE_DATABASE_ID`, `VITE_ADMIN_EMAIL`, `VITE_EMERGENCY_PHONE`, `VITE_CAMPUS_SECURITY_PHONE`, `VITE_FIREBASE_APP_CHECK_SITE_KEY`
- **Server only**: `GEMINI_API_KEY`, `PORT` (default `3000`), `APP_URL`, `ALLOWED_ORIGINS`, `APP_CHECK_ENFORCED` (`false` by default), `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`

## Deployment Notes

- **AI Studio / Full-Stack Node Host**: Build with `npm run build` (`dist/client` for public assets, `dist/server/server.cjs` for Express) and start with `npm start`. In production, Express serves strictly `dist/client` (never `dist/server` or sourcemaps). Health probe: `GET /health` returns `{ "status": "ok", "timestamp": "..." }`.
- **Vercel**: `vercel.json` serves the static SPA from `dist/client`. Because Express routes (`/api/v1/*`, `/health`) are not automatically executed as a long-running Node server on Vercel static hosting, deploy the Express backend separately (e.g., Cloud Run / Render / Fly.io) or convert the routes into Vercel Serverless Functions and update API routing accordingly.

## Scripts

```bash
npm run dev              # Start Express + Vite dev server on port 3000
npm run typecheck        # Run TypeScript checks (client + server)
npm run lint             # Run ESLint across src/, tests/, and server/
npm test                 # Run Vitest unit, static rules, and Express API tests
npm run test:rules       # Run Firestore Emulator rules tests (requires Java 11+)
npm run build            # Build dist/client and dist/server/server.cjs
npm start                # Run production server (node dist/server/server.cjs)
npm run set-admin-claim  # Attach { admin: true } claim to verified admin user
```
