import React, { useEffect, useRef, useState } from 'react';

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:4000' : window.location.origin);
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
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [liveHighlight, setLiveHighlight] = useState(null);
  const [predictionData, setPredictionData] = useState(null);
  const [predictionBusy, setPredictionBusy] = useState(false);
  const [predictionError, setPredictionError] = useState('');
  const [chatMessages, setChatMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');
  const [aiCommentary, setAiCommentary] = useState([]);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiQuestionBusy, setAiQuestionBusy] = useState(false);
  const [aiError, setAiError] = useState('');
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
    let highlightTimer;
    lastSeq.current = 0;
    setConnectionStatus('connecting');
    setBalls([]);
    async function connect() {
      try {
        const response = await fetch(`${API}/api/matches`);
        if (!response.ok) throw new Error('Live match data is not available yet.');
        const data = await response.json();
        if (!active) return;
        const demo = data.matches.find(item => item.id === 'demo') || null;
        setMatch(demo);
        if (!lastSeq.current && demo) lastSeq.current = Math.max(0, demo.sequence - 30);
        const wsUrl = `${API.replace(/^http/, 'ws')}/ws/matches/demo?since=${lastSeq.current}`;
        const token = localStorage.getItem('krikbuzz_token');
        socket = new WebSocket(wsUrl, ['krikbuzz', `krikbuzz-token.${token || ''}`]);
        socket.onopen = () => { retryDelay = 1000; setConnectionStatus('live'); setMatchError(''); };
        socket.onmessage = event => {
          if (!active) return;
          const message = JSON.parse(event.data);
          if (message.type === 'match') setMatch(message.match);
          if (message.type === 'ball' && message.ball.seq > lastSeq.current) {
            lastSeq.current = message.ball.seq;
            setBalls(previous => [...previous, message.ball].slice(-30));
            if (['wicket', 'four', 'six'].includes(message.ball.kind)) {
              const label = message.ball.kind === 'wicket' ? 'WICKET' : message.ball.kind.toUpperCase();
              setLiveHighlight({ label, text: message.ball.text, kind: message.ball.kind });
              clearTimeout(highlightTimer);
              highlightTimer = setTimeout(() => setLiveHighlight(null), 3600);
            }
          }
          if (message.type === 'chat') {
            setChatMessages(previous => [...previous.filter(item => item.id !== message.message.id), message.message].slice(-50));
          }
          if (message.type === 'chat:delete') setChatMessages(previous => previous.filter(item => item.id !== message.messageId));
          if (message.type === 'commentary') {
            setAiCommentary(previous => [...previous.filter(item => item.id !== message.commentary.id), message.commentary].slice(-10));
          }
          if (message.type === 'error') setMatchError(message.error);
        };
        socket.onerror = () => socket.close();
        socket.onclose = () => {
          if (!active) return;
          setConnectionStatus('reconnecting');
          reconnectTimer = setTimeout(connect, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 15000);
        };
      } catch (err) {
        if (!active) return;
        setConnectionStatus('offline');
        setMatchError(err.message || 'Could not load live match data.');
        reconnectTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15000);
      }
    }
    connect();
    return () => {
      active = false;
      clearTimeout(reconnectTimer);
      clearTimeout(highlightTimer);
      socket?.close();
    };
  }, [user]);

  useEffect(() => {
    if (!user || !match?.id) return;
    let active = true;
    const token = localStorage.getItem('krikbuzz_token');
    fetch(`${API}/api/chat/${match.id}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load fan chat');
        if (active) {
          setChatMessages(previous => [...data.messages, ...previous.filter(item => !data.messages.some(loaded => loaded.id === item.id))]
            .sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt)).slice(-50));
          setChatError('');
        }
      })
      .catch(err => { if (active) setChatError(err.message || 'Could not load fan chat'); });
    return () => { active = false; };
  }, [user, match?.id]);

  useEffect(() => {
    if (!user || !match?.id) return;
    let active = true;
    const token = localStorage.getItem('krikbuzz_token');
    fetch(`${API}/api/ai/${match.id}/commentary`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load AI commentary');
        if (active) { setAiCommentary(data.commentary); setAiConfigured(data.configured); setAiError(''); }
      })
      .catch(err => { if (active) setAiError(err.message || 'Could not load AI commentary'); });
    return () => { active = false; };
  }, [user, match?.id]);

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
  }, [user, match?.id, match?.inningsNo]);

  async function submitPrediction(runsBucket) {
    if (!match || predictionBusy) return;
    setPredictionBusy(true);
    setPredictionError('');
    try {
      const token = localStorage.getItem('krikbuzz_token');
      const response = await fetch(`${API}/api/predictions/${match.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ inningsNo: match.inningsNo, runsBucket })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save prediction');
      setPredictionData(previous => ({ ...previous, prediction: data.prediction }));
    } catch (err) { setPredictionError(err.message || 'Could not save prediction'); }
    finally { setPredictionBusy(false); }
  }

  async function submitChat(event) {
    event.preventDefault();
    const text = chatText.trim();
    if (!text || !match || chatBusy) return;
    setChatBusy(true);
    setChatError('');
    try {
      const token = localStorage.getItem('krikbuzz_token');
      const response = await fetch(`${API}/api/chat/${match.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not send message');
      setChatMessages(previous => [...previous.filter(item => item.id !== data.message.id), data.message].slice(-50));
      setChatText('');
    } catch (err) { setChatError(err.message || 'Could not send message'); }
    finally { setChatBusy(false); }
  }

  async function removeChatMessage(messageId) {
    try {
      const token = localStorage.getItem('krikbuzz_token');
      const response = await fetch(`${API}/api/chat/${match.id}/${messageId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not remove message');
      setChatMessages(previous => previous.filter(item => item.id !== messageId));
      setChatError('');
    } catch (err) { setChatError(err.message || 'Could not remove message'); }
  }

  async function generateCommentary() {
    if (!match || aiBusy || !aiConfigured) return;
    setAiBusy(true);
    setAiError('');
    try {
      const token = localStorage.getItem('krikbuzz_token');
      const response = await fetch(`${API}/api/ai/${match.id}/commentary`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not generate commentary');
      setAiCommentary(previous => [...previous.filter(item => item.id !== data.commentary.id), data.commentary].slice(-10));
    } catch (err) { setAiError(err.message || 'Could not generate commentary'); }
    finally { setAiBusy(false); }
  }

  async function askMatchQuestion(event) {
    event.preventDefault();
    const question = aiQuestion.trim();
    if (!match || !aiConfigured || aiQuestionBusy || question.length < 3) return;
    setAiQuestionBusy(true);
    setAiError('');
    try {
      const token = localStorage.getItem('krikbuzz_token');
      const response = await fetch(`${API}/api/ai/${match.id}/questions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ question })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not answer that question');
      setAiAnswer(data.answer);
    } catch (err) { setAiError(err.message || 'Could not answer that question'); }
    finally { setAiQuestionBusy(false); }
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
    finally { localStorage.removeItem('krikbuzz_token'); setUser(null); setMatch(null); setBalls([]); setChatMessages([]); setChatText(''); setAiCommentary([]); setAiAnswer(''); }
  }

  const predictionOpen = Boolean(predictionData?.predictionOpen && (match?.score?.legalBalls ?? 0) < 30);
  if (user) return <main className="shell match-shell">
    <header className="brand match-nav"><div className="brand-lockup"><span className="mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></div><div className="nav-user"><span>{user.name}</span><button onClick={logout}>Sign out</button></div></header>
    <div className="match-heading"><div><div className="eyebrow">YOUR LIVE MATCH CENTRE</div><h1>Match day, <em>in motion.</em></h1></div><div className={`live-label connection-${connectionStatus}`} role="status" aria-live="polite"><span className="live-dot" /> {connectionStatus === 'live' ? 'LIVE' : connectionStatus === 'reconnecting' ? 'RECONNECTING' : connectionStatus === 'offline' ? 'OFFLINE' : 'CONNECTING'}</div></div>
    {liveHighlight && <div className={`live-highlight highlight-${liveHighlight.kind}`} role={liveHighlight.kind === 'wicket' ? 'alert' : 'status'} aria-live="polite"><strong>{liveHighlight.label}</strong><span>{liveHighlight.text}</span></div>}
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
            {PREDICTION_OPTIONS.map(option => <button key={option.value} disabled={predictionBusy || !predictionOpen || match.score.legalBalls >= 30} onClick={() => submitPrediction(option.value)}>{option.label}</button>)}
          </div>}
          {!predictionData?.prediction && predictionData && !predictionOpen && <small className="prediction-result">Predictions close after 5 overs.</small>}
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
      <section className="chat-panel">
        <div className="feed-title"><div><div className="eyebrow">FAN CHAT</div><h2>Join the conversation</h2></div><span className="feed-count">Messages update live</span></div>
        <div className="chat-messages" aria-live="polite">
          {chatMessages.length === 0 ? <p className="chat-empty">No messages yet. Start the matchday conversation.</p> : chatMessages.map(message => <article className="chat-message" key={message.id}><div><strong>{message.userName}</strong><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p>{message.text}</p>{user.role === 'admin' && <button className="chat-remove" onClick={() => removeChatMessage(message.id)} aria-label={`Remove message from ${message.userName}`}>Remove</button>}</article>)}
        </div>
        <form className="chat-form" onSubmit={submitChat}><input aria-label="Chat message" maxLength="500" placeholder="Share your thoughts on the match…" value={chatText} onChange={event => setChatText(event.target.value)} /><button disabled={chatBusy || !chatText.trim()}>{chatBusy ? 'Sending…' : 'Send'}</button></form>
        {chatError && <div className="prediction-error" role="alert">{chatError}</div>}
      </section>
      <section className="ai-panel">
        <div className="ai-panel-heading"><div><div className="eyebrow">AI MATCH DESK</div><h2>Commentary &amp; Q&amp;A</h2></div><button className="ai-generate" disabled={!aiConfigured || aiBusy} onClick={generateCommentary}>{aiBusy ? 'Generating…' : 'Generate commentary'}</button></div>
        {!aiConfigured && <p className="ai-config-note">AI is turned off until a Gemini or Groq key is set on the server.</p>}
        {aiCommentary.length ? <div className="ai-commentary-list">{[...aiCommentary].reverse().map(item => <article key={item.id}><span>DELIVERY #{item.seq}</span><p>{item.text}</p></article>)}</div> : <p className="ai-empty">Generate a short take from the latest score and deliveries.</p>}
        <form className="ai-question-form" onSubmit={askMatchQuestion}><input aria-label="Ask about the match" maxLength="500" minLength="3" placeholder="Ask about the score, overs, or recent deliveries…" value={aiQuestion} onChange={event => setAiQuestion(event.target.value)} /><button disabled={!aiConfigured || aiQuestionBusy || aiQuestion.trim().length < 3}>{aiQuestionBusy ? 'Thinking…' : 'Ask'}</button></form>
        {aiAnswer && <div className="ai-answer"><strong>Match answer</strong><p>{aiAnswer}</p></div>}
        {aiError && <div className="prediction-error" role="alert">{aiError}</div>}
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
