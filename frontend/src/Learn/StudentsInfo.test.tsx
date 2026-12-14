import { shallow } from "enzyme";
import * as React from "react";
import { NotificationManager } from "react-notifications";

import { StudentsInfo, StudentsInfoProps } from "./StudentsInfo";

// The Teacher's list of students comes from /api/get-all-students, which answers only a signed-in
// user with a verified Teacher or Admin role (tests/test_controllers/test_student_recordings.py).
// These tests check that the page asks only when the list is opened, sends the login token, and
// shows a message instead of breaking when the server refuses.

jest.mock("react-notifications", () => ({
  NotificationManager: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

const originalFetch = window.fetch;
let fetchMock: jest.Mock;

const respond = (status: number, body: any) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });

const firebase = {
  auth: { currentUser: { email: "teacher@example.com", getIdToken: () => Promise.resolve("teacher-token") } },
};

function startServer(status: number, body: any) {
  fetchMock = jest.fn(() => respond(status, body));
  (window as any).fetch = fetchMock;
}

async function settle() {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function render(showStudentsInfo: boolean) {
  const props: StudentsInfoProps = {
    showStudentsInfo,
    studentsInfoBackButtonClicked: () => undefined,
    firebase,
  };
  return shallow(<StudentsInfo {...props} />);
}

beforeEach(() => {
  jest.clearAllMocks();
});

afterAll(() => {
  (window as any).fetch = originalFetch;
});

describe("StudentsInfo", () => {
  it("asks for nothing while the list is closed", async () => {
    startServer(200, { result: [] });
    render(false);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for the students with the login token when the list is opened", async () => {
    startServer(200, { result: [["Student One", "student@example.com", "yesterday"]] });
    const subject = render(false);
    subject.setProps({ showStudentsInfo: true });
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/get-all-students");
    expect(options.headers.Authorization).toBe("Bearer teacher-token");
    expect(subject.state("students")).toEqual([
      { name: "Student One", email: "student@example.com", lastLogin: "yesterday" },
    ]);
    expect(subject.state("isLoading")).toBe(false);
  });

  it("shows a message and an empty list when the server refuses", async () => {
    startServer(403, { result: "Error: a verified Teacher or Admin role is required" });
    const subject = render(false);
    subject.setProps({ showStudentsInfo: true });
    await settle();
    expect(subject.state("students")).toEqual([]);
    expect(subject.state("isLoading")).toBe(false);
    expect(NotificationManager.error).toHaveBeenCalledWith("Unable to load the students.");
  });
});
