# Campus Safety AI — Incident Response Platform

A full-stack campus safety and emergency incident reporting application built with **React 18**, **TypeScript**, **Vite**, **Tailwind CSS**, **Cloud Firestore**, and **server-side Gemini classification** via `@google/genai`.

## Access Model

1. **Public Visitors (No Login Required)**
   - Opens directly to the **Command Center (`/`)** with zero login screen or registration gate.
   - Uses **silent Firebase Anonymous Authentication** persisted across browser refreshes so visitors can immediately submit reports and view their own submissions.
   - Supports **two reporting modes** without login:
     - **Submit Identified Report (Default)**: Optional full name, university roll number, role (`Student`, `Faculty`, `Staff`, `Other`), and contact details stored in isolated `/incidents/{id}/private/reporter` subcollections.
     - **Submit Anonymously**: Hides and clears identity fields, creates no reporter identity record, and stores zero personal details.
   - Provides an explicit **End Guest Session** button (with confirmation dialog) in the sidebar, mobile drawer, and `/history` for shared campus computers.
   - Guests can read only incidents matching their own `ownerId` UID and cannot modify, resolve, delete, or read other users' reports.

2. **Report Tracking (Same-Browser Active; Cross-Device Currently Disabled)**
   - **Same-browser tracking** works via `/history` (**My Submitted Reports**) with live updates while the guest session stays active.
   - **Cross-device tracking lookup is currently disabled**: `/incidentTracking` is locked closed in `firestore.rules` (`allow read, write: if false;`), the UI hides unusable tracking codes/lookup forms, and `POST /api/v1/tracking/lookup` returns HTTP `503`. This environment does not provide Firebase Admin SDK IAM credentials to verify hashed tracking codes safely on the server.
   - To enable cross-device recovery later on your own Firebase/GCP project (or an HTTPS Cloud Function with `roles/datastore.viewer`), re-enable `incidentTracking` writes in `firestore.rules` and wire `POST /api/v1/tracking/lookup` using the Admin SDK and `verifyTrackingCodeHash`.

3. **Single Authorized Administrator (Email/Password + Custom Claim)**
   - **Admin Panel** stays visible under **Administration** in the sidebar with a lock icon for visitors.
   - Opens an **Email/Password Administrator Login** dialog (no self-registration).
   - Uses a secondary in-memory Firebase Auth verifier so failed or unauthorized attempts **preserve the visitor's active anonymous reporting session untouched**.
   - Enforces all three checks in both client code and `firestore.rules`:
     1. Verified email (`email_verified == true`)
     2. Exact email match (`nkp.main8946@gmail.com` — Firestore rules cannot read environment variables, so if you change the admin email, update **`firestore.rules` line 33** as well as `VITE_ADMIN_EMAIL`, then redeploy rules)
     3. Server-issued custom claim (`request.auth.token.admin == true`)

## Safety & Data Integrity Guarantees

- **Always unresolved on submission**: New reports always save as `unresolved`. Only the verified administrator can resolve, reopen, or mark a report as spam.
- **Urgent safety net**: Local whole-word checks (including common Hindi/Hinglish emergency words) prevent automated analysis failures from downgrading emergency reports. If the user selects a higher urgency than the automated check, the higher urgency is kept.
- **Mandatory review queue**: High-severity, critical, harassment, or flagged/unanalyzed image reports require a linked `/reviewQueue/{id}` document in the same atomic write.
- **Honest analytics**: Dashboard and Insights calculate values strictly from stored records and show `"Not enough data"` instead of invented scores, grades, or regulatory compliance claims.
- **Upload safety**: Image uploads are checked by magic bytes (`JPEG`, `PNG`, `WebP`, `HEIC`, `HEIF`, max 10 MB) on the server in memory and never stored in public storage. Unanalyzed images are explicitly marked `"Not analyzed — needs manual check"`.

## Required Firebase Console & Backend Setup

1. **Enable Anonymous Authentication & Check Account-Creation Restrictions**:
   - Firebase Console → **Authentication** → **Sign-in method** → enable **Anonymous**.
   - If you see `auth/admin-restricted-operation`, open Firebase Console → **Authentication** → **Settings** → **User actions** and turn ON **Enable create (sign-up)** (anonymous sign-in creates a temporary UID and is blocked when sign-up is restricted).
   - Confirm **Authorized domains** includes your production domain and preview host.
2. **Enable Email/Password Authentication**: Enable **Email/Password** under **Sign-in method** (no self-registration UI exists in the app).
3. **Create the Single Admin Account Manually**: Firebase Console → **Authentication** → **Users** → **Add user** for `nkp.main8946@gmail.com` with a strong password, and verify its email address.
4. **Deploy Firestore Security Rules** (when deploying outside AI Studio):
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project YOUR_FIREBASE_PROJECT_ID
   ```
   To change the authorized administrator email, edit **`firestore.rules` line 33** (`request.auth.token.email == '...'`), update `VITE_ADMIN_EMAIL`, and redeploy rules.
5. **Assign the `{ admin: true }` Custom Claim** (run locally from a trusted Admin SDK environment with Application Default Credentials):
   ```bash
   node -e "
   import('firebase-admin/app').then(async ({ initializeApp }) => {
     const { getAuth } = await import('firebase-admin/auth');
     initializeApp({ projectId: 'YOUR_PROJECT_ID' });
     const auth = getAuth();
     const user = await auth.getUserByEmail('nkp.main8946@gmail.com');
     await auth.setCustomUserClaims(user.uid, { admin: true });
     console.log('Assigned admin claim to', user.uid);
   });
   "
   ```
6. **Emergency Phone Bar Configuration**:
   - Set `VITE_EMERGENCY_PHONE` (defaults to `112` when unset) and optionally `VITE_CAMPUS_SECURITY_PHONE` (hidden automatically when unset) so students always have one-tap calling before submitting a form.
7. **Optional — Enable Firebase App Check**: Register your web app under **App Check** with **reCAPTCHA v3** and set `VITE_FIREBASE_APP_CHECK_SITE_KEY`.

## Environment Variables

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Client | Firebase Web API key |
| `VITE_FIREBASE_PROJECT_ID` | Client | Firebase project ID |
| `VITE_FIREBASE_APP_ID` | Client | Firebase web app ID |
| `VITE_FIREBASE_AUTH_DOMAIN` | Client | Firebase Auth domain |
| `VITE_FIREBASE_STORAGE_BUCKET` | Client | Firebase Storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client | Firebase messaging sender ID |
| `VITE_FIREBASE_FIRESTORE_DATABASE_ID` | Client | Firestore database ID |
| `VITE_ADMIN_EMAIL` | Client | Single authorized admin email (must match `firestore.rules` line 33) |
| `VITE_EMERGENCY_PHONE` | Client | Emergency call number shown in the top bar (default `112`) |
| `VITE_CAMPUS_SECURITY_PHONE` | Client | Optional campus security desk phone (hidden if unset) |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | Client | Optional reCAPTCHA v3 site key for Firebase App Check |
| `GEMINI_API_KEY` | Server only | Gemini API key for `/api/v1/ai/*` routes (never prefix with `VITE_`) |
| `ALLOWED_ORIGINS` | Server only | Optional comma-separated extra allowed CORS origins |

## Scripts

```bash
npm run dev     # Start Express + Vite dev server on port 3000
npm run lint    # ESLint (including @firebase/eslint-plugin-security-rules)
npm test        # Vitest unit & Firestore rules static verification tests
npm run build   # Build client bundle and server.cjs
```
