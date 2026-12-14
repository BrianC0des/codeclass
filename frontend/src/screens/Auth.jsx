import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Alert, Field, PasswordInput, Icon } from '../components.jsx';


// Screen 1: Sign In
export function SignIn({ onAuthed, flashMessage, onClose }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Filled only on the server computer when DEMO_LOGIN is on; empty for everyone else.
  const [demoAccounts, setDemoAccounts] = useState([]);
  useEffect(() => { api.demoAccounts().then((res) => setDemoAccounts(res.accounts || [])).catch(() => {}); }, []);

  const signIn = async (identifier, secret) => {
    setError('');
    setBusy(true);
    try {
      const res = await api.login(identifier, secret);
      onAuthed(res.user || res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e) => {
    e.preventDefault();
    if (!email.trim()) return setError('Enter your school email or Student ID.');
    if (!password) return setError('Password is required.');
    return signIn(email.trim(), password);
  };
  const pickDemo = (e) => {
    const account = demoAccounts.find((a) => a.email === e.target.value);
    if (account) signIn(account.email, account.password);
  };

  return (
    <div className={`auth-shell ${onClose ? 'auth-modal-mode' : ''}`}>
      <div className="auth-panel">
        {onClose && (
          <button type="button" className="auth-modal-close" onClick={onClose} aria-label="Close modal">
            <Icon name="x" size={18} />
          </button>
        )}
        <div className="auth-copy">
          <h1>Sign in to CodeRoom</h1>
          
        </div>
        <form className="auth-form" onSubmit={submit}>
          {flashMessage && !error && (
            <div className="form-message success" style={{ marginBottom: 10 }}>{flashMessage}</div>
          )}
          <Alert>{error}</Alert>
          {demoAccounts.length > 0 && (
            <Field label="Demo account">
              <select value="" onChange={pickDemo} disabled={busy}>
                <option value="">Choose an account to sign in</option>
                {demoAccounts.map((a) => <option key={a.email} value={a.email}>{a.label} ({a.email})</option>)}
              </select>
            </Field>
          )}
          <Field label="School email or Student ID">
            <input
              type="text"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
              autoComplete="username"
              placeholder="e.g. 2025-01234 or name@wmsu.edu.ph"
            />
          </Field>
          <Field
            label="Password"
            hint={
              <span className="muted">Forgot password? Ask your administrator to reset your account password.</span>
            }
          >
            <PasswordInput
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
            />
          </Field>
          <button className="btn btn-primary full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">Student accounts are provided by your professor. Ask your professor to add you to the classroom roster.</p>
      </div>
    </div>
  );
}
