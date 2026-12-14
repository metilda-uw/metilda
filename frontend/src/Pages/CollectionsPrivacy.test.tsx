import { mount, ReactWrapper } from "enzyme";
import * as React from "react";
import { act } from "react-dom/test-utils";
import Select from "react-select";
import Modal from "react-modal";
import { NotificationManager } from "react-notifications";

import FirebaseContext from "../Firebase/context";
import { Collections } from "./Collections";

// The Collections page shows only the signed-in user's own collections (the server filters them;
// see tests/test_controllers/test_collections.py). These tests check what the page sends and does:
// the login token on every request, no collection opened by itself, a collection always chosen by
// its id (names are not unique), and a collection's words and thumbnails removed by the server, never
// by the page (once the rules are published, the page could not remove another account's words anyway).

jest.mock("../Components/header/Header", () => () => null);
jest.mock("../Components/collections/CollectionView", () => {
  const mockReact = require("react");
  return (props: any) =>
    mockReact.createElement("div", {
      className: "mock-collection-view",
      "data-name": props.selectedCollection,
      "data-uuid": props.selectedCollectionUuid,
      "data-count": props.words.length,
    });
});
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
let serverRows: any[];
const originalFetch = window.fetch;

const respond = (status: number, body: any) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });

// A server that lists `serverRows` and answers everything else with success, unless `refusals`
// names "<METHOD> <url>".
function startServer(rows: any[], refusals: { [request: string]: [number, any] } = {}) {
  serverRows = rows;
  fetchMock = jest.fn((url: string, options: any = {}) => {
    const method = (options.method || "GET").toUpperCase();
    const path = "/" + url.replace(/^\//, "");
    const refusal = refusals[method + " " + path];
    if (refusal) {
      return respond(refusal[0], refusal[1]);
    }
    if (method === "GET" && path === "/api/collections") {
      return respond(200, { result: serverRows });
    }
    return respond(200, { result: "success" });
  });
  (window as any).fetch = fetchMock;
}

// A Firestore + Storage stand-in that records which collections were read and what was deleted.
function fakeFirebase(wordsByLuid: { [luid: string]: string[] } = {}) {
  const record = { read: [] as string[], deletedWords: [] as string[], deletedThumbnails: [] as string[] };
  const firebase = {
    auth: { currentUser: { email: OWNER, getIdToken: () => Promise.resolve("owner-token") } },
    firestore: {
      collection: jest.fn((luid: string) => ({
        get: () => {
          record.read.push(luid);
          const docs = (wordsByLuid[luid] || []).map((id) => ({
            id,
            data: () => ({ word: id, letters: [] }),
            ref: {
              delete: () => {
                record.deletedWords.push(luid + "/" + id);
                return Promise.resolve();
              },
            },
          }));
          return Promise.resolve({ empty: docs.length === 0, docs, forEach: (fn: any) => docs.forEach(fn) });
        },
      })),
    },
    uploadFile: () => ({
      child: (path: string) => ({
        delete: () => {
          record.deletedThumbnails.push(path);
          return Promise.resolve();
        },
      }),
    }),
  };
  return { firebase, record };
}

async function settle(wrapper: ReactWrapper) {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  wrapper.update();
}

// Every page a test opens is closed after the test, so one test's page never receives another
// test's typing or clicks.
let openPages: ReactWrapper[] = [];

afterEach(async () => {
  // Let React finish any work a test left behind, then close its pages inside act.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  act(() => {
    openPages.forEach((page) => page.unmount());
  });
  openPages = [];
});

async function openPage(firebase: any) {
  const wrapper = mount(
    <FirebaseContext.Provider value={firebase}>
      <Collections />
    </FirebaseContext.Provider>
  );
  openPages.push(wrapper);
  await settle(wrapper);
  return wrapper;
}

// Choose the n-th entry of the page's own drop-down, as a user would.
function choose(wrapper: ReactWrapper, index: number) {
  const options = wrapper.find(Select).prop("options") as any[];
  act(() => {
    (wrapper.find(Select).prop("onChange") as any)(options[index]);
  });
  wrapper.update();
}

function button(wrapper: ReactWrapper, label: string) {
  return wrapper.find("button").filterWhere((b) => b.text() === label).first();
}

async function click(wrapper: ReactWrapper, label: string) {
  button(wrapper, label).simulate("click");
  await settle(wrapper);
}

function callsTo(method: string, path: string) {
  return fetchMock.mock.calls.filter(
    ([url, options]) =>
      "/" + String(url).replace(/^\//, "") === path && ((options && options.method) || "GET").toUpperCase() === method
  );
}

describe("Collections page: only the signed-in user's own collections", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    (window as any).fetch = originalFetch;
  });

  it("asks the server for the list with the signed-in user's login token", async () => {
    startServer([row(7, "luid-7", "Mine")]);
    const { firebase } = fakeFirebase();
    await openPage(firebase);
    const [listCall] = callsTo("GET", "/api/collections");
    expect(listCall).toBeDefined();
    expect(listCall[1].headers.Authorization).toBe("Bearer owner-token");
  });

  it("opens no collection by itself: no words are read when the page opens", async () => {
    startServer([]);
    const { firebase, record } = fakeFirebase();
    const wrapper = await openPage(firebase);
    expect(firebase.firestore.collection).not.toHaveBeenCalled();
    expect(record.read).toEqual([]);
    expect(wrapper.find(".mock-collection-view").exists()).toBe(false);
    expect(wrapper.text()).toContain("You have no collections yet.");
  });

  it("offers exactly the collections the server returned", async () => {
    startServer([row(7, "luid-7", "Mine"), row(8, "luid-8", "Also mine")]);
    const { firebase } = fakeFirebase();
    const wrapper = await openPage(firebase);
    const options = wrapper.find(Select).prop("options") as any[];
    expect(options.map((option) => option.label)).toEqual(["Mine", "Also mine"]);
  });

  it("opens the collection chosen by its id, even when two have the same name", async () => {
    startServer([row(1, "luid-1", "Same name"), row(2, "luid-2", "Same name")]);
    const { firebase, record } = fakeFirebase({ "luid-2": ["word-in-2"] });
    const wrapper = await openPage(firebase);
    choose(wrapper, 1);
    await click(wrapper, "View Collection");
    expect(record.read).toEqual(["luid-2"]);
    const view = wrapper.find(".mock-collection-view");
    expect(view.prop("data-uuid")).toBe("luid-2");
    expect(view.prop("data-count")).toBe(1);
    expect(view.prop("data-name")).toBe("Same name");
  });

  it("View with nothing chosen reads nothing and asks the user to choose", async () => {
    startServer([row(7, "luid-7", "Mine")]);
    const { firebase, record } = fakeFirebase();
    const wrapper = await openPage(firebase);
    await click(wrapper, "View Collection");
    expect(record.read).toEqual([]);
    expect(NotificationManager.warning).toHaveBeenCalled();
  });

  it("Delete sends the collection's id with the login token and leaves its words and thumbnails to the server", async () => {
    startServer([row(7, "luid-7", "Mine")]);
    const { firebase, record } = fakeFirebase({ "luid-7": ["w1", "w2"] });
    const wrapper = await openPage(firebase);
    choose(wrapper, 0);
    await click(wrapper, "Delete Collection");
    await click(wrapper, "yes");
    const [deleteCall] = callsTo("DELETE", "/api/collections/7");
    expect(deleteCall).toBeDefined();
    expect(deleteCall[1].headers.Authorization).toBe("Bearer owner-token");
    expect(callsTo("DELETE", "/api/collections")).toEqual([]);
    expect(record.read).toEqual([]);
    expect(record.deletedWords).toEqual([]);
    expect(record.deletedThumbnails).toEqual([]);
    expect(NotificationManager.success).toHaveBeenCalledWith("Collection deleted successfully!");
  });

  it("removes no words when the server refuses the delete", async () => {
    startServer([row(7, "luid-7", "Mine")], {
      "DELETE /api/collections/7": [404, { result: "Error: collection not found" }],
      "DELETE /api/collections": [500, {}],
    });
    const { firebase, record } = fakeFirebase({ "luid-7": ["w1"] });
    const wrapper = await openPage(firebase);
    choose(wrapper, 0);
    await click(wrapper, "Delete Collection");
    await click(wrapper, "yes");
    expect(record.deletedWords).toEqual([]);
    expect(record.deletedThumbnails).toEqual([]);
    expect(NotificationManager.error).toHaveBeenCalledWith("Deleting collection failed!");
  });

  it("Rename sends the id with the login token and the page still opens the right collection afterwards", async () => {
    startServer([row(7, "luid-7", "Mine")]);
    const { firebase, record } = fakeFirebase({ "luid-7": ["w1"] });
    const wrapper = await openPage(firebase);
    choose(wrapper, 0);
    await click(wrapper, "View Collection");
    await click(wrapper, "Rename Collection");
    wrapper.find("input.collectionRename").simulate("change", { target: { value: "Renamed" } });
    serverRows = [row(7, "luid-7", "Renamed")];
    await click(wrapper, "save");
    const [renameCall] = callsTo("PUT", "/api/collections/7");
    expect(renameCall).toBeDefined();
    expect(renameCall[1].headers.Authorization).toBe("Bearer owner-token");
    expect(renameCall[1].body.get("collection_name")).toBe("Renamed");
    expect(wrapper.find(".mock-collection-view").prop("data-uuid")).toBe("luid-7");
    expect(wrapper.find(".mock-collection-view").prop("data-name")).toBe("Renamed");
    await click(wrapper, "View Collection");
    expect(record.read).toEqual(["luid-7", "luid-7"]);
  });

  it("Create sends the name and description with the login token, no owner, and clears both boxes", async () => {
    startServer([]);
    const { firebase } = fakeFirebase();
    const wrapper = await openPage(firebase);
    wrapper.find("input.form-collections-create-name").simulate("change", { target: { value: "Class words" } });
    wrapper.find("input.collections-create-description").simulate("change", { target: { value: "for class" } });
    wrapper.find("form.form-collections-create").simulate("submit");
    await settle(wrapper);
    const [createCall] = callsTo("POST", "/api/collections");
    expect(createCall).toBeDefined();
    expect(createCall[1].headers.Authorization).toBe("Bearer owner-token");
    expect(createCall[1].body.get("collection_name")).toBe("Class words");
    expect(createCall[1].body.get("collection_description")).toBe("for class");
    expect(createCall[1].body.has("owner_id")).toBe(false);
    expect(wrapper.find("input.form-collections-create-name").prop("value")).toBe("");
    expect(wrapper.find("input.collections-create-description").prop("value")).toBe("");
  });

  it("shows an error instead of a list when the server refuses to list", async () => {
    startServer([], { "GET /api/collections": [401, { result: "Error: login required" }] });
    const { firebase } = fakeFirebase();
    const wrapper = await openPage(firebase);
    expect(wrapper.text()).toContain("Error: Unable to get the list of collections.");
    expect(wrapper.find(Select).prop("options")).toEqual([]);
  });
});

describe("Collections page: names and windows", () => {
  const sixtyCharacters = "Christopherson-Montgomery-Hollingsworth-Fitzgerald-Bauer III";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    (window as any).fetch = originalFetch;
  });

  it("cuts a name longer than 50 characters and tells the user once", async () => {
    startServer([]);
    const { firebase } = fakeFirebase();
    const wrapper = await openPage(firebase);
    wrapper.find("input.form-collections-create-name").simulate("change", { target: { value: sixtyCharacters } });
    expect(wrapper.find("input.form-collections-create-name").prop("value")).toBe(sixtyCharacters.slice(0, 50));
    wrapper.find("input.form-collections-create-name").simulate("change", { target: { value: sixtyCharacters + "!" } });
    expect(NotificationManager.warning).toHaveBeenCalledTimes(1);
    expect(NotificationManager.warning).toHaveBeenCalledWith("A collection name can have at most 50 characters.");
  });

  it("shows the server's reason and keeps the boxes when the name is already in use", async () => {
    startServer([row(7, "luid-7", "Mine")], {
      "POST /api/collections": [409, { result: 'Error: you already have a collection named "Mine"' }],
    });
    const { firebase } = fakeFirebase();
    const wrapper = await openPage(firebase);
    wrapper.find("input.form-collections-create-name").simulate("change", { target: { value: "Mine" } });
    wrapper.find("input.collections-create-description").simulate("change", { target: { value: "again" } });
    wrapper.find("form.form-collections-create").simulate("submit");
    await settle(wrapper);
    expect(NotificationManager.error).toHaveBeenCalledWith('You already have a collection named "Mine".');
    expect(wrapper.find("input.form-collections-create-name").prop("value")).toBe("Mine");
    expect(wrapper.find("input.collections-create-description").prop("value")).toBe("again");
  });

  it("shows the server's reason when a rename is refused", async () => {
    startServer([row(7, "luid-7", "Mine"), row(8, "luid-8", "Other")], {
      "PUT /api/collections/7": [409, { result: 'Error: you already have a collection named "Other"' }],
    });
    const { firebase } = fakeFirebase();
    const wrapper = await openPage(firebase);
    choose(wrapper, 0);
    await click(wrapper, "Rename Collection");
    wrapper.find("input.collectionRename").simulate("change", { target: { value: "Other" } });
    await click(wrapper, "save");
    expect(NotificationManager.error).toHaveBeenCalledWith('You already have a collection named "Other".');
  });

  it("opens its windows above the page's buttons", async () => {
    startServer([]);
    const { firebase } = fakeFirebase();
    const wrapper = await openPage(firebase);
    wrapper.find(Modal).forEach((modal) => {
      expect((modal.prop("style") as any).overlay.zIndex).toBeGreaterThan(1);
    });
    expect(wrapper.find(Modal).length).toBeGreaterThan(0);
  });
});
