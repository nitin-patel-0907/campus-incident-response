# AI Campus Incident Response System

A full-stack campus safety and incident triage application built with **React 18**, **TypeScript**, **Vite**, **Tailwind CSS**, **Cloud Firestore**, and **server-side Gemini classification** via `@google/genai`.

## Features

- **Incident Reporting & Triage (`/report`)**: Submit incident reports with optional anonymous mode, spam/gibberish filtering, and optional photo attachment screening. Reports are classified server-side by Gemini (`POST /api/v1/ai/classify-incident` and `POST /api/v1/ai/analyze-image`).
- **Transparent Fallback Mode**: When `GEMINI_API_KEY` is not configured or an upstream model request fails, classification transparently falls back to deterministic rule-based heuristics in `src/lib/heuristics.ts` and tags each stored record with `source: "gemini"` or `source: "heuristic_fallback"`.
- **Dashboard Analytics (`/`)**: Real-time charts and KPI cards computed from bounded Cloud Firestore queries.
- **Incident History (`/history`)**: Searchable, filterable record table with detail inspection, protected reporter PII lookup (`/incidents/{id}/private`), resolution sign-off, and spam moderation (admin only).
- **Human Review Queue (`/review`)**: Triage queue for high/critical incidents, harassment reports, and flagged media attachments with approve/escalate/request-info actions.
- **Insights & Simulation (`/insights`)**: Policy compliance checklist, location hotspots, day-of-week activity charts, and simulation runner using local heuristic classification.

## Architecture

- **Frontend (`src/`)**: React 18 SPA using React Router, TanStack Query, shadcn/ui primitives (Radix UI + Tailwind CSS), Recharts, React Hook Form + Zod, Framer Motion, and Sonner toasts.
- **Primary Data Store (Cloud Firestore)**: All incident, review queue, user profile, and append-only audit log reads/writes go directly from `src/lib/firestoreStore.ts` to Cloud Firestore under strict security rules (`firestore.rules`).
- **Thin Backend (`server.ts`)**: Express 5 server serving the Vite dev middleware (or static `dist/` in production) plus two AI proxy endpoints:
  - `POST /api/v1/ai/classify-incident` — structured JSON triage using `@google/genai` (`gemini-helium`) with heuristic fallback.
  - `POST /api/v1/ai/analyze-image` — multipart image upload (`multer`, 10 MB max) analyzed with Gemini Vision and heuristic fallback.
  - `GET /api/health` — basic service health check and `geminiConfigured` flag.

See [security_spec.md](./security_spec.md) and [firebase-blueprint.json](./firebase-blueprint.json) for the full data model, split-PII isolation strategy, and Firestore rules contract.

## Important Security Notice — Admin Email Bootstrap

Before deploying `firestore.rules`, replace the placeholder email inside `isAdmin()` in `firestore.rules`:

```js
// TEMPORARY BOOTSTRAP — replace with your own email before deploying
request.auth.token.email == 'owner@example.edu'
```

Replace `'owner@example.edu'` with your verified admin Google account email (or manage admin UIDs in the read-only `/admins/{uid}` Firestore collection), and set `VITE_ADMIN_EMAIL` in `.env` to match.

## Environment Variables

Copy `.env.example` to `.env` and fill in your values:

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Client | Firebase Web API key |
| `VITE_FIREBASE_PROJECT_ID` | Client | Firebase project ID |
| `VITE_FIREBASE_APP_ID` | Client | Firebase web app ID |
| `VITE_FIREBASE_AUTH_DOMAIN` | Client | Firebase Auth domain |
| `VITE_FIREBASE_STORAGE_BUCKET` | Client | Firebase Storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client | Firebase messaging sender ID |
| `VITE_FIREBASE_FIRESTORE_DATABASE_ID` | Client | Firestore database ID (e.g. `(default)` or named DB) |
| `VITE_FIREBASE_OAUTH_CLIENT_ID` | Client | Google OAuth client ID |
| `VITE_ADMIN_EMAIL` | Client | Optional admin email bootstrap matching `firestore.rules` |
| `GEMINI_API_KEY` | Server only | Gemini API key for `/api/v1/ai/*` routes (never prefix with `VITE_`) |

## Project Structure

```text
├── server.ts                  # Express 5 server + Gemini AI endpoints + SPA host
├── firestore.rules            # Firestore security rules (split-PII, append-only audit logs)
├── firebase-blueprint.json    # Collection & entity schema blueprint
├── security_spec.md           # Security specification & access control invariants
├── src/
│   ├── App.tsx                # Lazy-loaded routes & providers
│   ├── index.css              # Tailwind theme tokens & dark-mode Recharts overrides
│   ├── components/
│   │   ├── AppLayout.tsx      # Navigation shell, auth & theme controls
│   │   ├── DashboardPrimitives.tsx
│   │   ├── ErrorBoundary.tsx
│   │   ├── FirebaseProvider.tsx
│   │   └── ui/                # Reusable shadcn/ui primitives
│   ├── lib/
│   │   ├── firebase.ts        # Firebase SDK init from VITE_FIREBASE_* env vars
│   │   ├── firestoreStore.ts  # Direct Firestore CRUD & analytics queries
│   │   ├── heuristics.ts      # Shared pure heuristic classifier & spam filter
│   │   ├── incidentEngine.ts  # Client AI caller + heuristic fallback wrapper
│   │   └── __tests__/         # Vitest unit & static rules tests
│   └── pages/
│       ├── DashboardPage.tsx
│       ├── ReportIncidentPage.tsx
│       ├── IncidentHistoryPage.tsx
│       ├── HumanReviewPage.tsx
│       └── InsightsPage.tsx
```

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

The server listens on `http://localhost:3000`.

## Scripts

- `npm run dev` — Start Express + Vite dev server on port 3000
- `npm run build` — Build frontend bundle (`dist/`) and server bundle (`dist/server.cjs`)
- `npm start` — Run the production server (`node dist/server.cjs`)
- `npm run lint` — Run ESLint (including `@firebase/eslint-plugin-security-rules`)
- `npm test` — Run Vitest unit and rules verification tests
- `npx tsc --noEmit -p tsconfig.app.json` — Type-check client TypeScript

## License

MIT — see [LICENSE](./LICENSE).
