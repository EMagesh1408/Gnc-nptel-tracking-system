// Values more than one of the setup/start/check scripts need, kept in one place.
const PLACEHOLDER_DB_URL = /YOUR[-_]PASSWORD|YOUR[-_]PROJECT[-_]REF|YOUR[-_]REGION|\[YOUR-PASSWORD\]/i;
const LOCAL_ORIGINS = ["http://localhost:5173", "http://localhost:5174"];

module.exports = { PLACEHOLDER_DB_URL, LOCAL_ORIGINS };
