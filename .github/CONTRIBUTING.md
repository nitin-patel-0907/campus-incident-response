# Contributing

Thanks for contributing to the **AI Campus Incident Response System**.

Before submitting changes, please review [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) and [SECURITY.md](../SECURITY.md).

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   # or: bun install --frozen-lockfile
   ```
2. Copy `.env.example` to `.env` and configure your Firebase project credentials, `VITE_ADMIN_UID`, and optional `GEMINI_API_KEY`. See [docs/SETUP.md](../docs/SETUP.md) for details.
3. Start the dev server:
   ```bash
   npm run dev
   ```

## Security Guidelines

- Never commit `.env`, API keys, passwords, personal emails, real admin UIDs, or `firebase-applet-config.json`.
- Keep `GEMINI_API_KEY` server-side only (inside `server/`, e.g., `server/config/env.ts` and `server/services/geminiService.ts`); never prefix it with `VITE_`.
- Do not weaken `firestore.rules`: preserve default-deny rules, field allow-lists (`hasOnly`), size bounds, `ownerId` checks, split-PII `/private/reporter` subcollections, non-enumerable `/publicStatus`, sequential `counters/{year}` checks, and append-only `/auditLogs`.
- When adding or modifying a Firestore field, update these together:
  - `firebase-blueprint.json`
  - `firestore.rules`
  - the relevant repository under `src/lib/firebase/` (e.g., `incidentRepository.ts`, `reviewRepository.ts`, `analyticsRepository.ts`, `auditRepository.ts`, `adminMaintenance.ts`, `sampleReset.ts`, `types.ts`)
  - tests under `tests/unit/` (such as `tests/unit/firestore.rules.test.ts`) and `tests/firestore-emulator/firestore.rules.emulator.test.ts`

## Checks Before Opening a PR

Run all checks and confirm zero errors:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

If you changed `firestore.rules` and have **Java JRE 11+** installed, also run:

```bash
npm run test:rules
```
