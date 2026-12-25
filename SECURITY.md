# Security Policy

This document describes the security model enforced by the **AI Campus Incident Response System** and how to report vulnerabilities responsibly.

## 1. Access Model (Starter Tier)

- No Firebase Admin SDK or custom claims are used; privileged checks rely strictly on the client SDK paired with `firestore.rules`.
- **Students (Silent Firebase Anonymous Auth)**: Receive a browser-scoped anonymous session (`sign_in_provider == 'anonymous'`) to file complaints and read only their own records in `/history`.
- **Single Authorized Administrator**: Requires **all three** checks in `firestore.rules`:
  - `request.auth.token.email_verified == true`
  - `request.auth.token.firebase.sign_in_provider == 'password'`
  - `request.auth.uid == '<ADMIN_UID>'` (must match `VITE_ADMIN_UID`).
- **Isolated Firebase Apps**: Admin login uses a named Firebase app (`campus-admin-session`) with `browserSessionPersistence` so signing in or out never clears a student's anonymous session.
- **No Personal Emails or Passwords in Source**: Keep admin emails, passwords, API keys, and `.env` files out of source code, rules, tests, and documentation.

## 2. Firestore Rules & Data Invariants (`firestore.rules`)

1. **Default-Deny Safety Net**: Global `allow read, write: if false;`.
2. **Sequential Complaint IDs (`counters/{year}`)**: `CIR-YYYY-000001` generated in a Firestore transaction. The counter increments strictly by `+1`, `lastIncidentId` must match `expectedComplaintId(year, last)`, and parent incident creation is verified atomically via `getAfter`.
3. **Mandatory Human Review Categories**: `high`, `critical`, `ragging`, `sexual_harassment`, and `harassment` complaints must create a matching `/reviewQueue/{incidentId}` item in the same transaction.
4. **Private Reporter PII Isolation**: Name, Roll Number/ID, role, and optional 10-digit Indian mobile number are stored strictly in `/incidents/{incidentId}/private/reporter` (only when `anonymous == false`), readable only by the owner or verified admin. Only the verified admin may delete `private/reporter`.
5. **Privacy-Safe Public Tracking (`/publicStatus/{statusKey}`)**:
   - `statusKey` is `SHA-256("${incidentId}:${normalizedTrackingCode}")` (64 lowercase hex chars).
   - `allow list: if false;` prevents enumeration/scraping.
   - `allow get: if isValidStatusKey(statusKey);` allows status lookup from any device.
   - Stores **zero** name, Roll Number, phone, or complaint description.
   - Admin actions (resolve, reopen, escalate, mark spam, delete) keep `/publicStatus/{statusKey}` synchronized or deleted.
6. **Sample Record Backdating Exception**: Past `createdAt` values (between `request.time - 46 days` and `request.time`) are accepted **only** when the verified admin creates records with `isSampleData == true` on `/incidents`, `/publicStatus`, and `/reviewQueue`. Every other create must satisfy `createdAt == request.time`.
7. **Legacy Locked Collections**: `/admins/{userId}` and `/incidentTracking/{incidentId}` deny all reads and writes (`allow read, write: if false;`).
8. **Append-Only Audit Logs (`/auditLogs/{logId}`)**: Denies all updates and deletes, including by admin.
9. **DPDP-Mindful Consent & Data Handling**: Submission includes a privacy notice and required consent checkbox. Attached photos are inspected in memory by `multer` with magic-byte MIME validation; only short text metadata is stored in Firestore.

## 3. Server-Side Controls (`server/`)

- `GEMINI_API_KEY` stays strictly server-side (never prefixed with `VITE_`).
- CORS restricts browser origins to `localhost:3000`, `APP_URL`, `ALLOWED_ORIGINS`, or same-host origins.
- Rate limits apply to `/api/v1/ai/classify-incident` (25 / 15 min) and `/api/v1/ai/analyze-image` (12 / 15 min), backed by memory or optional Upstash Redis REST.
- Production Express serves `dist/client` only (`dotfiles: 'deny'`), never `dist/server`.

## 4. Danger Zone & Sample Data Controls

- **Load / Remove Sample Data**: Non-destructive card outside the red Danger Zone. Both operations require Firebase `reauthenticateWithCredential`; sample removal deletes only `isSampleData == true` records and linked sub-records.
- **Retention Delete**: Removing old resolved complaints requires checkbox acknowledgement and password reauthentication.
- **Clear All Complaints**: Runs client-side in 150-document batches (`private/reporter` → `reviewQueue` including orphans → `publicStatus` → `incidents`), preserving accounts, `counters`, and `auditLogs`, and writes one final audit log. Requires exporting the full CSV backup (including sample records), password reauthentication, and typing `DELETE ALL COMPLAINTS`.

## 5. Reporting a Vulnerability

If you discover a security issue, **do not open a public GitHub issue**.

Please report it privately by:
1. Using **GitHub Private Vulnerability Reporting** (Security Advisories) on the repository, if enabled; or
2. Reaching out privately to the maintainer **Nitin Patel** via GitHub: [https://github.com/nitin-patel-0907](https://github.com/nitin-patel-0907).

Include as much of the following as safe to share:
- Affected area (e.g., `firestore.rules`, `/api/v1/ai/*`, client auth, tracking)
- Steps to reproduce or minimal proof of concept (never test against real student complaints)
- Potential impact and any suggested remediation

Do not include real passwords, API keys, or personal data in your report.
