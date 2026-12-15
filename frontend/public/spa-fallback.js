// Safety net for direct addresses (for example typing /admin in the address bar).
// If the host cannot find the page it serves 404.html, which loads this file: it remembers the address and opens the
// application's home page, which then restores the address (see main.jsx). Normally Vercel's rewrite in vercel.json
// does the job and this file is never used.
(function () {
  var tries = 0;
  try {
    tries = Number(sessionStorage.getItem("nptel_deeplink_tries") || "0") + 1;
    sessionStorage.setItem("nptel_deeplink_tries", String(tries));
    if (tries <= 2) sessionStorage.setItem("nptel_deeplink", location.pathname + location.search + location.hash);
  } catch (e) { /* storage blocked: the home page still opens */ }
  if (tries <= 2) {
    location.replace("/");
  } else {
    var m = document.getElementById("msg");
    if (m) m.innerHTML = 'This address could not be opened. <a href="/">Go to the home page</a>.';
  }
})();
