import { shallow } from "enzyme";
import * as React from "react";
import { expect } from "../setupTests";
import sinon from "sinon";
import { WordSyllableReview, Props } from "./WordSyllableReview";
import Firebase from "../Firebase/firebase";
import Header from "../Components/header/Header";
import PitchArtPrevPitchValueToggle from "./PitchArtPrevPitchValueToggle";
import PlayerBar from "../PitchArtWizard/AudioViewer/PlayerBar";
import PitchArtDrawingWindow from "../PitchArtWizard/PitchArtViewer/PitchArtDrawingWindow";

jest.mock("../PitchArtWizard/PitchArtViewer/PitchArtDrawingWindow", () => {
  const React = require("react");
  function PitchArtDrawingWindow() {
    return React.createElement("div");
  }
  return { __esModule: true, default: PitchArtDrawingWindow };
});

jest.mock("../Create/AudioAnalysis", () => {
  const React = require("react");
  function AudioAnalysis() {
    return React.createElement("div");
  }
  AudioAnalysis.formatAudioUrl = () => "";
  return { __esModule: true, default: AudioAnalysis };
});

const mockedFetch = sinon.stub(window, "fetch");

const mockWords = [
  {
    accentIndex: 1,
    creator: "metilda.uw@gmail.com",
    imagePath: "/images/Pitch Art - 21-01.jpg",
    letters: [
      {
        isManualPitch: false,
        isWordSep: false,
        pitch: 106.1081048153841,
        syllable: "ON",
        t0: 0.5703882232235339,
        t1: 0.7036232238391321,
      },
      {
        isManualPitch: false,
        isWordSep: false,
        pitch: 90.95704281719073,
        syllable: "NI",
        t0: 0.70243362561935,
        t1: 0.9915059930264069,
      },
    ],
    maxPitch: 38,
    minPitch: 30,
    numSyllables: 2,
    uploadId: "PHEOP019 onni.wav",
  },
  {
    accentIndex: 1,
    creator: "metilda.uw@gmail.com",
    imagePath: null,
    letters: [
      {
        isManualPitch: false,
        isWordSep: false,
        pitch: 114.53712084993575,
        syllable: "ISS",
        t0: 0.4749116999992116,
        t1: 0.6468954553263592,
      },
      {
        isManualPitch: false,
        isWordSep: false,
        pitch: 90.95704281719073,
        syllable: "KA",
        t0: 0.70243362561935,
        t1: 0.9915059930264069,
      },
    ],
    maxPitch: 500,
    minPitch: 75,
    numSyllables: 2,
    uploadId: "PHEOP011 isska.wav",
  },
];

const firebase = new Firebase();
let location: any;
let testMatch: any;

describe("WordSyllableReview", () => {
  beforeEach(() => {
    mockedFetch.returns(
      jsonOk({
        result: [
          [1, "file_1", "255 KB", "/test_files/file_1", false],
          [2, "file_2", "255 KB", "/test_files/file_2", true],
        ],
      })
    );
    function jsonOk(body: any) {
      const mockResponse = new Response(JSON.stringify(body));
      return Promise.resolve(mockResponse);
    }
    location = {
      search: ["accentIndex: 1"],
    };
    testMatch = {
      params: {
        numSyllables: 2,
      },
    };
  });
  it("renders the WordSyllableReview page", () => {
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({ words: mockWords, loading: false });
    expect(subject.find(".metilda-page-content")).to.be.present();
    expect(subject.find(PitchArtPrevPitchValueToggle)).to.be.present();
    expect(subject.find(PitchArtDrawingWindow)).to.be.present();
    expect(subject.find(PlayerBar)).to.be.present();
    expect(subject.find(".pitch-art-controls-container")).to.be.present();
    expect(
      subject.find(".metilda-pitch-art-image-loading")
    ).to.be.not.present();
  });

  it("clicking 'Clear Previous' should clear all pitch values list", () => {
    const mockRawPitchValueLists = [
      [
        {
          t0: 0.123,
          t1: 0.234,
          pitch: 23,
        },
      ],
    ];
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({
      words: mockWords,
      loading: false,
      userPitchValueLists: mockRawPitchValueLists,
    });
    subject.find("button").at(0).simulate("click");
    expect(subject.state("userPitchValueLists")).to.be.eql([
      [{ t0: 0.123, t1: 0.234, pitch: 23 }],
    ]);
  });

  it("renders spinner when results are loading", () => {
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({
      words: mockWords,
      loading: false,
      isLoadingPitchResults: true,
    });
    expect(subject.find(".metilda-syllable-pitch-art")).to.be.present();
  });

  it("renders previous recordings if any", () => {
    const mockPreviousRecordings = [
      {
        itemRef: {
          fullPath: "Recordings/test_recording",
        },
        recordingUrl: "Recordings/test_recording",
      },
    ];
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({
      words: mockWords,
      loading: false,
      previousRecordings: mockPreviousRecordings,
    });
    expect(subject.find(".media")).to.be.present();
    expect(
      subject.find(".metilda-previous-recordings-image-col-1")
    ).to.be.present();
    expect(
      subject.find(".metilda-previous-recordings-image-col-2")
    ).to.be.present();
    expect(
      subject.find(".metilda-previous-recordings-image-col-3")
    ).to.be.present();
  });

  it("captures user recording when start/stop record is clicked", () => {
    const mockRawPitchValueLists = [
      [
        {
          t0: 0.123,
          t1: 0.234,
          pitch: 23,
        },
      ],
    ];
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({
      words: mockWords,
      loading: false,
      userPitchValueLists: mockRawPitchValueLists,
    });
    subject.find("button").at(1).simulate("click");
    expect(subject.state("isRecording")).to.be.equal(false);
    expect(subject.state("userPitchValueLists")).to.be.deep.equal(
      mockRawPitchValueLists
    );
    expect(subject.state("isLoadingPitchResults")).to.be.equal(false);
  });

  it("minimum pitch art time function should return minimum pitch value of active word", () => {
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({ words: mockWords, loading: false });
    const instance = subject.instance();
    expect(subject.state("words").length).to.be.equal(2);
    expect(instance.minPitchArtTime()).to.be.equal(0.3703882232235339);
  });

  it("maximum pitch art time function should return maximum pitch value of active word", () => {
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({ words: mockWords, loading: false });
    const instance = subject.instance();
    expect(subject.state("words").length).to.be.equal(2);
    expect(instance.maxPitchArtTime()).to.be.equal(1.191505993026407);
  });

  it("page title should display the correct number of syllables", () => {
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({ words: mockWords, loading: false });
    const instance = subject.instance();
    expect(instance.pageTitle()).to.be.equal(
      "2 Syllables, Accent NaN syllable"
    );
  });

  it("does not load recordings when no word is selected", async () => {
    const paths: string[] = [];
    const subject = shallowRender({
      location,
      match: testMatch,
      firebase: recordingFirebase(paths),
    });

    subject.setState({
      words: [],
      activeWordIndex: 0,
    });

    const instance = subject.instance() as WordSyllableReview;

    await instance.getPreviousRecordings();

    expect(paths).to.deep.equal([]);
    expect(subject.state("previousRecordings")).to.deep.equal([]);
  });

  it("does not load recordings when the word list is missing", async () => {
    const paths: string[] = [];
    const subject = shallowRender({
      location,
      match: testMatch,
      firebase: recordingFirebase(paths),
    });

    subject.setState({
      words: undefined,
      activeWordIndex: 0,
    });

    const instance = subject.instance() as WordSyllableReview;

    await instance.getPreviousRecordings();

    expect(paths).to.deep.equal([]);
    expect(subject.state("previousRecordings")).to.deep.equal([]);
  });

  it("does not load recordings when the selected index is past the word list", async () => {
    const paths: string[] = [];
    const subject = shallowRender({
      location,
      match: testMatch,
      firebase: recordingFirebase(paths),
    });

    subject.setState({
      words: [mockWords[0]],
      activeWordIndex: 5,
    });

    const instance = subject.instance() as WordSyllableReview;

    await instance.getPreviousRecordings();

    expect(paths).to.deep.equal([]);
    expect(subject.state("previousRecordings")).to.deep.equal([]);
  });

  it("does not load recordings when the selected word has no upload id", async () => {
    const paths: string[] = [];
    const wordWithoutUploadId = { ...mockWords[0], uploadId: "" };
    const subject = shallowRender({
      location,
      match: testMatch,
      firebase: recordingFirebase(paths),
    });

    subject.setState({
      words: [wordWithoutUploadId],
      activeWordIndex: 0,
    });

    const instance = subject.instance() as WordSyllableReview;

    await instance.getPreviousRecordings();

    expect(paths).to.deep.equal([]);
    expect(subject.state("previousRecordings")).to.deep.equal([]);
  });

  it("loads recordings for a word that has an upload id", async () => {
    const paths: string[] = [];
    const subject = shallowRender({
      location,
      match: testMatch,
      firebase: recordingFirebase(paths),
    });

    subject.setState({
      words: mockWords,
      activeWordIndex: 0,
    });

    const instance = subject.instance() as WordSyllableReview;

    await instance.getPreviousRecordings();

    expect(paths).to.deep.equal([
      "student@uw.edu/Recordings/PHEOP019 onni.wav",
    ]);
  });

  it("loads recordings when the word list is updated", () => {
    const subject = shallowRender({
      location,
      match: testMatch,
    });

    const instance = subject.instance() as WordSyllableReview;
    const previousState = { ...instance.state };

    const loadRecordings = sinon
      .stub(instance, "getPreviousRecordings")
      .resolves();

    subject.setState({ words: mockWords });

    instance.componentDidUpdate(
      instance.props,
      previousState
    );

    expect(loadRecordings.calledOnce).to.equal(true);
    expect(instance.state.words).to.deep.equal(mockWords);

    loadRecordings.restore();
  });

  it("loads recordings when the selected word changes", () => {
    const subject = shallowRender({
      location,
      match: testMatch,
    });

    subject.setState({ words: mockWords, activeWordIndex: 0 });

    const instance = subject.instance() as WordSyllableReview;
    const previousState = { ...instance.state };

    const loadRecordings = sinon
      .stub(instance, "getPreviousRecordings")
      .resolves();

    subject.setState({ activeWordIndex: 1 });

    instance.componentDidUpdate(
      instance.props,
      previousState
    );

    expect(loadRecordings.calledOnce).to.equal(true);

    loadRecordings.restore();
  });

  it("does not load recordings when the word list and selected word stay the same", () => {
    const subject = shallowRender({
      location,
      match: testMatch,
    });

    subject.setState({ words: mockWords, activeWordIndex: 0 });

    const instance = subject.instance() as WordSyllableReview;
    const previousState = { ...instance.state };

    const loadRecordings = sinon
      .stub(instance, "getPreviousRecordings")
      .resolves();

    subject.setState({ loading: false });

    instance.componentDidUpdate(
      instance.props,
      previousState
    );

    expect(loadRecordings.called).to.equal(false);

    loadRecordings.restore();
  });

  it("shows a message when the selected word is missing", () => {
    const subject = shallowRender({
      location,
      match: testMatch,
    });

    subject.setState({
      words: [],
      activeWordIndex: 0,
      loading: false,
    });

    expect(subject.text()).to.equal("No words found.");
  });

  it("does not reset the slider when the selected word is missing", async () => {
    const subject = shallowRender({
      location,
      match: testMatch,
    });

    subject.setState({
      words: [],
      activeWordIndex: 0,
      resetDone: false,
    });

    const instance = subject.instance() as WordSyllableReview;

    await instance.resetSlider(0);

    expect(subject.state("resetDone")).to.equal(false);
  });

  it("clicking delete previous recording should not delete a recording if user cancels delete action", () => {
    const confirmStub = sinon.stub(window, "confirm").returns(false);
    const mockPreviousRecordings = [
      {
        itemRef: {
          fullPath: "Recordings/test_recording",
        },
        recordingUrl: "Recordings/test_recording",
      },
    ];
    const subject = shallowRender({ location, match: testMatch });
    subject.setState({
      words: mockWords,
      loading: false,
      previousRecordings: mockPreviousRecordings,
    });
    subject.find("button").at(0).simulate("click");
    expect(subject.state("previousRecordings")).to.deep.equal(
      mockPreviousRecordings
    );
    expect(confirmStub.calledOnce).to.equal(false);
    confirmStub.restore();
  });
});

interface OptionalProps {
  firebase?: any;
  history?: any;
  location?: any;
  match?: any;
}

function recordingFirebase(paths: string[]) {
  return {
    auth: { currentUser: { email: "student@uw.edu" } },
    uploadFile: () => ({
      child: (path: string) => {
        paths.push(path);
        return { listAll: () => Promise.resolve({ items: [] }) };
      },
    }),
  };
}

function shallowRender(props: OptionalProps) {
  return shallow<WordSyllableReview>(
    <WordSyllableReview {...makeProps(props)} />,
    { disableLifecycleMethods: true }
  );
}

function makeProps(props: OptionalProps): Props {
  return {
    firebase: props.firebase || undefined,
    history: props.history || undefined,
    location: props.location || undefined,
    match: props.match || undefined,
  };
}
