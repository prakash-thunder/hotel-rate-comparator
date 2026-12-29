import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Scenario, SearchResult } from '../../shared/types';
import { parseSearch } from '../../shared/validation';
import './style.css';

const demoOptions: [Scenario, string][] = [
  ['normal', 'Normal search'], ['a-cheaper', 'Supplier A cheaper'], ['b-cheaper', 'Supplier B cheaper'],
  ['tie', 'Same rate'], ['a-fails', 'Supplier A fails'], ['both-fail', 'Both suppliers fail'],
  ['a-empty', 'Supplier A empty'], ['both-empty', 'Both suppliers empty'], ['a-slow', 'Supplier A timeout'],
  ['a-retries', 'Supplier A fails twice'], ['both-slow', 'Both suppliers slow (try Cancel)'],
];
const money = (price: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(price);
type State = { status: 'idle' | 'loading' | 'cancelled' } | { status: 'success'; result: SearchResult } | { status: 'error'; message: string };
function App() {
  const [city, setCity] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [scenario, setScenario] = useState<Scenario>('normal');
  const [state, setState] = useState<State>({ status: 'idle' });
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const loading = state.status === 'loading';
  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (active.current) return;
    let body;
    try { body = parseSearch({ city, checkIn, checkOut, scenario }); }
    catch (err) { setState({ status: 'error', message: (err as Error).message }); return; }
    const controller = new AbortController();
    active.current = controller;
    setState({ status: 'loading' });
    try {
      const response = await fetch('/api/search-hotels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Search failed');
      if (active.current === controller) setState({ status: 'success', result: data });
    } catch (err) {
      if (active.current === controller) setState(controller.signal.aborted ? { status: 'cancelled' } : { status: 'error', message: err instanceof Error ? err.message : 'Unable to search' });
    } finally { if (active.current === controller) active.current = null; }
  }

  function cancel() {
    const controller = active.current;
    active.current = null;
    controller?.abort();
    setState({ status: 'cancelled' });
  }
  return <main>
    <header><span className="brand">stay<span>compare</span></span><span className="mock-label">Mock supplier comparison</span></header>
    <section className="intro"><p className="eyebrow">HOTEL RATE COMPARATOR</p><h1>Find your best stay.</h1><p>Compare rates from two suppliers in one search.</p></section>
    <section className="panel">
      <h2>Search hotels</h2>
      <form onSubmit={search}>
        <div className="fields">
          <label>City<input required maxLength={100} value={city} placeholder="e.g. New Delhi" onChange={e => setCity(e.target.value)} disabled={loading}/></label>
          <label>Check-in<input required type="date" value={checkIn} onChange={e => setCheckIn(e.target.value)} disabled={loading}/></label>
          <label>Check-out<input required type="date" min={checkIn || undefined} value={checkOut} onChange={e => setCheckOut(e.target.value)} disabled={loading}/></label>
        </div>
        <details><summary>Test supplier behavior</summary><label className="scenario">Demo scenario<select value={scenario} onChange={e => setScenario(e.target.value as Scenario)} disabled={loading}>{demoOptions.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label></details>
        <div className="actions"><button type="submit" disabled={loading}>{loading ? 'Searching…' : 'Compare hotel rates'}</button>{loading && <button type="button" className="secondary" onClick={cancel}>Cancel search</button>}</div>
      </form>
    </section>
    <section className="results" aria-live="polite" aria-busy={loading}>
      {state.status === 'idle' && <p className="hint">Enter your destination and travel dates to see the best available mock rate.</p>}
      {state.status === 'loading' && <div className="status"><span className="spinner" aria-hidden="true"/> Checking suppliers in parallel…</div>}
      {state.status === 'cancelled' && <div className="status">Search cancelled. You can start a new search.</div>}
      {state.status === 'error' && <div className="error" role="alert">{state.message}</div>}
      {state.status === 'success' && <>
        <h2>Best available rate</h2>
        <div className="offer"><div><span className="supplier">Supplier {state.result.best.supplier}</span><h3>{state.result.best.name}</h3><p>Mock rate per night</p></div><strong>{money(state.result.best.price)}</strong></div>
        <div className="supplier-status">{state.result.outcomes.map(o => <div key={o.supplier}><b>Supplier {o.supplier}</b><span>{o.status === 'ok' ? o.hotels.length ? money(Math.min(...o.hotels.map(h => h.price))) : 'No hotels' : o.status === 'timeout' ? 'Timed out' : 'Unavailable'}</span></div>)}</div>
      </>}
    </section>
    <footer>Rates are simulated for demonstration and are not live booking offers.</footer>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
