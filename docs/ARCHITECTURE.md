# Architecture

This document describes the folder layout, runtime components, data flows, and Firestore collections implemented in the **AI Campus Incident Response System**.

## High-Level Components

1. **React Client (`src/`)**: Vite-built SPA handling student reporting, anonymous session history, cross-device hash-based tracking, and the administrator workspace.
2. **Express Server (`server/`)**: Lightweight API layer serving `/health`, `/api/health`, and server-side Gemini triage endpoints (`/api/v1/ai/classify-incident`, `/api/v1/ai/analyze-image`). In development it mounts Vite middleware (`tsx server/index.ts`); in production it serves `dist/client` only (`node dist/server/server.cjs`).
3. **Cloud Firestore & Auth**: Uses the Firebase client SDK exclusively (no Firebase Admin SDK or custom claims). Privileged access is enforced through `firestore.rules`.
4. **Gemini Triage (`@google/genai`)**: Server-side classification and image metadata inspection using `gemini-helium` with a 12-second timeout (`GEMINI_TIMEOUT_MS`) and deterministic rule-based fallback (`src/lib/validation/heuristics.ts`).

## Folder Responsibilities

### `src/`
- `src/app/`: App entry (`main.tsx`) and route configuration (`App.tsx`).
  - Public routes: `/`, `/report`, `/track`, `/history`.
  - Admin-only routes: `/admin`, `/review`, `/insights` (guarded by `AdminRoute` in the UI and `isAdmin()` in `firestore.rules`).
- `src/components/`:
  - `layout/`: `AppShell.tsx`, `Sidebar.tsx`, `AdminLoginDialog.tsx`, `SessionStatusBanner.tsx`, `navConfig.ts`.
  - `shared/`: `DashboardPrimitives.tsx`.
  - `ui/`: Radix-based UI primitives.
- `src/features/`:
  - `home/`: Minimal emergency-ready home screen (`HomePage.tsx`).
  - `incidents/`: 4-step wizard (`ReportIncidentPage.tsx`, `ReportFormFields.tsx`, `ReportConfirmationCard.tsx`), validation schema (`reportSchema.ts`), draft persistence (`draftStorage.ts`), submission hook (`useIncidentSubmission.ts`), and voice dictation (`useVoiceInput.ts`).
  - `tracking/`: Public read-by-hash status lookup (`TrackComplaintPage.tsx`).
  - `history/`: Student's own complaints from the current anonymous session (`IncidentHistoryPage.tsx`).
  - `auth/`: Firebase Auth context (`FirebaseProvider.tsx`) and error helpers (`authErrors.ts`).
  - `admin/`: Tabbed workspace (`AdminPanelPage.tsx`), detail drawer (`AdminComplaintDrawer.tsx`), and sample/cleanup controls (`DangerZoneSection.tsx`).
  - `review/`: Human review queue (`HumanReviewPage.tsx`).
  - `analytics/`: Dashboard and insights views (`DashboardPage.tsx`, `InsightsPage.tsx`).
- `src/lib/`:
  - `config/campusConfig.ts`: Institution name, review target hours, timezone (`Asia/Kolkata`), and `DEFAULT_CAMPUS_LOCATIONS`.
  - `firebase/`: Firestore repositories (`client.ts`, `types.ts`, `incidentRepository.ts`, `reviewRepository.ts`, `analyticsRepository.ts`, `auditRepository.ts`, `adminMaintenance.ts`, `sampleReset.ts`).
  - `i18n/`: English / Hindi toggle (`LanguageProvider.tsx`, `translations.ts`).
  - `utils/`: Formatting/helpers (`cn.ts`), sequential ID helpers (`complaintId.ts`), CSV export (`csvExport.ts`), tracking keys and helplines (`publicTracking.ts`).
  - `validation/`: Triage heuristics (`heuristics.ts`), image magic-byte validation (`imageValidation.ts`), and incident payload rules (`incidentEngine.ts`).

### `server/`
- `server/index.ts`: Express app factory, CORS allow-list, JSON limits (`2mb`), minimal security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`), API router mounting, and Vite/static hosting.
- `server/config/env.ts`: `GEMINI_MODEL` (`gemini-helium`), `GEMINI_TIMEOUT_MS` (`12000`), `MAX_IMAGE_UPLOAD_BYTES` (`10 MB`), CORS origins, and environment parsing.
- `server/routes/healthRoutes.ts`: `GET /health` and `GET /api/health`.
- `server/routes/aiRoutes.ts`:
  - `POST /api/v1/ai/classify-incident` (rate limit: 25 requests / 15 min)
  - `POST /api/v1/ai/analyze-image` (rate limit: 12 requests / 15 min, multipart `file` field, magic-byte MIME check for JPEG/PNG/WebP/HEIC)
- `server/services/`: `geminiService.ts` and `uploadService.ts`.
- `server/middleware/`: `rateLimit.ts` (in-memory or optional Upstash Redis REST) and `errorHandler.ts`.

### `tests/`
- `tests/unit/`: 11 Vitest suites covering heuristics/engine, complaint IDs, public tracking, analytics, CSV export, auth errors, image validation, review/KPI logic, sample data integrity, API routes, and static Firestore rule checks.
- `tests/firestore-emulator/firestore.rules.emulator.test.ts`: Emulator-backed rules verification suite (requires Java JRE 11+).

## Data Flows

### 1. Complaint Submission
1. Student completes the 4-step wizard in `/report`. Drafts are stored locally under `cir_complaint_draft_v1`.
2. Client calls `POST /api/v1/ai/classify-incident` (and optionally `POST /api/v1/ai/analyze-image` for attached photo metadata). If Gemini is unconfigured or times out, the server returns a heuristic fallback marked `source: "heuristic_fallback"`.
3. Client runs a Firestore transaction under the student's anonymous auth session:
   - Increments `counters/{year}` by exactly `+1` and formats `CIR-YYYY-000001` (year in `Asia/Kolkata`).
   - Writes `/incidents/{incidentId}` with `status: "unresolved"`.
   - Writes `/incidents/{incidentId}/private/reporter` **only** if `anonymous == false`.
   - Writes `/publicStatus/{SHA-256(incidentId:normalizedTrackingCode)}` with zero PII and zero description.
   - Writes `/reviewQueue/{incidentId}` when required (`high`, `critical`, `ragging`, `sexual_harassment`, `harassment`).
   - Appends an `Incident Processed` entry to `/auditLogs/{logId}`.
4. Client clears the local draft and displays the one-time tracking code (`XXXX-XXXX-XXXX`).

### 2. Cross-Device Status Tracking
1. Reporter enters `Complaint ID` + `Tracking Code` on `/track`.
2. Browser computes `SHA-256("${incidentId}:${normalizedCode}")` and reads `publicStatus/{statusKey}` directly with `getDoc`.
3. `allow list: if false;` ensures tracking records cannot be enumerated.

### 3. Admin Auth & Operations
1. Admin signs in via the isolated Firebase app `campus-admin-session` (`browserSessionPersistence`).
2. `firestore.rules` `isAdmin()` requires verified email, `password` provider, and exact UID `<ADMIN_UID>`.
3. Admin status transitions (resolve, reopen, escalate, mark spam) keep `/publicStatus/{statusKey}` synchronized and write append-only `/auditLogs` records.
4. Destructive Danger Zone actions (`Clear all complaints`, retention deletion) and sample management (`Load sample data`, `Remove sample data`) run client-side in 150-document batches after Firebase `reauthenticateWithCredential`.

## Firestore Collections

Defined in `firebase-blueprint.json` and enforced in `firestore.rules`:

| Path | Purpose | Access Summary |
| --- | --- | --- |
| `/admins/{userId}` | Legacy admin collection | Locked closed (`allow read, write: if false`) |
| `/counters/{year}` | Per-year (`YYYY`) sequential `CIR-YYYY-000001` counter | Signed-in `get`; create/update only `+1` matched with `getAfter` incident; no list/delete |
| `/users/{userId}` | Non-PII user profile | Owner or admin read; owner verified create/update; no delete |
| `/users/{userId}/private/{docId}` | Isolated user PII | Owner or admin read; owner verified create/update; no delete |
| `/incidents/{incidentId}` | Main complaint document (no reporter PII or raw images) | Owner or admin read; validated create (`unresolved` only); admin-only update/delete |
| `/incidents/{incidentId}/private/{docId}` | Identified reporter details (`docId == 'reporter'`) | Owner or admin read; create only when `anonymous == false`; no update; admin-only delete |
| `/incidentTracking/{incidentId}` | Legacy backend tracking collection | Locked closed (`allow read, write: if false`) |
| `/publicStatus/{statusKey}` | Privacy-safe status lookup keyed by 64-char SHA-256 hex | Public `get` by valid hash only; `list` denied; validated create; admin-only update/delete |
| `/reviewQueue/{incidentId}` | Human review queue linked to parent incident | Owner or admin read; validated create linked via `getAfter`; admin-only update/delete |
| `/auditLogs/{logId}` | Append-only compliance & maintenance audit trail | Owner or admin read; validated create; `update, delete: if false` |
