# Contributing

Thanks for contributing to the **AI Campus Incident Response System**.

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure your Firebase project credentials (and optional `GEMINI_API_KEY`).
3. Start the dev server:
   ```bash
   npm run dev
   ```

## Security Guidelines

- Never commit `.env`, API keys, or `firebase-applet-config.json`.
- Keep `GEMINI_API_KEY` server-side only (inside `server.ts`); never prefix it with `VITE_`.
- Do not weaken `firestore.rules`: preserve field allow-lists (`hasOnly`), size bounds, `ownerId` checks, split-PII `/private` subcollections, and append-only `/auditLogs`.
- When adding or modifying a Firestore field, update `firebase-blueprint.json`, `firestore.rules`, `src/lib/firestoreStore.ts`, and `src/lib/__tests__/firestore.rules.test.ts` together.

## Checks Before Opening a PR

Run all checks and confirm zero errors:

```bash
npm run lint
npx tsc --noEmit -p tsconfig.app.json
npm test
npm run build
```
