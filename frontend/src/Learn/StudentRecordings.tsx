import React from "react";
import {NotificationManager} from "react-notifications";
import {authHeaders} from "../Firebase/authHeaders";
import {withAuthorization} from "../Session";
import {spinner} from "../Utils/LoadingSpinner";
import "./StudentRecordings.scss";
import {controls, Media, Player} from "react-media-player";

const {PlayPause, SeekBar} = controls;

export interface StudentRecordingsProps {
  showStudentRecordings: boolean;
  studentRecordingsBackButtonClicked: any;
  studentName: string;
  studentUid: string;
  firebase: any;
}

interface State {
  isLoading: boolean;
  studentRecordings: RecordingEntity[];
  students: StudentEntity[];
  selectedStudentName: string;
  windowWidth: number;
}

interface StudentEntity {
  name: string;
  email: string;
  lastLogin: any;
}

interface RecordingEntity {
  recordingWordName: string;
  recordings: any[];
}

export class StudentRecordings extends React.Component <StudentRecordingsProps, State> {
  // Only the answer to the newest request is shown, when a Teacher switches students quickly.
  private latestRequest = 0;

  constructor(props: StudentRecordingsProps) {
    super(props);

    this.state = {
      isLoading: false,
      studentRecordings: [],
      students: [],
      selectedStudentName: "",
      windowWidth: window.innerWidth
    };
  }

  componentDidMount(): void {
    window.addEventListener("resize", this.setWindowWidth)
  }

  setWindowWidth = () => {
    this.setState({ windowWidth: window.innerWidth })
  }

  componentDidUpdate(previousProps: StudentRecordingsProps) {
    // Read the recordings each time a student's recordings are opened: the links the server gives
    // expire after a few minutes, so an old list is never reused.
    const {showStudentRecordings, studentUid} = this.props;
    const opened = showStudentRecordings && !previousProps.showStudentRecordings;
    const otherStudent = showStudentRecordings && studentUid !== previousProps.studentUid;
    if (studentUid && (opened || otherStudent)) {
      this.loadRecordings(studentUid);
    }
  }

  // A student's own Storage folder is private to the student, so a Teacher reads it through the
  // server, which checks the Teacher's verified role and gives short-lived links.
  loadRecordings = async (studentUid: string) => {
    this.latestRequest += 1;
    const request = this.latestRequest;
    this.setState({studentRecordings: [], isLoading: true});
    try {
      const loginHeaders = await authHeaders(this.props.firebase);
      const response = await fetch(`/api/student-recordings/${encodeURIComponent(studentUid)}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...loginHeaders,
        },
      });
      if (!response.ok) {
        throw new Error("student-recordings answered " + response.status);
      }
      const body = await response.json();
      if (request === this.latestRequest) {
        this.setState({studentRecordings: body.result || [], isLoading: false});
      }
    } catch (error) {
      console.log(error);
      if (request === this.latestRequest) {
        this.setState({studentRecordings: [], isLoading: false});
        NotificationManager.error("Unable to load the recordings.");
      }
    }
  }

 renderTableHeader() {
    const headerNames = ["Recording Word Name", "Recordings"];
    const headers = [];
    for (let i = 0; i < headerNames.length; i++) {
          headers.push(<th key={i}>{headerNames[i].toUpperCase()}</th>);
      }
    return headers;
  }

  renderTableData() {
    return this.state.studentRecordings.map((recording, index) => {
        return (
        <tr key={index}>
           <td>{recording.recordingWordName}</td>
           <td>
             {recording.recordings.map((recordingItem, indexItem) => {
               return (
               <Media key={indexItem}>
               <div className="media">
                   <div className="media-player">
                       <Player src={recordingItem} vendor="audio"/>
                   </div>
                   <div className="media-controls metilda-control-container">
                       <div className="metilda-student-recordings-image-col-1">
                           <PlayPause/>
                       </div>
                       <div className="metilda-student-recordings-image-col-2">
                           <SeekBar className="no-border"/>
                       </div>
                   </div>
               </div>
               </Media>);
             })
             }
           </td>
        </tr>
     );
  });
}

  render() {
    const {isLoading, windowWidth} = this.state;
    const {showStudentRecordings} = this.props;
    const className = `${showStudentRecordings
      ? "transition"
      : ""} StudentRecordings`;
    return (
      <div className={className}>
          {isLoading && spinner()}
          <button className="BackButton waves-effect waves-light btn globalbtn"
          onClick={this.props.studentRecordingsBackButtonClicked}
          style={{ position: (windowWidth < 600) ? 'static' : 'absolute' }}
          >
            <i className="material-icons right">arrow_back</i>
              Back
          </button>
          <h1 id="myFilesTitle">Recordings of {this.props.studentName} </h1>
            <table id="studentRecordings">
              <tbody>
                <tr>{this.renderTableHeader()}</tr>
                  {this.renderTableData()}
              </tbody>
            </table>
      </div>
    );
  }
}

const authCondition = (authUser: any) => !!authUser;

export default withAuthorization(authCondition)(StudentRecordings as any)as any;
