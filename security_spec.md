# Firestore Security Specification

## 1. Data Invariants
1. **Identity Integrity**: Every user-owned document (`users`, `incidents`, `reviewQueue`, `auditLogs`) must have `ownerId`/`uid` equal to `request.auth.uid` on create and immutable on update.
2. **Master Gate & PII Isolation**: Reporter identity PII (`reporterName`, `universityId`, `contact`) lives exclusively in `/incidents/{incidentId}/private/{docId}`, and user PII lives in `/users/{userId}/private/{docId}`. Parent document `get()` validates ownership before access.
3. **Referential Integrity**: A `/reviewQueue/{incidentId}` item cannot exist without an existing parent `/incidents/{incidentId}` document.
4. **Compact Bounded Documents**: Strings enforce explicit `.size()` limits matching `firebase-blueprint.json`. Lists are bounded (`<= 5` review reasons, `<= 6` immediate actions, `<= 6` policies checked) and validate element type when non-empty. No base64 media blobs are stored in Firestore.
5. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on create and update.
6. **Terminal State Locking**: Once an incident reaches `resolved` or `spam`, or a review item reaches `completed` or `escalated`, non-admin writes are blocked (and completed/escalated review items remain locked).
7. **Append-Only Audit Trail**: `/auditLogs/{logId}` documents cannot be updated or deleted by any client.
8. **Zero Blanket Reads**: Every `allow list` rule evaluates `resource.data.ownerId == request.auth.uid` or `isAdmin()`.
9. **Verified Email**: Standard writes and admin email checks require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Incident Create**: No `request.auth` creating `/incidents/INC-1`. Expected: `PERMISSION_DENIED`.
2. **Identity Spoofing**: User A creates `/incidents/INC-2` with `ownerId: "user-b"`. Expected: `PERMISSION_DENIED`.
3. **Ghost/Shadow Field**: User A creates `/incidents/INC-3` including `isVerified: true` (not in allowlist). Expected: `PERMISSION_DENIED`.
4. **ID Poisoning**: User A creates `/incidents/bad$id/..` (invalid regex) or >128 chars. Expected: `PERMISSION_DENIED`.
5. **Client Timestamp Forgery**: User A creates `/incidents/INC-4` with `createdAt` in the past. Expected: `PERMISSION_DENIED`.
6. **Self-Assigned Admin Role**: User A creates `/users/user-a` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
7. **Unverified Admin Email Spoof**: User with email `nitinpatel7337@gmail.com` and `email_verified: false` tries to list all incidents. Expected: `PERMISSION_DENIED`.
8. **Cross-User Incident List Scraping**: Non-admin User B runs `getDocs(collection(db, "incidents"))` without `where("ownerId", "==", "user-b")`. Expected: `PERMISSION_DENIED`.
9. **Cross-User PII Get**: Non-admin User B reads `/incidents/INC-A/private/reporter`. Expected: `PERMISSION_DENIED`.
10. **Orphaned Review Queue Item**: User A creates `/reviewQueue/NO-SUCH-INC` with no parent incident. Expected: `PERMISSION_DENIED`.
11. **Value Poisoning on Update**: Admin updates `/incidents/INC-5` setting `resolutionFeedback` to a 5,000-character string or non-string. Expected: `PERMISSION_DENIED`.
12. **Audit Log Tampering**: Even admin attempts to update or delete `/auditLogs/LOG-1`. Expected: `PERMISSION_DENIED`.
