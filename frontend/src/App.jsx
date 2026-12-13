import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import {
  Loading, fullName, Modal, Alert, Field, Icon, PageHead, ConfirmProvider, useConfirm, leaveGuard, PasswordInput,
} from './components.jsx';
import { SignIn, SignUp, VerifyEmail, ForgotPassword } from './screens/Auth.jsx';
import { Landing } from './screens/Landing.jsx';

// Each role's screens load separately, so visitors never download the editor or admin pages.
const lazyNamed = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const loadStudent = () => import('./screens/Student.jsx');
const loadProfessor = () => import('./screens/Professor.jsx');
const loadAdmin = () => import('./screens/Admin.jsx');
const StudentDashboard = lazyNamed(loadStudent, 'StudentDashboard');
const StudentArchived = lazyNamed(loadStudent, 'StudentArchived');
const StudentTodo = lazyNamed(loadStudent, 'StudentTodo');
const StudentRoomView = lazyNamed(loadStudent, 'StudentRoomView');
const ChallengeEditor = lazyNamed(loadStudent, 'ChallengeEditor');
const ResultView = lazyNamed(loadStudent, 'ResultView');
const ProfDashboard = lazyNamed(loadProfessor, 'ProfDashboard');
const ProfRoomView = lazyNamed(loadProfessor, 'ProfRoomView');
const CreateChallenge = lazyNamed(loadProfessor, 'CreateChallenge');
const SubmissionsList = lazyNamed(loadProfessor, 'SubmissionsList');
const ReviewScreen = lazyNamed(loadProfessor, 'ReviewScreen');
const ProfArchived = lazyNamed(loadProfessor, 'ProfArchived');
const AdminOverview = lazyNamed(loadAdmin, 'AdminOverview');
const ManageUsers = lazyNamed(loadAdmin, 'ManageUsers');
const AddProfessorScreen = lazyNamed(loadAdmin, 'AddProfessorScreen');
const SchoolSubscriptions = lazyNamed(loadAdmin, 'SchoolSubscriptions');

// URL segment -> [screen, name of the id in the URL]. "#/class/4/people" opens the class with tab "people".
const ROUTES = {
  student: {
    home: ['student-dashboard'],
    todo: ['todo'],
    archived: ['archived'],
    settings: ['settings'],
    class: ['student-room', 'roomId'],
    challenge: ['editor', 'challengeId'],
    result: ['result', 'submissionId'],
  },
  professor: {
    home: ['prof-dashboard'],
    submissions: ['submissions'],
    archived: ['archived'],
    settings: ['settings'],
    class: ['prof-room', 'roomId'],
    'new-challenge': ['create-challenge', 'roomId'],
    'edit-challenge': ['edit-challenge', 'challengeId'],
    review: ['review', 'submissionId'],
  },
  admin: {
    home: ['admin-overview'],
    schools: ['subscriptions'],
    users: ['admin-users'],
    'new-professor': ['add-professor'],
    settings: ['settings'],
  },
};

const NAV = {
  student: [
    ['student-dashboard', 'Classes', 'home'],
    ['todo', 'To-do', 'todo'],
    ['archived', 'Archived classes', 'archive'],
    ['settings', 'Settings', 'settings'],
  ],
  professor: [
    ['prof-dashboard', 'Classes', 'home'],
    ['submissions', 'Submissions', 'file'],
    ['archived', 'Archived classes', 'archive'],
    ['settings', 'Settings', 'settings'],
  ],
  admin: [
    ['admin-overview', 'Overview', 'grid'],
    ['admin-users', 'People', 'users'],
    ['subscriptions', 'Schools', 'building'],
    ['settings', 'Settings', 'settings'],
  ],
};

const PARENT = { editor: 'todo', result: 'todo', review: 'submissions', 'add-professor': 'admin-users' };

const roleOf = (u) => (u?.is_admin ? 'admin' : u?.role === 'professor' ? 'professor' : 'student');

function hashFor(role, name, params = {}) {
  const hit = Object.entries(ROUTES[role]).find(([, [screen]]) => screen === name);
  if (!hit) return '#/home';
  const [segment, [, idKey]] = hit;
  return ['#', segment, idKey && params[idKey], params.tab].filter(Boolean).join('/');
}

function viewFrom(role, hash) {
  const [, segment = 'home', a, b] = hash.split('/');
  const route = ROUTES[role][segment];
  if (!route || (route[1] && !/^\d+$/.test(a || ''))) return { name: ROUTES[role].home[0], params: {} };
  return { name: route[0], params: route[1] ? { [route[1]]: Number(a), tab: b } : {} };
}

const store = {
  get: (key, fallback = '') => { try { return window.localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
  set: (key, value) => { try { window.localStorage.setItem(key, value); } catch { /* storage unavailable */ } },
};

const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);

function AppInner() {
  const askConfirm = useConfirm();
  const [user, setUser] = useState(undefined);
  const [authView, setAuthView] = useState('signin');
  const [authOpen, setAuthOpen] = useState(() => ['#signup', '#signin'].includes(window.location.hash));
  const [pendingEmail, setPendingEmail] = useState('');
  const [pendingDevOtp, setPendingDevOtp] = useState(null);
  const [authFlash, setAuthFlash] = useState('');
  const [hash, setHash] = useState(window.location.hash);
  const [term, setTerm] = useState(null);
  const [editingTerm, setEditingTerm] = useState(false);
  const [rooms, setRooms] = useState([]);
  const [collapsed, setCollapsed] = useState(() => store.get('coderoom.sidebarCollapsed') === '1');
  const [navOpen, setNavOpen] = useState(false);
  const [avatarColor, setAvatarColor] = useState(() => store.get('coderoom.avatarColor'));
  const [editorSettings, setEditorSettings] = useState(loadSettings);
  const role = roleOf(user);
  const roleRef = useRef(role);
  roleRef.current = role;

  useEffect(() => {
    const onHash = () => {
      const next = window.location.hash;
      if (next === '#signup' || next === '#signin') {
        setAuthView(next.slice(1));
        setAuthOpen(true);
      }
      setHash(next);
      setNavOpen(false);
      window.scrollTo(0, 0);
    };
    if (window.location.hash === '#signup') setAuthView('signup');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const reloadTerm = useCallback(() => { api.academicTerm().then(setTerm).catch(() => {}); }, []);
  const reloadRooms = useCallback(() => {
    api.rooms()
      .then((res) => setRooms(list(res, 'rooms').filter((r) => !Number(r.is_archived))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    window.addEventListener('coderoom:rooms-changed', reloadRooms);
    return () => window.removeEventListener('coderoom:rooms-changed', reloadRooms);
  }, [reloadRooms]);

  const start = useCallback((u) => {
    setUser(u);
    reloadTerm();
    reloadRooms();
  }, [reloadTerm, reloadRooms]);

  useEffect(() => {
    api.me().then((res) => start(res.user || res)).catch(() => setUser(null));
  }, [start]);

  const go = useCallback(async (name, params = {}, { replace = false } = {}) => {
    if (leaveGuard.message) {
      const ok = await askConfirm({ title: 'Leave without saving?', message: leaveGuard.message, confirmLabel: 'Leave', cancelLabel: 'Stay', tone: 'danger' });
      if (!ok) return;
      leaveGuard.message = '';
    }
    const next = hashFor(roleRef.current, name, params);
    if (replace) window.location.replace(next);
    else window.location.hash = next;
  }, [askConfirm]);

  const logout = async () => {
    const ok = await askConfirm({ title: 'Sign out?', message: leaveGuard.message || 'You will need to sign in again to continue.', confirmLabel: 'Sign out' });
    if (!ok) return;
    leaveGuard.message = '';
    try { await api.logout(); } catch { /* the session may already be gone */ }
    setUser(null);
    setRooms([]);
    setAuthView('signin');
    setAuthOpen(false);
    window.location.hash = '';
  };

  if (user === undefined) return <Loading text="Opening CodeRoom…" />;

  if (!user) {
    const close = () => {
      setAuthOpen(false);
      if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
    };
    const onAuthed = (u) => {
      setAuthOpen(false);
      if (!window.location.hash.startsWith('#/')) window.location.hash = '#/home';
      start(u);
    };
    const needVerify = (email, devOtp = null) => {
      setPendingEmail(email);
      setPendingDevOtp(devOtp);
      setAuthView('verify');
    };
    return (
      <>
        <Landing onOpenAuth={(view = 'signin') => { setAuthView(view); setAuthOpen(true); }} />
        {authOpen && (
          <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
            <div className="auth-modal-dialog" role="dialog" aria-modal="true" aria-label="CodeRoom account">
              {authView === 'signin' && (
                <SignIn
                  onAuthed={onAuthed}
                  switchToSignUp={() => { setAuthFlash(''); setAuthView('signup'); }}
                  switchToForgot={() => { setAuthFlash(''); setAuthView('forgot'); }}
                  onNeedVerify={needVerify}
                  flashMessage={authFlash}
                  onClose={close}
                />
              )}
              {authView === 'signup' && <SignUp switchToSignIn={() => setAuthView('signin')} onNeedVerify={needVerify} onClose={close} />}
              {authView === 'verify' && (
                <VerifyEmail email={pendingEmail} initialDevOtp={pendingDevOtp} onAuthed={onAuthed} switchToSignIn={() => setAuthView('signin')} onClose={close} />
              )}
              {authView === 'forgot' && (
                <ForgotPassword
                  switchToSignIn={() => setAuthView('signin')}
                  onResetSuccess={(msg) => { setAuthFlash(msg); setAuthView('signin'); }}
                  onClose={close}
                />
              )}
            </div>
          </div>
        )}
      </>
    );
  }

  const view = viewFrom(role, hash);
  const p = view.params;
  const props = { user, go, editorSettings };
  const initials = `${user.first_name?.[0] || ''}${user.last_name?.[0] || ''}`.toUpperCase();
  const updateSettings = (next) => { setEditorSettings(next); store.set(SETTINGS_KEY, JSON.stringify(next)); };

  const screens = {
    'student-dashboard': () => <StudentDashboard {...props} />,
    'student-room': () => <StudentRoomView {...props} roomId={p.roomId} tab={p.tab} />,
    editor: () => <ChallengeEditor {...props} challengeId={p.challengeId} onSettingsChange={updateSettings} />,
    result: () => <ResultView {...props} submissionId={p.submissionId} />,
    todo: () => <StudentTodo {...props} />,
    'prof-dashboard': () => <ProfDashboard {...props} term={term} />,
    'prof-room': () => <ProfRoomView {...props} roomId={p.roomId} tab={p.tab} />,
    'create-challenge': () => <CreateChallenge {...props} roomId={p.roomId} />,
    'edit-challenge': () => <CreateChallenge {...props} challengeId={p.challengeId} />,
    submissions: () => <SubmissionsList {...props} />,
    review: () => <ReviewScreen {...props} submissionId={p.submissionId} />,
    'admin-overview': () => <AdminOverview {...props} />,
    'admin-users': () => <ManageUsers {...props} />,
    'add-professor': () => <AddProfessorScreen {...props} />,
    subscriptions: () => <SchoolSubscriptions {...props} />,
    archived: () => (role === 'professor' ? <ProfArchived {...props} /> : <StudentArchived {...props} />),
    settings: () => (
      <SettingsScreen
        user={user}
        role={role}
        avatarColor={avatarColor}
        onAvatarColor={(c) => { setAvatarColor(c); store.set('coderoom.avatarColor', c); }}
        onProfileSaved={(patch) => setUser((u) => ({ ...u, ...patch }))}
        settings={editorSettings}
        onSettingsChange={updateSettings}
      />
    ),
  };
  const screen = (
    <Suspense fallback={<Loading />}>
      <div key={`${view.name}-${p.roomId || ''}-${p.challengeId || ''}-${p.submissionId || ''}`}>{screens[view.name]()}</div>
    </Suspense>
  );

  // The coding workspace takes the whole window.
  if (view.name === 'editor') return screen;

  const active = PARENT[view.name] || view.name;
  const roomScreen = role === 'professor' ? 'prof-room' : 'student-room';
  const termLabel = term ? `${term.active_semester}, ${term.active_school_year}` : '';
  const currentRoom = rooms.find((r) => Number(r.room_id) === Number(p.roomId));
  const currentLabel = currentRoom?.name || NAV[role].find(([name]) => name === active)?.[1] || 'CodeRoom';
  const roleLabel = { admin: 'Administration', professor: 'Teaching workspace', student: 'Student workspace' }[role];
  const toggleNav = () => setCollapsed((c) => { store.set('coderoom.sidebarCollapsed', c ? '0' : '1'); return !c; });

  return (
    <div className={`app-shell${collapsed ? ' collapsed' : ''}${navOpen ? ' nav-open' : ''}`}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className="sidebar">
        <button type="button" className="brand" onClick={() => go(ROUTES[role].home[0])} aria-label="CodeRoom, go to start">
          <i>&lt;/&gt;</i><span>CodeRoom</span>
        </button>
        <nav aria-label="Main">
          {NAV[role].map(([name, label, icon]) => (
            <button key={name} type="button" className={active === name ? 'active' : ''} aria-current={active === name ? 'page' : undefined} onClick={() => go(name)} title={collapsed ? label : undefined}>
              <Icon name={icon} size={18} /><span className="label">{label}</span>
            </button>
          ))}
          {role !== 'admin' && rooms.length > 0 && <p>{role === 'professor' ? 'Teaching' : 'Enrolled'}</p>}
          {role !== 'admin' && rooms.map((r) => (
            <button
              key={r.room_id}
              type="button"
              className={`room-link${view.name === roomScreen && p.roomId === Number(r.room_id) ? ' active' : ''}`}
              onClick={() => go(roomScreen, { roomId: r.room_id })}
            >
              <span>{r.name}</span>
              <small>{[r.subject_code, r.section].filter(Boolean).join(' · ')}</small>
            </button>
          ))}
        </nav>
        <div className="sidebar-user">
          <span className="avatar" style={avatarColor ? { background: avatarColor, color: '#fff' } : undefined}>{initials}</span>
          <div>
            <strong>{fullName(user)}</strong>
            <small>{{ admin: 'Administrator', professor: 'Professor', student: 'Student' }[role]}</small>
          </div>
          <button type="button" className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out"><Icon name="logout" size={17} /></button>
        </div>
      </aside>
      {navOpen && <button type="button" className="nav-scrim" aria-label="Close menu" onClick={() => setNavOpen(false)} />}

      <div>
        <header className="topbar">
          <button type="button" className="icon-btn only-mobile" aria-label="Open menu" onClick={() => setNavOpen(true)}><Icon name="menu" size={20} /></button>
          <button type="button" className="icon-btn not-mobile" aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} onClick={toggleNav}><Icon name="menu" size={18} /></button>
          <div className="topbar-context">
            <small>{roleLabel}</small>
            <strong>{currentLabel}</strong>
          </div>
          {termLabel && (role === 'student'
            ? <span className="term-badge">{termLabel}</span>
            : <button type="button" className="term-badge" onClick={() => setEditingTerm(true)} title="Change the school term">{termLabel}</button>)}
        </header>
        <main className="main-content" id="main-content" tabIndex={-1}>{screen}</main>
      </div>

      {editingTerm && (
        <TermModal currentTerm={term} onClose={() => setEditingTerm(false)} onSaved={() => { setEditingTerm(false); reloadTerm(); }} />
      )}
    </div>
  );
}

const AVATAR_COLORS = ['#4f46e5', '#4038c9', '#16805b', '#a66108', '#6d5bd0', '#2e6f8e', '#465166'];
const SETTINGS_KEY = 'coderoom.settings';
const DEFAULT_SETTINGS = { editorFontSize: 14, tabSize: 4, editorTheme: 'light' };

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(store.get(SETTINGS_KEY, '{}')) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function SettingsScreen({ user, role, avatarColor, onAvatarColor, onProfileSaved, settings, onSettingsChange }) {
  const [first, setFirst] = useState(user.first_name || '');
  const [last, setLast] = useState(user.last_name || '');
  const [notice, setNotice] = useState(null);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const color = avatarColor || AVATAR_COLORS[0];
  const update = (key, value) => onSettingsChange({ ...settings, [key]: value });

  const saveProfile = async (e) => {
    e.preventDefault();
    const patch = { first_name: first.trim(), last_name: last.trim() };
    if (!patch.first_name || !patch.last_name) return setNotice(['error', 'First and last name are required.']);
    try {
      await api.updateSettings(patch);
      onProfileSaved(patch);
      setNotice(['success', 'Profile saved.']);
    } catch (err) {
      setNotice(['error', err.message]);
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    if (pw.next.length < 8) return setNotice(['error', 'The new password needs at least 8 characters.']);
    if (pw.next !== pw.confirm) return setNotice(['error', 'The new passwords do not match.']);
    try {
      await api.changePassword(pw.current, pw.next);
      setPw({ current: '', next: '', confirm: '' });
      setNotice(['success', 'Password changed.']);
    } catch (err) {
      setNotice(['error', err.message]);
    }
  };

  return (
    <>
      <PageHead title="Settings" />
      {notice && <Alert kind={notice[0]}>{notice[1]}</Alert>}
      <div className="stack" style={{ maxWidth: 720 }}>
        <form className="panel" onSubmit={saveProfile}>
          <div className="section-head"><h2>Profile</h2></div>
          <div className="panel-body">
            <div className="row wrap" style={{ marginBottom: 18, gap: 16 }}>
              <span className="avatar xl" style={{ background: color }}>{`${first[0] || ''}${last[0] || ''}`.toUpperCase()}</span>
              <div className="avatar-swatches" role="radiogroup" aria-label="Avatar colour">
                {AVATAR_COLORS.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={`Colour ${i + 1}`} className={`swatch${color === c ? ' selected' : ''}`} style={{ background: c }} onClick={() => onAvatarColor(c)} />
                ))}
              </div>
            </div>
            <div className="form-grid">
              <Field label="First name"><input value={first} onChange={(e) => setFirst(e.target.value)} /></Field>
              <Field label="Last name"><input value={last} onChange={(e) => setLast(e.target.value)} /></Field>
            </div>
            <p className="muted">
              {[user.email, role === 'student' && user.program, role === 'student' && user.section].filter(Boolean).join(' · ')}
              {role === 'student' && '. Ask an administrator to correct your section or email.'}
            </p>
            <div className="form-actions"><button className="btn btn-primary">Save profile</button></div>
          </div>
        </form>

        {role !== 'admin' && (
          <section className="panel">
            <div className="section-head"><h2>Code editor</h2></div>
            <div className="panel-body">
              <label className="setting-row">Font size
                <select value={settings.editorFontSize} onChange={(e) => update('editorFontSize', Number(e.target.value))}>
                  {[12, 14, 16, 18, 20].map((n) => <option key={n} value={n}>{n} px</option>)}
                </select>
              </label>
              <label className="setting-row">Indent with
                <select value={settings.tabSize} onChange={(e) => update('tabSize', Number(e.target.value))}>
                  {[2, 4, 8].map((n) => <option key={n} value={n}>{n} spaces</option>)}
                </select>
              </label>
              <label className="setting-row">Colours
                <select value={settings.editorTheme} onChange={(e) => update('editorTheme', e.target.value)}>
                  <option value="light">Light</option><option value="dark">Dark</option>
                </select>
              </label>
            </div>
          </section>
        )}

        <form className="panel" onSubmit={savePassword}>
          <div className="section-head"><h2>Password</h2></div>
          <div className="panel-body">
            <Field label="Current password"><PasswordInput autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></Field>
            <div className="form-grid">
              <Field label="New password" hint="At least 8 characters"><PasswordInput autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></Field>
              <Field label="Repeat new password"><PasswordInput autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required /></Field>
            </div>
            <div className="form-actions"><button className="btn btn-primary">Change password</button></div>
          </div>
        </form>
      </div>
    </>
  );
}

function TermModal({ currentTerm, onClose, onSaved }) {
  const [mode, setMode] = useState(currentTerm?.mode || 'auto');
  const [schoolYear, setSchoolYear] = useState(currentTerm?.active_school_year || '2026-2027');
  const [semester, setSemester] = useState(currentTerm?.active_semester || '1st Semester');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const syList = currentTerm?.available_school_years || ['2025-2026', '2026-2027', '2027-2028'];
  const semList = ['1st Semester', '2nd Semester', 'Summer'];

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.updateAcademicTerm({ term_mode: mode, school_year: schoolYear, semester });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="School term" subtitle="New classes use this school year and semester." onClose={onClose}>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>

        <label className="check-row">
          <input type="radio" name="term-mode" checked={mode === 'auto'} onChange={() => setMode('auto')} />
          <span>Follow the calendar<small>{currentTerm?.auto_school_year}, {currentTerm?.auto_semester}</small></span>
        </label>
        <label className="check-row">
          <input type="radio" name="term-mode" checked={mode === 'manual'} onChange={() => setMode('manual')} />
          <span>Choose a term</span>
        </label>
        {mode === 'manual' && (
          <div className="form-grid">
            <Field label="School year">
              <select value={schoolYear} onChange={(e) => setSchoolYear(e.target.value)}>
                {syList.map((sy) => <option key={sy}>{sy}</option>)}
              </select>
            </Field>
            <Field label="Semester">
              <select value={semester} onChange={(e) => setSemester(e.target.value)}>
                {semList.map((x) => <option key={x}>{x}</option>)}
              </select>
            </Field>
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save term'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function App() {
  return (
    <ConfirmProvider>
      <AppInner />
    </ConfirmProvider>
  );
}
