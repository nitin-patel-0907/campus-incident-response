# Campus Incident Response AI — Security Specification

## 1. Access Model
- **Public Visitors (Silent Firebase Anonymous Auth)**: On page load, visitors receive an invisible Firebase Anonymous Auth session (`request.auth.token.firebase.sign_in_provider == 'anonymous'`) persisted across refreshes by Firebase Auth. Visitors can open the Command Center (`/`), submit incidents (`/report`), view only their own reports (`/history`), and explicitly end their guest session on shared computers (which also clears cached query data and removes any legacy local draft key).
- **Authorized Administrator (Single Verified Email/Password Account + Custom Claim)**: Only `nkp.main8946@gmail.com` (`VITE_ADMIN_EMAIL`, matching `firebase/firestore.rules`) with `email_verified == true` **and** server-issued custom claim `request.auth.token.admin == true` satisfies `isAdmin()`.
- **Isolated Firebase Instances**: Guest anonymous sessions use the default Firebase app/auth/firestore instance. Administrator sign-in uses a separate named Firebase app (`campus-admin-session`) with `browserSessionPersistence` and its own `adminDb` instance so admin sign-in/out never destroys or leaks guest sessions. Unauthorized login attempts are verified via an isolated in-memory verifier app.
- **No Administrator Registration**: There is no public sign-up flow for administrators. Unverified admin accounts receive a prompt to send a verification email before sign-in can complete.
- **Firebase Auth vs. Report Anonymity**: A visitor with an anonymous Firebase session can submit either:
  - **Identified Report** (`anonymous: false`): `reporterName` (min 2 chars) and `universityId` (min 2 chars) are required by both client Zod validation and Firestore schema checks. Identity PII is stored exclusively in `/incidents/{incidentId}/private/reporter`.
  - **Anonymous Report** (`anonymous: true`): Identity fields are hidden, cleared, excluded from submission, and blocked by Firestore rules (`getAfter(.../incidents/$(incidentId)).data.anonymous == false` required for creating `/incidents/{incidentId}/private/reporter`).

## 2. Data Invariants & Firestore Rules (`firebase/firestore.rules`)
1. **Default-Deny Safety Net**: Global `match /{document=**} { allow read, write: if false; }`.
2. **Identity Integrity**: Every user-owned document (`users`, `incidents`, `reviewQueue`, `auditLogs`) requires `ownerId`/`uid == request.auth.uid` on create and immutable on update.
3. **Master Gate & PII Isolation**: Reporter identity PII (`reporterName`, `universityId`, `reporterRole`, `contact`) is restricted to `/incidents/{incidentId}/private/reporter` (enforced via `docId == 'reporter'`). Creating that document requires the parent incident to exist in the same commit with matching `ownerId` and `anonymous == false`.
4. **Cross-Device Tracking Locked Closed**: `/incidentTracking/{incidentId}` is locked (`allow read, write: if false`) until a trusted Admin SDK backend is deployed. `/api/v1/tracking/lookup` validates input format and returns HTTP `503` when server-side database credentials are not configured.
5. **Referential Integrity**: High/critical severity or harassment incidents must atomically include a matching `/reviewQueue/{incidentId}` document in the same batch (`existsAfter`).
6. **Compact Bounded Documents**: Explicit string length bounds and bounded list validators (`<= 5` review reasons, `<= 6` immediate actions, `<= 6` policies checked) match `firebase-blueprint.json`. No raw images or base64 blobs are stored in Firestore.
7. **Temporal Integrity**: `createdAt == request.time` on create and immutable on update; `updatedAt == request.time` on create and update.
8. **Always Unresolved on Submit**: New incidents are forced to `status == 'unresolved'`; guests cannot set `resolvedBy`, `resolvedAt`, `resolutionFeedback`, `spamReason`, or `isGibberish`. Only `isAdmin()` can resolve, reopen, moderate spam, or triage reports.
9. **Append-Only Audit Trail**: `/auditLogs/{logId}` denies all updates and deletes, including by the administrator.
10. **Zero Blanket Reads & Ordered Queries**: All non-admin reads filter by `ownerId == request.auth.uid` with `orderBy('createdAt', 'desc')` and `limit(...)` backed by composite indexes in `firebase/firestore.indexes.json`.
11. **No Sensitive Local Draft Storage**: Unsent incident reports (including reporter PII) are kept strictly in React component memory and never written to `localStorage` or `sessionStorage`. Any legacy `campus_safety_report_draft_v1` key is removed on mount and on session end.
12. **Sanitized Client Logging**: Firestore error handlers never log `userId`, emails, tokens, or `providerInfo`.

## 3. Backend Hardening (`server/`)
- **Private Server Build Artifact**: Vite builds frontend assets to `dist/client` (`sourcemap: false`); esbuild bundles the Express server to `dist/server/server.cjs` (never served statically).
- **Minimal Health Check**: `GET /health` and `GET /api/health` return only `{ status: 'ok', timestamp }` without revealing configuration or version details.
- **CORS Allowlist**: Restricts cross-origin access to localhost dev ports, `APP_URL`, `ALLOWED_ORIGINS`, and same-host origins.
- **Optional App Check Verification**: `server/middleware/appCheck.ts` verifies `X-Firebase-AppCheck` headers via `firebase-admin/app-check` when `APP_CHECK_ENFORCED=true`.
- **Distributed Rate Limiting Abstraction**: `server/middleware/rateLimit.ts` uses Upstash Redis REST when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are configured, falling back to an in-memory sliding-window limiter with `Retry-After` headers.
- **Gemini Safety & Prompt-Injection Defense**: `GEMINI_API_KEY` stays strictly server-side; untrusted report text and filenames are fenced inside XML tags with strict system instructions, JSON schema validation, 12-second timeout, and honest heuristic fallback (`source: 'heuristic_fallback'`).
- **Image Upload Validation**: In-memory Multer upload (10 MB limit, single file), MIME allowlist, and magic-byte signature verification (JPEG, PNG, WebP, HEIC). No raw image bytes are persisted.

## 4. Adversarial Scenarios Covered
- Unauthenticated create/read on `/incidents`, `/reviewQueue`, `/auditLogs`, `/users`.
- Cross-user `get` or unfiltered `list` scraping.
- Identity spoofing (`ownerId != request.auth.uid`), shadow fields, invalid IDs, timestamp forgery.
- Creating `/incidents/{id}/private/reporter` on an `anonymous: true` incident or using an unexpected `docId`.
- Legacy `/admins/{uid}` writes and self-assigned `role: 'admin'` on `/users/{uid}`.
- Admin token missing `email_verified == true` or missing `admin == true` custom claim.
- Non-admin status mutation (resolving/reopening/deleting incidents or updating review items).
- Audit log updates or deletes (even by admin).
- Reads/writes to `/incidentTracking/{incidentId}`.
- Non-image magic-byte upload spoofing and overly short report payloads on `/api/v1/ai/*`.
