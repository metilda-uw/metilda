// Storage rules: each user's folder is private to that user; pitch art thumbnails are private to
// the collection's owner; the design images and the Blackfoot game folders keep working; anything
// else is closed.
const { assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { A, B, LUID_A, LUID_LEFTOVER, makeEnv, signedInAs } = require('./helpers');

let env;

beforeAll(async () => {
  env = await makeEnv();
});

afterAll(async () => {
  await env.cleanup();
});

// An upload task is "thenable"; this turns it into a plain promise for the assertions.
const upload = (ref) => Promise.resolve(ref.putString('test data')).then(() => true);

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (context) => {
    await context.firestore().doc(`collectionOwners/${LUID_A}`).set({ owner: A });
    const root = context.storage().ref();
    for (const path of [
      `${A}/Uploads/a.wav`,
      `${A}/Recordings/word/r.wav`,
      `${A}/direct.txt`,
      `${B}/Uploads/b.wav`,
      `thumbnails/${LUID_A}/word1`,
      `thumbnails/${LUID_LEFTOVER}/old1`,
      'PitchArtDesigns/design1.png',
      'blackfootaudios/sound.mp3',
    ]) {
      await upload(root.child(path));
    }
  });
});

const store = (email) => signedInAs(env, email).storage().ref();
const noLogin = () => env.unauthenticatedContext().storage().ref();

describe("a user's own folder: only that user", () => {
  test('the owner can open, download, list, upload and delete their files', async () => {
    await assertSucceeds(store(A).child(`${A}/Uploads/a.wav`).getMetadata());
    await assertSucceeds(store(A).child(`${A}/Uploads/a.wav`).getDownloadURL());
    await assertSucceeds(store(A).child(`${A}/Recordings/word`).listAll());
    await assertSucceeds(store(A).child(`${A}/direct.txt`).getMetadata());
    await assertSucceeds(upload(store(A).child(`${A}/Uploads/new.wav`)));
    await assertSucceeds(store(A).child(`${A}/Uploads/a.wav`).delete());
  });

  test("another signed-in account cannot list, open, download, upload or delete A's files", async () => {
    await assertFails(store(B).child(`${A}/Recordings/word`).listAll());
    await assertFails(store(B).child(A).listAll());
    await assertFails(store(B).child(`${A}/Uploads/a.wav`).getMetadata());
    await assertFails(store(B).child(`${A}/Uploads/a.wav`).getDownloadURL());
    await assertFails(upload(store(B).child(`${A}/Uploads/planted.wav`)));
    await assertFails(store(B).child(`${A}/Uploads/a.wav`).delete());
  });

  test('without a login nothing is allowed', async () => {
    await assertFails(noLogin().child(`${A}/Uploads/a.wav`).getMetadata());
    await assertFails(noLogin().child(`${A}/Uploads`).listAll());
  });

  test('nobody can list the whole bucket', async () => {
    await assertFails(store(A).listAll());
  });
});

describe("pitch art thumbnails: only the collection's owner", () => {
  test('the owner can open, upload and delete a thumbnail', async () => {
    await assertSucceeds(store(A).child(`thumbnails/${LUID_A}/word1`).getDownloadURL());
    await assertSucceeds(upload(store(A).child(`thumbnails/${LUID_A}/word2`)));
    await assertSucceeds(store(A).child(`thumbnails/${LUID_A}/word1`).delete());
  });

  test('another signed-in account cannot', async () => {
    await assertFails(store(B).child(`thumbnails/${LUID_A}/word1`).getDownloadURL());
    await assertFails(upload(store(B).child(`thumbnails/${LUID_A}/planted`)));
    await assertFails(store(B).child(`thumbnails/${LUID_A}/word1`).delete());
  });

  test('without a login nothing is allowed', async () => {
    await assertFails(noLogin().child(`thumbnails/${LUID_A}/word1`).getDownloadURL());
  });

  test('a thumbnail of a collection without an owner record is closed to everyone', async () => {
    await assertFails(store(A).child(`thumbnails/${LUID_LEFTOVER}/old1`).getDownloadURL());
    await assertFails(store(B).child(`thumbnails/${LUID_LEFTOVER}/old1`).getDownloadURL());
  });
});

describe('design images: read-only for the website', () => {
  test('a signed-in user can list and open them, as the colour chooser does', async () => {
    await assertSucceeds(store(B).child('PitchArtDesigns').listAll());
    await assertSucceeds(store(B).child('PitchArtDesigns/design1.png').getDownloadURL());
  });

  test('no browser can upload, replace or delete them', async () => {
    await assertFails(upload(store(B).child('PitchArtDesigns/planted.png')));
    await assertFails(upload(store(B).child('PitchArtDesigns/design1.png')));
    await assertFails(store(B).child('PitchArtDesigns/design1.png').delete());
  });

  test('they cannot be read without a login (as before)', async () => {
    await assertFails(noLogin().child('PitchArtDesigns/design1.png').getDownloadURL());
  });
});

describe('Blackfoot game folders: as they were', () => {
  test('anyone can read, even without a login', async () => {
    await assertSucceeds(noLogin().child('blackfootaudios/sound.mp3').getDownloadURL());
  });

  test('a signed-in account can still upload', async () => {
    await assertSucceeds(upload(store(B).child('blackfootimages/picture.png')));
  });
});

describe('anything else is closed', () => {
  test('a folder the website does not use cannot be written or read', async () => {
    await assertFails(upload(store(A).child('somethingElse/file.txt')));
    await assertFails(store(A).child('somethingElse').listAll());
  });
});
