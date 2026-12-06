import { createRoot } from 'react-dom/client';
import { lazy, Suspense, Component } from 'react';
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

class Crash extends Component { // a crash shows its reason instead of a black screen (old TV browsers)
  state = { e: null };
  static getDerivedStateFromError(e) { return { e }; }
  componentDidCatch(e) { window.__showErr?.(String(e?.message || e)); }
  render() { return this.state.e ? <main className="home"><h1>Something went wrong</h1><p>{String(this.state.e?.message || this.state.e)}</p></main> : this.props.children; }
}

createRoot(document.getElementById('root')).render(
  <Crash><Suspense fallback={<div className="loading">Loading…</div>}>{q.has('tv') ? <Tv /> : q.has('phone') || q.has('room') ? <Phone /> : <Home />}</Suspense></Crash>,
);
