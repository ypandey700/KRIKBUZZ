import React, { useEffect, useRef, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const PREDICTION_OPTIONS = [
  { value: 'under-100', label: 'Under 100' },
  { value: '100-149', label: '100–149' },
  { value: '150-199', label: '150–199' },
  { value: '200-plus', label: '200+' }
];

export default function App() {
  const [mode, setMode] = useState('login');
  const [user, setUser] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [matchError, setMatchError] = useState('');
  const [predictionData, setPredictionData] = useState(null);
  const [predictionBusy, setPredictionBusy] = useState(false);
  const [predictionError, setPredictionError] = useState('');
  const lastSeq = useRef(0);

  useEffect(() => {
    const token = localStorage.getItem('krikbuzz_token');
    if (!token) return;
    fetch(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => response.ok ? (await response.json()).user : null)
      .then(value => { if (value) setUser(value); else localStorage.removeItem('krikbuzz_token'); })
      .catch(() => setError('Could not connect to the API. Check that the server is running.'));
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let reconnectTimer;
    let retryDelay = 1000;
    let socket;
    lastSeq.current = 0;
    setBalls([]);
    async function connect() {
      try {
        const response = await fetch(`${API}/api/matches`);
        if (!response.ok) throw new Error('Live match data is not available yet.');
        const data = await response.json();
        if (!active) return;
        setMatch(data.matches.find(item => item.id === 'demo') || null);
        const wsUrl = `${API.replace(/^http/, 'ws')}/ws/matches/demo?since=${lastSeq.current}`;
        socket = new WebSocket(wsUrl);
        socket.onopen = () => { retryDelay = 1000; setMatchError(''); };
        socket.onmessage = event => {
          if (!active) return;
          const message = JSON.parse(event.data);
          if (message.type === 'match') setMatch(message.match);
          if (message.type === 'ball' && message.ball.seq > lastSeq.current) {
            lastSeq.current = message.ball.seq;
            setBalls(previous => [...previous, message.ball].slice(-30));
          }
          if (message.type === 'error') setMatchError(message.error);
        };
        socket.onerror = () => socket.close();
        socket.onclose = () => {
          if (!active) return;
          reconnectTimer = setTimeout(connect, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 15000);
        };
      } catch (err) {
        if (!active) return;
        setMatchError(err.message || 'Could not load live match data.');
        reconnectTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15000);
      }
    }
    connect();
    return () => {
      active = false;
      clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [user]);

  useEffect(() => {
    if (!user || !match) return;
    let active = true;
    const token = localStorage.getItem('krikbuzz_token');
    fetch(`${API}/api/predictions/${match.id}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load predictions');
        if (active) { setPredictionData(data); setPredictionError(''); }
      })
      .catch(err => { if (active) setPredictionError(err.message || 'Could not load predictions'); });
    return () => { active = false; };
  }, [user, match?.id, match?.innings]);

  async function submitPrediction(runsBucket) {
    if (!match || predictionBusy) return;
    setPredictionBusy(true);
    setPredictionError('');
    try {
      const token = localStorage.getItem('krikbuzz_token');
      const response = await fetch(`${API}/api/predictions/${match.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ innings: match.innings, runsBucket })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save prediction');
      setPredictionData(previous => ({ ...previous, prediction: data.prediction }));
    } catch (err) { setPredictionError(err.message || 'Could not save prediction'); }
    finally { setPredictionBusy(false); }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${API}/api/auth/${mode === 'signup' ? 'signup' : 'login'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not sign in');
      localStorage.setItem('krikbuzz_token', data.token);
      setUser(data.user);
    } catch (err) { setError(err.message || 'Could not connect to the API'); }
    finally { setBusy(false); }
  }

  async function logout() {
    const token = localStorage.getItem('krikbuzz_token');
    try { await fetch(`${API}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }); }
    finally { localStorage.removeItem('krikbuzz_token'); setUser(null); setMatch(null); setBalls([]); }
  }

  if (user) return <main className="shell match-shell">
    <header className="brand match-nav"><div className="brand-lockup"><span className="mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></div><div className="nav-user"><span>{user.name}</span><button onClick={logout}>Sign out</button></div></header>
    <div className="match-heading"><div><div className="eyebrow">YOUR LIVE MATCH CENTRE</div><h1>Match day, <em>in motion.</em></h1></div><div className="live-label"><span className="live-dot" /> LIVE DEMO</div></div>
    {matchError && <div className="error match-error" role="alert">{matchError}</div>}
    {!match && !matchError ? <section className="card loading-card">Loading the live match…</section> : match && <>
      <section className="scoreboard card">
        <div className="score-topline"><span>DEMO MATCH</span><span>INNINGS {match.innings}</span></div>
        <div className="teams-line"><div className={match.battingTeam === match.homeTeam ? 'batting' : ''}><span className="team-flag">IND</span><strong>India</strong>{match.battingTeam === match.homeTeam && <small>BATTING</small>}</div><span className="versus">VS</span><div className={match.battingTeam === match.awayTeam ? 'batting' : ''}><span className="team-flag aussie">AUS</span><strong>Australia</strong>{match.battingTeam === match.awayTeam && <small>BATTING</small>}</div></div>
        <div className="score-main"><div><span className="score-team">{match.battingTeam}</span><strong>{match.score.runs}<i>/</i>{match.score.wickets}</strong><span className="overs">Overs {match.score.overs}</span></div><div className="score-stats"><div><span>RUN RATE</span><strong>{match.score.runRate.toFixed(2)}</strong></div><div><span>LEGAL BALLS</span><strong>{match.score.legalBalls}</strong></div></div></div>
        {match.previousInnings && <div className="previous-innings">Previous innings · {match.previousInnings.battingTeam} {match.previousInnings.runs}/{match.previousInnings.wickets} ({Math.floor(match.previousInnings.legalBalls / 6)}.{match.previousInnings.legalBalls % 6} overs)</div>}
      </section>
      <section className="community-grid">
        <div className="prediction-panel">
          <div className="eyebrow">MAKE YOUR CALL · INNINGS {match.innings}</div>
          <h2>How many will {match.battingTeam} score?</h2>
          <p>Pick the final innings total. A correct call earns 10 points.</p>
          {predictionData?.prediction ? <div className="prediction-receipt">
            <span>Your pick</span>
            <strong>{PREDICTION_OPTIONS.find(option => option.value === predictionData.prediction.runsBucket)?.label} runs</strong>
            <small>{predictionData.prediction.settled ? `Final score ${predictionData.prediction.actualRuns} · ${predictionData.prediction.points} points` : 'Locked in · results after the innings'}</small>
          </div> : <div className="prediction-options">
            {PREDICTION_OPTIONS.map(option => <button key={option.value} disabled={predictionBusy || !predictionData?.predictionOpen} onClick={() => submitPrediction(option.value)}>{option.label}</button>)}
          </div>}
          {predictionData?.recentResult && !predictionData?.prediction && <small className="prediction-result">Last innings: {predictionData.recentResult.actualRuns} runs · {predictionData.recentResult.points} points</small>}
          {predictionError && <div className="prediction-error" role="alert">{predictionError}</div>}
        </div>
        <div className="leaderboard-panel">
          <div className="eyebrow">FAN STANDINGS</div><h2>Leaderboard</h2>
          {!predictionData?.leaderboard?.length ? <p className="leaderboard-empty">Points show up after an innings is complete.</p> : <ol>
            {predictionData.leaderboard.map(entry => <li key={entry.userId} className={entry.userId === user.id ? 'leaderboard-you' : ''}><span className="rank-number">{String(entry.rank).padStart(2, '0')}</span><strong>{entry.name}{entry.userId === user.id ? ' · You' : ''}</strong><span>{entry.points} pts</span></li>)}
          </ol>}
        </div>
      </section>
      <section className="feed-section"><div className="feed-title"><div><div className="eyebrow">BALL BY BALL</div><h2>The latest delivery</h2></div><span className="feed-count">{balls.length} recent balls</span></div>
        {balls.length === 0 ? <div className="card loading-card">Waiting for the first ball…</div> : <div className="ball-feed">{[...balls].reverse().map(ball => <article className="ball-row" key={ball.seq}><span className="ball-over">{ball.over}.{ball.ballInOver}</span><span className={`ball-result ${ball.kind}`}>{ball.kind === 'wicket' ? 'W' : ball.kind === 'wide' ? 'WD' : ball.kind === 'no-ball' ? 'NB' : ball.totalRuns}</span><span className="ball-copy"><strong>{ball.text}</strong><small>Innings {ball.innings} · Delivery #{ball.seq}{!ball.legal && ' · extra delivery'}</small></span></article>)}</div>}
      </section>
    </>}
    <footer>THE GAME NEVER STOPS. NEITHER DO WE.</footer>
  </main>;

  return <main className="shell"><header className="brand"><span className="mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></header><section className="auth-layout"><div className="pitch"><div className="eyebrow">EVERY BALL. EVERY FAN.</div><h1>Stay in the<br /><em>heart of the game.</em></h1><p>Live cricket, sharp insights, and your people in one place.</p><div className="score-sample"><span className="live-dot" /> LIVE MATCH CENTRE <strong>India vs Australia</strong></div></div><div className="card auth-card"><div className="eyebrow">YOUR MATCHDAY, CONNECTED</div><h2>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h2><p className="muted">{mode === 'signup' ? 'Join the crowd. The next ball is better together.' : 'Sign in to get back to the action.'}</p><form onSubmit={submit}>
    {mode === 'signup' && <label>Your name<input autoComplete="name" required maxLength="80" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>}
    <label>Email address<input type="email" autoComplete="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
    <label>Password<input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength="8" required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
    {error && <div className="error" role="alert">{error}</div>}
    <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}<span aria-hidden="true">→</span></button>
  </form><div className="switch">{mode === 'signup' ? 'Already have an account?' : 'New to Krikbuzz?'} <button onClick={() => { setError(''); setMode(mode === 'signup' ? 'login' : 'signup'); }}> {mode === 'signup' ? 'Sign in' : 'Create account'}</button></div><div className="secure">🔒 &nbsp; Your account details stay protected</div></div></section><footer>THE GAME NEVER STOPS. NEITHER DO WE.</footer></main>;
}
