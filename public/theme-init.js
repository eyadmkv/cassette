/* global localStorage, matchMedia, document */
/* Set the theme before the first stylesheet can paint; this URL is same-origin and allowed by Tauri's script-src. */
(function () {
  var saved = null;
  try {
    saved = localStorage.getItem("cassette.theme");
  } catch {
    // Keep the System preference when storage is unavailable.
  }
  var followsSystem = saved !== "light" && saved !== "dark";
  var systemDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = saved === "dark" || (followsSystem && systemDark) ? "dark" : "light";
})();
