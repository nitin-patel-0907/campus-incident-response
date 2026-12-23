#!/usr/bin/env node
/**
 * Assign the server-issued `admin: true` custom claim to the single authorized
 * campus safety administrator account using Application Default Credentials (ADC).
 *
 * Usage:
 *   export GOOGLE_APPLICATION_CREDENTIALS="/path/to/private-service-account.json"
 *   export FIREBASE_PROJECT_ID="gleaming-delight-34flp"
 *   export ADMIN_EMAIL="nkp.main8946@gmail.com"
 *   npm run set-admin-claim
 *
 * Security notes:
 * - Never commit service account keys or credentials to source control.
 * - This script validates that the target account matches the configured single
 *   authorized administrator email and that its email address is already verified.
 * - Existing non-admin custom claims on the account are preserved.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const EXPECTED_ADMIN_EMAIL = (process.env.EXPECTED_ADMIN_EMAIL || 'nkp.main8946@gmail.com')
  .trim()
  .toLowerCase();

async function main() {
  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GCLOUD_PROJECT ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();

  const targetEmail = (process.env.ADMIN_EMAIL || process.env.VITE_ADMIN_EMAIL || EXPECTED_ADMIN_EMAIL)
    .trim()
    .toLowerCase();

  if (!projectId) {
    console.error('Error: Set FIREBASE_PROJECT_ID (for example, gleaming-delight-34flp).');
    process.exit(1);
  }

  if (!/^[a-z0-9-]+$/.test(projectId)) {
    console.error('Error: FIREBASE_PROJECT_ID format is invalid.');
    process.exit(1);
  }

  if (!targetEmail || targetEmail !== EXPECTED_ADMIN_EMAIL) {
    console.error(
      `Error: Refusing to grant admin claim to an unexpected email. Expected ${EXPECTED_ADMIN_EMAIL}.`
    );
    process.exit(1);
  }

  const app = initializeApp({
    credential: applicationDefault(),
    projectId,
  });

  const auth = getAuth(app);
  const user = await auth.getUserByEmail(targetEmail);

  if (!user.emailVerified) {
    console.error(
      'Error: Target administrator email is not verified yet. Complete email verification first, then re-run this script.'
    );
    process.exit(1);
  }

  const existingClaims = user.customClaims || {};
  await auth.setCustomUserClaims(user.uid, {
    ...existingClaims,
    admin: true,
  });

  console.log(`Success: admin custom claim set for verified account in project "${projectId}".`);
  console.log('Next step: Sign out and sign back in to the Admin Panel to refresh the ID token.');
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : 'Unexpected error';
  console.error(`Failed to set admin custom claim: ${message}`);
  process.exit(1);
});
