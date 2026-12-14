import { NotificationManager } from "react-notifications";

import { CreatePitchArt } from "./CreatePitchArt";

// A collection's pitch art can be read only by the collection's owner. When Firestore refuses to
// read a pitch art (someone else's, opened from an old link or a copied address), the Create page
// says so and goes back to an empty Create page instead of staying on a page that never loads.

// The page's drawing and audio parts are not needed to test listenForData (and the drawing
// library cannot load outside a browser).
jest.mock("../PitchArtWizard/PitchArtViewer/PitchArtContainer", () => () => null);
jest.mock("./AudioAnalysis", () => () => null);
jest.mock("../Components/header/Header", () => () => null);

jest.mock("react-notifications", () => ({
  NotificationManager: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

// The page as listenForData sees it, with a Firestore stand-in that keeps the listener's callbacks.
function fakePage() {
  const listener: { next?: any; error?: any } = {};
  const unsubscribe = jest.fn();
  const doc = jest.fn(() => ({
    onSnapshot: (next: any, error?: any) => {
      listener.next = next;
      listener.error = error;
      return unsubscribe;
    },
  }));
  const collection = jest.fn(() => ({ doc }));
  const page: any = {
    props: {
      location: { state: null },
      firebase: { firestore: { collection }, auth: { currentUser: { email: "owner@example.com" } } },
      history: { push: jest.fn() },
      updatePitchArtDetails: jest.fn(),
      listenedDocuments: [],
      setListenedDocuments: jest.fn(),
      parentPitchArtDocumentData: null,
    },
    setState: jest.fn(),
  };
  return { page, listener, collection, doc };
}

function listen(page: any, collectionId: string, docId: string) {
  CreatePitchArt.prototype.listenForData.call(page, collectionId, docId);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("CreatePitchArt opening a pitch art it may not read", () => {
  it("listens to the pitch art named in the address", () => {
    const { page, collection, doc } = fakePage();
    listen(page, "luid-1", "word-1");
    expect(collection).toHaveBeenCalledWith("luid-1");
    expect(doc).toHaveBeenCalledWith("word-1");
    expect(page.props.setListenedDocuments).toHaveBeenCalled();
  });

  it("says the pitch art is not accessible and goes back to an empty Create page when refused", () => {
    const { page, listener } = fakePage();
    listen(page, "luid-1", "word-1");
    expect(typeof listener.error).toBe("function");
    listener.error({ code: "permission-denied", message: "Missing or insufficient permissions." });
    expect(NotificationManager.error).toHaveBeenCalledWith("You do not have access to this pitch art.");
    expect(page.props.history.push).toHaveBeenCalledWith({ pathname: "/pitchartwizard" });
    expect(page.props.updatePitchArtDetails).toHaveBeenCalledWith({
      currentPitchArtVersions: [],
      listenedDocuments: [],
    });
  });

  it("names any other read failure as a failure to open, and still goes back", () => {
    const { page, listener } = fakePage();
    listen(page, "luid-1", "word-1");
    expect(typeof listener.error).toBe("function");
    listener.error({ code: "unavailable" });
    expect(NotificationManager.error).toHaveBeenCalledWith("Unable to open the pitch art.");
    expect(page.props.history.push).toHaveBeenCalledWith({ pathname: "/pitchartwizard" });
  });

  it("still goes back to the Create page when the pitch art does not exist", () => {
    const { page, listener } = fakePage();
    listen(page, "luid-1", "word-1");
    listener.next({ data: () => undefined });
    expect(NotificationManager.error).not.toHaveBeenCalled();
    expect(page.props.history.push).toHaveBeenCalledWith({ pathname: "/pitchartwizard" });
  });
});
