import { mount, ReactWrapper } from "enzyme";
import * as React from "react";
import { act } from "react-dom/test-utils";
import { Provider } from "react-redux";
import Select from "react-select";
import Modal from "react-modal";
import { NotificationManager } from "react-notifications";

import SaveAnalysisFirestore from "./SaveAnalysisFirestore";
import FirebaseContext from "../../Firebase/context";
import configureStore from "../../configureStore";

// "Save to Collections" on the Create page offers only the signed-in user's own collections (the
// server filters them). These tests check that the list is asked for with the login token, that a
// collection is chosen by its id (names are not unique), that nothing is saved before a collection
// is chosen, and that a new collection is created with the login token and no owner field.

jest.mock("react-router-dom", () => ({
  useHistory: () => ({
    push: jest.fn(),
  }),
  useParams: () => ({}),
}));
jest.mock("react-notifications", () => ({
  NotificationManager: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

const OWNER = "owner@example.com";
const row = (id: number, luid: string, name: string) => [id, luid, name, OWNER, "Fri, 27 Nov 2026 12:00:00 GMT", ""];

let fetchMock: jest.Mock;
const originalFetch = window.fetch;

function startServer(rows: any[], createRefusal: [number, any] | null = null) {
  fetchMock = jest.fn((url: string, options: any = {}) => {
    const method = (options.method || "GET").toUpperCase();
    if (method === "POST" && createRefusal) {
      const [status, refusal] = createRefusal;
      return Promise.resolve({ ok: false, status, json: () => Promise.resolve(refusal) });
    }
    const body = method === "GET" ? { result: rows } : { result: "new-luid" };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  });
  (window as any).fetch = fetchMock;
}

function fakeFirebase() {
  const savedInto: string[] = [];
  const firebase = {
    auth: { currentUser: { email: OWNER, getIdToken: () => Promise.resolve("owner-token") } },
    timestamp: { fromDate: (date: Date) => date },
    firestore: {
      collection: jest.fn((luid: string) => ({
        add: () => {
          savedInto.push(luid);
          return Promise.resolve({ id: "new-doc" });
        },
      })),
    },
  };
  return { firebase, savedInto };
}

async function settle(wrapper: ReactWrapper) {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  wrapper.update();
}

// Every panel a test opens is closed after the test, so one test's panel never receives another
// test's typing or clicks.
let openPanels: ReactWrapper[] = [];

afterEach(async () => {
  // Let React finish any work a test left behind, then close its pages inside act.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  act(() => {
    openPanels.forEach((panel) => panel.unmount());
  });
  openPanels = [];
});

async function openSavePanel(firebase: any) {
  const wrapper = mount(
    <Provider store={configureStore()}>
      <FirebaseContext.Provider value={firebase}>
        <SaveAnalysisFirestore
          analysis={[]}
          saveThumbnail={jest.fn()}
          callBacks={{ listenForData: jest.fn() }}
          data={{ speakerName: "Speaker", word: "Word", wordTranslation: "Translation" }}
        />
      </FirebaseContext.Provider>
    </Provider>
  );
  openPanels.push(wrapper);
  await settle(wrapper);
  return wrapper;
}

function choose(wrapper: ReactWrapper, index: number) {
  const options = wrapper.find(Select).prop("options") as any[];
  act(() => {
    (wrapper.find(Select).prop("onChange") as any)(options[index]);
  });
  wrapper.update();
}

async function click(wrapper: ReactWrapper, label: string) {
  wrapper.find("button").filterWhere((b) => b.text() === label).first().simulate("click");
  await settle(wrapper);
}

describe("Save to Collections: only the signed-in user's own collections", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    (window as any).fetch = originalFetch;
  });

  it("asks for the drop-down list with the signed-in user's login token", async () => {
    startServer([row(7, "luid-7", "Mine")]);
    const { firebase } = fakeFirebase();
    await openSavePanel(firebase);
    const listCall = fetchMock.mock.calls.find(
      ([url, options]) => url === "/api/collections" && (options.method || "GET") === "GET"
    );
    expect(listCall).toBeDefined();
    expect(listCall[1].headers.Authorization).toBe("Bearer owner-token");
  });

  it("saves into the collection chosen by its id, even when two have the same name", async () => {
    startServer([row(1, "luid-1", "Same name"), row(2, "luid-2", "Same name")]);
    const { firebase, savedInto } = fakeFirebase();
    const wrapper = await openSavePanel(firebase);
    choose(wrapper, 1);
    await click(wrapper, "Save to Collections");
    await click(wrapper, "Save");
    expect(savedInto).toEqual(["luid-2"]);
  });

  it("saves nothing and asks the user to choose when no collection is chosen", async () => {
    startServer([row(7, "luid-7", "Mine")]);
    const { firebase, savedInto } = fakeFirebase();
    const wrapper = await openSavePanel(firebase);
    await click(wrapper, "Save to Collections");
    expect(NotificationManager.warning).toHaveBeenCalled();
    expect(wrapper.find("button").filterWhere((b) => b.text() === "Save").exists()).toBe(false);
    expect(savedInto).toEqual([]);
  });

  it("creates a new collection with the login token and no owner field", async () => {
    startServer([]);
    const { firebase } = fakeFirebase();
    const wrapper = await openSavePanel(firebase);
    await click(wrapper, "Create New Collection");
    wrapper.find('input[name="currentCollectionName"]').simulate("change", { target: { value: "Class words" } });
    wrapper.find('input[name="currentCollectionDesc"]').simulate("change", { target: { value: "for class" } });
    wrapper.find("form.form-collections-create").simulate("submit");
    await settle(wrapper);
    const createCall = fetchMock.mock.calls.find(
      ([url, options]) => url === "/api/collections" && options.method === "POST"
    );
    expect(createCall).toBeDefined();
    expect(createCall[1].headers.Authorization).toBe("Bearer owner-token");
    expect(createCall[1].body.get("collection_name")).toBe("Class words");
    expect(createCall[1].body.has("owner_id")).toBe(false);
  });
});

describe("Save to Collections: names and layering", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    (window as any).fetch = originalFetch;
  });

  it("opens the drop-down list and its windows above the buttons around them", async () => {
    startServer([row(7, "luid-7", "Mine")]);
    const { firebase } = fakeFirebase();
    const wrapper = await openSavePanel(firebase);
    const selectStyles = wrapper.find(Select).prop("styles") as any;
    expect(selectStyles.menu({}).zIndex).toBeGreaterThan(1);
    expect(wrapper.find(Modal).length).toBeGreaterThan(0);
    wrapper.find(Modal).forEach((modal) => {
      expect((modal.prop("style") as any).overlay.zIndex).toBeGreaterThan(1);
    });
  });

  it("cuts a new collection's name at 50 characters and tells the user", async () => {
    startServer([]);
    const { firebase } = fakeFirebase();
    const wrapper = await openSavePanel(firebase);
    await click(wrapper, "Create New Collection");
    wrapper.find('input[name="currentCollectionName"]').simulate("change", { target: { value: "x".repeat(60) } });
    expect(wrapper.find('input[name="currentCollectionName"]').prop("value")).toBe("x".repeat(50));
    expect(NotificationManager.warning).toHaveBeenCalledWith("A collection name can have at most 50 characters.");
  });

  it("keeps the create window open with the server's reason when the name is already in use", async () => {
    startServer([row(7, "luid-7", "Mine")], [409, { result: 'Error: you already have a collection named "Mine"' }]);
    const { firebase } = fakeFirebase();
    const wrapper = await openSavePanel(firebase);
    await click(wrapper, "Create New Collection");
    wrapper.find('input[name="currentCollectionName"]').simulate("change", { target: { value: "Mine" } });
    wrapper.find("form.form-collections-create").simulate("submit");
    await settle(wrapper);
    expect(NotificationManager.error).toHaveBeenCalledWith('You already have a collection named "Mine".');
    expect(wrapper.find('input[name="currentCollectionName"]').exists()).toBe(true);
    expect(wrapper.find('input[name="currentCollectionName"]').prop("value")).toBe("Mine");
  });
});
