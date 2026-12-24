# Campus Help — Security Specification

## 1. Access Model (AI Studio Starter Tier)
- No Firebase Admin SDK or custom claims are used; privileged checks rely strictly on the client SDK paired with `firestore.rules`.
- **Students (Silent Firebase Anonymous Auth)**: Receive a browser-scoped anonymous session (`sign_in_provider == 'anonymous'`) to file complaints and read only their own records in `/history`.
- **Single Authorised Administrator**: Requires **all three** in `firestore.rules`:
  - `request.auth.token.email_verified == true`
  - `request.auth.token.firebase.sign_in_provider == 'password'`
  - `request.auth.uid == 'p4Qhix5KslPVo2Z49hLJHyiAJF12'` (matches `VITE_ADMIN_UID`).
- **Isolated Firebase Apps**: Admin login uses a named Firebase app (`campus-admin-session`) with `browserSessionPersistence` so signing in/out never clears a student's anonymous session.
- **No Personal Emails in Source**: Zero hardcoded admin emails or passwords exist anywhere in source, rules, tests, or documentation.

## 2. Firestore Rules & Data Invariants (`firestore.rules`)
1. **Default-Deny Safety Net**: Global `allow read, write: if false;`.
2. **Sequential Complaint IDs (`counters/{year}`)**: `CIR-YYYY-000001` generated in a Firestore transaction. Counter increments by strictly `+1`, `lastIncidentId` must match `expectedComplaintId(year, last)`, and parent incident creation is verified atomically via `getAfter`.
3. **Mandatory Human Review Categories**: `high`, `critical`, `ragging`, `sexual_harassment`, and `harassment` complaints must create a matching `/reviewQueue/{incidentId}` item in the same transaction.
4. **Private Reporter PII Isolation**: Name, Roll Number/ID, role, and optional 10-digit Indian mobile number are stored strictly in `/incidents/{incidentId}/private/reporter` (only when `anonymous == false`), readable only by the owner or verified admin.
5. **Privacy-Safe Public Tracking (`/publicStatus/{statusKey}`)**:
   - `statusKey` is `SHA-256("${incidentId}:${normalizedTrackingCode}")` (64 lowercase hex chars).
   - `allow list: if false;` prevents enumeration/scraping.
   - `allow get: if isValidStatusKey(statusKey);` allows status lookup from any phone.
   - Stores **zero** name, Roll Number, phone, or complaint description.
   - Admin actions (resolve, reopen, escalate, mark spam, delete) keep `/publicStatus/{statusKey}` synchronized or deleted.
6. **Legacy `/incidentTracking/{incidentId}`**: Locked closed (`allow read, write: if false;`).
7. **Append-Only Audit Logs (`/auditLogs/{logId}`)**: Denies all updates and deletes, including by admin.
8. **DPDP-Mindful Consent & Data Handling**: Step 4 includes a clear privacy notice and required consent checkbox before submission. Attached photos are inspected in memory; only short text metadata is stored.

## 3. Danger Zone Controls
- **Clear All Complaints** runs client-side in safe 150-doc batches (order: `private/reporter` → `reviewQueue` including orphans → `publicStatus` → `incidents`), preserving accounts, `counters`, and `auditLogs`, and writes one final audit log.
- Requires: (1) exporting the full CSV backup first, (2) password reauthentication via `reauthenticateWithCredential`, and (3) typing `DELETE ALL COMPLAINTS`.
- Shows sensitive-category count warning (ragging, sexual harassment, harassment) before destructive cleanup.
