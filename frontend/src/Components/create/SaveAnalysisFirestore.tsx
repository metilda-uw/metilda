import "./SaveAnalysisFirestore.scss"
import React, { useContext, useEffect, useState, useRef } from "react";
import PropTypes from "prop-types";
import { connect } from "react-redux";

import { useParams, useHistory } from "react-router-dom";
import Select from "react-select";
import { NotificationManager } from "react-notifications";

import FirebaseContext from "../../Firebase/context";
import { authHeaders } from "../../Firebase/authHeaders";
import { limitCollectionName, refusalMessage } from "../collections/collectionNames";
import Modal from "react-modal";
import { render } from "enzyme";
import  CreatePitchArt  from "../../Create/CreatePitchArt";
import { AppState } from "../../store";
import { ThunkDispatch } from "redux-thunk";
import { PitchArtDetailsAction } from "../../store/pitchArt/actionTypes";
import {
  setPitchArtDocId,
  setPitchArtCollectionId,
  setParentPitchArtDocumentData,
  setCurrentPitchArtDocumentData,
  setCurrentPitchArtVersions,
  setListenedDocuments,
} from "../../store/pitchArt/pitchArtActions";
import { AudioAction } from "../../store/audio/types";
import { getModifiedFieldsofPitchArt , getUpdatedPitchArtData, getChildPitchArtVersions} from '../../Create/ImportUtils';
import * as constants from "../../constants";
import { AppActions } from "../../store/appActions";
// import { useDispatch } from 'react-redux';

function SaveAnalysisFirestore({ analysis, saveThumbnail, data, callBacks,currentCollectionId,parentDocumentData,currentDocumentData,
  listenedDocuments,
  currentPitchArtVersions, 
  setPitchArtCollectionId,
  setParentPitchArtDocumentData,
  setCurrentPitchArtDocumentData,
  setCurrentPitchArtVersions,
  setListenedDocuments}) {   
  const firebase = useContext(FirebaseContext);
  const timestamp = firebase.timestamp;

  const params = useParams();
  const history = useHistory();

  // The signed-in user's own collections from /api/collections, read by position:
  // 0 = id, 1 = luid (the Firestore collection that holds the words), 2 = name.
  const [availableCollections, setAvailableCollections] = useState([]);
  // The collection chosen in the drop-down, by its id (names are not unique).
  const [selectedCollectionId, setSelectedCollectionId] = useState(null);
  //Create Collection
  const [createModalIsOpen, setCreateModalIsOpen] = useState(false);
  const [saveModalIsOpen, setSaveModalIsOpen] = useState(false);
  const [deleteModalIsOpen, setDeleteModalIsOpen] = useState(false);
  const [updateModalIsOpen, setUpdateModalIsOpen] = useState(false);
  const [deleteParentPitchArtModal, setDeleteParentPitchArtModalIsOpen] = useState(false);
  const [createCollectionName, setCreateCollectionName] = useState("");
  const [createCollectionDescription, setCreateCollectionDescription] = useState("");
  const [collectionOptions, setCollectionOptions] = useState([]);
  const [updateOptions, setUpdateOptions] = useState(0);
  const selectRef = useRef(null);
  const [speakerName, setSpeakerName] = useState(data.speakerName);
  const [word, setWord] = useState(data.word);
  const [wordTranslate, setWordTranslate] = useState(data.wordTranslate);

  const [savedDocId, setSavedDocId] = useState("");

  const [parentDocumentId, setParentDocumentId] = useState("");

  

  const [isDocSaved, setIsDocSaved] = useState(false);
  const [isSaveAsNewVersionModalOpen, setSaveAsNewVersionModalOpen]= useState(false);



  const customStyles = {
    // Above the Materialize buttons (Play Tones, Save Image, ...), which sit on their own layer (z-index 1).
    overlay: {
      zIndex: 1000,
    },
    content: {
      margin: 0,
      top: "50%",
      left: "50%",
      right: "auto",
      bottom: "auto",
      marginRight: "-50%",
      transform: "translate(-50%, -50%)",
    },
  };

  // Populate collections drop down
  // useEffect calls the collections api to get the signed-in user's own collections.
  // The server answers only signed-in callers, so the login token is sent with the request.
  useEffect(() => {
    const loadCollections = async () => {
      try {
        const loginHeaders = await authHeaders(firebase);
        const res = await fetch(`/api/collections`, {
          method: "GET",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            ...loginHeaders,
          },
        });
        const body = await res.json();
        if (res.ok && Array.isArray(body.result)) {
          setAvailableCollections(body.result);
        }
      } catch (error) {
        console.log(error);
      }
    };
    loadCollections();
    setParentDocumentId(data.parentDocumentId);
  }, [updateOptions]);

  // Update state when `data` prop changes
  useEffect(() => {
    if (data) {
      setSpeakerName(data.speakerName || '');
      setWord(data.word || '');
      setWordTranslate(data.wordTranslation || '');
    }
  }, [data]);

  const collectionSelectOnChange = (event) => {
    setSelectedCollectionId(event.value);
  };

  // Whether the user was already told about the 50-character limit (see limitCollectionName).
  const createNameWarned = useRef(false);

  const setCreateModalIsOpenToTrue = (event: any) => {
    event.preventDefault();
    setCreateCollectionName("");
    setCreateCollectionDescription("");
    createNameWarned.current = false;
    setCreateModalIsOpen(true);
  };
  const setCreateModalIsOpenToFalse = () => {
    setCreateModalIsOpen(false);
  };

  const setSaveModalIsOpenToTrue = (event: any) => {
    event.preventDefault();
    if (getSelectedCollection() == null) {
      NotificationManager.warning("Select one of your collections first.");
      return;
    }
    setSaveModalIsOpen(true);
  };
  const setSaveModalIsOpenToFalse = () => {
    setSaveModalIsOpen(false);
  };

  const setDeleteParentPitchArtModalToTrue = (event: any) => {
    // event && event.preventDefault();
    setDeleteParentPitchArtModalIsOpen(true);
  };
  const setDeleteParentPitchArtModalToFalse = () => {
    setDeleteParentPitchArtModalIsOpen(false);
  };

  const setDeleteModalIsOpenToTrue = (event: any) => {
    event.preventDefault();
    setDeleteModalIsOpen(true);
  };
  const setDeleteModalIsOpenToFalse = () => {
    setDeleteModalIsOpen(false);
  };

  const setUpdateModalIsOpenToTrue = (event: any) => {
    event.preventDefault();
    setUpdateModalIsOpen(true);
  };
  const setUpdateModalIsOpenToFalse = () => {
    setUpdateModalIsOpen(false);
  };

  const setSaveAsNewVersionModalOpenToTrue  = (event: any) => {
    event.preventDefault();
    setSaveAsNewVersionModalOpen(true);
  };

  const setSaveAsNewVersionModalOpenToFalse = (event: any) => {
    setSaveAsNewVersionModalOpen(false);
  };

  const onChangeCollectionName = (event: any) => {
    setCreateCollectionName(limitCollectionName(event.target.value, createNameWarned));
  };
  const onChangeCollectionDesc = (event: any) => {
    setCreateCollectionDescription(event.target.value);
  };

  const handleCreateCollection = async (event: any) => {
    event.preventDefault();
    // The server makes the signed-in user the owner of the new collection.
    const formData = new FormData();
    formData.append("collection_name", createCollectionName);
    formData.append("collection_description", createCollectionDescription);
    try {
      const loginHeaders = await authHeaders(firebase);
      const response = await fetch(`/api/collections`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          ...loginHeaders,
        },
        body: formData,
      });
      if (response.ok) {
        setUpdateOptions(updateOptions + 1)
        setCreateCollectionName("");
        setCreateCollectionDescription("");
        setCreateModalIsOpenToFalse();
        NotificationManager.success("Added collection successfully!");
      } else {
        // The window stays open so the name can be changed (for example, a name already in use).
        NotificationManager.error(await refusalMessage(response, "Adding collection failed!"));
      }
    } catch (error) {
      console.log(error);
      NotificationManager.error("Adding collection failed!");
    }
  };

  // Create the list of options for the collection select (the value is the collection's id)
  const getCollectionOptions = () => {
    return availableCollections.map((col) => ({
      value: col[0],
      label: col[2],
    }));
  };

  const getSelectedCollection = () => {
    const result = availableCollections.filter(
      (collection) => collection[0] === selectedCollectionId
    );
    return result.length ? result[0] : null;
  };

  const selectedCollectionName = getSelectedCollection() ? getSelectedCollection()[2] : "";

  // The Firestore collection (luid) of the collection chosen in the drop-down; after a save, the
  // collection the pitch art was saved to.
  const getSelectedCollectionUuid = () => {
    const collection = getSelectedCollection();
    return collection ? collection[1] : currentCollectionId;
  };

  // use analysis prop - contains an array of each speaker.
  // map over array and save each speakers word to the selected firestore collection
  const handleSaveToCollections = async (event: any) => {
    event.preventDefault();
    setSaveModalIsOpenToFalse();
    const selected = getSelectedCollection();
    if (selected == null) {
      NotificationManager.warning("Select one of your collections first.");
      return;
    }
    const collectionUuid = selected[1];

    if (word === undefined || wordTranslate === undefined || speakerName === undefined) {
      NotificationManager.error("Invalid Speaker Name or Word or Word Translation !!!");
    }
    else {
      const copyOfData = JSON.parse(JSON.stringify(data));
      firebase.firestore
        .collection(collectionUuid)
        .add({
          ...copyOfData,
          word: word,
          wordTranslation: wordTranslate,
          speakerName: speakerName,
          speakers: analysis,
          createdAt: timestamp.fromDate(new Date())
        })
        .then((docRef) => {
          
          saveThumbnail(collectionUuid + "/" + docRef.id);
         
          if(params['type'] == null || params['type'] === 'share'){
            callBacks.listenForData(collectionUuid,docRef.id);
          }
          setIsDocSaved(true);
          setSavedDocId(docRef.id);
          setParentDocumentId(docRef.id);
          
          setPitchArtCollectionId(collectionUuid);
          const parentData = {
            word: word,
            wordTranslation: wordTranslate,
            speakerName: speakerName,
            ...JSON.parse(JSON.stringify(data)),
            speakers: analysis,
            createdAt: timestamp.fromDate(new Date())
          }
          setParentPitchArtDocumentData({"id":docRef.id,"data":parentData});

          NotificationManager.success(
            "Pitch Art added to collection successfully!"
          );
        })
        .catch((error) => {
          console.error("Error adding document: ", error);
          NotificationManager.error("Renaming collection failed!");
        });
    }
  };
  
/**
 * This method updates currebnt document with new details.
 * @param event 
 */
  const handleUpdateToCollections = async (event: any) => {
    event.preventDefault();
    setUpdateModalIsOpenToFalse();

    // get current collectionID and current document(pictart) id.
    const collectionId = params['type'] != null && params['type'] != 'share' ? params['type'] : getSelectedCollectionUuid();
    const docId = params['type'] != null && params['type'] != 'share' ? params['id']: currentDocumentData.id;
   
    const copyOfData = JSON.parse(JSON.stringify(data)); // deep copy
    const workingData = {
      ...copyOfData,
      word: word === undefined ? data.word : word,
      wordTranslation: wordTranslate === undefined ? data.wordTranslation : wordTranslate,
      speakerName: speakerName === undefined ? data.speakerName : speakerName,
      speakers: analysis,
      createdAt: timestamp.fromDate(new Date())
    }
    const updatedData = getUpdatedPitchArtData(parentDocumentData,currentDocumentData,workingData);
    firebase.firestore 
      .collection(collectionId)
      .doc(docId)
      .update(updatedData)
      .then(() => {
        
        saveThumbnail(collectionId + "/" + docId);
        
        if(updatedData && !updatedData.isAChildVersion){
          setParentPitchArtDocumentData({"id":docId,"data":updatedData});
        }
        if(updatedData && updatedData.isAChildVersion && currentPitchArtVersions && currentPitchArtVersions.length != 0){
          currentPitchArtVersions = currentPitchArtVersions.filter((doc) => doc.id !== docId);
          currentPitchArtVersions.push({"id":docId,"data":updatedData});
          setCurrentPitchArtVersions(currentPitchArtVersions);
        }
        NotificationManager.success(
          "Pitch Art Updated Successfully!"
        );
      })
      .catch((error) => {
        console.error("Error Updating document: ", error);
        NotificationManager.error("Updating collection failed!");
      });
  };
/**
 * This method deleted single pitch art document.
 * @param event 
 * @returns 
 */
  const handleDeleteCollection = async (event: any) => {
    if(currentDocumentData != null && !currentDocumentData["data"].isAChildVersion){
      setDeleteModalIsOpenToFalse();
      setDeleteParentPitchArtModalToTrue({});
      return;
    }
    event.preventDefault();

    // get current collectionID and current document(pictart) id.
    const collectionId = params['type'] != null && params['type'] != 'share' ? params['type'] : getSelectedCollectionUuid();
    const docId = params['type'] != null && params['type'] != 'share' ? params['id']: currentDocumentData.id;;

    firebase.firestore
      .collection(collectionId)
      .doc(docId)
      .delete()
      .then(() => {
        firebase.storage.ref()
          .child('thumbnails/' + collectionId + "/" + docId)
          .delete()
          .catch((error) => {
            console.error("Error deleting thumbnail: ", error)
          })
        NotificationManager.success(
          "Pitch Art Deleted Successfully!"
        );
        if(currentPitchArtVersions && currentPitchArtVersions.length != 0){
          currentPitchArtVersions = currentPitchArtVersions.filter((doc) => doc.id !== docId);
          setCurrentPitchArtVersions(currentPitchArtVersions);
        }
        alert("The page no longer exists");
        window.location.reload();
      })
      .catch((error) => {
        console.error("Error Deleting document: ", error);
        NotificationManager.error("Deleting Word from collection failed!");
      });
  };
/**
 * This method deletes a original document along with its all child versions
 */
  const handleParentPitchArtDeletion = async() =>{
    setDeleteParentPitchArtModalToFalse();
    const versions = await getChildPitchArtVersions(firebase,currentCollectionId, currentDocumentData["id"], false);
    const docIds = versions.map((doc) => {return doc['id'];});
    docIds.push(currentDocumentData["id"]);
    const batch = firebase.firestore.batch();

    for (const docId of docIds) {
      // Delete Firestore document

     const docRef = firebase.firestore.collection(currentCollectionId).doc(docId);

     // Add delete operation to the batch
     batch.delete(docRef);
      
      // Delete thumbnail in Firebase Storage
      const thumbnailRef = firebase.storage.ref().child(`thumbnails/${currentCollectionId}/${docId}`);
      await thumbnailRef.delete();
      
    }

    await batch.commit();

    // After deleting all documents, you can add any final actions here.
    NotificationManager.success("Pitch Art Deleted Successfully ");
    alert("page no longer exist");
    window.location.reload();

  }
  /** This method is used to save new version of current document.
   *  All restricts max versions for each document.
   * @param event 
   */
  const savePitchArtAsNewVersion = async(event: any) =>{
    event.preventDefault();
    setSaveAsNewVersionModalOpenToFalse(false);

    const collectionId = params['type'] != null && params['type'] != 'share' ? params['type'] : getSelectedCollectionUuid();

    let parentDocId;
    if(params['type'] != null && params['type'] != 'share'){
      if(data.isAChildVersion){
        parentDocId = data.parentDocumentId;
      }else{
        parentDocId = params['id'];
      }
    }else {
      parentDocId = parentDocumentId;
    }

    const copyOfData = JSON.parse(JSON.stringify(data)); // deep copy
    const currentData = {
      ...copyOfData,
      isAChildVersion: true,
      parentDocumentId: parentDocId,
      word: word === undefined ? data.word : word,
      wordTranslation: wordTranslate === undefined ? data.wordTranslation : wordTranslate,
      speakerName: speakerName === undefined ? data.speakerName : speakerName,
      speakers: analysis,
      createdAt: timestamp.fromDate(new Date())
    }
    let modifiedData = currentData;
    if(parentDocumentData != null)
      modifiedData = getModifiedFieldsofPitchArt(parentDocumentData.data,currentData,parentDocumentData.id);
    else if(currentDocumentData != null){
      modifiedData = getModifiedFieldsofPitchArt(currentDocumentData.data,currentData,currentDocumentData.id);
    }
    console.log(modifiedData);

    try {
      const docRef = await firebase.firestore.collection(collectionId).add(modifiedData);
    
      saveThumbnail(collectionId + "/" + docRef.id);
      setIsDocSaved(true);
      setSavedDocId(docRef.id);
    
      if (parentDocumentData == null) {
        setParentPitchArtDocumentData({ "id": currentDocumentData.id, "data": currentDocumentData.data });
      }
      // get existing child versions
      let childversions = currentPitchArtVersions;
      if(childversions && childversions.length == 0 && parentDocumentData){
        childversions = await getChildPitchArtVersions(firebase,currentCollectionId,parentDocumentData["id"], false);
      }else{
        childversions.push({ "id": docRef.id, "data": modifiedData });
      }
      if(childversions.length != 0){
        if(childversions.length > 0){
          childversions.sort((a, b) => a.data.createdAt - b.data.createdAt);
          if(childversions.length > constants.MAXIMUM_PITCH_ART_VERSIONS_ALLOWED){
            const doc = listenedDocuments.find((doc) => doc.id === childversions[0]["id"]);
            if(doc){
              doc.unsubscribe();
              const docs = listenedDocuments.filter((doc) => doc.id !== childversions[0]["id"]);
              setListenedDocuments(docs);
            }
            // delete the extra child documents above permited limit
            const docId = childversions[0]["id"];
            await firebase.firestore.collection(currentCollectionId).doc(docId).delete();
        
            // Delete thumbnail in Firebase Storage
            const thumbnailRef = firebase.storage.ref().child(`thumbnails/${currentCollectionId}/${docId}`);
            await thumbnailRef.delete();

            childversions = childversions.filter((doc) => doc.id !== docId);
          }
        }
      }
    
      // update global state of list of child versions related to current document
      setCurrentPitchArtVersions(childversions);
    
      if (params['type'] != null && params['type'] !== 'share') {
        history.push('/pitchartwizard/' + collectionId + '/' + docRef.id);
      }

      if (params['type'] == null || params['type'] === 'share') {
        await callBacks.listenForData(collectionId, docRef.id);
      }
    
      NotificationManager.success("New version of pitch art saved successfully!");

    } catch (error) {
      console.error("Error saving document: ", error);
      NotificationManager.error("Renaming collection failed!");
    }
  }
  const renderSave = () => {
    if ((params['type'] && params['type'] != "share" || isDocSaved)) {
      return (<div className="page-create-save-collections">
        <form className="page-create-save-collections-form">
          <button
            className="waves-effect waves-light btn globalbtn metilda-pitch-art-btn"
            type="submit"
            name="action"
            onClick={setUpdateModalIsOpenToTrue}
          >
            Update PitchArt
          </button>
          <button
            className="waves-effect waves-light btn globalbtn metilda-pitch-art-btn"
            type="submit"
            name="action"
            onClick={setSaveAsNewVersionModalOpenToTrue}
          >
            Save As New Version
          </button>
          <Modal
            isOpen={updateModalIsOpen || isSaveAsNewVersionModalOpen}
            style={customStyles}
            appElement={document.getElementById("root") || undefined}
          >
            <p> Enter the updated details:</p>
            <input
              className="CreateCollection"
              name="speakerName"
              onChange={(event) => { setSpeakerName(event.target.value) }}
              type="text"
              defaultValue={currentDocumentData && currentDocumentData["data"].speakerName != undefined ?  currentDocumentData["data"].speakerName : speakerName }
              required
            />
            <input
              className="CreateCollection"
              name="word"
              onChange={(event) => { setWord(event.target.value) }}
              type="text"
              defaultValue={currentDocumentData && currentDocumentData["data"].word != undefined ?  currentDocumentData["data"].word : word}
              required
            />
            <input
              className="CreateCollection"
              name="wordTranslate"
              onChange={(event) => { setWordTranslate(event.target.value) }}
              type="text"
              defaultValue={currentDocumentData && currentDocumentData["data"].wordTranslation != undefined ? currentDocumentData["data"].wordTranslation : wordTranslate}
              required
            />
            <div className="collectionRename-cancel-save">
              <button
                className="btn waves-light globalbtn"
                onClick={updateModalIsOpen ? setUpdateModalIsOpenToFalse : setSaveAsNewVersionModalOpenToFalse}
              >
                Cancel
              </button>
              <button
                className="btn waves-light globalbtn"
                onClick={updateModalIsOpen ? handleUpdateToCollections : savePitchArtAsNewVersion}
              >
                Update
              </button>
            </div>
          </Modal>
          <button
            className="waves-effect waves-light btn globalbtn metilda-pitch-art-btn"
            type="submit"
            name="action"
            onClick={setDeleteModalIsOpenToTrue}
          >
            Delete PitchArt
          </button>
          <Modal
            isOpen={deleteModalIsOpen}
            style={customStyles}
            appElement={document.getElementById("root") || undefined}
          >
            <p> Do you want to delete the Pitch Art?</p>
            <div className="collectionRename-cancel-save">
              <button
                className="btn waves-light globalbtn"
                onClick={setDeleteModalIsOpenToFalse}
              >
                Cancel
              </button>
              <button
                className="btn waves-light globalbtn"
                onClick={handleDeleteCollection}
              >
                Delete
              </button>
            </div>
          </Modal>
          <Modal
            isOpen={deleteParentPitchArtModal}
            style={customStyles}
            appElement={document.getElementById("root") || undefined}
          >
            <p> Deleting original pitch art will delete all its versions</p>
            <div className="collectionRename-cancel-save">
              <button
                className="btn waves-light globalbtn"
                onClick={setDeleteParentPitchArtModalToFalse}
              >
                Cancel
              </button>
              <button
                className="btn waves-light globalbtn"
                onClick={handleParentPitchArtDeletion}
              >
                Delete
              </button>
            </div>
          </Modal>
        </form>
      </div>
      );
    }
    return (<div className="page-create-save-collections">
      <form className="page-create-save-collections-form">
        <Select
          ref={selectRef}
          id="collections-dropdown"
          placeholder={selectedCollectionName || "Select a collection"}
          value={null /* never a chosen option: the placeholder shows the selected name */}
          options={getCollectionOptions()}
          // The open list must cover the buttons below it, which sit on their own layer (z-index 1).
          styles={{ menu: (base) => ({ ...base, zIndex: 1000 }) }}
          onChange={collectionSelectOnChange}
          menuPlacement="auto"
        //styles={colourStyles}
        />
        <button
          className="waves-effect waves-light btn globalbtn metilda-pitch-art-btn"
          type="submit"
          name="action"
          onClick={setSaveModalIsOpenToTrue}
        >
          Save to Collections
        </button>
        <Modal
          isOpen={saveModalIsOpen}
          style={customStyles}
          appElement={document.getElementById("root") || undefined}
        >
          <p> Do you want to save the Pitch Art to {selectedCollectionName} ?</p>
          <p> Enter the following details:</p>
          <input
            className="CreateCollection"
            name="speakerName"
            onChange={(event) => { setSpeakerName(event.target.value) }}
            type="text"
            placeholder="Speaker Name"
            required
          />
          <input
            className="CreateCollection"
            name="word"
            onChange={(event) => { setWord(event.target.value) }}
            type="text"
            placeholder="Word"
            required
          />
          <input
            className="CreateCollection"
            name="wordTranslate"
            onChange={(event) => { setWordTranslate(event.target.value) }}
            type="text"
            placeholder="Word Translation"
            required
          />
          <div className="collectionRename-cancel-save">
            <button
              className="btn waves-light globalbtn"
              onClick={setSaveModalIsOpenToFalse}
            >
              Cancel
            </button>
            <button
              className="btn waves-light globalbtn"
              onClick={handleSaveToCollections}
            >
              Save
            </button>
          </div>
        </Modal>
        <button
          onClick={setCreateModalIsOpenToTrue}
          className="waves-effect waves-light btn globalbtn metilda-pitch-art-btn"
        >
          Create New Collection
        </button>
        <Modal
          isOpen={createModalIsOpen}
          style={customStyles}
          appElement={document.getElementById("root") || undefined}
        >
          <form
            onSubmit={handleCreateCollection}
            className="form-collections-create"
          >
            <div className="col s4">
              <input
                className="CreateCollection"
                name="currentCollectionName"
                value={createCollectionName}
                onChange={onChangeCollectionName}
                type="text"
                placeholder="Collection Name"
                required
              />
              <input
                className="CreateCollection"
                name="currentCollectionDesc"
                onChange={onChangeCollectionDesc}
                type="text"
                placeholder="Collection Description"
                required
              />
              <div className="collectionRename-cancel-save">
                <button
                  className="btn waves-light globalbtn"
                  onClick={setCreateModalIsOpenToFalse}
                >
                  Cancel
                </button>
                <button
                  className="btn waves-light globalbtn"
                  type="submit"
                >
                  Save
                </button>
              </div>
            </div>
          </form>
        </Modal>
      </form>
    </div>
    );
  }

  return (
    renderSave()
  );

}

SaveAnalysisFirestore.propTypes = {
  analysis: PropTypes.array,
  saveThumbnail: PropTypes.func,
  data: PropTypes.any
};

const mapStateToProps = (state: AppState) => ({
  currentCollectionId: state.pitchArtDetails.collectionId,
  parentDocumentData: state.pitchArtDetails.parentPitchArtDocumentData,
  currentDocumentData: state.pitchArtDetails.currentPitchArtDocumentData,
  currentPitchArtVersions: state.pitchArtDetails.currentPitchArtVersions,
  listenedDocuments:state.pitchArtDetails.listenedDocuments
});

const mapDispatchToProps = (
  dispatch: ThunkDispatch<AppState, void, AppActions>
) => ({
  // setPitchArtDocId:(pitchArtDocId: string) => dispatch(setPitchArtDocId(pitchArtDocId)),
  setPitchArtCollectionId:(collectionId:string) => dispatch(setPitchArtCollectionId(collectionId)),
  setParentPitchArtDocumentData:(data:any) => dispatch(setParentPitchArtDocumentData(data)),
  setCurrentPitchArtDocumentData:(data:any) => dispatch(setCurrentPitchArtDocumentData(data)),
  setCurrentPitchArtVersions:(data:any) => dispatch(setCurrentPitchArtVersions(data)),
  setListenedDocuments:(data:any) => dispatch(setListenedDocuments(data)),
});

export default connect(mapStateToProps, mapDispatchToProps)(SaveAnalysisFirestore);