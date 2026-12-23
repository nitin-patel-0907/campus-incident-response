# Firestore Security Specification

## 1. Access Model
- **Public Visitors (Silent Firebase Anonymous Auth)**: On load, visitors receive an invisible Firebase Anonymous Auth session (`request.auth.token.firebase.sign_in_provider == 'anonymous'`) persisted across refreshes by Firebase Auth. Visitors can visit Command Center (`/`), submit reports (`/report`), view only their own reports (`/history`), and explicitly end their guest session on shared computers.
- **Authorized Administrator (Single Verified Email/Password Account + Custom Claim)**: Only `nkp.main8946@gmail.com` with `email_verified == true` **and** the server-issued custom claim `request.auth.token.admin == true` passes `isAdmin()`. Legacy `/admins/{userId}` documents are locked closed (`allow read, write: if false`). Admin login uses a secondary in-memory Firebase Auth verifier so unauthorized attempts never disturb the visitor's active anonymous reporting session.
- **Firebase Auth vs. Report Anonymity**: A visitor with an anonymous Firebase session can submit either an **Identified Report** (`anonymous: false`, with optional name, roll number, role, and contact stored under `/incidents/{id}/private/reporter`) or an **Anonymous Report** (`anonymous: true`, with no reporter identity collected or stored).

## 2. Data Invariants
1. **Identity Integrity**: Every user-owned document (`users`, `incidents`, `incidentTracking`, `reviewQueue`, `auditLogs`) must have `ownerId`/`uid` equal to `request.auth.uid` on create and immutable on update.
2. **Master Gate & PII Isolation**: Reporter identity PII (`reporterName`, `universityId`, `reporterRole`, `contact`) lives exclusively in `/incidents/{incidentId}/private/{docId}`, and user PII lives in `/users/{userId}/private/{docId}`. Parent document `get()` / `getAfter()` validates ownership before access.
3. **Write-Only Tracking Credential Hashes**: `/incidentTracking/{incidentId}` stores only `{ incidentId, ownerId, trackingCodeHash (64 hex SHA-256), trackingCodeSalt (32 hex), createdAt }`. Raw tracking codes are never stored. All client reads, updates, and deletes are denied (`allow read, update, delete: if false`).
4. **Referential Integrity**: `/reviewQueue/{incidentId}` and `/incidentTracking/{incidentId}` items cannot be created without a matching parent `/incidents/{incidentId}` document.
5. **Compact Bounded Documents**: Strings enforce explicit `.size()` limits matching `firebase-blueprint.json`. Lists are bounded (`<= 5` review reasons, `<= 6` immediate actions, `<= 6` policies checked). No base64 media blobs are stored in Firestore.
6. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on create and update.
7. **Terminal State & Admin Locking**: Guests can never `update` or `delete` incidents, tracking records, review items, or audit logs. Only `isAdmin()` can resolve, reopen, moderate spam, or triage reports.
8. **Append-Only Audit Trail**: `/auditLogs/{logId}` documents cannot be updated or deleted by any client (including admin).
9. **Zero Blanket Reads**: Every `allow list` and `allow get` rule evaluates `ownerId == request.auth.uid` or `isAdmin()`.
10. **Create-Only Anonymous Scope**: `isAnonymousUser()` is permitted exclusively on `allow create` for `/incidents/{incidentId}`, `/incidents/{incidentId}/private/{docId}`, `/incidentTracking/{incidentId}`, `/reviewQueue/{incidentId}`, and `/auditLogs/{logId}`, always paired with schema validation, `ownerId == request.auth.uid`, and server timestamps.
11. **Abuse Protection**: Optional Firebase App Check (`VITE_FIREBASE_APP_CHECK_SITE_KEY`), server-side per-IP sliding-window rate limiting on `/api/v1/ai/classify-incident`, `/api/v1/ai/analyze-image`, and `/api/v1/tracking/lookup`, client/server input validation, spam/gibberish detection, and an invisible honeypot field on `/report`.
12. **Image Upload Storage**: Raw image attachments are processed in memory via `/api/v1/ai/analyze-image` (10 MB max, MIME-type checked) and discarded; only metadata is stored in Firestore. No files are written to Firebase Cloud Storage (lock Storage rules closed if unused).

## 3. Adversarial Payloads Covered
1. **Unauthenticated Incident Create**: No `request.auth` creating `/incidents/INC-1`. Expected: `PERMISSION_DENIED`.
2. **Identity Spoofing**: Anonymous or verified User A creates `/incidents/INC-2` with `ownerId: "user-b"`. Expected: `PERMISSION_DENIED`.
3. **Ghost/Shadow Field**: User creates `/incidents/INC-3` including `isVerified: true` (not in allowlist). Expected: `PERMISSION_DENIED`.
4. **ID Poisoning**: User creates `/incidents/bad$id/..` (invalid regex) or >128 chars. Expected: `PERMISSION_DENIED`.
5. **Client Timestamp Forgery**: User creates `/incidents/INC-4` with `createdAt` in the past. Expected: `PERMISSION_DENIED`.
6. **Self-Assigned Admin Role**: User creates `/users/user-a` with `role: "admin"` or writes to `/admins/{uid}`. Expected: `PERMISSION_DENIED`.
7. **Missing Admin Custom Claim**: Caller with verified email `nkp.main8946@gmail.com` but no `admin: true` custom claim tries to list all incidents. Expected: `PERMISSION_DENIED`.
8. **Unverified Admin Email Spoof**: Caller with `email: 'nkp.main8946@gmail.com'` and `email_verified: false`. Expected: `PERMISSION_DENIED`.
9. **Unauthorized Account**: Any account other than `nkp.main8946@gmail.com` tries to access `/admin` or list campus incidents. Expected: `PERMISSION_DENIED`.
10. **Cross-User Incident List Scraping**: Guest User B runs `getDocs(collection(db, "incidents"))` without `where("ownerId", "==", "user-b")`. Expected: `PERMISSION_DENIED`.
11. **Tracking Hash Read / Enumeration**: Any client attempts to `get` or `list` `/incidentTracking/{incidentId}`. Expected: `PERMISSION_DENIED`.
12. **Cross-User PII Get**: Guest User B reads `/incidents/INC-A/private/reporter`. Expected: `PERMISSION_DENIED`.
13. **Guest Status Mutation**: Anonymous visitor tries to resolve, reopen, modify, or delete an incident. Expected: `PERMISSION_DENIED`.
14. **Audit Log Tampering**: Even admin attempts to update or delete `/auditLogs/LOG-1`. Expected: `PERMISSION_DENIED`.
