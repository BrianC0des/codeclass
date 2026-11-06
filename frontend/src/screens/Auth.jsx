import { useState } from 'react';
import { api } from '../api.js';
import { Alert, Field } from '../components.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Screen 1: Sign In
export function SignIn({ onAuthed, switchToSignUp }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!EMAIL_RE.test(email)) return setError('Enter a valid email address.');
    if (!password) return setError('Enter your password.');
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
    <div className="auth-shell">
      <div className="auth-brand">
        <div className="brand-mark">&lt;/&gt;</div>
        CodeRoom
      </div>
      <div className="auth-panel">
        <div className="auth-copy">
          <h1>Welcome back</h1>
          <p>Sign in with your CodeRoom credentials.</p>
        </div>
        <form className="auth-form" onSubmit={submit}>
          <Alert>{error}</Alert>
          <Field label="Email">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="username" placeholder="name@wmsu.edu.ph" />
          </Field>
          <Field label="Password">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" />
          </Field>
          <button className="btn btn-primary full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
        <div className="auth-switch">
          New student?{' '}
          <button onClick={switchToSignUp}>Create an account</button>
        </div>
      </div>
    </div>
  );
}

// Screen 2: Sign Up (students only; professors are added by an admin)
export function SignUp({ onAuthed, switchToSignIn }) {
  const YEAR_LEVELS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
  const [f, setF] = useState({ first_name: '', middle_name: '', last_name: '', student_number: '', email: '', password: '', confirm: '', year_level: '', section: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const er = {};
    if (!f.first_name.trim()) er.first_name = 'First name is required.';
    if (!f.last_name.trim()) er.last_name = 'Last name is required.';
    if (!f.student_number.trim()) er.student_number = 'Student ID / number is required.';
    if (!f.year_level) er.year_level = 'Please select your year level.';
    if (!f.section.trim()) er.section = 'Section is required.';
    if (!EMAIL_RE.test(f.email)) er.email = 'Enter a valid email address.';
    if (f.password.length < 8) er.password = 'Use at least 8 characters.';
    if (f.password !== f.confirm) er.confirm = 'Passwords do not match.';
    setErrors(er);
    if (Object.keys(er).length) return;

    setBusy(true);
    try {
      const { confirm, ...payload } = f;
      payload.middle_name = payload.middle_name.trim() || null;
      payload.student_number = payload.student_number.trim() || null;
      payload.year_level = payload.year_level || null;
      payload.section = payload.section.trim() || null;
      const res = await api.register(payload);
      if (res.user) onAuthed(res.user);
      else {
        const login = await api.login(f.email.trim(), f.password);
        onAuthed(login.user || login);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-brand">
        <div className="brand-mark">&lt;/&gt;</div>
        CodeRoom
      </div>
      <div className="auth-panel wide">
        <div className="auth-copy">
          <h1>Create a student account</h1>
          <p>Sign up is for students. Professors are added by an administrator.</p>
        </div>
        <form className="auth-form" onSubmit={submit}>
          <Alert>{error}</Alert>
          <div className="form-grid">
            <Field label="First name" error={errors.first_name}>
              <input type="text" value={f.first_name} onChange={set('first_name')} placeholder="e.g. Maria" autoFocus />
            </Field>
            <Field label="Last name" error={errors.last_name}>
              <input type="text" value={f.last_name} onChange={set('last_name')} placeholder="e.g. Santos" />
            </Field>
          </div>
          <div className="form-grid">
            <Field label="Middle name" optional>
              <input type="text" value={f.middle_name} onChange={set('middle_name')} placeholder="e.g. Clara" />
            </Field>
            <Field label="Student ID / Number" error={errors.student_number}>
              <input type="text" value={f.student_number} onChange={set('student_number')} placeholder="e.g. 2023-01234" />
            </Field>
          </div>
          <div className="form-grid">
            <Field label="Year level" error={errors.year_level}>
              <select value={f.year_level} onChange={set('year_level')}>
                <option value="">Select year level</option>
                {YEAR_LEVELS.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </Field>
            <Field label="Section" error={errors.section}>
              <input type="text" value={f.section} onChange={set('section')} placeholder="e.g. BSCS 2-A" />
            </Field>
          </div>
          <Field label="Institutional / Personal Email" error={errors.email}>
            <input type="email" value={f.email} onChange={set('email')} placeholder="student@wmsu.edu.ph" autoComplete="username" />
          </Field>
          <div className="form-grid">
            <Field label="Password" error={errors.password} hint="At least 8 characters">
              <input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" placeholder="••••••••" />
            </Field>
            <Field label="Confirm password" error={errors.confirm}>
              <input type="password" value={f.confirm} onChange={set('confirm')} autoComplete="new-password" placeholder="••••••••" />
            </Field>
          </div>
          <button className="btn btn-primary full" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
        </form>
        <div className="auth-switch">
          Already registered?{' '}
          <button onClick={switchToSignIn}>Sign in</button>
        </div>
      </div>
    </div>
  );
}
