"""firebase_data: what the server changes in Firestore and Storage with its admin key.

Tested with small stand-ins for the Firestore and Storage clients; nothing reaches the real
Firebase project.
"""
import datetime

import pytest
from firebase_admin import firestore

from metilda.controllers import firebase_data

LUID = '0b7c4b0e-8f3a-4c55-9a0e-3f8f6f8d2a11'
OTHER_LUID = '5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b'
OWNER = 'owner@example.com'
STUDENT = 'student@example.com'


class FakeDocument(object):
    def __init__(self, store, path):
        self.store = store
        self.path = path

    def set(self, data):
        self.store.writes.append(('set', self.path, data))

    def delete(self):
        self.store.writes.append(('delete', self.path))


class FakeCollection(object):
    def __init__(self, store, name):
        self.store = store
        self.name = name

    def document(self, document_id):
        return FakeDocument(self.store, self.name + '/' + document_id)

    def list_documents(self):
        return [FakeDocument(self.store, self.name + '/' + i) for i in self.store.documents.get(self.name, [])]


class FakeBatch(object):
    def __init__(self, store):
        self.store = store
        self.deletes = []

    def delete(self, document):
        self.deletes.append(document.path)

    def commit(self):
        self.store.batches.append(self.deletes)


class FakeFirestore(object):
    def __init__(self, documents=None):
        self.documents = documents or {}
        self.writes = []
        self.batches = []

    def collection(self, name):
        return FakeCollection(self, name)

    def batch(self):
        return FakeBatch(self)


class FakeBlob(object):
    def __init__(self, bucket, name):
        self.bucket = bucket
        self.name = name

    def delete(self):
        self.bucket.deleted.append(self.name)

    def generate_signed_url(self, **options):
        self.bucket.link_options.append(options)
        return 'https://signed.example/' + self.name


class FakeBucket(object):
    def __init__(self, names):
        self.names = names
        self.prefixes = []
        self.deleted = []
        self.link_options = []

    def list_blobs(self, prefix):
        self.prefixes.append(prefix)
        return [FakeBlob(self, name) for name in self.names if name.startswith(prefix)]


@pytest.fixture
def firebase_calls():
    """Replaces the conftest recorder: this file tests the real firebase_data functions."""
    return None


def use(monkeypatch, database=None, bucket=None):
    def no_connection():
        raise AssertionError('this step must not use that connection')
    monkeypatch.setattr(firebase_data, '_firestore', (lambda: database) if database else no_connection)
    monkeypatch.setattr(firebase_data, '_bucket', (lambda: bucket) if bucket else no_connection)


def test_record_owner_writes_the_owner_record_of_the_collection(monkeypatch):
    database = FakeFirestore()
    use(monkeypatch, database=database)
    firebase_data.record_owner(LUID, OWNER)
    assert database.writes == [
        ('set', 'collectionOwners/' + LUID, {'owner': OWNER, 'createdAt': firestore.SERVER_TIMESTAMP})]


def test_forget_owner_removes_that_record(monkeypatch):
    database = FakeFirestore()
    use(monkeypatch, database=database)
    firebase_data.forget_owner(LUID)
    assert database.writes == [('delete', 'collectionOwners/' + LUID)]


def test_remove_pitch_art_deletes_every_item_and_thumbnail_of_that_collection_only(monkeypatch):
    item_ids = ['item{}'.format(n) for n in range(950)]
    database = FakeFirestore({LUID: item_ids, OTHER_LUID: ['keep']})
    bucket = FakeBucket([
        'thumbnails/{}/item1'.format(LUID),
        'thumbnails/{}/item2'.format(LUID),
        'thumbnails/{}/keep'.format(OTHER_LUID),
        'thumbnails/{}-copy/keep'.format(LUID),
        '{}/Uploads/{}.wav'.format(OWNER, LUID),
    ])
    use(monkeypatch, database=database, bucket=bucket)
    firebase_data.remove_pitch_art(LUID)
    # In batches Firestore accepts (at most 500 writes each).
    assert [len(batch) for batch in database.batches] == [400, 400, 150]
    assert sorted(path for batch in database.batches for path in batch) == sorted(LUID + '/' + i for i in item_ids)
    assert bucket.prefixes == ['thumbnails/{}/'.format(LUID)]
    assert bucket.deleted == ['thumbnails/{}/item1'.format(LUID), 'thumbnails/{}/item2'.format(LUID)]
    # The owner record stays (see firebase_data.remove_pitch_art).
    assert database.writes == []


def test_remove_pitch_art_of_an_empty_collection_changes_nothing(monkeypatch):
    database = FakeFirestore()
    bucket = FakeBucket([])
    use(monkeypatch, database=database, bucket=bucket)
    firebase_data.remove_pitch_art(LUID)
    assert database.batches == []
    assert bucket.deleted == []


def test_student_recordings_lists_the_word_folders_of_the_students_recordings_with_short_links(monkeypatch):
    bucket = FakeBucket([
        STUDENT + '/Recordings/word2/b.wav',
        STUDENT + '/Recordings/word1/z.wav',
        STUDENT + '/Recordings/word1/a.wav',
        STUDENT + '/Recordings/loose.wav',
        STUDENT + '/Recordings/word1/deeper/x.wav',
        STUDENT + '/Uploads/upload.wav',
        'other@example.com/Recordings/word1/other.wav',
    ])
    use(monkeypatch, bucket=bucket)
    result = firebase_data.student_recordings(STUDENT)
    assert bucket.prefixes == [STUDENT + '/Recordings/']
    assert result == [
        {'recordingWordName': 'word1', 'recordings': [
            'https://signed.example/' + STUDENT + '/Recordings/word1/a.wav',
            'https://signed.example/' + STUDENT + '/Recordings/word1/z.wav']},
        {'recordingWordName': 'word2', 'recordings': [
            'https://signed.example/' + STUDENT + '/Recordings/word2/b.wav']},
    ]
    assert bucket.link_options == [
        {'version': 'v4', 'expiration': datetime.timedelta(minutes=15), 'method': 'GET'}] * 3


def test_student_recordings_of_a_student_without_recordings_is_an_empty_list(monkeypatch):
    use(monkeypatch, bucket=FakeBucket([]))
    assert firebase_data.student_recordings(STUDENT) == []
