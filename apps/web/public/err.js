// Shows startup errors on screen (TV browsers have no console). Plain old JS on purpose.
(function () {
  function show(msg) {
    var d = document.getElementById('boot-err');
    if (!d) { d = document.createElement('pre'); d.id = 'boot-err';
      d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;margin:0;padding:16px;background:#D2362B;color:#fff;font:20px/1.4 sans-serif;white-space:pre-wrap;z-index:99999';
      (document.body || document.documentElement).appendChild(d); }
    d.textContent += 'Problem: ' + msg + '\nBrowser: ' + navigator.userAgent + '\n';
  }
  window.addEventListener('error', function (e) { show(e.message || ('could not load ' + ((e.target && (e.target.src || e.target.href)) || 'a file'))); }, true);
  window.addEventListener('unhandledrejection', function (e) { show(String(e.reason && (e.reason.message || e.reason))); });
  setTimeout(function () { var r = document.getElementById('root'); if (r && !r.childNodes.length) show('the game did not start (this browser may be too old)'); }, 8000);
})();
