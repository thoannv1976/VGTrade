/**
 * Make the FIRST platform administrator of an environment. The person must already have signed up
 * in the web app. Later administrators are appointed in the app (audited) – not with this script.
 *
 * Usage (Application Default Credentials of a project owner):
 *   FIREBASE_PROJECT_ID=<project> node dist/scripts/grant-super-admin.js <email>
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT_ID;
const email = process.argv[2];
if (!projectId || !email) {
  console.error('FIREBASE_PROJECT_ID and an e-mail address are required');
  process.exit(1);
}
const app = initializeApp({ projectId, credential: applicationDefault() });
const user = await getAuth(app).getUserByEmail(email);
if (!user.emailVerified) {
  console.error('The address is not verified yet – open the verification e-mail first');
  process.exit(1);
}
await getAuth(app).setCustomUserClaims(user.uid, {
  ...user.customClaims,
  platformRoles: ['SUPER_ADMIN'],
});
await getAuth(app).revokeRefreshTokens(user.uid);
const db = getFirestore(app);
await db
  .collection('users')
  .doc(user.uid)
  .set({ platformRoles: ['SUPER_ADMIN'] }, { merge: true });
await db.collection('auditLogs').add({
  actorUid: 'bootstrap-script',
  action: 'platform_roles.bootstrap',
  targetType: 'user',
  targetId: user.uid,
  at: FieldValue.serverTimestamp(),
});
console.warn('Done. Sign out and in again to use the new role.');
