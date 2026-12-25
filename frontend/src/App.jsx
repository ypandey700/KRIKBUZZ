import React, { useEffect, useRef, useState } from 'react';

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:4000' : window.location.origin);
const OVER_PREDICTION_OPTIONS = ['0-5', '6-10', '11-15', '16-plus'];
const MATCH_QUESTION_SUGGESTIONS = [
  'What is the current score?',
  'What happened in the last over?',
  'How many runs to reach 100?',
  'Summarize the recent deliveries.'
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
  const [sidebarTab, setSidebarTab] = useState('chat');
  const [mobileView, setMobileView] = useState('live');
  const [predictionData, setPredictionData] = useState(null);
  const [predictionRefreshTick, setPredictionRefreshTick] = useState(0);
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
  }, [user, match?.id, match?.inningsNo, match?.sequence, predictionRefreshTick]);

  useEffect(() => {
    const question = predictionData?.overQuestion;
    if (question?.status !== 'result' || !question.resultUntil) return;
    const delay = Math.max(0, new Date(question.resultUntil).getTime() - Date.now()) + 40;
    const timer = setTimeout(() => setPredictionRefreshTick(value => value + 1), delay);
    return () => clearTimeout(timer);
  }, [predictionData?.overQuestion?.id, predictionData?.overQuestion?.status, predictionData?.overQuestion?.resultUntil]);

  async function submitOverQuestion(answer) {
    const question = predictionData?.overQuestion;
    if (!match || !question || question.status !== 'open' || question.skipRequested || predictionBusy) return;
    setPredictionBusy(true);
    setPredictionError('');
    try {
      const token = localStorage.getItem('krikbuzz_token');
      const response = await fetch(`${API}/api/predictions/${match.id}/over-question`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ questionId: question.id, ...answer })
      });
      const data = await response.json();
      if (data.question) setPredictionData(previous => ({ ...previous, overQuestion: data.question }));
      if (!response.ok) throw new Error(data.error || 'Could not save your pick');
      setPredictionData(previous => ({ ...previous, overQuestion: data.question }));
    } catch (err) { setPredictionError(err.message || 'Could not save your pick'); }
    finally { setPredictionBusy(false); }
  }

  async function skipOverQuestion() {
    const question = predictionData?.overQuestion;
    if (!match || !question || question.status !== 'open' || question.skipRequested || predictionBusy) return;
    setPredictionBusy(true);
    setPredictionError('');
    try {
      const token = localStorage.getItem('krikbuzz_token');
      const response = await fetch(`${API}/api/predictions/${match.id}/over-question/skip`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ questionId: question.id })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not skip question');
      setPredictionData(previous => ({ ...previous, overQuestion: data.question }));
    } catch (err) { setPredictionError(err.message || 'Could not skip question'); }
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

  async function askMatchQuestion(event, suggestedQuestion = aiQuestion) {
    event?.preventDefault();
    const question = suggestedQuestion.trim();
    if (!match || !aiConfigured || aiQuestionBusy || question.length < 3) return;
    setAiQuestion(question);
    setAiQuestionBusy(true);
    setAiError('');
    setAiAnswer('');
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

  const latestCurrentDelivery = match ? [...balls].reverse().find(ball => ball.innings === match.innings) : null;
  const currentOver = latestCurrentDelivery?.over ?? Math.max(0, Math.floor(((match?.score?.legalBalls ?? 0) - 1) / 6));
  const currentOverBalls = latestCurrentDelivery ? balls.filter(ball => ball.innings === match.innings && ball.over === currentOver).slice(-6) : [];
  const chaseTarget = match?.innings === 2 && match.previousInnings ? match.previousInnings.runs + 1 : null;
  const overQuestion = predictionData?.overQuestion;
  const overQuestionPrompt = overQuestion?.questionType === 'runs'
    ? `How many runs in over ${overQuestion.overNo}?`
    : overQuestion?.questionType === 'wicket'
      ? `Will a wicket fall in over ${overQuestion.overNo}?`
      : overQuestion?.questionType === 'six'
        ? `Will there be a six in over ${overQuestion.overNo}?`
        : null;
  const overQuestionAnswer = overQuestion?.questionType === 'runs'
    ? overQuestion.runsBucket === '16-plus' ? '16+' : overQuestion.runsBucket
    : overQuestion?.willOccur === true ? 'Yes' : overQuestion?.willOccur === false ? 'No' : null;
  if (user) return <main className="shell match-shell">
    <header className="brand match-nav"><div className="brand-lockup"><span className="mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></div><div className="nav-user"><span>{user.name}</span><button onClick={logout}>Sign out</button></div></header>
    <div className="match-heading"><div><div className="eyebrow">LIVE MATCH CENTRE</div><h1>{match ? `${match.homeTeam} vs ${match.awayTeam}` : 'Match centre'}</h1></div><div className={`live-label connection-${connectionStatus}`} role="status" aria-live="polite"><span className="live-dot" /> {connectionStatus === 'live' ? 'LIVE' : connectionStatus === 'reconnecting' ? 'RECONNECTING' : connectionStatus === 'offline' ? 'OFFLINE' : 'CONNECTING'}</div></div>
    {matchError && <div className="error match-error" role="alert">{matchError}</div>}
    {!match && !matchError ? <section className="card loading-card">Loading the live match…</section> : match && <>
      <section className="scoreboard card">
        <div className="score-topline"><span>{match.homeTeam.toUpperCase()} vs {match.awayTeam.toUpperCase()}</span><span className="score-live">LIVE / INNINGS {match.innings}</span></div>
        <div className="score-main">
          <div className="score-total"><span className="score-team">{match.battingTeam}</span><strong><span>{match.battingTeam.slice(0, 3).toUpperCase()}</span> {match.score.runs}/{match.score.wickets}</strong><span className="overs">{match.score.overs} ov</span>{chaseTarget && <span className="score-context">Chasing {chaseTarget}</span>}</div>
          <div className="score-stat"><span>RUN RATE</span><strong>{match.score.runRate.toFixed(2)}</strong></div>
          <div className="over-summary"><span>THIS OVER</span><div>{currentOverBalls.length ? currentOverBalls.map(ball => <span key={ball.seq} className={'over-ball ' + ball.kind}>{ball.kind === 'wicket' ? 'W' : ball.kind === 'wide' ? 'WD' : ball.kind === 'no-ball' ? 'NB' : ball.totalRuns}</span>) : <span className="over-empty">Waiting for delivery</span>}</div></div>
        </div>
      </section>
      <nav className="match-mobile-nav" aria-label="Match centre views">
        <button type="button" className={mobileView === 'live' ? 'active' : ''} onClick={() => setMobileView('live')}>Live</button>
        <button type="button" className={mobileView === 'predict' ? 'active' : ''} onClick={() => setMobileView('predict')}>Predict</button>
        <button type="button" className={mobileView === 'chat' ? 'active' : ''} onClick={() => { setMobileView('chat'); setSidebarTab('chat'); }}>Chat</button>
        <button type="button" className={mobileView === 'ask' ? 'active' : ''} onClick={() => { setMobileView('ask'); setSidebarTab('ask'); }}>Ask</button>
      </nav>
      <section className={'match-workspace mobile-' + mobileView} aria-label="Live match centre">
        <div className="match-main">
          <section className="prediction-panel prediction-strip">
            <div className="prediction-strip-heading"><div><span className="eyebrow">FAN PREDICTION / INNINGS {overQuestion?.innings ?? match.innings}</span><h2>{overQuestionPrompt || (predictionData ? 'No upcoming over' : 'Loading the next question…')}</h2></div><span className={'prediction-state ' + (overQuestion?.status === 'open' ? 'open' : 'closed')}>{overQuestion?.status === 'open' ? overQuestion.skipRequested ? 'SKIP AT OVER START' : '10 PTS' : overQuestion?.status === 'locked' ? 'LOCKED' : overQuestion?.status === 'result' ? 'RESULT' : 'CLOSED'}</span></div>
            {overQuestion?.status === 'open' && !overQuestion.skipRequested && <>
              <div className={'prediction-options ' + (overQuestion.questionType === 'runs' ? '' : 'yes-no-options')}>
                {overQuestion.questionType === 'runs' ? OVER_PREDICTION_OPTIONS.map(option => <button key={option} type="button" disabled={predictionBusy} onClick={() => submitOverQuestion({ runsBucket: option })}>{option === '16-plus' ? '16+' : option}</button>) : <><button type="button" disabled={predictionBusy} onClick={() => submitOverQuestion({ willOccur: true })}>Yes</button><button type="button" disabled={predictionBusy} onClick={() => submitOverQuestion({ willOccur: false })}>No</button></>}
              </div>
              <button className="prediction-skip" type="button" disabled={predictionBusy} onClick={skipOverQuestion}>Skip this question</button>
            </>}
            {overQuestion?.status === 'open' && overQuestion.skipRequested && <p className="prediction-lock-note">Skipped. The next question appears when this over starts.</p>}
            {overQuestion?.status === 'locked' && <div className="prediction-receipt"><span>Your pick · Locked</span><strong>{overQuestionAnswer}</strong><small>Waiting for over {overQuestion.overNo} to settle</small></div>}
            {overQuestion?.status === 'result' && <div className={'prediction-outcome ' + (overQuestion.points > 0 ? 'correct' : 'missed')}>{overQuestion.points > 0 ? '+10' : 'Missed'}</div>}
            {!overQuestion && predictionData && <span className="prediction-closed-copy">No upcoming over remains.</span>}
            {predictionError && <div className="prediction-error" role="alert">{predictionError}</div>}
            <div className="mobile-ranks"><strong>Leaderboard</strong>{predictionData?.leaderboard?.slice(0, 3).map(entry => <span key={entry.userId}>{entry.rank}. {entry.name} / {entry.points} pts</span>)}</div>
          </section>
          <section className="feed-section match-feed-panel"><div className="feed-title"><div><div className="eyebrow">LIVE FEED</div><h2>Ball by ball</h2></div><button className="commentary-generate" disabled={!aiConfigured || aiBusy} onClick={generateCommentary}>{aiBusy ? 'Working' : 'AI take'}</button></div>
            {aiCommentary.length > 0 && <article className="commentary-card"><span>COMMENTARY</span><p>{aiCommentary[aiCommentary.length - 1].text}</p></article>}
            {balls.length === 0 ? <div className="loading-card">Waiting for the first ball...</div> : <div className="ball-feed">{[...balls].slice(-12).reverse().map(ball => <article className="ball-row" key={ball.seq}><span className="ball-over">{ball.over}.{ball.ballInOver}</span><span className={'ball-result ' + ball.kind}>{ball.kind === 'wicket' ? 'W' : ball.kind === 'wide' ? 'WD' : ball.kind === 'no-ball' ? 'NB' : ball.totalRuns}</span><span className="ball-copy"><strong>{ball.text}</strong><small>Delivery #{ball.seq}</small></span></article>)}</div>}
          </section>
        </div>
        <aside className="match-sidebar">
          <nav className="sidebar-tabs" aria-label="Fan sidebar"><button type="button" className={sidebarTab === 'chat' ? 'active' : ''} onClick={() => setSidebarTab('chat')}>Chat</button><button type="button" className={sidebarTab === 'ask' ? 'active' : ''} onClick={() => setSidebarTab('ask')}>Ask</button><button type="button" className={sidebarTab === 'ranks' ? 'active' : ''} onClick={() => setSidebarTab('ranks')}>Ranks</button></nav>
          {sidebarTab === 'chat' && <section className="sidebar-panel chat-sidebar" aria-label="Live fan chat"><div className="chat-sidebar-heading"><div><span className="chat-live-dot"/><h2>Match chat</h2></div><span>{chatMessages.length} here</span></div><div className="chat-messages" aria-live="polite">{chatMessages.length === 0 ? <p className="chat-empty">No messages yet. Start the conversation.</p> : chatMessages.map(message => <article className="chat-message" key={message.id}><div><strong>{message.userName}</strong><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p>{message.text}</p>{user.role === 'admin' && <button className="chat-remove" onClick={() => removeChatMessage(message.id)} aria-label={'Remove message from ' + message.userName}>Remove</button>}</article>)}</div><form className="chat-form" onSubmit={submitChat}><input aria-label="Chat message" maxLength="500" placeholder="Say something..." value={chatText} onChange={event => setChatText(event.target.value)} /><button disabled={chatBusy || !chatText.trim()}>{chatBusy ? 'Sending' : 'Send'}</button></form>{chatError && <div className="prediction-error" role="alert">{chatError}</div>}</section>}
          {sidebarTab === 'ask' && <section className="sidebar-panel ask-panel"><div className="eyebrow">AI MATCH DESK</div><h2>Ask about the match</h2>{!aiConfigured && <p className="ai-config-note">AI is off until a Gemini or Groq key is set on the server.</p>}<div className="question-suggestions" aria-label="Suggested questions">{MATCH_QUESTION_SUGGESTIONS.map(suggestion => <button key={suggestion} type="button" disabled={!aiConfigured || aiQuestionBusy} onClick={() => askMatchQuestion(null, suggestion)}>{suggestion}</button>)}</div><form className="ai-question-form" onSubmit={askMatchQuestion}><input aria-label="Ask about the match" maxLength="500" minLength="3" placeholder="Ask about score or recent balls" value={aiQuestion} onChange={event => setAiQuestion(event.target.value)} /><button disabled={!aiConfigured || aiQuestionBusy || aiQuestion.trim().length < 3}>{aiQuestionBusy ? 'Thinking' : 'Ask'}</button></form>{aiAnswer && <div className="ai-answer"><strong>Answer</strong><p>{aiAnswer}</p></div>}{aiError && <div className="prediction-error" role="alert">{aiError}</div>}</section>}
          {sidebarTab === 'ranks' && <section className="sidebar-panel ranks-panel"><div className="eyebrow">FAN STANDINGS</div><h2>Leaderboard</h2>{!predictionData?.leaderboard?.length ? <p className="leaderboard-empty">Points show up after an innings ends.</p> : <ol>{predictionData.leaderboard.map(entry => <li key={entry.userId} className={entry.userId === user.id ? 'leaderboard-you' : ''}><span className="rank-number">{String(entry.rank).padStart(2, '0')}</span><strong>{entry.name}{entry.userId === user.id ? ' (you)' : ''}</strong><span>{entry.points} pts</span></li>)}</ol>}</section>}
        </aside>
      </section>
    </>}
  </main>;

  return <main className="shell"><header className="brand"><span className="mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></header><section className="auth-layout"><div className="pitch"><div className="eyebrow">EVERY BALL. EVERY FAN.</div><h1>Stay in the<br /><em>heart of the game.</em></h1><p>Live cricket, sharp insights, and your people in one place.</p><div className="score-sample"><span className="live-dot" /> LIVE MATCH CENTRE <strong>India vs Australia</strong></div></div><div className="card auth-card"><div className="eyebrow">YOUR MATCHDAY, CONNECTED</div><h2>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h2><p className="muted">{mode === 'signup' ? 'Join the crowd. The next ball is better together.' : 'Sign in to get back to the action.'}</p><form onSubmit={submit}>
    {mode === 'signup' && <label>Your name<input autoComplete="name" required maxLength="80" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>}
    <label>Email address<input type="email" autoComplete="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
    <label>Password<input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength="8" required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
    {error && <div className="error" role="alert">{error}</div>}
    <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}<span aria-hidden="true">→</span></button>
  </form><div className="switch">{mode === 'signup' ? 'Already have an account?' : 'New to Krikbuzz?'} <button onClick={() => { setError(''); setMode(mode === 'signup' ? 'login' : 'signup'); }}> {mode === 'signup' ? 'Sign in' : 'Create account'}</button></div><div className="secure">🔒 &nbsp; Your account details stay protected</div></div></section><footer>THE GAME NEVER STOPS. NEITHER DO WE.</footer></main>;
}
