import "./Collections.css";

import React, { useContext, useEffect, useRef, useState } from "react";
import Select from "react-select";

import { NotificationManager } from "react-notifications";

import FirebaseContext from "../Firebase/context";
import { authHeaders } from "../Firebase/authHeaders";
import { withAuthorization } from "../Session";

import Header from "../Components/header/Header";
import CollectionView from "../Components/collections/CollectionView";
import { limitCollectionName, refusalMessage } from "../Components/collections/collectionNames";

import Modal from "react-modal";
import { Box } from "@material-ui/core";

const customStyles = {
  // Above the Materialize buttons, which sit on their own layer (z-index 1).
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

// A row from /api/collections, read by position. The server returns only the signed-in user's own
// collections. LUID names the Firestore collection that holds the collection's words. Names are not
// unique, so a collection is always chosen by its ID.
const ID = 0;
const LUID = 1;
const NAME = 2;

export function Collections() {
  const firebase = useContext(FirebaseContext);

  const [availableCollections, setAvailableCollections] = useState<any[]>([]);
  const [hasLoadedCollections, setHasLoadedCollections] = useState(false);
  const [createCollectionName, setCreateCollectionName] = useState("");
  const [createCollectionDescription, setCreateCollectionDescription] =
    useState("");

  const [collectionsUpdated, setCollectionsUpdated] = useState(0);
  // The collection chosen in the drop-down, by its ID.
  const [selectedCollectionId, setSelectedCollectionId] = useState<number | null>(null);
  // The collection whose words are shown below (set by View Collection).
  const [viewedCollection, setViewedCollection] = useState<any[] | null>(null);
  const [words, setWords] = useState([]);
  const [isError, setIsError] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const [renameModalIsOpen, setRenameModalIsOpen] = useState(false);
  const [renameCollection, setRenameCollection] = useState("");

  const [deleteModalIsOpen, setDeleteModalIsOpen] = useState(false);

  // Whether the user was already told about the 50-character limit (see limitCollectionName).
  const createNameWarned = useRef(false);
  const renameNameWarned = useRef(false);

  const [windowWidth, setWindowWidth] = useState<number>(window.innerWidth)

  useEffect(() => {
    const resizeHandler = () => setWindowWidth(window.innerWidth)
    window.addEventListener("resize", resizeHandler)
  }, [])

  // Get the signed-in user's collections: on first render & when collectionsUpdated is changed.
  // The server answers only signed-in callers, so the login token is sent with the request.
  useEffect(() => {
    let cancelled = false;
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
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.result)) {
          throw new Error("Error: Unable to get the list of collections.");
        }
        if (!cancelled) {
          setAvailableCollections(data.result);
          setHasLoadedCollections(true);
          setIsError(false);
        }
      } catch (error) {
        console.log(error);
        if (!cancelled) {
          setIsError(true);
          setError("Error: Unable to get the list of collections.");
        }
      }
    };
    loadCollections();
    return () => {
      cancelled = true;
    };
  }, [collectionsUpdated]);

  // *** Helper Functions ***
  const findCollection = (id: number | null) =>
    availableCollections.find((collection) => collection[ID] === id) || null;

  const selectedCollection = findCollection(selectedCollectionId);
  const selectedCollectionName = selectedCollection ? selectedCollection[NAME] : "";
  // After a rename the list holds the new name.
  const viewedCollectionName = viewedCollection
    ? (findCollection(viewedCollection[ID]) || viewedCollection)[NAME]
    : "";

  // Create the list of options for the collection select element
  const getCollectionOptions = () =>
    availableCollections.map((collection) => ({
      value: collection[ID],
      label: collection[NAME],
    }));

  // Read the words of a collection from Firestore and show them.
  const loadWords = (collection: any[]) => {
    setIsLoading(true);
    firebase.firestore
      .collection(collection[LUID])
      .get()
      .then((querySnapshot) => {
        setWords(
          querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data(),
          }))
        );
        setViewedCollection(collection);
        setIsLoading(false);
      })
      .catch((readError) => {
        console.log("Error getting documents: ", readError);
        setIsLoading(false);
        NotificationManager.error("Unable to open the collection.");
      });
  };

  // Remove a deleted collection's words and their thumbnails.
  const deleteWordsOf = (collectionLuid: string) => {
    firebase.firestore
      .collection(collectionLuid)
      .get()
      .then((querySnapshot) => {
        querySnapshot.forEach((doc) => {
          doc.ref.delete();
          // delete thumbnails - create a reference to the thumbnail then delete it
          const storageRef = firebase.uploadFile();
          const thumbnailRef = storageRef.child(
            "thumbnails/" + collectionLuid + "/" + doc.id
          );
          thumbnailRef
            .delete()
            .then(() => {
              console.log("Successfully deleted: " + doc.id);
            })
            .catch(() => {
              console.log(
                "There was an error deleting " + doc.id + " from storage."
              );
            });
        });
      })
      .catch((deleteError) => {
        console.log("Error deleting the words of the collection: ", deleteError);
      });
  };

  const warnNothingSelected = () => {
    NotificationManager.warning("Select one of your collections first.");
  };

  // *** Event Handlers ***
  // Create a collection (the server makes the signed-in user its owner)
  const handleCreateCollection = async (event: any) => {
    event.preventDefault();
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
        setCreateCollectionName("");
        setCreateCollectionDescription("");
        setCollectionsUpdated(collectionsUpdated + 1);
        NotificationManager.success("Added collection successfully!");
      } else {
        NotificationManager.error(await refusalMessage(response, "Adding collection failed!"));
      }
    } catch (error) {
      console.log(error);
      NotificationManager.error("Adding collection failed!");
    }
  };

  // Show the words of the collection chosen in the drop-down
  const handleViewCollection = (event: any) => {
    event.preventDefault();
    if (!selectedCollection) {
      warnNothingSelected();
      return;
    }
    loadWords(selectedCollection);
  };

  // Update a collection name
  const handleRenameCollection = async (event: any) => {
    event.preventDefault();
    setRenameModalIsOpenToFalse();
    const collection = selectedCollection;
    if (!collection) {
      warnNothingSelected();
      return;
    }

    const formData = new FormData();
    formData.append("collection_name", renameCollection);
    try {
      const loginHeaders = await authHeaders(firebase);
      const response = await fetch(`/api/collections/` + collection[ID], {
        method: "PUT",
        headers: {
          Accept: "application/json",
          ...loginHeaders,
        },
        body: formData,
      });
      if (response.ok) {
        setRenameCollection("");
        setCollectionsUpdated(collectionsUpdated + 1);
        NotificationManager.success("Collection name updated successfully!");
      } else {
        NotificationManager.error(await refusalMessage(response, "Renaming collection failed!"));
      }
    } catch (error) {
      console.log(error);
      NotificationManager.error("Renaming collection failed!");
    }
  };

  // Delete a collection. Its words are removed only after the server has deleted the collection.
  const handleDeleteCollection = async (event: any) => {
    event.preventDefault();
    setDeleteModalIsOpenToFalse();
    const collection = selectedCollection;
    if (!collection) {
      warnNothingSelected();
      return;
    }

    try {
      const loginHeaders = await authHeaders(firebase);
      const response = await fetch(`/api/collections/` + collection[ID], {
        method: "DELETE",
        headers: {
          Accept: "application/json",
          ...loginHeaders,
        },
      });
      if (!response.ok) {
        NotificationManager.error("Deleting collection failed!");
        return;
      }
    } catch (error) {
      console.log(error);
      NotificationManager.error("Deleting collection failed!");
      return;
    }

    deleteWordsOf(collection[LUID]);
    setSelectedCollectionId(null);
    if (viewedCollection && viewedCollection[ID] === collection[ID]) {
      setViewedCollection(null);
      setWords([]);
    }
    setCollectionsUpdated(collectionsUpdated + 1);
    NotificationManager.success("Collection deleted successfully!");
  };

  // onChange methods for two way binding.
  const onNameChange = (event: any) => {
    setCreateCollectionName(limitCollectionName(event.target.value, createNameWarned));
  };

  const onDescriptionChange = (event: any) => {
    setCreateCollectionDescription(event.target.value);
  };

  const onCollectionSelectChange = (event: any) => {
    setSelectedCollectionId(event.value);
  };

  const onChangeCollectionName = (event: any) => {
    setRenameCollection(limitCollectionName(event.target.value, renameNameWarned));
  };

  const setRenameModalIsOpenToTrue = (event: any) => {
    event.preventDefault();
    if (!selectedCollection) {
      warnNothingSelected();
      return;
    }
    setRenameCollection("");
    renameNameWarned.current = false;
    setRenameModalIsOpen(true);
  };

  const setRenameModalIsOpenToFalse = () => {
    setRenameModalIsOpen(false);
  };

  const setDeleteModalIsOpenToTrue = (event: any) => {
    event.preventDefault();
    if (!selectedCollection) {
      warnNothingSelected();
      return;
    }
    setDeleteModalIsOpen(true);
  };

  const setDeleteModalIsOpenToFalse = () => {
    setDeleteModalIsOpen(false);
  };

  return (
    <div className="page-collections">
      <Header />
      {/* Select the Collection to View */}
      <div className="page-collections-manage">
        <div className="page-collections-select">
          <p>Select a collection:</p>
          {isError && <p>{error}</p>}
          <form
            className="form-collections-view-delete"
            style={{
              flexDirection: (windowWidth < 775) ? 'column' : 'row',
              padding: (windowWidth < 775) ? '0px' : '10px'
            }}
          >
            <Select
              className="collections-dropdown"
              placeholder={selectedCollectionName || "Select a collection"}
              value={null /* never a chosen option: the placeholder shows the selected name */}
              options={getCollectionOptions()}
              onChange={onCollectionSelectChange}
              styles={{ container: (prior) => ({
                ...prior,
                width: (windowWidth < 775) ? '90%' : '25%'})
              }}
            />
            <Box style={{ display: 'flex', flexDirection: 'row' }}>
              <button
                onClick={handleViewCollection}
                className="collections-delete-view btn waves-light globalbtn"
              >
                {(windowWidth >= 775) ? 'View Collection' : 'View'}
              </button>
              <button
                onClick={setDeleteModalIsOpenToTrue}
                className="collections-delete-view btn waves-light globalbtn"
              >
                {(windowWidth >= 775) ? 'Delete Collection' : 'Delete'}
              </button>
              <button
                onClick={setRenameModalIsOpenToTrue}
                className="collections-delete-view btn waves-light globalbtn"
              >
                {(windowWidth >= 775) ? 'Rename Collection' : 'Rename'}
              </button>
            </Box>
            <Modal
              isOpen={renameModalIsOpen}
              style={customStyles}
              appElement={document.getElementById("root") || undefined}
            >
              <p>Enter a new name: </p>
              <div className="col s4">
                <input
                  className="collectionRename"
                  name="currentCollectionName"
                  value={renameCollection}
                  onChange={onChangeCollectionName}
                  type="text"
                  placeholder={selectedCollectionName}
                  required
                />
                <div className="collectionRename-cancel-save">
                  <button
                    className="btn waves-light globalbtn"
                    onClick={setRenameModalIsOpenToFalse}
                  >
                    cancel
                  </button>
                  <button
                    className="btn waves-light globalbtn"
                    onClick={handleRenameCollection}
                  >
                    save
                  </button>
                </div>
              </div>
            </Modal>
            <Modal
              isOpen={deleteModalIsOpen}
              style={customStyles}
              appElement={document.getElementById("root") || undefined}
            >
              <p>Are you sure you want to delete "{selectedCollectionName}"</p>
              <div className="col s4">
                <div className="collection-delete-yes-no">
                  <button
                    className="btn waves-light globalbtn"
                    onClick={handleDeleteCollection}
                  >
                    yes
                  </button>
                  <button
                    className="btn waves-light globalbtn"
                    onClick={setDeleteModalIsOpenToFalse}
                  >
                    no
                  </button>
                </div>
              </div>
            </Modal>
          </form>
        </div>
        {/* create collection form */}
        <div className="page-collections-create">
          <p>Create a new collection:</p>
          <form
            onSubmit={handleCreateCollection}
            className="form-collections-create"
            style={{
              flexDirection: (windowWidth < 775) ? 'column' : 'row',
              justifyContent: (windowWidth < 775) ? 'center' : 'left',
            }}
          >
            <p>Name:</p>
            <input
              className="form-collections-create-name"
              name="Collection Name"
              value={createCollectionName}
              onChange={onNameChange}
              type="text"
              placeholder="Collection Name"
              required
              style={{ width: (windowWidth < 775) ? '90%' : 'auto'}}
            />
            <p className="form-collections-create-describe">Description:</p>
            <input
              className="collections-create-description"
              name="Collection Description"
              value={createCollectionDescription}
              onChange={onDescriptionChange}
              type="text"
              placeholder="Collection Description"
              style={{ width: (windowWidth < 775) ? '90%' : 'auto'}}
            />
            <button
              type="submit"
              className="form-collections-create-submit btn waves-light globalbtn"
            >
              Create
            </button>
          </form>
        </div>
      </div>

      {/* View of Collection w/ filtering capability */}
      <div className="page-collections-view">
        {viewedCollection && (
          <CollectionView
            words={words}
            selectedCollection={viewedCollectionName}
            selectedCollectionUuid={viewedCollection[LUID]}
          />
        )}

        {!viewedCollection && !isLoading && hasLoadedCollections && (
          <p className="page-collections-hint">
            {availableCollections.length === 0
              ? "You have no collections yet. Create one above."
              : "Select one of your collections and click View Collection."}
          </p>
        )}

        {isLoading && <p>Loading collection...</p>}
      </div>
    </div>
  );
}

const authCondition = (authUser: any) => !!authUser;

export default withAuthorization(authCondition)(Collections);
