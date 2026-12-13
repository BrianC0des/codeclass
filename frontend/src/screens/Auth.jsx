import { useState } from 'react';
import { api } from '../api.js';
import { Alert, Field, PasswordInput, Icon } from '../components.jsx';


// Screen 1: Sign In
export function SignIn({ onAuthed, flashMessage, onClose }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim()) return setError('Enter your school email or Student ID.');
    if (!password) return setError('Password is required.');
    setBusy(true);
    try {
      const res = await api.login(email.trim(), password);
      onAuthed(res.user || res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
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
