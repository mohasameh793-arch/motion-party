// Reads the TV's QR code from the live camera. Uses the built-in BarcodeDetector where the phone has one (Android Chrome),
// jsQR everywhere else (iPhone). Resolves with the 4-letter room code, or null if cancelled.
import jsQR from 'jsqr';

export function codeFromQr(text) {
  try { const r = new URL(text).searchParams.get('room'); if (r) text = r; } catch { /* not a URL: maybe just the code */ }
  const c = String(text).toUpperCase().replace(/[^A-Z2-9]/g, '');
  return c.length === 4 ? c : null;
}

export function scanQr(video) {
  let stop = false; scanQr.cancel = () => { stop = true; };
  const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
  const det = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
  return new Promise((resolve) => {
    const tick = async () => {
      if (stop) return resolve(null);
      const w = video.videoWidth, h = video.videoHeight;
      if (w) {
        let text = null;
        try {
          if (det) { const r = await det.detect(video); text = r[0]?.rawValue ?? null; }
          else { const s = Math.min(1, 640 / w); cv.width = w * s; cv.height = h * s; g.drawImage(video, 0, 0, cv.width, cv.height);
            text = jsQR(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height)?.data ?? null; }
        } catch { /* keep trying */ }
        const code = text && codeFromQr(text);
        if (code) { stop = true; return resolve(code); }
      }
      setTimeout(tick, 120);
    };
    tick();
  });
}
