"""/api/collections: a collection is private to the account that created it.

Every action needs a valid login (401 otherwise, before the database is touched). The owner always
comes from the verified login, never from the form. A signed-in user can only list, rename or delete
their own collections; someone else's collection answers like a missing one (404). Values reach the
database only as parameters. The same SQL also runs against the test database in test_data_api.py.

Firebase side (the `firebase_calls` recorder from tests/conftest.py stands in for it): creating a
collection first writes its owner record (the Firebase rules let only that owner reach the pitch
art); deleting one first removes its pitch art and thumbnails, then the row.
"""
import uuid

import pytest
from metilda import app
from metilda.controllers import controller_firestore, login_checks

OWNER = 'owner@example.com'
OTHER = 'other@example.com'
ROW = [7, '0b7c4b0e-8f3a-4c55-9a0e-3f8f6f8d2a11', 'My words', OWNER, 'Fri, 27 Nov 2026 12:00:00 GMT', 'test']

EVERY_ACTION = [
    ('get', '/api/collections', None),
    ('post', '/api/collections', {'collection_name': 'New', 'owner_id': OWNER, 'collection_description': 'd'}),
    ('put', '/api/collections/7', {'collection_name': 'Renamed'}),
    ('delete', '/api/collections/7', None),
]


class ExplodingPostgres(object):
    """Stands in for the database where a refused request must never reach it."""
    def __enter__(self):
        raise AssertionError('the database must not be touched')

    def __exit__(self, *args):
        pass


def fake_database(select=None, insert=None, update=None):
    """A database that answers every query with the given value and remembers what it was asked."""
    class FakePostgres(object):
        calls = []

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def execute_select_query(self, query, record=None):
            FakePostgres.calls.append((query, record))
            return select

        def execute_insert_query(self, query, record, need_last_row_id=True):
            FakePostgres.calls.append((query, record))
            return insert

        def execute_update_query(self, query, record):
            FakePostgres.calls.append((query, record))
            return update
    return FakePostgres


def one_line(query):
    return ' '.join(query.split()).upper()


@pytest.fixture
def client():
    app.config['TESTING'] = True
    with app.test_client() as client:
        yield client


def sign_in_as(monkeypatch, email):
    monkeypatch.setattr(login_checks, 'get_caller_email', lambda: email)


def use_database(monkeypatch, database):
    monkeypatch.setattr(controller_firestore, 'Postgres', database)
    monkeypatch.setattr(login_checks, 'Postgres', ExplodingPostgres)
    return database


# --- Nobody signed in -------------------------------------------------------------------------

@pytest.mark.parametrize('method, url, form', EVERY_ACTION)
def test_no_login_is_refused_with_401_before_touching_the_database(client, monkeypatch, firebase_calls, method, url, form):
    use_database(monkeypatch, ExplodingPostgres)
    response = getattr(client, method)(url, data=form)
    assert response.status_code == 401
    assert response.get_json() == {'result': 'Error: login required'}
    assert firebase_calls.calls == []


@pytest.mark.parametrize('method, url, form', EVERY_ACTION)
def test_an_invalid_token_is_refused_with_401_before_touching_the_database(client, monkeypatch, firebase_calls, method, url, form):
    def reject(token, request, audience=None, **kwargs):
        raise ValueError('Token expired')
    monkeypatch.setattr(login_checks.id_token, 'verify_firebase_token', reject)
    use_database(monkeypatch, ExplodingPostgres)
    response = getattr(client, method)(url, data=form, headers={'Authorization': 'Bearer not-a-real-token'})
    assert response.status_code == 401
    assert response.get_json() == {'result': 'Error: login required'}
    assert firebase_calls.calls == []


# --- The list ---------------------------------------------------------------------------------

def test_the_list_asks_the_database_only_for_the_callers_collections(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=[list(ROW)]))
    response = client.get('/api/collections')
    assert response.status_code == 200
    assert response.get_json() == {'result': [ROW]}
    [(query, record)] = database.calls
    assert 'WHERE LOWER(OWNER_ID) = %S' in one_line(query)
    assert record == (OWNER,)


def test_the_list_keeps_the_column_positions_the_website_reads(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=[]))
    client.get('/api/collections')
    [(query, record)] = database.calls
    assert ('SELECT COLLECTION_ID, COLLECTION_LUID, COLLECTION_NAME, OWNER_ID, CREATED_AT, COLLECTION_DESCRIPTION'
            in one_line(query))
    assert 'ORDER BY COLLECTION_ID' in one_line(query)


def test_an_account_without_collections_gets_an_empty_list(client, monkeypatch):
    sign_in_as(monkeypatch, OTHER)
    use_database(monkeypatch, fake_database(select=[]))
    response = client.get('/api/collections')
    assert response.status_code == 200
    assert response.get_json() == {'result': []}


def test_a_database_error_on_the_list_is_reported_and_not_shown_as_success(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, fake_database(select=None))
    response = client.get('/api/collections')
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not read the collections'}


# --- Create -----------------------------------------------------------------------------------

def test_create_takes_the_owner_from_the_login_not_from_the_form(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=[], insert=8))
    response = client.post('/api/collections', data={
        'collection_name': '  Class words  ', 'owner_id': OTHER, 'collection_description': 'for class'})
    assert response.status_code == 200
    new_luid = response.get_json()['result']
    assert str(uuid.UUID(new_luid)) == new_luid
    (names_query, names_record), (query, record) = database.calls
    # The name check looks only at the caller's own collections.
    assert 'WHERE LOWER(OWNER_ID) = %S' in one_line(names_query)
    assert names_record == (OWNER,)
    assert record == ('Class words', OWNER, 'for class', new_luid)


@pytest.mark.parametrize('name', ['', '   ', 'x' * 51])
def test_create_refuses_a_missing_or_too_long_name_before_touching_the_database(client, monkeypatch, name):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, ExplodingPostgres)
    response = client.post('/api/collections', data={'collection_name': name, 'collection_description': ''})
    assert response.status_code == 400
    assert response.get_json()['result'].startswith('Error: a collection name')


def test_create_accepts_a_name_of_exactly_50_characters(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, fake_database(select=[], insert=9))
    response = client.post('/api/collections', data={'collection_name': 'x' * 50, 'collection_description': ''})
    assert response.status_code == 200


def test_create_reports_a_database_error(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, fake_database(select=[], insert=None))
    response = client.post('/api/collections', data={'collection_name': 'New', 'collection_description': ''})
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not create the collection'}


def test_create_writes_the_owner_record_for_the_login_before_saving_the_row(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OWNER)
    database = fake_database(select=[], insert=8)
    seen_at_insert = []
    original_insert = database.execute_insert_query

    def insert_after_checking(self, query, record, need_last_row_id=True):
        seen_at_insert.append(list(firebase_calls.calls))
        return original_insert(self, query, record, need_last_row_id)
    database.execute_insert_query = insert_after_checking
    use_database(monkeypatch, database)
    response = client.post('/api/collections', data={
        'collection_name': 'New', 'owner_id': OTHER, 'collection_description': ''})
    assert response.status_code == 200
    new_luid = response.get_json()['result']
    # The record names the signed-in owner (not the form's owner_id) and exists before the row.
    assert seen_at_insert == [[('record_owner', new_luid, OWNER)]]
    assert firebase_calls.calls == [('record_owner', new_luid, OWNER)]


def test_create_saves_nothing_when_the_owner_record_cannot_be_written(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OWNER)
    firebase_calls.failing.add('record_owner')
    database = use_database(monkeypatch, fake_database(select=[], insert=8))
    response = client.post('/api/collections', data={'collection_name': 'New', 'collection_description': ''})
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not create the collection'}
    assert len(database.calls) == 1  # only the name check: no row was saved


def test_create_removes_the_owner_record_again_when_the_row_cannot_be_saved(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, fake_database(select=[], insert=None))
    response = client.post('/api/collections', data={'collection_name': 'New', 'collection_description': ''})
    assert response.status_code == 500
    [(written, luid, owner), forgotten] = firebase_calls.calls
    assert (written, owner) == ('record_owner', OWNER)
    assert forgotten == ('forget_owner', luid)


def test_create_with_a_name_already_in_use_writes_no_owner_record(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, fake_database(select=[['New']], insert=8))
    response = client.post('/api/collections', data={'collection_name': 'new', 'collection_description': ''})
    assert response.status_code == 409
    assert firebase_calls.calls == []


def test_create_saves_the_name_with_extra_spaces_removed(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=[], insert=8))
    response = client.post('/api/collections', data={'collection_name': '  Class    words  ', 'collection_description': ''})
    assert response.status_code == 200
    (_, _), (query, record) = database.calls
    assert record[0] == 'Class words'


@pytest.mark.parametrize('typed', ['Class Words', 'class words', '  CLASS    words '])
def test_create_refuses_a_name_the_caller_already_uses_ignoring_case_and_spaces(client, monkeypatch, typed):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=[['Class  Words'], ['Other']], insert=8))
    response = client.post('/api/collections', data={'collection_name': typed, 'collection_description': ''})
    assert response.status_code == 409
    cleaned = ' '.join(typed.split())
    assert response.get_json() == {'result': 'Error: you already have a collection named "{}"'.format(cleaned)}
    assert len(database.calls) == 1  # only the name check; nothing was written


def test_create_reports_a_database_error_while_checking_names(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=None, insert=8))
    response = client.post('/api/collections', data={'collection_name': 'New', 'collection_description': ''})
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not create the collection'}
    assert len(database.calls) == 1


# --- Rename -----------------------------------------------------------------------------------

def test_rename_changes_only_a_collection_the_caller_owns(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=[], update=1))
    response = client.put('/api/collections/7', data={'collection_name': ' Renamed '})
    assert response.status_code == 200
    assert response.get_json() == {'result': 'success'}
    (names_query, names_record), (query, record) = database.calls
    # The name check looks only at the caller's OTHER collections.
    assert 'WHERE LOWER(OWNER_ID) = %S AND COLLECTION_ID <> %S' in one_line(names_query)
    assert names_record == (OWNER, 7)
    assert 'WHERE COLLECTION_ID = %S AND LOWER(OWNER_ID) = %S' in one_line(query)
    assert record == ('Renamed', 7, OWNER)


def test_renaming_someone_elses_or_a_missing_collection_answers_404(client, monkeypatch):
    sign_in_as(monkeypatch, OTHER)
    use_database(monkeypatch, fake_database(select=[], update=0))
    response = client.put('/api/collections/7', data={'collection_name': 'Mine now'})
    assert response.status_code == 404
    assert response.get_json() == {'result': 'Error: collection not found'}


@pytest.mark.parametrize('name', ['', '   ', 'x' * 51])
def test_rename_refuses_a_missing_or_too_long_name_before_touching_the_database(client, monkeypatch, name):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, ExplodingPostgres)
    response = client.put('/api/collections/7', data={'collection_name': name})
    assert response.status_code == 400


def test_rename_reports_a_database_error(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, fake_database(select=[], update=None))
    response = client.put('/api/collections/7', data={'collection_name': 'Renamed'})
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not rename the collection'}


def test_rename_refuses_a_name_another_of_the_callers_collections_uses(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=[['Taken']], update=1))
    response = client.put('/api/collections/7', data={'collection_name': ' taken '})
    assert response.status_code == 409
    assert response.get_json() == {'result': 'Error: you already have a collection named "taken"'}
    assert len(database.calls) == 1  # only the name check; nothing was renamed


def test_rename_reports_a_database_error_while_checking_names(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=None, update=1))
    response = client.put('/api/collections/7', data={'collection_name': 'Renamed'})
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not rename the collection'}
    assert len(database.calls) == 1


@pytest.mark.parametrize('address', [
    '/api/collections/7 OR 1=1',
    '/api/collections/7; DROP TABLE USERS',
    '/api/collections/-1',
    '/api/collections/7.5',
    '/api/collections/abc',
])
def test_rename_with_anything_but_a_number_in_the_address_never_reaches_the_database(client, monkeypatch, address):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, ExplodingPostgres)
    response = client.put(address, data={'collection_name': 'hacked'})
    assert response.status_code in (404, 405)


# --- Delete -----------------------------------------------------------------------------------

LUID = ROW[1]


def test_delete_removes_only_a_collection_the_caller_owns_chosen_by_its_id(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OWNER)
    database = use_database(monkeypatch, fake_database(select=[[LUID]], update=1))
    response = client.delete('/api/collections/7')
    assert response.status_code == 200
    assert response.get_json() == {'result': 'success'}
    (find_query, find_record), (query, record) = database.calls
    for sql in (find_query, query):
        assert 'WHERE COLLECTION_ID = %S AND LOWER(OWNER_ID) = %S' in one_line(sql)
        assert 'COLLECTION_NAME' not in one_line(sql)
    assert one_line(find_query).startswith('SELECT COLLECTION_LUID FROM COLLECTIONS')
    assert one_line(query).startswith('DELETE FROM COLLECTIONS')
    assert find_record == record == (7, OWNER)
    assert firebase_calls.calls == [('remove_pitch_art', LUID)]


def test_delete_removes_the_pitch_art_before_the_row(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OWNER)
    database = fake_database(select=[[LUID]], update=1)
    seen_at_delete = []
    original_update = database.execute_update_query

    def delete_after_checking(self, query, record):
        seen_at_delete.append(list(firebase_calls.calls))
        return original_update(self, query, record)
    database.execute_update_query = delete_after_checking
    use_database(monkeypatch, database)
    response = client.delete('/api/collections/7')
    assert response.status_code == 200
    assert seen_at_delete == [[('remove_pitch_art', LUID)]]


def test_deleting_someone_elses_or_a_missing_collection_answers_404(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OTHER)
    database = use_database(monkeypatch, fake_database(select=[], update=0))
    response = client.delete('/api/collections/7')
    assert response.status_code == 404
    assert response.get_json() == {'result': 'Error: collection not found'}
    assert len(database.calls) == 1  # only the owner-scoped lookup: nothing was deleted
    assert firebase_calls.calls == []  # and no pitch art was touched


def test_delete_reports_a_database_error_while_looking_up_the_collection(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, fake_database(select=None, update=1))
    response = client.delete('/api/collections/7')
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not delete the collection'}
    assert firebase_calls.calls == []


def test_delete_reports_a_database_error(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, fake_database(select=[[LUID]], update=None))
    response = client.delete('/api/collections/7')
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not delete the collection'}


def test_delete_keeps_the_collection_when_its_pitch_art_cannot_be_removed(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, OWNER)
    firebase_calls.failing.add('remove_pitch_art')
    database = use_database(monkeypatch, fake_database(select=[[LUID]], update=1))
    response = client.delete('/api/collections/7')
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not delete the collection'}
    assert len(database.calls) == 1  # the row was not deleted, so the owner can try again


def test_the_old_delete_by_name_no_longer_exists(client, monkeypatch):
    sign_in_as(monkeypatch, OWNER)
    use_database(monkeypatch, ExplodingPostgres)
    response = client.delete('/api/collections', data={'collection_name': 'My words'})
    assert response.status_code == 405
