import {shallow} from "enzyme";
import * as React from "react";
import {expect} from "../setupTests";
import {NotificationManager} from "react-notifications";
import {StudentRecordings, StudentRecordingsProps} from "./StudentRecordings";

jest.mock("react-notifications", () => ({
  NotificationManager: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

describe("Signup", () => {
  it("renders the Signup Form", () => {
        const subject = shallowRender({showStudentRecordings: true});
        subject.setState({isLoading: true});
        expect(subject.find(".transition")).to.be.present();
        expect(subject.find(".metilda-loading-spinner-image")).to.be.present();
        expect(subject.find("#myFilesTitle")).to.be.present();
        expect(subject.find("#studentRecordings")).to.be.present();
        expect(subject.find(".BackButton")).to.be.present();
    });

  it("renders table data", () => {
    const mockStudentRecordings = [
      {
        recordingWordName: "test_recording.wav",
      recordings: ["recording1.wav", "recording2.wav"]
      }
    ];
    const subject = shallowRender({showStudentRecordings: true});
    subject.setState({studentRecordings: mockStudentRecordings});
    expect(subject.find(".media").length).to.be.equal(2);
  });
});

// A student's own Storage folder is private to the student, so a Teacher reads the recordings
// through /api/student-recordings/<email> (tests/test_controllers/test_student_recordings.py),
// never from Storage directly. The links in the answer expire, so the list is read each time.
describe("StudentRecordings reading through the server", () => {
  const originalFetch = window.fetch;
  let fetchMock: jest.Mock;
  const storage = jest.fn();
  const firebase = {
    auth: {currentUser: {email: "teacher@example.com", getIdToken: () => Promise.resolve("teacher-token")}},
    uploadFile: storage,
  };
  const answer = [{recordingWordName: "word", recordings: ["https://example.com/one.wav"]}];

  const respond = (status: number, body: any) =>
    Promise.resolve({ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body)});

  async function settle() {
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn(() => respond(200, {result: answer}));
    (window as any).fetch = fetchMock;
  });

  afterAll(() => {
    (window as any).fetch = originalFetch;
  });

  it("asks the server, with the login token, when a student's recordings are opened", async () => {
    const subject = shallowRender({firebase});
    subject.setProps({showStudentRecordings: true, studentUid: "Student@Example.com"});
    await settle();
    expect(fetchMock.mock.calls.length).to.equal(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).to.equal("/api/student-recordings/Student%40Example.com");
    expect(options.headers.Authorization).to.equal("Bearer teacher-token");
    expect(storage.mock.calls.length).to.equal(0);
    expect(subject.state("studentRecordings")).to.deep.equal(answer);
    expect(subject.state("isLoading")).to.equal(false);
  });

  it("reads the list again when the same student is opened again", async () => {
    const subject = shallowRender({firebase});
    subject.setProps({showStudentRecordings: true, studentUid: "student@example.com"});
    await settle();
    subject.setProps({showStudentRecordings: false});
    subject.setProps({showStudentRecordings: true});
    await settle();
    expect(fetchMock.mock.calls.length).to.equal(2);
  });

  it("shows a message and an empty list when the server refuses", async () => {
    fetchMock = jest.fn(() => respond(403, {result: "Error: a verified Teacher or Admin role is required"}));
    (window as any).fetch = fetchMock;
    const subject = shallowRender({firebase});
    subject.setProps({showStudentRecordings: true, studentUid: "student@example.com"});
    await settle();
    expect(subject.state("studentRecordings")).to.deep.equal([]);
    expect(subject.state("isLoading")).to.equal(false);
    expect((NotificationManager.error as jest.Mock).mock.calls).to.deep.equal([["Unable to load the recordings."]]);
  });
});

interface OptionalProps {
  showStudentRecordings?: boolean;
  studentRecordingsBackButtonClicked?: any;
  studentName?: string;
  studentUid?: string;
  firebase?: any;
}

function shallowRender(props: OptionalProps) {
    return shallow(<StudentRecordings {...makeProps(props)} />);
}

function makeProps(props: OptionalProps): StudentRecordingsProps {
    return {
      showStudentRecordings: props.showStudentRecordings || false,
  studentRecordingsBackButtonClicked: props.studentRecordingsBackButtonClicked || (() => undefined),
  studentName: props.studentName || "",
  studentUid: props.studentUid || "",
  firebase: props.firebase || undefined
    };
}
