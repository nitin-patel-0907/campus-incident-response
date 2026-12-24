# Campus Help — AI Campus Incident Response

A mobile-first campus complaint and safety reporting platform built for Indian colleges on **React 18**, **TypeScript**, **Vite**, **Tailwind CSS**, **Express**, **Cloud Firestore** (AI Studio Starter Tier — client SDK + `firestore.rules`), and **server-side Gemini triage** via `@google/genai`.

## Key Features

- **Minimal Student Home (`/`)**: Tap-to-call emergency numbers (`112`, `1800-180-5522`, `181`, `1930`, `14416`), prominent **File a Complaint** button, **Track Complaint**, and **My Complaints** — zero public charts or student data exposed.
- **4-Step Complaint Wizard (`/report`)**:
  - Sequential complaint IDs (`CIR-YYYY-000001`, Asia/Kolkata year) created atomically via `counters/{year}`.
  - 11 student-friendly categories (including `ragging`, `sexual_harassment`, `discrimination`, `harassment`, `medical`, `fire_electrical`, `theft`, `damage`, `hostel_mess_water`, `cyber`, `other`).
  - Optional voice dictation (`en-IN` / `hi-IN`, hidden automatically on unsupported browsers).
  - Local draft auto-save (`cir_complaint_draft_v1`), cleared on submit or **Clear draft**.
  - Optional 10-digit Indian mobile number validation and DPDP privacy notice + consent checkbox.
- **Cross-Device Public Tracking (`/track`)**:
  - Generates a one-time 12-character **Tracking Code** (`XXXX-XXXX-XXXX`) shown once on confirmation with **Copy ID & Code**, **Share to WhatsApp** (ID + code + link only), and **Download Slip** (PNG with no name or description).
  - Reads `publicStatus/{SHA-256(incidentId:normalizedCode)}` directly with `allow list: if false;` so nobody can scrape or enumerate complaints.
- **EN / सरल हिन्दी Toggle**: Switch UI language in the header (saved in `localStorage`).
- **Unified Admin Workspace (`/admin`)**:
  - Tabs: `Urgent`, `New`, `In review`, `Resolved`, `Spam`, `Insights`, `Danger Zone`.
  - Compact rows (`ID`, `category`, `place`, `age`) with collapsed `Filter` controls and slide-over detail drawer.
  - **Danger Zone**: Starter-tier client-batched **Clear all complaints** (requires full CSV backup export first, password reauthentication, typing `DELETE ALL COMPLAINTS`, live progress bar, single final audit log; preserves accounts, counters, and audit logs) plus **Delete resolved older than 30/90/180/365 days**.
  - Single-complaint delete inside the detail drawer with confirmation.

## Access Model (Starter Tier)

- **Public Students**: Silent Firebase Anonymous Auth session (`sign_in_provider == 'anonymous'`). Can submit validated complaints (identified or anonymous) and view only their own complaints in **My Complaints (`/history`)**, or check status on any device via **Track Complaint (`/track`)**.
- **Single Authorised Admin**: Enforced in both UI and `firestore.rules`:
  1. Verified email (`request.auth.token.email_verified == true`)
  2. Email/Password provider (`request.auth.token.firebase.sign_in_provider == 'password'`)
  3. Exact User UID match (`request.auth.uid == 'p4Qhix5KslPVo2Z49hLJHyiAJF12'`, mirrored in `VITE_ADMIN_UID`)

## Required Firebase Console Setup (Manual)

1. **Authentication → Sign-in method**: Enable **Anonymous** and **Email/Password**.
2. **Authentication → Settings → User actions**: Turn ON **Enable create (sign-up)** if anonymous sign-in returns `auth/admin-restricted-operation`.
3. **Authentication → Settings → Authorized domains**: Add your dev, preview, and production hostnames.
4. **Admin Account**: Create the single admin account under **Authentication → Users** with a strong password, copy its UID into `VITE_ADMIN_UID` and `firestore.rules`, then click **Send verification email** from the Admin login dialog and verify the email.
5. **Deploy Rules & Indexes**:
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules,firestore:indexes --project your-project-id
   ```

## Scripts

```bash
npm run dev          # Express + Vite dev server on port 3000
npm run typecheck    # TypeScript checks (client + server)
npm run lint         # ESLint across src/, tests/, and server/
npm test             # Vitest unit, static rules, and API tests
npm run test:rules   # Firestore Emulator tests (requires Java JRE 11+)
npm run build        # Build dist/client and dist/server/server.cjs
npm run start        # Run production server
```
