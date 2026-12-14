from flask import jsonify, request, Response
import uuid

from metilda import app
from .Postgres import Postgres
from . import firebase_data, login_checks


###########################################################################
############################## Collections ################################
###########################################################################
# A collection belongs to the account that created it: OWNER_ID holds that account's email.
# Every action needs a valid login, and a signed-in user only ever sees, renames or deletes their
# own collections. The owner always comes from the verified login, never from the form or the URL.
# Rows keep the positions the website reads: id, luid, name, owner, created at, description.
# A collection's pitch art lives in Firestore under its luid, and its thumbnails in Storage under
# thumbnails/<luid>/. The Firebase rules let only the owner named in the collection's owner record
# reach them; the server writes that record when it creates the collection, and removes the pitch
# art and thumbnails when the collection is deleted (firebase_data).
# One account cannot have two collections with the same name (upper/lower case and spacing are
# ignored); different accounts may use the same name.

COLLECTION_NAME_MAX_LENGTH = 50  # COLLECTION_NAME is VARCHAR(50)


def _clean_name(raw):
    """The name as it is saved: no spaces around it, and single spaces inside it."""
    return ' '.join((raw or '').split())


def _collection_name_problem(name):
    """Why the (cleaned) name cannot be used, or None when it is fine."""
    if not name:
        return 'a collection name is required'
    if len(name) > COLLECTION_NAME_MAX_LENGTH:
        return 'a collection name can have at most {} characters'.format(COLLECTION_NAME_MAX_LENGTH)
    return None


def _name_taken(connection, caller, name, except_collection_id=None):
    """True when another of the caller's collections already has this name, False when not,
    None when the database could not be read."""
    if except_collection_id is None:
        rows = connection.execute_select_query(
            """ SELECT COLLECTION_NAME FROM COLLECTIONS WHERE LOWER(OWNER_ID) = %s """,
            (caller,))
    else:
        rows = connection.execute_select_query(
            """ SELECT COLLECTION_NAME FROM COLLECTIONS WHERE LOWER(OWNER_ID) = %s AND COLLECTION_ID <> %s """,
            (caller, except_collection_id))
    if rows is None:
        return None
    wanted = name.lower()
    return any(_clean_name(row[0]).lower() == wanted for row in rows)


def _name_taken_message(name):
    return 'you already have a collection named "{}"'.format(name)


def _firebase_step(step, *args):
    """Run one firebase_data step; True when it worked. A failure is logged by its kind only."""
    try:
        step(*args)
        return True
    except Exception as error:
        print('Firebase step {} failed: {}'.format(step.__name__, type(error).__name__))
        return False


@app.route('/api/collections', methods=["GET"])
def get_collections():
    caller = login_checks.get_caller_email()
    if caller is None:
        return login_checks._refuse(401, 'login required')
    with Postgres() as connection:
        results = connection.execute_select_query(
            """ SELECT COLLECTION_ID, COLLECTION_LUID, COLLECTION_NAME, OWNER_ID, CREATED_AT, COLLECTION_DESCRIPTION
                FROM COLLECTIONS WHERE LOWER(OWNER_ID) = %s ORDER BY COLLECTION_ID """,
            (caller,))
    if results is None:
        return login_checks._refuse(500, 'could not read the collections')
    return jsonify({'result': results})


@app.route('/api/collections', methods=["POST"])
def create_collection():
    caller = login_checks.get_caller_email()
    if caller is None:
        return login_checks._refuse(401, 'login required')
    name = _clean_name(request.form.get('collection_name', ''))
    problem = _collection_name_problem(name)
    if problem:
        return login_checks._refuse(400, problem)
    description = request.form.get('collection_description', '')
    collection_luid = str(uuid.uuid4())
    with Postgres() as connection:
        taken = _name_taken(connection, caller, name)
        if taken is None:
            return login_checks._refuse(500, 'could not create the collection')
        if taken:
            return login_checks._refuse(409, _name_taken_message(name))
        # The owner record comes first: without it the Firebase rules would keep even the owner
        # out of the new collection's pitch art.
        if not _firebase_step(firebase_data.record_owner, collection_luid, caller):
            return login_checks._refuse(500, 'could not create the collection')
        new_id = connection.execute_insert_query(
            """ INSERT INTO COLLECTIONS (COLLECTION_ID, COLLECTION_NAME, OWNER_ID, CREATED_AT, COLLECTION_DESCRIPTION, COLLECTION_LUID)
                VALUES (DEFAULT, %s, %s, CURRENT_TIMESTAMP, %s, %s) RETURNING COLLECTION_ID """,
            (name, caller, description, collection_luid))
    if new_id is None:
        _firebase_step(firebase_data.forget_owner, collection_luid)
        return login_checks._refuse(500, 'could not create the collection')
    return jsonify({'result': collection_luid})


@app.route('/api/collections/<int:collection_id>', methods=["PUT"])
def rename_collection(collection_id):
    caller = login_checks.get_caller_email()
    if caller is None:
        return login_checks._refuse(401, 'login required')
    name = _clean_name(request.form.get('collection_name', ''))
    problem = _collection_name_problem(name)
    if problem:
        return login_checks._refuse(400, problem)
    with Postgres() as connection:
        # The collection's own name does not count, so changing only upper/lower case is allowed.
        taken = _name_taken(connection, caller, name, except_collection_id=collection_id)
        if taken is None:
            return login_checks._refuse(500, 'could not rename the collection')
        if taken:
            return login_checks._refuse(409, _name_taken_message(name))
        renamed = connection.execute_update_query(
            """ UPDATE COLLECTIONS SET COLLECTION_NAME = %s WHERE COLLECTION_ID = %s AND LOWER(OWNER_ID) = %s """,
            (name, collection_id, caller))
    if renamed is None:
        return login_checks._refuse(500, 'could not rename the collection')
    if renamed == 0:
        # Someone else's collection gets the same answer as a missing one: nothing about it is revealed.
        return login_checks._refuse(404, 'collection not found')
    return jsonify({'result': 'success'})


@app.route('/api/collections/<int:collection_id>', methods=["DELETE"])
def delete_collection(collection_id):
    caller = login_checks.get_caller_email()
    if caller is None:
        return login_checks._refuse(401, 'login required')
    with Postgres() as connection:
        rows = connection.execute_select_query(
            """ SELECT COLLECTION_LUID FROM COLLECTIONS WHERE COLLECTION_ID = %s AND LOWER(OWNER_ID) = %s """,
            (collection_id, caller))
        if rows is None:
            return login_checks._refuse(500, 'could not delete the collection')
        if not rows:
            # Someone else's collection gets the same answer as a missing one.
            return login_checks._refuse(404, 'collection not found')
        luid = rows[0][0]
        # The pitch art and thumbnails go first. If removing them fails, the collection stays
        # listed and the owner can simply delete it again.
        if luid and not _firebase_step(firebase_data.remove_pitch_art, str(luid)):
            return login_checks._refuse(500, 'could not delete the collection')
        deleted = connection.execute_update_query(
            """ DELETE FROM COLLECTIONS WHERE COLLECTION_ID = %s AND LOWER(OWNER_ID) = %s """,
            (collection_id, caller))
    if deleted is None:
        return login_checks._refuse(500, 'could not delete the collection')
    if deleted == 0:
        return login_checks._refuse(404, 'collection not found')
    return jsonify({'result': 'success'})


###########################################################################
###################### backend code for Feedback  #########################
###########################################################################


# For Role based question mapping and other relevant operations
#---------------------------\\------------------------------------#

# Add role to question
@app.route('/api/addRoleToQuestion', methods=["POST"])
def addRoleToQuestion():
    with Postgres() as conn:
        postgres_insert_query = """ 
        INSERT INTO questionRoleMapping (qid, userrole, userid, createdat)
        VALUES (%s, %s, %s, CURRENT_TIMESTAMP)
        RETURNING mappingid
        """
        record_to_insert = (
            request.form['QID'],
            request.form['USERROLE'],
            request.form['USERID']
        )
        mapping_id = conn.execute_insert_query(postgres_insert_query, record_to_insert)

    # if query does not return mapping_id, return error
    if mapping_id is None:
        return Response("{'result': 'query unsuccessful'}", status=500, mimetype='application/json')

    return jsonify({'result': mapping_id})


#remove user role from mapping to a question
@app.route('/api/removeRoleFromQuestion/<int:qid>/<string:userrole>', methods=["DELETE"])
def remove_role_from_question(qid, userrole):
    try:
        with Postgres() as conn:
            postgres_delete_query = """ 
            DELETE FROM questionRoleMapping
            WHERE qid = %s AND userrole = %s
            """
            result = conn.execute_update_query(postgres_delete_query, (qid, userrole))
        
        if result is None or result == 0:
            return Response("{'result': 'query unsuccessful'}", status=500, mimetype='application/json')
        
        return jsonify({'result': 'success'})
    
    except Exception as e:
        return jsonify({'error': str(e)})

# Get Questions by User Role
@app.route('/api/getQuestionsByRole/<userrole>', methods=["GET"])
def get_questions_by_role(userrole):
    try:
        with Postgres() as conn:
            query = """
            SELECT q.*
            FROM QUESTIONS q
            JOIN questionRoleMapping qrm ON q.qid = qrm.qid
            WHERE qrm.userrole = %s AND q.isactive = TRUE
            """
            results = conn.execute_select_query(query, (userrole,))
        
        return jsonify({'result': results})
    
    except Exception as e:
        return jsonify({'error': str(e)})

# Get all roles associated with a question by qid
@app.route('/api/getQuestionRoles/<int:qid>', methods=["GET"])
def get_question_roles(qid):
    with Postgres() as db:
        postgres_select_query = """
        SELECT userrole 
        FROM questionRoleMapping
        WHERE qid = %s
        """
        filter_values = (qid,)
        results = db.execute_select_query(postgres_select_query, filter_values)
    return jsonify({'result': results})

# For Questions table manipulations
#---------------------------\\------------------------------------#

# Get all questions that are active
@app.route('/api/getQuestions', methods=["GET"])
def getquestions():
    with Postgres() as question:
        postgres_select_query = """ 
        SELECT * 
        FROM QUESTIONS
        WHERE isactive = TRUE
        ORDER BY textflag ASC
        """
        filter_values = ()
        results = question.execute_select_query(postgres_select_query, (filter_values,))
    return jsonify({'result': results})

# Get all questions
@app.route('/api/getAllQuestions', methods=["GET"])
def getallquestions():
    with Postgres() as question:
        postgres_select_query = """ 
        SELECT * 
        FROM QUESTIONS
        ORDER BY textflag ASC
        """
        filter_values = ()
        results = question.execute_select_query(postgres_select_query, (filter_values,))
    return jsonify({'result': results})

# Get question value by qid
@app.route('/api/getQuestionValue/<int:qid>', methods=["GET"]) 
def get_question_value(qid):
    try:
        with Postgres() as question:
            postgres_select_query = """ 
            SELECT Questionvalue
            FROM QUESTIONS
            WHERE QID = %s
            """
            # Execute query with qid as the parameter
            results = question.execute_select_query(postgres_select_query, (qid,))
        
        # Return the results
        return jsonify({'result': results})
    
    except Exception as e:
        return jsonify({'error': str(e)})

# Get basic question information and number of answers per question
@app.route('/api/getQuestionAnswerCounts', methods=["GET"])
def get_question_answer_counts():
    try:
        with Postgres() as question:
            postgres_select_query = """
            SELECT q.qid, q.questionvalue, COUNT(DISTINCT a.aid) FROM questions q
            LEFT JOIN answers a ON q.qid = a.qid
            GROUP BY q.qid
            ORDER BY q.qid ASC;
            """
            filter_values = ()
            results = question.execute_select_query(postgres_select_query, (filter_values,))
        return jsonify({'result': results})

    except Exception as e:
        return jsonify({'error': str(e)})

# Add new question 
@app.route('/api/addQuestion', methods=["POST"])
def addQuestion():
    with Postgres() as question:
        postgres_insert_query = """ 
        INSERT INTO QUESTIONS (qid, questionvalue, textflag, isactive, createdby, createddate) 
        VALUES    (DEFAULT, %s, %s, %s, %s, CURRENT_TIMESTAMP ) 
        RETURNING qid 
        """
        record_to_insert = (request.form['QUESTIONVALUE'],request.form['TEXTFLAG'],request.form['ISACTIVE'], request.form['CREATEDBY'])
        last_row_id = question.execute_insert_query(postgres_insert_query, record_to_insert)
        
    # if query does not return last_row_id return error
    if last_row_id is None:
        return Response("{'result': 'query unsuccessful'}", status=500, mimetype='application/json')
        
    return jsonify({'result': last_row_id})

# Delete question 
@app.route('/api/deleteQuestion/<int:qid>', methods=["DELETE"])
def delete_question(qid):
    try:
        with Postgres() as conn:
            # Start by deleting the role mappings associated with the question
            postgres_delete_roles_query = """
            DELETE FROM questionRoleMapping
            WHERE qid = %s
            """
            conn.execute_update_query(postgres_delete_roles_query, (qid,))
            
            # Delete the question itself
            postgres_delete_question_query = """
            DELETE FROM Questions
            WHERE qid = %s
            """
            result = conn.execute_update_query(postgres_delete_question_query, (qid,))

        if result is None or result == 0:
            return Response("{'result': 'query unsuccessful'}", status=500, mimetype='application/json')

        return jsonify({'result': 'success'})

    except Exception as e:
        return jsonify({'error': str(e)})


# Update question value
@app.route('/api/updateQuestion/<id>', methods=["PUT"])
def updateQuestion(id="0"):        
    with Postgres() as question:
        postgres_update_query = """ 
        UPDATE QUESTIONS 
        SET questionvalue = %s 
        WHERE qid = %s
        """ 
        result = question.execute_update_query(postgres_update_query, (request.form['QUESTION_VALUE'], id))

    # if results = 1 then success, if none then failed
    if result is None or result == 0:
        return Response("{}", status=500, mimetype='application/json')
    
    return jsonify({'result': 'success'})

# Update question status
@app.route('/api/updateQuestionStatus/<id>', methods=["PUT"])
def updateQuestionStatus(id="0"):        
    with Postgres() as question:
        postgres_update_query = """ 
        UPDATE QUESTIONS 
        SET isactive = %s 
        WHERE qid = %s
        """ 
        result = question.execute_update_query(postgres_update_query, (request.form['ISACTIVE'], id))

    # if results = 1 then success, if none then failed
    if result is None or result == 0:
        return Response("{}", status=500, mimetype='application/json')
    
    return jsonify({'result': 'success'})

# For options table manipulations
#---------------------------\\------------------------------------#

# To get all options
@app.route('/api/getOptions', methods=["GET"])
def getOptions():
    with Postgres() as option:
        postgres_select_query = """ 
        SELECT * 
        FROM OPTIONS
        """
        filter_values = ()
        results = option.execute_select_query(postgres_select_query, (filter_values,))
    return jsonify({'result': results})

#get option value using its oid
@app.route('/api/getOptionValue/<int:oid>', methods=["GET"])
def get_option_value(oid):
    with Postgres() as option:
        postgres_select_query = """ 
        SELECT OptionValue
        FROM OPTIONS
        WHERE OID = %s
        """
        # Execute query with oid as the parameter
        results = option.execute_select_query(postgres_select_query, (oid,))
    return jsonify({'result': results})

# Add new option 
@app.route('/api/addOption', methods=["POST"])
def addOption():
    with Postgres() as option:
        postgres_insert_query = """ 
        INSERT INTO OPTIONS (oid, optionvalue, createdby, createddate) 
        VALUES    (DEFAULT, %s, %s, CURRENT_TIMESTAMP ) 
        RETURNING oid 
        """
        record_to_insert = (request.form['OPTIONVALUE'], request.form['CREATEDBY'])
        last_row_id = option.execute_insert_query(postgres_insert_query, record_to_insert)
        
    # if query does not return last_row_id return error
    if last_row_id is None:
        return Response("{'result': 'query unsuccessful'}", status=500, mimetype='application/json')
        
    return jsonify({'result': last_row_id})

# Update option value
@app.route('/api/updateOption/<id>', methods=["PUT"])
def updateOption(id="0"):        
    with Postgres() as option:
        postgres_update_query = """ 
        UPDATE OPTIONS
        SET optionvalue = %s 
        WHERE oid = %s
        """ 
        result = option.execute_update_query(postgres_update_query, (request.form['OPTIONVALUE'], id))

    # if results = 1 then success, if none then failed
    if result is None or result == 0:
        return Response("{}", status=500, mimetype='application/json')
    
    return jsonify({'result': 'success'})

# Delete Option
@app.route('/api/deleteOption/<int:oid>', methods=["DELETE"])
def deleteOption(oid):
    with Postgres() as option:
        postgres_delete_query = """ 
        DELETE FROM OPTIONS 
        WHERE oid = %s 
        RETURNING oid 
        """
        record_to_delete = (oid,)
        deleted_oid = option.execute_update_query(postgres_delete_query, record_to_delete)

    # If no option was deleted, return an error
    if deleted_oid is None:
        return Response("{'result': 'option not found or deletion unsuccessful'}", status=404, mimetype='application/json')

    return jsonify({'result': deleted_oid})


# For answers table manipulations
#---------------------------\\------------------------------------#

# To get all answers
@app.route('/api/getAnswers', methods=["GET"])
def getAnswers():
    with Postgres() as answer:
        postgres_select_query = """ 
        SELECT * 
        FROM ANSWERS
        """
        filter_values = ()
        results = answer.execute_select_query(postgres_select_query, (filter_values,))
    return jsonify({'result': results})

@app.route('/api/getAnswerCounts', methods=["GET"])
def getAnswerCounts():
    with Postgres() as answer:
        postgres_select_query = """ 
        SELECT q.qid, o.oid, COUNT(a.oid) as answer_count FROM questions q
        CROSS JOIN public.options o
        LEFT JOIN answers a ON q.qid = a.qid AND a.oid = o.oid
        GROUP BY q.qid, o.oid
        ORDER BY q.qid, o.oid ASC;
        """
        filter_values = ()
        results = answer.execute_select_query(postgres_select_query, (filter_values,))
    return jsonify({'result': results})

# Add new Answer 
@app.route('/api/addAnswer', methods=["POST"])
def addAnswer():
    with Postgres() as answer:
        postgres_insert_query = """ 
        INSERT INTO ANSWERS (aid, qid, oid, answeredby, answereddate) 
        VALUES    (DEFAULT, %s, %s, %s, CURRENT_TIMESTAMP ) 
        RETURNING aid 
        """
        record_to_insert = (request.form['QID'], request.form['OID'], request.form['ANSWEREDBY'])
        last_row_id = answer.execute_insert_query(postgres_insert_query, record_to_insert)
        
    # if query does not return last_row_id return error
    if last_row_id is None:
        return Response("{'result': 'query unsuccessful'}", status=500, mimetype='application/json')
        
    return jsonify({'result': last_row_id})

# Delete Answer
@app.route('/api/deleteAnswer/<int:aid>', methods=["DELETE"])
def deleteAnswer(aid):
    with Postgres() as answer:
        postgres_delete_query = """ 
        DELETE FROM ANSWERS 
        WHERE aid = %s 
        RETURNING aid 
        """
        record_to_delete = (aid,)
        deleted_aid = answer.execute_update_query(postgres_delete_query, record_to_delete)

    # If no answer was deleted, return an error
    if deleted_aid is None:
        return Response("{'result': 'answer not found or deletion unsuccessful'}", status=404, mimetype='application/json')

    return jsonify({'result': deleted_aid})

# For comments table manipulations
#---------------------------\\------------------------------------#

# To get all comments
@app.route('/api/getComments', methods=["GET"])
def getComments():
    with Postgres() as comment:
        postgres_select_query = """ 
        SELECT * 
        FROM COMMENTS
        """
        filter_values = ()
        results = comment.execute_select_query(postgres_select_query, (filter_values,))
    return jsonify({'result': results})

#get option value using its cid
@app.route('/api/getCommentValue/<int:cid>', methods=["GET"])
def get_comment_value(cid):
    with Postgres() as option:
        postgres_select_query = """ 
        SELECT commentvalue
        FROM COMMENTS
        WHERE OID = %s
        """
        # Execute query with oid as the parameter
        results = option.execute_select_query(postgres_select_query, (cid,))
    return jsonify({'result': results})

# Add new Comment 
@app.route('/api/addComment', methods=["POST"])
def addComment():
    with Postgres() as answer:
        postgres_insert_query = """ 
        INSERT INTO COMMENTS (cid, qid, commentvalue, commentedby, createddate) 
        VALUES    (DEFAULT, %s, %s, %s, CURRENT_TIMESTAMP ) 
        RETURNING cid 
        """
        record_to_insert = (request.form['QID'], request.form['COMMENTVALUE'], request.form['COMMENTEDBY'])
        last_row_id = answer.execute_insert_query(postgres_insert_query, record_to_insert)
        
    # if query does not return last_row_id return error
    if last_row_id is None:
        return Response("{'result': 'query unsuccessful'}", status=500, mimetype='application/json')
        
    return jsonify({'result': last_row_id})

# Delete Comment
@app.route('/api/deleteComment/<int:cid>', methods=["DELETE"])
def deleteComment(cid):
    with Postgres() as comment:
        postgres_delete_query = """ 
        DELETE FROM COMMENTS WHERE cid = %s 
        RETURNING cid 
        """
        record_to_delete = (cid,)
        deleted_cid = comment.execute_update_query(postgres_delete_query, record_to_delete)

    # If no comment was deleted, return an error
    if deleted_cid is None:
        return Response("{'result': 'comment not found or deletion unsuccessful'}", status=404, mimetype='application/json')

    return jsonify({'result': deleted_cid})
