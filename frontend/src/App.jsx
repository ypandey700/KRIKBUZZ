import React, { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function App() {
  const [mode, setMode] = useState('login');
  const [user, setUser] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('krikbuzz_token');
    if (!token) return;
    fetch(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => response.ok ? (await response.json()).user : null)
      .then(value => { if (value) setUser(value); else localStorage.removeItem('krikbuzz_token'); })
      .catch(() => setError('Could not connect to the API. Check that the server is running.'));
  }, []);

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
    finally { localStorage.removeItem('krikbuzz_token'); setUser(null); }
  }

  if (user) return <main className="shell"><header className="brand"><span className="mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></header><section className="welcome card"><div className="eyebrow">YOUR MATCHDAY STARTS HERE</div><h1>Welcome, {user.name}.</h1><p>You’re signed in as a <strong>{user.role}</strong>. Your live match centre is coming in the next feature.</p><button className="secondary" onClick={logout}>Sign out</button></section></main>;

  return <main className="shell"><header className="brand"><span className="mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></header><section className="auth-layout"><div className="pitch"><div className="eyebrow">EVERY BALL. EVERY FAN.</div><h1>Stay in the<br /><em>heart of the game.</em></h1><p>Live cricket, sharp insights, and your people in one place.</p><div className="score-sample"><span className="live-dot" /> LIVE MATCH CENTRE <strong>Coming up next</strong></div></div><div className="card auth-card"><div className="eyebrow">YOUR MATCHDAY, CONNECTED</div><h2>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h2><p className="muted">{mode === 'signup' ? 'Join the crowd. The next ball is better together.' : 'Sign in to get back to the action.'}</p><form onSubmit={submit}>
    {mode === 'signup' && <label>Your name<input autoComplete="name" required maxLength="80" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>}
    <label>Email address<input type="email" autoComplete="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
    <label>Password<input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength="8" required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
    {error && <div className="error" role="alert">{error}</div>}
    <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}<span aria-hidden="true">→</span></button>
  </form><div className="switch">{mode === 'signup' ? 'Already have an account?' : 'New to Krikbuzz?'} <button onClick={() => { setError(''); setMode(mode === 'signup' ? 'login' : 'signup'); }}> {mode === 'signup' ? 'Sign in' : 'Create account'}</button></div><div className="secure">🔒 &nbsp; Your account details stay protected</div></div></section><footer>THE GAME NEVER STOPS. NEITHER DO WE.</footer></main>;
}
