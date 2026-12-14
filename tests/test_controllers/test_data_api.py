#https://github.com/walkermatt/python-postgres-testing-demo/tree/master/test

import metilda
from flask import jsonify
import pytest
import testing.postgresql
import psycopg2

import json
import os

email = "test_student@uw.edu"
userid = "test_student@uw.edu"
username = "test_student"
university = "University of Washington"
role = "Student"
research_language = "Blackfoot"
file_name = "test_file"
file_path = "test_file_path"
file_type = "NOT_FOUND"
file_size = 1024
file_id = 260
image_name = "NOT_FOUND"
image_path = "NOT_FOUND"
analysis_file_name = "test_analysis_file_name"
analysis_file_path = "test_analysis_file_path"
analysis_id = 100
image_id = 1
eaf_file_id = 1
eaf_file_name = "NOT_FOUND"
eaf_file_path = "NOT_FOUND"

# Reference to testing.postgresql database instance
db = None

# Connection to the database used to set the database state before running each
# test
db_con = None

def setup_module(self):
    """ Module level set-up called once before any tests in this file are
    executed.  Creates a temporary database and sets it up """
    #global db, db_con, db_conf
    self.db = testing.postgresql.Postgresql()
    # Get a map of connection parameters for the database which can be passed
    # to the functions being tested so that they connect to the correct
    # database
    db_conf = db.dsn()
    # Create a connection which can be used by our test functions to set and
    # query the state of the database
    db_con = psycopg2.connect(**db_conf)
    # Commit changes immediately to the database
    db_con.set_isolation_level(psycopg2.extensions.ISOLATION_LEVEL_AUTOCOMMIT)
    with db_con.cursor() as cur:
        # Create the initial database structure (roles, schemas, tables etc.)
        # basically anything that doesn't change
        cur.execute(slurp('../tests/test_controllers/metilda_schema.sql'))
        # Add the database state
        cur.execute(slurp('../tests/test_controllers/metilda_state.sql'))
    os.environ["DATABASE_URL"] = db.url()

def tearDown(self):
    """ Called after all of the tests in this file have been executed to close
    the database connecton and destroy the temporary database """
    db_con.close()
    db.stop()

def slurp(path):
    """ Reads and returns the entire contents of a file """
    with open(path, 'r') as f:
        return f.read()

@pytest.fixture
def client():
    app = metilda.get_app()
    app.config['TESTING'] = True

    with app.test_client() as client:
        yield client

# Test all GET methods

def test_data_api_get_users_needs_a_login(client):
    rv = client.get('/api/get-users')
    assert rv.status_code == 401
    assert json.loads(rv.data) == {'result': 'Error: login required'}

def test_data_api_get_users_gives_a_non_admin_only_ids_and_names(client, monkeypatch):
    # The login token is faked; the role check and the query run against the test database.
    from metilda.controllers import login_checks
    monkeypatch.setattr(login_checks, 'get_caller_email', lambda: 'teacher@uw.edu')
    rv = client.get('/api/get-users')
    assert rv.status_code == 200
    assert json.loads(rv.data) == {'result':
                [['student@uw.edu', None, None, None, 'student'],
                ['teacher@uw.edu', None, None, None, 'teacher'],
                ['admin@uw.edu', None, None, None, 'admin']
                ]}

def test_data_api_get_users(client, monkeypatch):
    # An Admin still gets the full rows. The login token is faked; the role check is real.
    from metilda.controllers import login_checks
    monkeypatch.setattr(login_checks, 'get_caller_email', lambda: 'admin@uw.edu')
    rv = client.get(
        '/api/get-users'
    )
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 
                [['student@uw.edu', 'University of Washington', 'Mon, 28 Dec 2020 01:40:35 GMT', 'Mon, 28 Dec 2020 01:41:12 GMT', 'student'],
                ['teacher@uw.edu', 'University of Washington', 'Mon, 28 Dec 2020 01:40:35 GMT', 'Mon, 28 Dec 2020 01:41:12 GMT', 'teacher'],
                ['admin@uw.edu', 'University of Washington', 'Mon, 28 Dec 2020 01:40:35 GMT', 'Mon, 28 Dec 2020 01:41:12 GMT', 'admin']
                ]}
    assert result == json.loads(rv.data)

def sign_in_as(monkeypatch, email):
    from metilda.controllers import login_checks
    monkeypatch.setattr(login_checks, 'get_caller_email', lambda: email)

def test_data_api_get_student_recordings(client, monkeypatch):
    # The Students list is for a verified Teacher or Admin; in the test database admin@uw.edu is a
    # verified Admin, and teacher@uw.edu a Teacher who is not verified yet.
    sign_in_as(monkeypatch, "admin@uw.edu")
    rv = client.get(
        "/api/get-all-students")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [['student', 'student@uw.edu', 'Mon, 28 Dec 2020 01:41:12 GMT']]}
    assert result == json.loads(rv.data)

def test_data_api_get_all_students_needs_a_verified_teacher_or_admin(client, monkeypatch):
    rv = client.get("/api/get-all-students")
    assert rv.status_code == 401
    sign_in_as(monkeypatch, "teacher@uw.edu")
    rv = client.get("/api/get-all-students")
    assert rv.status_code == 403
    sign_in_as(monkeypatch, "student@uw.edu")
    rv = client.get("/api/get-all-students")
    assert rv.status_code == 403

def test_data_api_student_recordings_only_of_a_student(client, monkeypatch, firebase_calls):
    firebase_calls.recordings = [{'recordingWordName': 'test.wav', 'recordings': ['https://signed.example/1']}]
    sign_in_as(monkeypatch, "teacher@uw.edu")
    assert client.get("/api/student-recordings/student@uw.edu").status_code == 403
    sign_in_as(monkeypatch, "admin@uw.edu")
    rv = client.get("/api/student-recordings/student@uw.edu")
    assert rv.status_code == 200
    assert json.loads(rv.data) == {'result': firebase_calls.recordings}
    assert client.get("/api/student-recordings/teacher@uw.edu").status_code == 404
    assert firebase_calls.calls == [('student_recordings', 'student@uw.edu')]

def test_data_api_get_user_roles(client):
    rv = client.get("/api/get-user-roles/student@uw.edu")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [['Student']]}
    assert result == json.loads(rv.data)
    rv = client.get("/api/get-user-roles/teacher@uw.edu")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [['Teacher']]}
    assert result == json.loads(rv.data)

def test_data_api_get_user_research_language(client):
    rv = client.get("/api/get-user-research-language/student@uw.edu")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [['Blackfoot']]}
    assert result == json.loads(rv.data)
    rv = client.get("/api/get-user-research-language/teacher@uw.edu")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [['Blackfoot']]}
    assert result == json.loads(rv.data)

def test_data_api_get_file(client):
    rv = client.get(
        "/api/get-files/metilda.uw@gmail.edu")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [] }
    assert result == json.loads(rv.data)

def test_data_api_get_files_and_folders(client):
    rv = client.get(
        "/api/get-files-and-folders/metilda.uw@gmail.edu/Uploads")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [] }
    assert result == json.loads(rv.data)

def test_data_api_get_eaf_file(client):
    rv = client.get(
        "/api/get-eaf-files/260")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [[841, 'testeaf_test.eaf']]}
    assert result == json.loads(rv.data)

def test_data_api_get_eaf_file_path(client):
    rv = client.get(
        "/api/get-eaf-file-path/841")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': ['student@uw.edu/Eafs/06-01-2020_08_57_31_testeaf_test.eaf'] }
    assert result == json.loads(rv.data)

def test_data_api_get_eafs_for_files(client):
    rv = client.get(
        "/api/get-eafs-for-files/712")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [] }
    assert result == json.loads(rv.data)

def test_data_api_get_analysis_file_path(client):
    rv = client.get(
        "/api/get-analysis-file-path/100")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': ['student@uw.edu/Analyses/02-21-2020_09_12_36_test.json']}
    assert result == json.loads(rv.data)

def test_data_api_get_image_for_analysis(client):
    rv = client.get(
        "/api/get-image-for-analysis/100")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [[100, 'test.png', 'student@uw.edu/Images/02-21-2020_09_35_56_test.png', None, 'Fri, 21 Feb 2020 16:35:57 GMT', 'student@uw.edu']]}
    assert result == json.loads(rv.data)

def test_data_api_get_all_images(client):
    rv = client.get(
        "/api/get-all-images-for-user/student@uw.edu")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [[100, 'test.png', 'student@uw.edu/Images/02-21-2020_09_35_56_test.png', None, 'Fri, 21 Feb 2020 16:35:57 GMT', 'student@uw.edu']]}
    assert result == json.loads(rv.data)

def test_data_api_get_analyses_for_image(client):
    rv = client.get(
        "/api/get-analyses-for-image/100")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [[100, 'test.json', 'student@uw.edu/Analyses/02-21-2020_09_12_36_test.json', 260, 'Fri, 21 Feb 2020 16:12:36 GMT', 'Fri, 21 Feb 0020 16:12:36 GMT']]}
    assert result == json.loads(rv.data)

def test_data_api_get_admin(client):
    rv = client.get(
        "/api/get-user-with-verified-role/admin@uw.edu?user-role=Admin")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [['admin@uw.edu', 'Admin', True]]}
    assert result == json.loads(rv.data)

def test_data_api_getOrCreateWords_get(client):
    rv = client.get(
        "/api/words?numSyllables=2")
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {u'data': [{u'accentIndex': 1,
                u'creator': u'student@uw.edu',
                u'imagePath': u'/images/Pitch Art - 21-01.jpg',
                u'letters': [],
                u'maxPitch': 38,
                u'minPitch': 30,
                u'numSyllables': 2,
                u'uploadId': u'PHEOP019 onni.wav'},
                {u'accentIndex': 2,
                u'creator': u'student@uw.edu',
                u'imagePath': u'/images/Pitch Art - 22-01.jpg',
                u'letters': [],
                u'maxPitch': 500,
                u'minPitch': 75,
                u'numSyllables': 2,
                u'uploadId': u'PHEOP002 aakiiwa.wav'}],
                u'isSuccessful': True}
    assert result == json.loads(rv.data)

# Collections are private to the account that created them. The login token is faked in these
# tests; the queries run against the test database. metilda_state.sql gives collection 33 to:
COLLECTION_OWNER = "metilda.uw@gmail.com"
DEFAULT_COLLECTION = [33,"1880f9eb-e274-4093-ac6b-8e7fa9a05a84","default","metilda.uw@gmail.com","Tue, 04 Oct 2022 21:17:11 GMT","description"]

def sign_in_for_collections(monkeypatch, email):
    from metilda.controllers import login_checks
    monkeypatch.setattr(login_checks, 'get_caller_email', lambda: email)

def collection_rows(client, monkeypatch, email):
    """The collections `email` sees."""
    sign_in_for_collections(monkeypatch, email)
    rv = client.get('/api/collections')
    assert rv.status_code == 200
    return json.loads(rv.data)['result']

def create_collection_as(client, monkeypatch, email, name):
    """Creates a collection as `email` and returns its row."""
    sign_in_for_collections(monkeypatch, email)
    rv = client.post('/api/collections', data={'collection_name': name, 'collection_description': ""})
    assert rv.status_code == 200
    new_luid = json.loads(rv.data)['result']
    [row] = [row for row in collection_rows(client, monkeypatch, email) if row[1] == new_luid]
    return row

def delete_collection_as(client, monkeypatch, email, collection_id):
    sign_in_for_collections(monkeypatch, email)
    return client.delete('/api/collections/' + str(collection_id))

def test_data_api_get_collections_needs_a_login(client):
    rv = client.get('/api/collections')
    assert rv.status_code == 401
    assert json.loads(rv.data) == {'result': 'Error: login required'}

def test_data_api_get_collections(client, monkeypatch):
    sign_in_for_collections(monkeypatch, COLLECTION_OWNER)
    rv = client.get(
        '/api/collections'
    )
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': [DEFAULT_COLLECTION]}
    assert result == json.loads(rv.data)

def test_data_api_get_collections_of_another_account_is_empty(client, monkeypatch):
    assert collection_rows(client, monkeypatch, "student@uw.edu") == []

@pytest.mark.skip
def test_data_api_modify_pitch_or_image_details(client):
    assert False

# Test all POST methods    

@pytest.mark.skip
def test_data_api_getOrCreateWords_post(client):
    assert False

def test_data_api_create_db_user(client):
    rv = client.post("/api/create-user", data= {
            'user_id': email, 'user_name': username, 'university': university
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': "test_student@uw.edu"}
    assert result == json.loads(rv.data)

def test_data_api_create_user_research_language(client):
    rv = client.post(
        "/api/create-user-research-language", data = {
        'user_id': email, 'language': research_language
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': "test_student@uw.edu"}
    assert result == json.loads(rv.data)

def test_data_api_create_user_research_role(client):
    rv = client.post(
            "/api/create-user-role", data = {
            'user_id': email, 'user_role': role
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 'test_student@uw.edu'}
    assert result == json.loads(rv.data)

def test_data_api_update_db_user(client):
    rv = client.post(
        "/api/update-user", data = {
            "user_id": email
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': "success"}
    assert result == json.loads(rv.data)
    #TODO: get users and confirm user updated?

@pytest.mark.skip("Firebase integration")
def test_data_api_add_new_user_from_admin(client):
    assert False

@pytest.mark.skip("Firebase integration")
def test_data_api_update_user_from_admin(client):
    assert False

def test_data_api_authorize_user(client):    
    rv = client.post(
        '/api/authorize-user', data = {
        'email': "teacher@uw.edu", 'user_role': "Teacher"
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1}
    assert result == json.loads(rv.data)

def test_data_api_create_file(client):
    rv = client.post(
        "/api/create-file", data ={
        'user_id': email, 'file_name': file_name,'file_path': file_path,'file_type': file_type,
        'file_size': file_size
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1}
    assert result == json.loads(rv.data)

def test_data_api_move_to_folder(client):
    rv = client.post(
        "/api/move-to-folder", data = {
            'file_id': file_id, 'file_path': file_path
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1 }
    assert result == json.loads(rv.data)

def test_data_api_create_folder(client):
    rv = client.post(
        "/api/create-folder", data = {
        'user_id': email, 'file_name': file_name,'file_path':file_path,'file_type':file_type,
        'file_size':file_size
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 2 }
    assert result == json.loads(rv.data)



def test_data_api_create_analysis(client):
    rv = client.post(
        "/api/create-analysis", data ={
        'file_id': file_id, 'analysis_file_name': analysis_file_name,'analysis_file_path': analysis_file_path
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1 }
    assert result == json.loads(rv.data)

def test_data_api_create_eaf(client):
    rv = client.post(
        "/api/create-eaf", data = {
            'file_id': file_id, 'eaf_file_name': eaf_file_name, 'eaf_file_path': eaf_file_path
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1 }
    assert result == json.loads(rv.data)

def test_data_api_update_analysis(client):
    rv = client.post(
        "/api/update-analysis", data ={
            'analysis_file_path': analysis_file_path, 'analysis_id': analysis_id
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1 }
    assert result == json.loads(rv.data)

def test_data_api_create_image(client):
    rv = client.post(
        "/api/create-image", data = {
            'user_id': email, 'image_name': image_name,'image_path': image_path
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1 }
    assert result == json.loads(rv.data)

def test_data_api_insert_image_analysis_ids(client):
    rv = client.post(
        "/api/create-image-analysis", data ={
            'image_id': image_id, 'analysis_id': analysis_id
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 100 }
    assert result == json.loads(rv.data)

def test_data_api_delete_file(client):
    rv = client.post(
        "/api/delete-folder", data = {
        'file_id': file_id
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1 }
    assert result == json.loads(rv.data)

def test_data_api_delete_recording(client):
    rv = client.post(
        "/api/delete-recording", data = {
        'user_id': email,'file_path': file_path,'file_type': file_type
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 2 }
    assert result == json.loads(rv.data)

def test_data_api_delete_file(client):
    rv = client.post(
        "/api/delete-folder", data = {
        'file_id': file_id
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1 }
    assert result == json.loads(rv.data)

def test_data_api_delete_eaf_file(client):
    rv = client.post(
        "/api/delete-eaf-file", data = {
        'eaf_id': eaf_file_id
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 0 }
    assert result == json.loads(rv.data)

def test_data_api_delete_folder(client):
    rv = client.post(
        "/api/delete-folder", data = {
        'file_id': file_id
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 0 }
    assert result == json.loads(rv.data)

def test_data_api_delete_image(client):
    rv = client.post(
        "/api/delete-image", data = {
        'image_id': image_id
    })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1 }
    assert result == json.loads(rv.data)

def test_data_api_delete_previous_user_roles(client):
    rv = client.post(
        '/api/delete-previous-user-roles', data = {
        'user_id': email, 'user_role': role
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1}
    assert result == json.loads(rv.data)
    
def test_data_api_delete_previous_user_research_language(client):
    rv = client.post(
        '/api/delete-previous-user-research-language', data = {
        'user_id': "student@uw.edu", 'language': research_language
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': 1}
    assert result == json.loads(rv.data)

@pytest.mark.skip("Firebase integration")
def test_data_api_delete_user(client):
    rv = client.post(
            "/api/delete-user",
            {
            'user_id': email
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': "success"}
    assert result == json.loads(rv.data)

def test_data_api_collections_create(client, monkeypatch, firebase_calls):
    # The owner comes from the login, even when the form names somebody else.
    sign_in_for_collections(monkeypatch, "teacher@uw.edu")
    rv = client.post(
        '/api/collections', data = {
        'collection_name': "test", 'owner_id': COLLECTION_OWNER, 'collection_description': "test description"
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    new_luid = json.loads(rv.data)['result']
    [row] = collection_rows(client, monkeypatch, "teacher@uw.edu")
    assert row[1:4] == [new_luid, "test", "teacher@uw.edu"]
    assert row[5] == "test description"
    assert collection_rows(client, monkeypatch, COLLECTION_OWNER) == [DEFAULT_COLLECTION]
    # The owner record of the new collection names the signed-in owner.
    assert firebase_calls.calls == [('record_owner', new_luid, "teacher@uw.edu")]
    assert delete_collection_as(client, monkeypatch, "teacher@uw.edu", row[0]).status_code == 200
    assert firebase_calls.calls[-1] == ('remove_pitch_art', new_luid)

def test_data_api_collections_delete(client, monkeypatch, firebase_calls):
    # Two accounts each have a collection called "test"; a delete removes one collection, by its id,
    # and only for its owner (with its pitch art).
    teachers = create_collection_as(client, monkeypatch, "teacher@uw.edu", "test")
    students = create_collection_as(client, monkeypatch, "student@uw.edu", "test")
    rv = delete_collection_as(client, monkeypatch, "student@uw.edu", teachers[0])
    assert rv.status_code == 404
    assert json.loads(rv.data) == {'result': 'Error: collection not found'}
    assert not [call for call in firebase_calls.calls if call[0] == 'remove_pitch_art']
    assert collection_rows(client, monkeypatch, "teacher@uw.edu") == [teachers]
    rv = delete_collection_as(client, monkeypatch, "teacher@uw.edu", teachers[0])
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': "success"}
    assert result == json.loads(rv.data)
    assert collection_rows(client, monkeypatch, "teacher@uw.edu") == []
    assert collection_rows(client, monkeypatch, "student@uw.edu") == [students]
    assert delete_collection_as(client, monkeypatch, "student@uw.edu", students[0]).status_code == 200

def test_data_api_collections_names_are_unique_per_account(client, monkeypatch):
    # One account cannot have two collections with the same name (case and spacing ignored);
    # another account may use the same name.
    first = create_collection_as(client, monkeypatch, "teacher@uw.edu", "Class words")
    sign_in_for_collections(monkeypatch, "teacher@uw.edu")
    rv = client.post('/api/collections', data={'collection_name': "  class   WORDS ", 'collection_description': ""})
    assert rv.status_code == 409
    assert json.loads(rv.data) == {'result': 'Error: you already have a collection named "class WORDS"'}
    assert collection_rows(client, monkeypatch, "teacher@uw.edu") == [first]
    students = create_collection_as(client, monkeypatch, "student@uw.edu", "Class words")
    # Renaming another of one's collections to a name in use is refused; changing only case is allowed.
    second = create_collection_as(client, monkeypatch, "teacher@uw.edu", "Second")
    sign_in_for_collections(monkeypatch, "teacher@uw.edu")
    rv = client.put('/api/collections/' + str(second[0]), data={'collection_name': "CLASS WORDS"})
    assert rv.status_code == 409
    rv = client.put('/api/collections/' + str(first[0]), data={'collection_name': "Class Words"})
    assert rv.status_code == 200
    assert [row[2] for row in collection_rows(client, monkeypatch, "teacher@uw.edu")] == ["Class Words", "Second"]
    for email, collection_id in (("teacher@uw.edu", first[0]), ("teacher@uw.edu", second[0]), ("student@uw.edu", students[0])):
        assert delete_collection_as(client, monkeypatch, email, collection_id).status_code == 200

def test_data_api_collections_update(client, monkeypatch):
    students = create_collection_as(client, monkeypatch, "student@uw.edu", "test")
    # Another account cannot rename collection 33.
    sign_in_for_collections(monkeypatch, "student@uw.edu")
    rv = client.put('/api/collections/33', data = {'collection_name': "taken"})
    assert rv.status_code == 404
    # SQL in the address never reaches the database (the old code renamed EVERY collection here).
    sign_in_for_collections(monkeypatch, COLLECTION_OWNER)
    rv = client.put('/api/collections/33 OR 1=1', data = {'collection_name': "every collection"})
    assert rv.status_code in (404, 405)
    assert collection_rows(client, monkeypatch, COLLECTION_OWNER) == [DEFAULT_COLLECTION]
    assert collection_rows(client, monkeypatch, "student@uw.edu") == [students]
    # The owner renames it.
    sign_in_for_collections(monkeypatch, COLLECTION_OWNER)
    rv = client.put(
        '/api/collections/33', data = {
        'collection_name': "test2"
        })
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result': "success"}
    assert result == json.loads(rv.data)
    rv = client.get(
        '/api/collections'
    )
    assert rv.status_code == 200
    assert rv.content_type == "application/json"
    result = {'result':
                [[33,"1880f9eb-e274-4093-ac6b-8e7fa9a05a84","test2","metilda.uw@gmail.com","Tue, 04 Oct 2022 21:17:11 GMT","description"]]}
    assert result == json.loads(rv.data)
    assert delete_collection_as(client, monkeypatch, "student@uw.edu", students[0]).status_code == 200


