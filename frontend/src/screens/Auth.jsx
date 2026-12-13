import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Alert, Field, PasswordInput, Icon } from '../components.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Allows institutional and partner university domains (e.g. @school.edu.ph) and other educational domains
const INSTITUTION_EMAIL_RE = /^[^\s@]+@([a-z0-9-]+\.)*(edu\.ph|edu|ac\.ph|org\.ph)$/i;
const STUDENT_ID_RE = /^[A-Z0-9-]{4,20}$/i;
const PROGRAMS = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];

// Screen 1: Sign In
export function SignIn({ onAuthed, switchToSignUp, switchToForgot, onNeedVerify, flashMessage, onClose }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(false);

  useEffect(() => {
    api.previewAuth().then((res) => setPreviewEnabled(!!res.enabled)).catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!EMAIL_RE.test(email)) return setError('Enter a valid school email address.');
    if (!password) return setError('Password is required.');
    setBusy(true);
    try {
      const res = await api.login(email.trim(), password);
      if (res.requires_verification) {
        onNeedVerify(res.email || email.trim(), res.dev_otp_hint || null);
        return;
      }
      onAuthed(res.user || res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const previewAs = async (role) => {
    setError('');
    setBusy(true);
    try {
      const res = await api.previewLogin(role);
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
          <Field label="School email">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
              autoComplete="username"
              placeholder="e.g. name@school.edu.ph"
            />
          </Field>
          <Field
            label="Password"
            hint={
              <button
                type="button"
                onClick={switchToForgot}
                className="text-link"
              >
                Forgot password?
              </button>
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
        {previewEnabled && (
          <div className="preview-signin">
            <span>Make preview</span>
            <div>
              <button type="button" className="btn btn-secondary sm" disabled={busy} onClick={() => previewAs('student')}>Preview as student</button>
              <button type="button" className="btn btn-secondary sm" disabled={busy} onClick={() => previewAs('professor')}>Preview as professor</button>
              <button type="button" className="btn btn-secondary sm" disabled={busy} onClick={() => previewAs('admin')}>Preview as admin</button>
            </div>
          </div>
        )}
        <div className="auth-switch">
          New student?{' '}
          <button type="button" onClick={switchToSignUp}>Create an account</button>
        </div>
      </div>
    </div>
  );
}

// Screen 2: Sign Up (students only; requires institutional email + department program + OTP verification)
// 2-step wizard: Step 1 = Academic Profile, Step 2 = Credentials & Agreement
export function SignUp({ switchToSignIn, onNeedVerify, onClose }) {
  const YEAR_LEVELS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
  const [regStep, setRegStep] = useState(1); // 1 | 2
  const [f, setF] = useState({
    first_name: '',
    middle_name: '',
    last_name: '',
    student_number: '',
    program: 'BSCS',
    year_level: '',
    section: '',
    email: '',
    password: '',
    confirm: '',
    agree_terms: false,
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  // Step indicator for 2-step form
  const RegStepBar = () => (
    <div className="auth-step-bar">
      {[{ n: 1, label: 'About you' }, { n: 2, label: 'Account' }].map((s, i) => (
        <div key={s.n} className="auth-step-bar-item">
          <div className={`auth-step-node${regStep === s.n ? ' active' : regStep > s.n ? ' done' : ''}`}>
            {regStep > s.n ? <Icon name="check" size={12} /> : s.n}
          </div>
          <span className={`auth-step-label${regStep === s.n ? ' active' : ''}`}>{s.label}</span>
          {i === 0 && <div className={`auth-step-line${regStep > s.n ? ' done' : ''}`} />}
        </div>
      ))}
    </div>
  );

  const validateStep1 = () => {
    const er = {};
    if (!f.first_name.trim()) er.first_name = 'First name is required.';
    if (!f.last_name.trim()) er.last_name = 'Last name is required.';
    if (!STUDENT_ID_RE.test(f.student_number.trim())) er.student_number = 'Enter a valid Student ID (e.g. 2023-01234).';
    if (!f.program) er.program = 'Please select your department program.';
    if (!f.year_level) er.year_level = 'Please select your year level.';
    if (!f.section.trim()) er.section = 'Section is required.';
    return er;
  };

  const goToStep2 = () => {
    const er = validateStep1();
    setErrors(er);
    if (Object.keys(er).length) return;
    setErrors({});
    setError('');
    setRegStep(2);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const er = {};
    if (!INSTITUTION_EMAIL_RE.test(f.email.trim()) && !f.email.trim().endsWith('.edu.ph')) {
      er.email = 'Use your school email address.';
    }
    if (f.password.length < 8) er.password = 'Use at least 8 characters.';
    if (f.password !== f.confirm) er.confirm = 'Passwords do not match.';
    if (!f.agree_terms) er.agree_terms = 'You must agree to the Terms of Service and Privacy Policy to continue.';
    setErrors(er);
    if (Object.keys(er).length) return;

    setBusy(true);
    try {
      const { confirm, agree_terms, ...payload } = f;
      payload.middle_name = payload.middle_name.trim() || null;
      payload.student_number = payload.student_number.trim().toUpperCase();
      payload.program = payload.program || 'BSCS';
      payload.email = payload.email.trim().toLowerCase();
      payload.year_level = payload.year_level || null;
      payload.section = payload.section.trim() || null;

      const res = await api.register(payload);
      onNeedVerify(res.email || payload.email, res.dev_otp_hint || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`auth-shell ${onClose ? 'auth-modal-mode' : ''}`}>
      <div className="auth-panel wide">
        {onClose && (
          <button type="button" className="auth-modal-close" onClick={onClose} aria-label="Close modal">
            <Icon name="x" size={18} />
          </button>
        )}
        <div className="auth-copy">
          <h1>Create a student account</h1>
          <p>Professors get their account from an administrator.</p>
        </div>

        <RegStepBar />

        <Alert>{error}</Alert>

        {/* STEP 1 — Academic Profile */}
        {regStep === 1 && (
          <div>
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
              <Field label="Student number" error={errors.student_number}>
                <input type="text" value={f.student_number} onChange={set('student_number')} placeholder="e.g. 2023-01234" />
              </Field>
            </div>
            <div className="form-grid three">
              <Field label="Program" error={errors.program}>
                <select value={f.program} onChange={set('program')}>
                  {PROGRAMS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Year level" error={errors.year_level}>
                <select value={f.year_level} onChange={set('year_level')}>
                  <option value="">Select year level</option>
                  {YEAR_LEVELS.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </Field>
              <Field label="Section" error={errors.section}>
                <input type="text" value={f.section} onChange={set('section')} placeholder="e.g. BSCS 2B" />
              </Field>
            </div>
            <button type="button" className="btn btn-primary full" style={{ marginTop: 18 }} onClick={goToStep2}>
              Continue
            </button>
            <div className="auth-switch" style={{ marginTop: 14 }}>
              Already have an account?{' '}
              <button type="button" onClick={switchToSignIn}>Sign in</button>
            </div>
          </div>
        )}

        {/* STEP 2 — Credentials & Agreement */}
        {regStep === 2 && (
          <form className="auth-form" onSubmit={submit}>
            <Field label="School email" error={errors.email}>
              <input type="email" value={f.email} onChange={set('email')} placeholder="student@school.edu.ph" autoComplete="username" autoFocus />
            </Field>
            <div className="form-grid">
              <Field label="Password" error={errors.password} hint="At least 8 characters">
                <PasswordInput value={f.password} onChange={set('password')} autoComplete="new-password" placeholder="••••••••" />
              </Field>
              <Field label="Confirm password" error={errors.confirm}>
                <PasswordInput value={f.confirm} onChange={set('confirm')} autoComplete="new-password" placeholder="••••••••" />
              </Field>
            </div>
            <label className="checkbox-field">
              <input type="checkbox" checked={f.agree_terms} onChange={(e) => setF({ ...f, agree_terms: e.target.checked })} />
              <span>
                <strong>I agree to the Terms of Service and Privacy Policy</strong>
                <small>Required to create your CodeRoom account.</small>
              </span>
            </label>
            {errors.agree_terms && (
              <div className="form-message error" style={{ marginTop: 6 }}>
                <Icon name="warning" size={14} /> {errors.agree_terms}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
              <button type="button" className="btn btn-secondary" onClick={() => { setErrors({}); setError(''); setRegStep(1); }}>
                Back
              </button>
              <button className="btn btn-primary full" disabled={busy || !f.agree_terms}>
                {busy ? 'Creating account…' : 'Create account'}
              </button>
            </div>
            <div className="auth-switch" style={{ marginTop: 14 }}>
              Already have an account?{' '}
              <button type="button" onClick={switchToSignIn}>Sign in</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// Screen 3: Verify 6-Digit Email OTP
export function VerifyEmail({ email, initialDevOtp, onAuthed, switchToSignIn, onClose }) {
  const [code, setCode] = useState('');
  const [devOtp, setDevOtp] = useState(initialDevOtp || null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const trimmed = code.replace(/\D/g, '');
    if (trimmed.length !== 6) {
      return setError('Please enter the 6-digit verification code.');
    }
    setBusy(true);
    try {
      const res = await api.verifyEmail(email, trimmed);
      onAuthed(res.user || res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError('');
    setNotice('');
    setResending(true);
    try {
      const res = await api.resendOtp(email, 'verify_email');
      if (res.dev_otp_hint) setDevOtp(res.dev_otp_hint);
      setNotice('A fresh 6-digit code has been sent.');
    } catch (err) {
      setError(err.message);
    } finally {
      setResending(false);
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
          <h1>Check your email</h1>
          <p>Enter the 6-digit verification code sent to <strong>{email}</strong>.</p>
        </div>
        {devOtp && (
          <div style={{ background: 'var(--indigo-soft)', color: 'var(--indigo)', padding: '9px 12px', borderRadius: 7, fontSize: 11, marginBottom: 10 }}>
            <strong>Local / Lab Dev Mode:</strong> Your 6-digit OTP is <code style={{ fontWeight: 700, fontSize: 13 }}>{devOtp}</code>
          </div>
        )}
        {notice && (
          <div className="form-message success" style={{ marginBottom: 10 }}>{notice}</div>
        )}
        <form className="auth-form" onSubmit={submit}>
          <Alert>{error}</Alert>
          <Field label="6-Digit OTP Code" hint="Expires in 10 minutes">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="123456"
              autoFocus
              style={{ fontSize: 18, letterSpacing: '0.28em', textAlign: 'center', fontWeight: 700 }}
            />
          </Field>
          <button className="btn btn-primary full" disabled={busy}>
            {busy ? 'Verifying…' : 'Verify & continue'}
          </button>
        </form>
        <div className="auth-switch" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14 }}>
          <button type="button" onClick={resend} disabled={resending}>
            {resending ? 'Sending…' : 'Resend 6-digit code'}
          </button>
          <button type="button" onClick={switchToSignIn}>
            Back to sign in
          </button>
        </div>
      </div>
    </div>
  );
}

// Screen 4: Forgot & Reset Password (2-Step with 6-Digit OTP)
export function ForgotPassword({ switchToSignIn, onResetSuccess, onClose }) {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [devOtp, setDevOtp] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const requestCode = async (e) => {
    e.preventDefault();
    setError('');
    if (!EMAIL_RE.test(email.trim())) {
      return setError('Enter your registered institutional email address.');
    }
    setBusy(true);
    try {
      const res = await api.forgotPassword(email.trim().toLowerCase(), studentNumber.trim().toUpperCase());
      setDevOtp(res.dev_otp_hint || null);
      setStep(2);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const resetNow = async (e) => {
    e.preventDefault();
    setError('');
    const cleanCode = code.replace(/\D/g, '');
    if (cleanCode.length !== 6) return setError('Enter the 6-digit reset code.');
    if (newPassword.length < 8) return setError('New password must be at least 8 characters.');
    if (newPassword !== confirmPassword) return setError('Passwords do not match.');

    setBusy(true);
    try {
      await api.resetPassword(email.trim().toLowerCase(), cleanCode, newPassword);
      onResetSuccess('Password reset complete! Sign in with your new password.');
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
          <h1>{step === 1 ? 'Reset your password' : 'Enter the reset code'}</h1>
          <p>
            {step === 1
              ? 'Enter your institutional email and Student ID to receive a 6-digit password reset code.'
              : `Enter the 6-digit reset code sent to ${email} and choose a new password.`}
          </p>
        </div>

        {step === 1 ? (
          <form className="auth-form" onSubmit={requestCode}>
            <Alert>{error}</Alert>
            <Field label="Registered School email">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. student@school.edu.ph"
                autoFocus
              />
            </Field>
            <Field label="Student number" hint="Required for student accounts">
              <input
                type="text"
                value={studentNumber}
                onChange={(e) => setStudentNumber(e.target.value)}
                placeholder="e.g. 2023-01001"
              />
            </Field>
            <button className="btn btn-primary full" disabled={busy}>
              {busy ? 'Sending reset code…' : 'Send 6-digit reset code'}
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={resetNow}>
            {devOtp && (
              <div style={{ background: 'var(--indigo-soft)', color: 'var(--indigo)', padding: '9px 12px', borderRadius: 7, fontSize: 11, marginBottom: 10 }}>
                <strong>Local / Lab Dev Mode:</strong> Reset OTP is <code style={{ fontWeight: 700, fontSize: 13 }}>{devOtp}</code>
              </div>
            )}
            <Alert>{error}</Alert>
            <Field label="6-Digit Reset Code">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                autoFocus
                style={{ fontSize: 18, letterSpacing: '0.28em', textAlign: 'center', fontWeight: 700 }}
              />
            </Field>
            <Field label="New password" hint="At least 8 characters">
              <PasswordInput
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>
            <Field label="Confirm new password">
              <PasswordInput
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>
            <button className="btn btn-primary full" disabled={busy}>
              {busy ? 'Resetting password…' : 'Reset password'}
            </button>
          </form>
        )}

        <div className="auth-switch">
          Remembered your password?{' '}
          <button type="button" onClick={switchToSignIn}>Back to sign in</button>
        </div>
      </div>
    </div>
  );
}
