# Firebase rules (Firestore and Storage)

The security rules for MeTILDA's Firebase project, with tests that run them in the Firebase
emulators. Nothing in this folder is part of the app, and nothing here deploys: the rules are
published by hand in the Firebase console (a `firebase deploy` from here stops on purpose).

| File | What it is |
|---|---|
| `firestore.rules` | Firestore: a collection's pitch art is private to the collection's owner (the owner record the server writes in `collectionOwners/<luid>`); the other areas the website uses are listed one by one; anything else is closed |
| `storage.rules` | Storage: each user's folder is private to that user; pitch art thumbnails are private to the collection's owner; design images are read-only; the Blackfoot game folders stay public to read |
| `tests/` | Emulator tests: the owner is allowed, another account and no login are refused, every other area behaves as before |

## Running the tests

Needs Node 20 or later and Java 21 or later (the emulators are Java programs).

```bash
cd firebase
npm ci
npm test
```

`npm test` starts the Firestore and Storage emulators for a fake project (`demo-metilda`), runs the
tests and stops the emulators. It never touches the real project.

To see which tests some other rules would fail (for example the rules that are live now), put
copies of them in a folder as `firestore.rules` and `storage.rules` and run
`RULES_DIR=/path/to/that/folder npm test`.

## Changing the rules

1. Change the rules and the tests together, and run `npm test`.
2. Save the rules that are live now (Firebase console → Firestore Database → Rules, and Storage →
   Rules: copy the text) so they can be pasted back if needed.
3. Publish the new text in the console, Firestore first, then Storage. The Storage rules read the
   owner records in Firestore; the first time such rules were published, the console asked once to
   "Attach permissions" (Provision cross-service rules) for this. That permission stays in place.
4. Check the website: open a collection, save a pitch art, upload and play a recording.

Rules apply to the website and the dev website at the same moment: both use the same Firebase project.
