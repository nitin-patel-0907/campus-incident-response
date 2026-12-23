# Campus Safety AI — Incident Response Platform

A full-stack campus safety and emergency incident reporting application built with **React 18**, **TypeScript**, **Vite**, **Tailwind CSS**, **Cloud Firestore**, and **server-side Gemini classification** via `@google/genai`.

## Access Model

1. **Public Visitors (No Login Required)**
   - Opens directly to the **Command Center (`/`)** with zero login screen or registration gate.
   - Uses **silent Firebase Anonymous Authentication** persisted across browser refreshes so visitors can immediately submit reports and view their own submissions.
   - Supports **two reporting modes** without login:
     - **Submit Identified Report (Default)**: Optional full name, university roll number, role (`Student`, `Faculty`, `Staff`, `Other`), and contact details stored in isolated `/incidents/{id}/private/reporter` subcollections.
     - **Submit Anonymously**: Hides and clears identity fields, creates no reporter identity record, and stores zero personal details.
   - Provides an explicit **End Guest Session** button (in the sidebar footer and on `/history`) to clear the current session on shared campus computers.
   - Guests can read only incidents matching their own `ownerId` UID and cannot modify, resolve, delete, or read other users' reports.

2. **Private Report Tracking (Same-Device & Cross-Device)**
   - After Firestore confirms submission, users receive:
     - A public **Incident Reference Number** (`INC-...`)
     - A separate high-entropy **Private Tracking Code** (`TRK-XXXX-XXXX-XXXX-XXXX`, 80 bits via `crypto.getRandomValues`)
   - Only a **salted SHA-256 hash** (`trackingCodeHash` + `trackingCodeSalt`) is stored in `/incidentTracking/{incidentId}` (client write-once, zero client reads). Raw tracking codes are never stored.
   - **Same-device tracking** works immediately via `/history` (**My Submitted Reports**).
   - **Cross-device recovery** (`/api/v1/tracking/lookup`) is rate-limited and includes a constant-time hash verification helper (`verifyTrackingCodeHash`), returning HTTP `503` until connected to a trusted backend with Firestore Admin SDK access (Cloud Function or upgraded Firebase project). Reference numbers alone can never retrieve a report.

3. **Single Authorized Administrator (Email/Password + Custom Claim)**
   - **Admin Panel** stays visible under **Administration** in the sidebar with a lock icon for visitors.
   - Opens an **Email/Password Administrator Login** dialog (no self-registration).
   - Uses a secondary in-memory Firebase Auth verifier so failed or unauthorized attempts **preserve the visitor's active anonymous reporting session untouched**.
   - Enforces all three checks in both client code and `firestore.rules`:
     1. Verified email (`email_verified == true`)
     2. Exact email match (`nkp.main8946@gmail.com` — must match `firestore.rules`, `src/lib/firebase.ts`, and `VITE_ADMIN_EMAIL`)
     3. Server-issued custom claim (`request.auth.token.admin == true`)

## Required Firebase Console & Backend Setup

1. **Enable Anonymous Authentication & Check Account-Creation Restrictions**:
   - Firebase Console → **Authentication** → **Sign-in method** → enable **Anonymous**.
   - If you see `auth/admin-restricted-operation`, open Firebase Console → **Authentication** → **Settings** → **User actions** and make sure **Enable create (sign-up)** is turned ON (Anonymous sign-in creates a temporary UID and is blocked when account creation is restricted).
   - Also check **Authorized domains** includes your Vercel/production domain and AI Studio preview host.
2. **Enable Email/Password Authentication**: Enable **Email/Password** under **Sign-in method** (no self-registration UI exists in the app).
3. **Create the Single Admin Account Manually**: Firebase Console → **Authentication** → **Users** → **Add user** for `nkp.main8946@gmail.com` with a strong password, and verify its email address.
4. **Deploy Firestore Security Rules** (when deploying outside AI Studio):
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project YOUR_FIREBASE_PROJECT_ID
   ```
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
6. **Cross-Device Tracking Recovery (Optional Backend Upgrade)**:
   - On a user-owned Firebase/GCP project (with IAM `roles/datastore.viewer`) or a deployed HTTPS **Cloud Function**, wire `POST /api/v1/tracking/lookup` to read `/incidentTracking/{incidentId}` via the Admin SDK, verify with `verifyTrackingCodeHash(trackingCode, salt, hash)`, and return only non-PII status fields (`incidentId`, `incidentType`, `severity`, `status`, `location`, `createdAt`, `updatedAt`).
7. **Optional — Enable Firebase App Check**: Register your web app under **App Check** with **reCAPTCHA v3** and set `VITE_FIREBASE_APP_CHECK_SITE_KEY`.
8. **Cloud Storage Security**: Raw image uploads are analyzed in memory on `/api/v1/ai/analyze-image` (10 MB max, MIME-type validated) and not saved to Cloud Storage. If you enable Cloud Storage later, deny public reads/writes by default:
   ```cel
   rules_version = '2';
   service firebase.storage {
     match /b/{bucket}/o {
       match /{allPaths=**} {
         allow read, write: if false;
       }
     }
   }
   ```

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
| `VITE_ADMIN_EMAIL` | Client | Single authorized admin email (must match `firestore.rules`) |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | Client | Optional reCAPTCHA v3 site key for Firebase App Check |
| `GEMINI_API_KEY` | Server only | Gemini API key for `/api/v1/ai/*` routes (never prefix with `VITE_`) |

## Scripts

```bash
npm run dev     # Start Express + Vite dev server on port 3000
npm run lint    # ESLint (including @firebase/eslint-plugin-security-rules)
npm test        # Vitest unit & Firestore rules static verification tests
npm run build   # Build client bundle and server.cjs
```
