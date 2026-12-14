"""The Learn page's Students view: /api/get-all-students and /api/student-recordings/<email>.

Only a signed-in user with a VERIFIED Teacher or Admin role may see the list of students or a
student's recordings (401 without a valid login, 403 for anyone else, before the student data is
read). A student's recordings live in their own Storage folder, which the Firebase rules keep
private, so the server lists them with its admin key (firebase_data.student_recordings, replaced
here by the recorder from tests/conftest.py) and only for an account with the Student role.
The same role check runs against the test database in test_data_api.py.
"""
import pytest

from metilda import app
from metilda.controllers import login_checks, pitch_art_wizard

TEACHER = 'teacher@example.com'
STUDENT = 'student@example.com'
STUDENT_ROWS = [['Student One', STUDENT, 'Mon, 28 Dec 2020 01:41:12 GMT']]
RECORDINGS = [{'recordingWordName': 'aakii', 'recordings': ['https://storage.example/link-1']}]
BOTH_ROUTES = ['/api/get-all-students', '/api/student-recordings/' + STUDENT]


class ExplodingPostgres(object):
    """Stands in for the database where a refused request must never reach it."""
    def __enter__(self):
        raise AssertionError('the database must not be touched')

    def __exit__(self, *args):
        pass


def fake_database(select):
    """Answers every select with `select` and remembers (query, record)."""
    class FakePostgres(object):
        calls = []

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def execute_select_query(self, query, record=None):
            FakePostgres.calls.append((query, record))
            return select
    return FakePostgres


def one_line(query):
    return ' '.join(query.split()).upper()


@pytest.fixture
def client():
    app.config['TESTING'] = True
    with app.test_client() as client:
        yield client


def sign_in_as(monkeypatch, email, has_role):
    """Signs in as `email`; the role check answers as if the account has (or lacks) a verified
    Teacher or Admin role, and remembers what it was asked."""
    monkeypatch.setattr(login_checks, 'get_caller_email', lambda: email)
    role_database = fake_database([[1]] if has_role else [])
    monkeypatch.setattr(login_checks, 'Postgres', role_database)
    return role_database


def use_database(monkeypatch, database):
    monkeypatch.setattr(pitch_art_wizard, 'Postgres', database)
    return database


# --- Nobody signed in, or an invalid login ----------------------------------------------------

@pytest.mark.parametrize('url', BOTH_ROUTES)
def test_no_login_is_refused_with_401_before_reading_any_student_data(client, monkeypatch, firebase_calls, url):
    monkeypatch.setattr(login_checks, 'Postgres', ExplodingPostgres)
    use_database(monkeypatch, ExplodingPostgres)
    response = client.get(url)
    assert response.status_code == 401
    assert response.get_json() == {'result': 'Error: login required'}
    assert firebase_calls.calls == []


@pytest.mark.parametrize('url', BOTH_ROUTES)
def test_an_invalid_token_is_refused_with_401(client, monkeypatch, firebase_calls, url):
    def reject(token, request, audience=None, **kwargs):
        raise ValueError('Token expired')
    monkeypatch.setattr(login_checks.id_token, 'verify_firebase_token', reject)
    monkeypatch.setattr(login_checks, 'Postgres', ExplodingPostgres)
    use_database(monkeypatch, ExplodingPostgres)
    response = client.get(url, headers={'Authorization': 'Bearer not-a-real-token'})
    assert response.status_code == 401
    assert firebase_calls.calls == []


# --- Signed in, but not a verified Teacher or Admin -------------------------------------------

@pytest.mark.parametrize('url', BOTH_ROUTES)
def test_an_account_without_a_verified_teacher_or_admin_role_is_refused_with_403(client, monkeypatch, firebase_calls, url):
    sign_in_as(monkeypatch, STUDENT, has_role=False)
    use_database(monkeypatch, ExplodingPostgres)
    response = client.get(url)
    assert response.status_code == 403
    assert response.get_json() == {'result': 'Error: a verified Teacher or Admin role is required'}
    assert firebase_calls.calls == []


def test_the_role_check_asks_for_a_verified_teacher_or_admin_role_of_the_login(client, monkeypatch):
    role_database = sign_in_as(monkeypatch, 'Teacher@Example.com', has_role=True)
    use_database(monkeypatch, fake_database(STUDENT_ROWS))
    client.get('/api/get-all-students')
    [(query, record)] = role_database.calls
    assert 'WHERE LOWER(USER_ID) = %S AND USER_ROLE = ANY(%S) AND VERIFIED = TRUE' in one_line(query)
    assert record == ('teacher@example.com', ['Teacher', 'Admin'])


# --- A verified Teacher or Admin --------------------------------------------------------------

def test_a_verified_teacher_gets_the_list_of_students(client, monkeypatch):
    sign_in_as(monkeypatch, TEACHER, has_role=True)
    use_database(monkeypatch, fake_database(STUDENT_ROWS))
    response = client.get('/api/get-all-students')
    assert response.status_code == 200
    assert response.get_json() == {'result': STUDENT_ROWS}


def test_a_verified_teacher_gets_a_students_recordings(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, TEACHER, has_role=True)
    database = use_database(monkeypatch, fake_database([[STUDENT]]))
    firebase_calls.recordings = RECORDINGS
    response = client.get('/api/student-recordings/' + STUDENT.upper())
    assert response.status_code == 200
    assert response.get_json() == {'result': RECORDINGS}
    # The student must have the Student role (found whatever the case of the address).
    [(query, record)] = database.calls
    assert 'USER_ROLE.USER_ROLE = %S' in one_line(query)
    assert 'LOWER(USERS.USER_ID) = %S' in one_line(query)
    assert record == ('Student', STUDENT)
    assert firebase_calls.calls == [('student_recordings', STUDENT)]


def test_the_recordings_folder_is_the_students_account_id_as_stored(client, monkeypatch, firebase_calls):
    # The page has always read the folder named after the stored account id, so an id stored
    # with capitals (or a space) keeps finding the same folder.
    stored = ' Student@Example.com'
    sign_in_as(monkeypatch, TEACHER, has_role=True)
    database = use_database(monkeypatch, fake_database([[stored]]))
    response = client.get('/api/student-recordings/%20Student%40Example.com')
    assert response.status_code == 200
    [(query, record)] = database.calls
    assert record == ('Student', ' student@example.com')
    assert firebase_calls.calls == [('student_recordings', stored)]


def test_recordings_of_an_account_that_is_not_a_student_are_refused_with_404(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, TEACHER, has_role=True)
    use_database(monkeypatch, fake_database([]))
    response = client.get('/api/student-recordings/another-teacher@example.com')
    assert response.status_code == 404
    assert response.get_json() == {'result': 'Error: student not found'}
    assert firebase_calls.calls == []


def test_a_database_error_while_checking_the_student_is_reported(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, TEACHER, has_role=True)
    use_database(monkeypatch, fake_database(None))
    response = client.get('/api/student-recordings/' + STUDENT)
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not read the students'}
    assert firebase_calls.calls == []


def test_a_firebase_error_while_listing_the_recordings_is_reported(client, monkeypatch, firebase_calls):
    sign_in_as(monkeypatch, TEACHER, has_role=True)
    use_database(monkeypatch, fake_database([[STUDENT]]))
    firebase_calls.failing.add('student_recordings')
    response = client.get('/api/student-recordings/' + STUDENT)
    assert response.status_code == 500
    assert response.get_json() == {'result': 'Error: could not read the recordings'}


@pytest.mark.parametrize('address', [
    '/api/student-recordings/student@example.com/../other@example.com',
    '/api/student-recordings/',
])
def test_an_address_with_a_path_in_it_never_reaches_the_recordings(client, monkeypatch, firebase_calls, address):
    sign_in_as(monkeypatch, TEACHER, has_role=True)
    use_database(monkeypatch, fake_database([[STUDENT]]))
    client.get(address)  # answered by the page route (the React app), not by the recordings route
    assert firebase_calls.calls == []
