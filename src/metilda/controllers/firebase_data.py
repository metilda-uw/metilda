"""What the server reads and changes in Firestore and Storage, with its admin key.

The Firebase rules keep each user's data private, so a browser can no longer reach anyone else's
pitch art or recordings. The server's admin key is not bound by the rules; it is used here only for:

- owner records: collectionOwners/<luid> = {'owner': <email>}. The rules let only that email read
  or change the collection's pitch art (Firestore collection <luid>) and thumbnails (Storage
  thumbnails/<luid>/). Only the server writes these records.
- removing a deleted collection's pitch art and thumbnails.
- a student's recordings for a Teacher or Admin (Learn page), as links that expire.

Works with the firebase-admin versions used on Heroku (7.x) and in older local set-ups (3.x).
"""
import datetime

from firebase_admin import firestore, storage

BUCKET = 'metilda-c5ed6.appspot.com'
OWNER_RECORDS = 'collectionOwners'
DELETE_BATCH_SIZE = 400  # Firestore allows at most 500 writes in one batch
RECORDING_LINK_MINUTES = 15


def _init_admin_key():
    # Imported here, not at the top: pitch_art_wizard itself imports this module.
    from .pitch_art_wizard import init_firebase_admin
    init_firebase_admin()


def _firestore():
    _init_admin_key()
    return firestore.client()


def _bucket():
    _init_admin_key()
    return storage.bucket(BUCKET)


def record_owner(luid, owner):
    """Write the owner record of a new collection."""
    _firestore().collection(OWNER_RECORDS).document(luid).set({
        'owner': owner,
        'createdAt': firestore.SERVER_TIMESTAMP,
    })


def forget_owner(luid):
    """Remove an owner record written for a collection that was then not created after all."""
    _firestore().collection(OWNER_RECORDS).document(luid).delete()


def remove_pitch_art(luid):
    """Remove all pitch art of a collection and their thumbnails.

    The owner record stays: a collection id is never reused, and the record then only lets the
    owner reach an empty collection. (One collection, 'default', is listed in both databases; the
    record must keep working for the other website.)
    """
    database = _firestore()
    documents = list(database.collection(luid).list_documents())
    for start in range(0, len(documents), DELETE_BATCH_SIZE):
        batch = database.batch()
        for document in documents[start:start + DELETE_BATCH_SIZE]:
            batch.delete(document)
        batch.commit()
    for blob in _bucket().list_blobs(prefix='thumbnails/{}/'.format(luid)):
        blob.delete()


def student_recordings(student_email):
    """A student's recordings, grouped by word, as the Learn page shows them:
    [{'recordingWordName': <word>, 'recordings': [<link>, ...]}, ...], words in name order.

    The files are <student email>/Recordings/<word>/<file>. Each link opens one recording for
    RECORDING_LINK_MINUTES minutes.
    """
    prefix = '{}/Recordings/'.format(student_email)
    by_word = {}
    for blob in _bucket().list_blobs(prefix=prefix):
        parts = blob.name[len(prefix):].split('/')
        if len(parts) != 2 or not parts[0] or not parts[1]:
            continue
        by_word.setdefault(parts[0], []).append(blob)
    expiration = datetime.timedelta(minutes=RECORDING_LINK_MINUTES)
    return [
        {
            'recordingWordName': word,
            'recordings': [
                blob.generate_signed_url(version='v4', expiration=expiration, method='GET')
                for blob in sorted(by_word[word], key=lambda item: item.name)
            ],
        }
        for word in sorted(by_word)
    ]
