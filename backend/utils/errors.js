// Maps a thrown error to the right HTTP status + a useful message. Unknown errors are logged on
// the server and the visitor only sees a generic message (internal details are never sent out).
const { duplicateMessage } = require("./recordKeys");

// An error that already carries the message and status to show the visitor.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

// Bad data in a request (a score of 150, an unknown value ...): shown to the visitor as a 400.
const invalid = (message) => new HttpError(400, message);

const sendError = (err, res) => {
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message });

  // PostgreSQL error codes: 23505 = unique violation, 23514 = check violation, 22P02/22007/22008 = bad value format.
  if (err && err.code === "23505") {
    const c = String(err.constraint || "");
    if (c === "students_register_number_key") {
      return res.status(409).json({
        message: "This register number already exists. Search for the student and use \"+ Add Course\" to give them another course.",
      });
    }
    if (c === "users_username_key") return res.status(409).json({ message: "That username is already taken" });
    if (c === "nptel_records_course_session_uniq") return res.status(409).json({ message: duplicateMessage("This course", "") });
    if (c === "sessions_name_key") return res.status(409).json({ message: "That session already exists" });
    if (c === "programmes_school_department_key") return res.status(409).json({ message: "That programme already exists" });
    if (c === "courses_school_department_name_key_key") return res.status(409).json({ message: "That course already exists in this programme" });
    return res.status(409).json({ message: "A record with these details already exists" });
  }
  if (err && ["22P02", "22007", "22008", "22003", "22001", "23502", "23514"].includes(err.code)) {
    return res.status(400).json({ message: "Some of the values sent are not valid. Please check them and try again." });
  }
  console.error(err);
  return res.status(500).json({ message: "Something went wrong on the server. Please try again." });
};

module.exports = { sendError, HttpError, invalid };
