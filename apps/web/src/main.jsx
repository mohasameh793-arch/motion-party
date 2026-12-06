import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import './common/style.css';

// Two clients in one bundle: /tv is the passive 3D screen, /phone is the camera + controller.
const Tv = lazy(() => import('./tv/Tv.jsx'));
const Phone = lazy(() => import('./phone/Phone.jsx'));
const q = new URLSearchParams(location.search); // ?tv and ?phone, so the static host needs no routes

function Home() { // one link for every screen: each device says what it is
  return (
    <main className="home">
      <h1>Motion Party</h1>
      <p>Open this same link on the TV and on one phone.</p>
      <a className="btn pri big" href="?tv">This is the TV</a>
      <a className="btn sec big" href="?phone">This is the camera phone</a>
      <p className="muted">The phone scans the code on the TV, then stands under the TV and watches everyone play.</p>
    </main>
  );
}

createRoot(document.getElementById('root')).render(
  <Suspense fallback={<div className="loading">Loading…</div>}>{q.has('tv') ? <Tv /> : q.has('phone') || q.has('room') ? <Phone /> : <Home />}</Suspense>,
);
