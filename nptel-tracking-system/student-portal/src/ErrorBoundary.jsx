import React from "react";

// Last-resort guard: if a rendering error ever slips through, the student sees a friendly message
// and a reload button instead of a blank white page.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    try { console.error("Student portal error:", error, info); } catch { /* ignore */ }
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="page">
          <main className="body-wrap">
            <div className="alert alert--error" role="alert">
              <div>
                Something went wrong while showing this page. Please reload and try again.
                <br />
                <button type="button" className="primary-btn primary-btn--small" style={{ marginTop: 12 }} onClick={() => window.location.reload()}>
                  Reload the page
                </button>
              </div>
            </div>
          </main>
        </div>
      );
    }
    return this.props.children;
  }
}
