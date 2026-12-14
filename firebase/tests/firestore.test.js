// Firestore rules: a collection's pitch art is private to the collection's owner; every other area
// the website uses keeps working; anything else is closed.
const { assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { A, B, LUID_A, LUID_LEFTOVER, LUID_NEW, makeEnv, signedInAs } = require('./helpers');

let env;

beforeAll(async () => {
  env = await makeEnv();
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await db.doc(`collectionOwners/${LUID_A}`).set({ owner: A });
    await db.doc(`${LUID_A}/word1`).set({ word: 'test word', owner: A });
    await db.doc(`${LUID_LEFTOVER}/old1`).set({ word: 'old word' });
    await db.doc('TermsAndConditions/T&C Version:1').set({ currentTncVersion: 1, tncHtml: '<p>Terms</p>' });
    await db.doc('feedbackQuestions/q1').set({ questionValue: 'How was it?' });
    await db.doc('share/page1').set({ owner: A, word: 'shared word' });
    await db.doc(`Messages/${A}/Received/m1`).set({ message: 'hello' });
    await db.doc(`users/${A}`).set({ acceptedTncVersion: 1 });
    await db.doc(`users/${A}/settings/pitchArt`).set({ isPitchRangeLocked: false });
    await db.doc(`rhythms/${A}/audioRhythms/upload1`).set({ audioName: 'upload1' });
  });
});

const db = (email) => signedInAs(env, email).firestore();
const noLogin = () => env.unauthenticatedContext().firestore();

describe('pitch art in a collection: only its owner', () => {
  test('the owner can open, list, save, change and delete the pitch art', async () => {
    await assertSucceeds(db(A).doc(`${LUID_A}/word1`).get());
    await assertSucceeds(db(A).collection(LUID_A).get());
    await assertSucceeds(db(A).collection(LUID_A).add({ word: 'new word', owner: A }));
    await assertSucceeds(db(A).doc(`${LUID_A}/word1`).update({ word: 'changed' }));
    await assertSucceeds(db(A).doc(`${LUID_A}/word1`).delete());
  });

  test('another signed-in account can do none of that', async () => {
    await assertFails(db(B).doc(`${LUID_A}/word1`).get());
    await assertFails(db(B).collection(LUID_A).get());
    await assertFails(db(B).collection(LUID_A).add({ word: 'planted', owner: B }));
    await assertFails(db(B).doc(`${LUID_A}/word1`).set({ word: 'overwritten' }));
    await assertFails(db(B).doc(`${LUID_A}/word1`).update({ word: 'changed' }));
    await assertFails(db(B).doc(`${LUID_A}/word1`).delete());
  });

  test('without a login nothing is allowed', async () => {
    await assertFails(noLogin().doc(`${LUID_A}/word1`).get());
    await assertFails(noLogin().collection(LUID_A).get());
    await assertFails(noLogin().collection(LUID_A).add({ word: 'planted' }));
  });

  test('a collection without an owner record is closed to everyone', async () => {
    await assertFails(db(A).collection(LUID_LEFTOVER).get());
    await assertFails(db(B).collection(LUID_LEFTOVER).get());
    await assertFails(db(A).collection(LUID_NEW).add({ word: 'new word', owner: A }));
  });

  test('nothing can be stored below a pitch art document', async () => {
    await assertFails(db(A).doc(`${LUID_A}/word1/extra/x`).set({ any: 1 }));
  });
});

describe('owner records: only the server', () => {
  test('no browser can read them, not even the owner', async () => {
    await assertFails(db(A).doc(`collectionOwners/${LUID_A}`).get());
    await assertFails(db(A).collection('collectionOwners').get());
  });

  test('no browser can create, change or delete them', async () => {
    await assertFails(db(B).doc(`collectionOwners/${LUID_A}`).set({ owner: B }));
    await assertFails(db(B).doc(`collectionOwners/${LUID_NEW}`).set({ owner: B }));
    await assertFails(db(A).doc(`collectionOwners/${LUID_A}`).update({ owner: A }));
    await assertFails(db(A).doc(`collectionOwners/${LUID_A}`).delete());
  });
});

describe('Terms and feedback questions: read-only for the website', () => {
  test('a signed-in user can read the latest Terms, as the sign-in check does', async () => {
    await assertSucceeds(
      db(B).collection('TermsAndConditions').orderBy('currentTncVersion', 'desc').limit(1).get()
    );
  });

  test('no browser can add a newer Terms version, or change or delete the Terms', async () => {
    await assertFails(
      db(B).doc('TermsAndConditions/T&C Version:99').set({ currentTncVersion: 99, tncHtml: '<p>planted</p>' })
    );
    await assertFails(db(B).doc('TermsAndConditions/T&C Version:1').update({ tncHtml: '<p>changed</p>' }));
    await assertFails(db(B).doc('TermsAndConditions/T&C Version:1').delete());
  });

  test('the Terms cannot be read without a login (as before)', async () => {
    await assertFails(noLogin().collection('TermsAndConditions').get());
  });

  test('feedback questions can be read but not changed', async () => {
    await assertSucceeds(db(B).collection('feedbackQuestions').get());
    await assertFails(db(B).doc('feedbackQuestions/q1').update({ questionValue: 'changed' }));
    await assertFails(db(B).doc('feedbackQuestions/q2').set({ questionValue: 'planted' }));
  });
});

describe('areas that stay as they were: any signed-in account', () => {
  test('share pages', async () => {
    await assertSucceeds(db(B).doc('share/page1').get());
    await assertSucceeds(db(B).doc('share/page1').update({ word: 'edited together' }));
    await assertSucceeds(db(B).collection('share').add({ owner: B, word: 'my page' }));
    await assertSucceeds(db(A).doc('share/page1').delete());
  });

  test('messages', async () => {
    await assertSucceeds(db(B).collection(`Messages/${A}/Received`).add({ message: 'hi from B' }));
    await assertSucceeds(db(A).collection(`Messages/${A}/Received`).get());
    await assertSucceeds(db(B).doc(`Messages/${B}`).set({}, { merge: true }));
  });

  test('Terms acceptance and pitch art settings', async () => {
    await assertSucceeds(db(A).doc(`users/${A}`).get());
    await assertSucceeds(db(A).doc(`users/${A}/settings/pitchArt`).set({ isPitchRangeLocked: true }, { merge: true }));
  });

  test('rhythms', async () => {
    await assertSucceeds(db(A).doc(`rhythms/${A}/audioRhythms/upload1`).get());
    await assertSucceeds(db(A).doc(`rhythms/${A}/audioRhythms/upload2`).set({ audioName: 'upload2' }));
  });

  test('none of them without a login (as before)', async () => {
    await assertFails(noLogin().doc('share/page1').get());
    await assertFails(noLogin().collection(`Messages/${A}/Received`).get());
    await assertFails(noLogin().doc(`users/${A}`).get());
    await assertFails(noLogin().doc(`rhythms/${A}/audioRhythms/upload1`).get());
  });
});

describe('anything else is closed', () => {
  test('an area the website does not use cannot be read or written', async () => {
    await assertFails(db(A).doc('somethingElse/doc1').set({ any: 1 }));
    await assertFails(db(A).collection('somethingElse').get());
  });
});
