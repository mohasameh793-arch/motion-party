// Shows startup errors on screen (TV browsers have no console). Plain old JS on purpose.
(function () {
  function support() {
    var c = document.createElement('canvas'), gl2 = false, gl1 = false;
    try { gl2 = !!c.getContext('webgl2'); } catch (e) {}
    try { gl1 = !!document.createElement('canvas').getContext('webgl'); } catch (e) {}
    return 'WebGL2: ' + (gl2 ? 'yes' : 'NO') + ' · WebGL: ' + (gl1 ? 'yes' : 'NO') + ' · WebRTC: ' + (window.RTCPeerConnection ? 'yes' : 'NO') + '\nBrowser: ' + navigator.userAgent;
  }
  var shown = false;
  function show(msg) {
    var d = document.getElementById('boot-err');
    if (!d) { d = document.createElement('pre'); d.id = 'boot-err';
      d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;margin:0;padding:16px;background:#D2362B;color:#fff;font:20px/1.4 sans-serif;white-space:pre-wrap;z-index:99999';
      (document.body || document.documentElement).appendChild(d); }
    d.textContent += 'Problem: ' + msg + '\n';
    if (!shown) { shown = true; d.textContent += support() + '\n'; }
  }
  window.__showErr = show;
  window.addEventListener('error', function (e) { show(e.message || ('could not load ' + ((e.target && (e.target.src || e.target.href)) || 'a file'))); }, true);
  window.addEventListener('unhandledrejection', function (e) { show(String(e.reason && (e.reason.message || e.reason))); });
  var n = 0, h = setInterval(function () { // the page went blank (crash) or never started
    var r = document.getElementById('root'); n++;
    if (r && !r.childNodes.length && n >= 4) { show('the game stopped (screen is empty)'); clearInterval(h); }
    if (n > 60) clearInterval(h);
  }, 2000);
  if (/[?&]debug/.test(location.search)) setTimeout(function () { show('debug info'); }, 500);
})();
