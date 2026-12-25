# AI Campus Incident Response System

A mobile-first campus complaint and safety reporting app for Indian colleges, with anonymous or identified filing, Gemini-assisted triage, privacy-safe tracking, and an admin workspace.

![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Firestore%20%26%20Auth-FFCA28?logo=firebase&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-5.4-646CFF?logo=vite&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

**Live Demo:** [https://campus-incident-response.ai.studio](https://campus-incident-response.ai.studio)

## Problem It Solves

Campus safety complaints in Indian colleges are often delayed by paper registers, awkward reporting steps, and fears of exposure in sensitive cases like ragging or harassment. This app lets students submit reports quickly from a phone—anonymously or with their name—while giving a single verified administrator structured triage, human review safeguards, and privacy-preserving tracking.

## Features

### Student
- **Emergency-Ready Home (`/`)**: Tap-to-call national helplines (`112`, `1800-180-5522`, `181`, `1930`, `14416`), plus direct links to file, track, and view complaints—no public charts or student records exposed.
- **4-Step Complaint Wizard (`/report`)**:
  - 11 categories (`ragging`, `sexual_harassment`, `discrimination`, `harassment`, `medical`, `fire_electrical`, `theft`, `damage`, `hostel_mess_water`, `cyber`, `other`).
  - Sequential complaint IDs (`CIR-YYYY-000001`, Asia/Kolkata year) created atomically via `counters/{year}`.
  - Optional voice dictation (`en-IN` / `hi-IN`, hidden automatically when the browser lacks support).
  - Local draft auto-save (`cir_complaint_draft_v1`), cleared on submit or via **Clear draft**.
  - Optional photo upload inspected in memory (only short metadata is stored in Firestore).
  - Optional 10-digit Indian mobile validation and required DPDP privacy notice + consent checkbox.
- **Cross-Device Public Tracking (`/track`)**: One-time 12-character tracking code (`XXXX-XXXX-XXXX`) with Copy ID & Code, WhatsApp share (ID, code, and link only), and PNG slip download (no name or description). Reads `publicStatus/{SHA-256(incidentId:normalizedCode)}` with listing disabled.
- **My Complaints (`/history`)**: Shows complaints submitted from the current browser's anonymous Firebase session.
- **Language Toggle**: Switch between English (`EN`) and simple Hindi (`हिन्दी`) in the header.

### Admin
- **Isolated Single-Admin Login**: Uses a separate Firebase app instance (`campus-admin-session`) with `browserSessionPersistence`, requiring a verified email, Email/Password sign-in, and UID matching `<ADMIN_UID>` (`VITE_ADMIN_UID`).
- **Unified Admin Panel (`/admin`)**: Tabs for `Urgent`, `New`, `In review`, `Resolved`, `Spam`, `Insights`, and `Danger Zone`, with search/filter controls, CSV export, slide-over detail drawer, single-complaint deletion, and on-demand reveal of `/private/reporter` details.
- **Complaint Review Queue (`/review`)**: Human review queue prioritizing mandatory categories (`ragging`, `sexual_harassment`, `harassment`, `high`, `critical`) separately from AI triage recommendations.
- **Campus Safety Insights (`/insights`)**: Date-filtered charts (Recharts) and KPIs computed from stored Firestore records, with **Includes sample data** banner and **Hide sample data** toggle when sample records exist.
- **Sample Data & Danger Zone (`/admin` → Danger Zone)**:
  - Non-destructive **Load sample data** card (outside the red destructive area) adds 20 fictional Indian campus complaints tagged `isSampleData: true`, or **Remove sample data** to delete only sample records (password reauthentication required).
  - Retention cleanup (`Delete resolved complaints older than 30/90/180/365 days`) requiring password reauthentication.
  - **Clear all complaints** in 150-document batches (requires full CSV backup export including sample records, password reauthentication, and typing `DELETE ALL COMPLAINTS`; preserves accounts, counters, and audit logs).

## Screenshots

<!--
Add screenshots under docs/images/ and uncomment the lines below:

![Student Home](docs/images/home.png)
![Complaint Wizard](docs/images/report-wizard.png)
![Track Complaint](docs/images/track-complaint.png)
![Admin Panel](docs/images/admin-panel.png)
![Campus Safety Insights](docs/images/insights.png)
-->

*Screenshots will be added to `docs/images/` once captured.*

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript, Vite 5, React Router 6, Tailwind CSS, Radix UI, Framer Motion, Recharts, Lucide React |
| Forms & State | React Hook Form, Zod, TanStack Query |
| Backend | Express 5 (bundled with esbuild), Multer, CORS, optional Upstash Redis rate limiting |
| Database & Auth | Firebase Firestore & Firebase Auth (client SDK + `firestore.rules`) |
| AI Triage | `@google/genai` (`gemini-helium`) server-side with rule-based heuristic fallback |
| Testing | Vitest, Testing Library, `@firebase/rules-unit-testing` |
| Tooling | Bun (`bun.lock`), ESLint 9, TypeScript compiler (`tsc`), `tsx` |

## Architecture

```mermaid
flowchart LR
    subgraph Client["React Client (Vite SPA)"]
        UI["Student & Admin Routes"]
        AnonAuth["Anonymous Auth Session"]
        AdminAuth["Isolated Admin Auth\n(campus-admin-session)"]
    end

    subgraph Server["Express Server (server/index.ts)"]
        API["POST /api/v1/ai/classify-incident\nPOST /api/v1/ai/analyze-image\nGET /health, /api/health"]
        Fallback["Heuristic Fallback\n(src/lib/validation/heuristics.ts)"]
    end

    subgraph External["External Services"]
        Gemini["Gemini API\n(@google/genai)"]
        FS["Cloud Firestore\n+ firestore.rules"]
    end

    UI --> AnonAuth
    UI --> AdminAuth
    AnonAuth --> FS
    AdminAuth --> FS
    UI --> API
    API --> Gemini
    Gemini -. timeout / no key .-> Fallback
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for folder responsibilities, data flows, and Firestore collections.

## Getting Started

### Prerequisites
- **Node.js 20+** (declared in `package.json` `engines`)
- **Firebase project** with Firestore and Authentication (Anonymous + Email/Password)
- **Java JRE 11+** (only needed to run Firestore Emulator rule tests via `npm run test:rules`)
- Optional: **Bun** (used by CI with `bun.lock`) and a **Gemini API key** (server-side triage falls back to heuristics without it)

### Local Setup

```bash
git clone https://github.com/nitin-patel-0907/<repo-name>.git
cd <repo-name>

npm install
# or: bun install --frozen-lockfile

cp .env.example .env
# Fill in your Firebase values, VITE_ADMIN_UID, and optional GEMINI_API_KEY

npm run dev
```

The Express + Vite dev server runs on `http://localhost:3000`.

## Environment Variables

All variables are defined in `.env.example`. Server-only variables must **never** be prefixed with `VITE_`.

| Variable | Scope | Default / Example | Description |
| --- | --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Client | `your-firebase-api-key` | Firebase web app API key (required) |
| `VITE_FIREBASE_PROJECT_ID` | Client | `your-firebase-project-id` | Firebase project ID (required) |
| `VITE_FIREBASE_APP_ID` | Client | `1:000000000000:web:your-app-id` | Firebase web app ID (required) |
| `VITE_FIREBASE_AUTH_DOMAIN` | Client | `your-firebase-project-id.firebaseapp.com` | Firebase Auth domain (required) |
| `VITE_FIREBASE_STORAGE_BUCKET` | Client | `your-firebase-project-id.firebasestorage.app` | Firebase storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client | `000000000000` | Firebase messaging sender ID |
| `VITE_FIREBASE_FIRESTORE_DATABASE_ID` | Client | `(default)` | Target Firestore database ID |
| `VITE_FIREBASE_OAUTH_CLIENT_ID` | Client | `your-oauth-client-id.apps.googleusercontent.com` | Optional OAuth client ID |
| `VITE_ADMIN_UID` | Client | *(empty)* | Single authorized admin Firebase UID (must match `<ADMIN_UID>` in `firestore.rules`) |
| `VITE_EMERGENCY_PHONE` | Client | `112` | Emergency tap-to-call number |
| `VITE_CAMPUS_SECURITY_PHONE` | Client | *(empty)* | Optional campus security tap-to-call number |
| `VITE_INSTITUTION_NAME` | Client | `Campus Safety & Vigilance Cell` | Display name used in UI and slips |
| `VITE_REVIEW_TARGET_HOURS` | Client | `24` | Default review target window in hours |
| `VITE_CAMPUS_LOCATIONS` | Client | *(empty)* | Optional comma-separated list of campus locations |
| `PORT` | Server | `3000` | Express listening port |
| `APP_URL` | Server | *(empty)* | Allowed production origin added to CORS |
| `ALLOWED_ORIGINS` | Server | *(empty)* | Additional comma-separated CORS origins |
| `GEMINI_API_KEY` | Server | `your-gemini-api-key` | Server-side key for `/api/v1/ai/*` routes |
| `UPSTASH_REDIS_REST_URL` | Server | *(empty)* | Optional Upstash Redis REST URL for rate limiting |
| `UPSTASH_REDIS_REST_TOKEN` | Server | *(empty)* | Optional Upstash Redis REST token for rate limiting |

## Firebase Setup

1. Enable **Anonymous** and **Email/Password** in Firebase Authentication.
2. Create the single administrator user and copy its UID into `VITE_ADMIN_UID` and `firestore.rules` (replacing `<ADMIN_UID>`).
3. Verify the admin email address and deploy Firestore rules and indexes.

See [docs/SETUP.md](docs/SETUP.md) for step-by-step instructions.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server (`tsx server/index.ts`) on port 3000 |
| `npm run typecheck` | Run TypeScript checks on `tsconfig.app.json` and `tsconfig.node.json` |
| `npm run lint` | Run ESLint across the repository |
| `npm test` / `npm run test:unit` | Run Vitest unit, API, and static security rule tests |
| `npm run test:rules` | Run Firestore Emulator rule tests (requires Java JRE 11+) |
| `npm run build` | Build `dist/client` (Vite) and `dist/server/server.cjs` (esbuild) |
| `npm run start` | Run the bundled production server (`node dist/server/server.cjs`) |
| `npm run preview` | Preview the built client bundle via Vite |

## Testing

- **Unit, API, and static rule checks**: `npm test` runs the 11 test files under `tests/unit/`, including static assertions against `firestore.rules` and `firebase-blueprint.json`.
- **Firestore Emulator rule tests**: `npm run test:rules` runs `tests/firestore-emulator/firestore.rules.emulator.test.ts` against local Firestore (`127.0.0.1:8080`) and Auth (`127.0.0.1:9099`) emulators configured in `firebase.json`. Requires **Java JRE 11+**.

## Deployment

- **Full-stack Node server**: Run `npm run build` and start with `npm run start`, setting server and client environment variables in your host.
- **Static SPA config (`vercel.json`)**: Included for serving `dist/client` with SPA fallback rewrites (excluding `/api/*` and static assets). Note that AI triage routes require the Express server or a compatible backend hosting `/api/v1/ai/*`.

Detailed steps are in [docs/SETUP.md](docs/SETUP.md).

## Project Structure

```text
.
├── .github/
│   ├── CONTRIBUTING.md
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.md
│   │   └── feature_request.md
│   ├── pull_request_template.md
│   └── workflows/ci.yml
├── docs/
│   ├── ARCHITECTURE.md
│   └── SETUP.md
├── firebase/
│   └── firestore.indexes.json
├── public/
├── server/
│   ├── config/env.ts
│   ├── index.ts
│   ├── middleware/
│   ├── routes/
│   └── services/
├── src/
│   ├── app/
│   ├── components/
│   ├── features/
│   │   ├── admin/
│   │   ├── analytics/
│   │   ├── auth/
│   │   ├── history/
│   │   ├── home/
│   │   ├── incidents/
│   │   ├── review/
│   │   └── tracking/
│   ├── index.css
│   └── lib/
│       ├── config/
│       ├── firebase/
│       ├── i18n/
│       ├── utils/
│       └── validation/
├── tests/
│   ├── firestore-emulator/
│   └── unit/
├── .env.example
├── SECURITY.md
├── firebase-blueprint.json
├── firebase.json
├── firestore.rules
├── package.json
├── vercel.json
└── vite.config.ts
```

## Security

Security relies on default-deny `firestore.rules`, isolated admin authentication (`email_verified`, `password` provider, exact `<ADMIN_UID>`), split-PII `/private/reporter` subcollections, non-enumerable `SHA-256` `/publicStatus` tracking keys, append-only `/auditLogs`, and server-side `GEMINI_API_KEY` handling. See [SECURITY.md](SECURITY.md) for the full security model and vulnerability reporting instructions.

## Contributing

Contributions are welcome. Please read [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) before opening a pull request.

## License

Licensed under the [MIT License](LICENSE).

## Author

**Nitin Patel** — GitHub: [@nitin-patel-0907](https://github.com/nitin-patel-0907)
