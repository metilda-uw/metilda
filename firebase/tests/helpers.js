// Shared set-up for the rules tests. The tests run against the Firebase emulators started by
// `npm test` (project id demo-metilda: a fake project, never the real one).
//
// RULES_DIR picks which rules to test: by default the rules in this folder. Pointing it at a copy
// of other rules (for example the rules that were live before) shows which tests those rules fail.
const fs = require('fs');
const path = require('path');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');

const RULES_DIR = process.env.RULES_DIR || path.join(__dirname, '..');

// Two accounts and two collections. LUID_A belongs to account A (it has an owner record);
// LUID_LEFTOVER has words but no owner record (like the words of collections deleted long ago).
const A = 'owner-a@example.com';
const B = 'other-b@example.com';
const LUID_A = '0b7c4b0e-8f3a-4c55-9a0e-3f8f6f8d2a11';
const LUID_LEFTOVER = '5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b';
const LUID_NEW = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function makeEnv() {
  return initializeTestEnvironment({
    projectId: 'demo-metilda',
    firestore: { rules: fs.readFileSync(path.join(RULES_DIR, 'firestore.rules'), 'utf8') },
    storage: { rules: fs.readFileSync(path.join(RULES_DIR, 'storage.rules'), 'utf8') },
  });
}

function signedInAs(env, email) {
  return env.authenticatedContext('uid-' + email.split('@')[0], { email });
}

module.exports = { A, B, LUID_A, LUID_LEFTOVER, LUID_NEW, makeEnv, signedInAs };
