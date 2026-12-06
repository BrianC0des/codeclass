import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from './api.js';
import {
  Loading, fullName, Modal, Alert, Field, Icon, Empty, PageHead, useLoad, ConfirmProvider, useConfirm,
} from './components.jsx';
import { SignIn, SignUp, VerifyEmail, ForgotPassword } from './screens/Auth.jsx';
import { Landing } from './screens/Landing.jsx';

// Role workspaces are code-split: visitors on Landing / auth never download CodeMirror or the
// professor / admin dashboards. All lazy components from one barrel share a single chunk.
const lazyNamed = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const loadStudent = () => import('./screens/Student.jsx');
const loadProfessor = () => import('./screens/Professor.jsx');
const loadAdmin = () => import('./screens/Admin.jsx');
const StudentDashboard = lazyNamed(loadStudent, 'StudentDashboard');
const StudentRooms = lazyNamed(loadStudent, 'StudentRooms');
const StudentRoomView = lazyNamed(loadStudent, 'StudentRoomView');
const ChallengeEditor = lazyNamed(loadStudent, 'ChallengeEditor');
const ResultView = lazyNamed(loadStudent, 'ResultView');
const StudentTodo = lazyNamed(loadStudent, 'StudentTodo');
const StudentArchived = lazyNamed(loadStudent, 'StudentArchived');
const ProfDashboard = lazyNamed(loadProfessor, 'ProfDashboard');
const ProfRooms = lazyNamed(loadProfessor, 'ProfRooms');
const ProfRoomView = lazyNamed(loadProfessor, 'ProfRoomView');
const CreateChallenge = lazyNamed(loadProfessor, 'CreateChallenge');
const SubmissionsList = lazyNamed(loadProfessor, 'SubmissionsList');
const ReviewScreen = lazyNamed(loadProfessor, 'ReviewScreen');
const ProfArchived = lazyNamed(loadProfessor, 'ProfArchived');
const AdminOverview = lazyNamed(loadAdmin, 'AdminOverview');
const ManageUsers = lazyNamed(loadAdmin, 'ManageUsers');
const AddProfessorScreen = lazyNamed(loadAdmin, 'AddProfessorScreen');
const SchoolSubscriptions = lazyNamed(loadAdmin, 'SchoolSubscriptions');

// Streamlined navigation: Home replaces the old Dashboard / My rooms split.
// The enrolled / teaching room quick-jump list is rendered separately in the sidebar.
const NAV_TOP = {
  student: [
    { label: 'Home', page: 'student-dashboard', icon: 'home' },
    { label: 'To-do', page: 'todo', icon: 'todo' },
  ],
  professor: [
    { label: 'Home', page: 'prof-dashboard', icon: 'home' },
    { label: 'Submissions', page: 'submissions', icon: 'file' },
  ],
  admin: [
    { label: 'Overview', page: 'admin-overview', icon: 'grid' },
    { label: 'School Subscriptions', page: 'subscriptions', icon: 'building' },
    { label: 'Manage Users', page: 'admin-users', icon: 'users' },
  ],
};

const NAV_BOTTOM = {
  student: [
    { label: 'Archived classes', page: 'archived', icon: 'archive' },
    { label: 'Settings', page: 'settings', icon: 'settings' },
  ],
  professor: [
    { label: 'Archived classes', page: 'archived', icon: 'archive' },
    { label: 'Settings', page: 'settings', icon: 'settings' },
  ],
  admin: [
    { label: 'Settings', page: 'settings', icon: 'settings' },
  ],
};

function homeFor(role) {
  if (role === 'admin') return 'admin-overview';
  return role === 'professor' ? 'prof-dashboard' : 'student-dashboard';
}

const PARENT = {
  'student-rooms': 'student-dashboard',
  'student-room': 'student-dashboard',
  editor: 'todo',
  result: 'todo',
  'prof-rooms': 'prof-dashboard',
  'prof-room': 'prof-dashboard',
  'create-challenge': 'prof-dashboard',
  review: 'submissions',
  'add-professor': 'admin-users',
};

const PAGE_LABEL = {
  'admin-overview': 'Overview',
  'admin-users': 'Manage users',
  'add-professor': 'Add professor',
  'prof-dashboard': 'Dashboard',
  'prof-rooms': 'Rooms',
  'student-dashboard': 'Dashboard',
  'student-rooms': 'My rooms',
  todo: 'To-do',
  archived: 'Archived classes',
  settings: 'Settings',
  subscriptions: 'School Subscriptions',
  submissions: 'Submissions',
  'student-room': 'Room details',
  'prof-room': 'Room management',
  editor: 'Code lab',
  result: 'Submission result',
  'create-challenge': 'Create challenge',
  review: 'Submission review',
};

const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);

function AppInner() {
  const askConfirm = useConfirm();
  const [user, setUser] = useState(undefined);
  const [authView, setAuthView] = useState(() => (window.location.hash === '#signup' ? 'signup' : 'signin'));
  const [authModalOpen, setAuthModalOpen] = useState(() => window.location.hash === '#signup' || window.location.hash === '#signin');
  const [pendingEmail, setPendingEmail] = useState('');
  const [pendingDevOtp, setPendingDevOtp] = useState(null);
  const [authFlash, setAuthFlash] = useState('');
  const [view, setView] = useState({ name: '', params: {} });
  const [termData, setTermData] = useState(null);
  const [editingTerm, setEditingTerm] = useState(false);
  const [prototypeRole, setPrototypeRole] = useState(null);
  const [sidebarRooms, setSidebarRooms] = useState([]);
  const [roomsCollapsed, setRoomsCollapsed] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem('coderoom.sidebarCollapsed') === '1'; } catch { return false; }
  });
  const [avatarColor, setAvatarColor] = useState(() => {
    try { return window.localStorage.getItem('coderoom.avatarColor') || ''; } catch { return ''; }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try { window.localStorage.setItem('coderoom.sidebarCollapsed', next ? '1' : '0'); } catch { /* storage unavailable */ }
      return next;
    });
  };

  const changeAvatarColor = (color) => {
    setAvatarColor(color);
    try { window.localStorage.setItem('coderoom.avatarColor', color); } catch { /* storage unavailable */ }
  };

  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === '#signup') {
        setAuthView('signup');
        setAuthModalOpen(true);
      } else if (window.location.hash === '#signin') {
        setAuthView('signin');
        setAuthModalOpen(true);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const reloadTerm = useCallback(() => {
    api.academicTerm().then(setTermData).catch(() => {});
  }, []);

  const reloadRooms = useCallback(() => {
    api.rooms()
      .then((res) => setSidebarRooms(
        list(res, 'rooms').filter((r) => !(Number(r?.is_archived) === 1 || r?.is_archived === true)),
      ))
      .catch(() => {});
  }, []);

  // Keep the sidebar room list in sync after join / leave / archive / delete.
  useEffect(() => {
    window.addEventListener('coderoom:rooms-changed', reloadRooms);
    return () => window.removeEventListener('coderoom:rooms-changed', reloadRooms);
  }, [reloadRooms]);

  const go = useCallback((name, params = {}) => {
    setView({ name, params });
    window.scrollTo(0, 0);
  }, []);

  // Opens the code editor for a challenge. Fetches full details first when the
  // list payload lacks test cases / starter code, so "Solve Now" always opens cleanly.
  const handleOpenChallenge = useCallback(async (challenge) => {
    const id = challenge?.challenge_id ?? challenge?.id;
    if (id == null) return;
    const loaded = challenge && (challenge.test_cases || challenge.starter_code !== undefined);
    if (!loaded) {
      try { await api.challenge(id); } catch (err) { console.warn('Challenge preload failed:', err); }
    }
    go('editor', { challengeId: id });
  }, [go]);

  useEffect(() => {
    api.me()
      .then((res) => {
        const u = res.user || res;
        setUser(u);
        const userRole = u.is_admin ? 'admin' : u.role === 'professor' ? 'professor' : 'student';
        setPrototypeRole(userRole);
        go(homeFor(userRole));
        reloadTerm();
        reloadRooms();
      })
      .catch(() => setUser(null));
  }, [go, reloadTerm, reloadRooms]);

  const onAuthed = (u) => {
    setUser(u);
    const userRole = u.is_admin ? 'admin' : u.role === 'professor' ? 'professor' : 'student';
    setPrototypeRole(userRole);
    go(homeFor(userRole));
    reloadTerm();
    reloadRooms();
  };

  const logout = async () => {
    try { await api.logout(); } catch { /* session */ }
    setUser(null);
    setAuthView('signin');
    setAuthModalOpen(false);
  };

  const requestLogout = async () => {
    const ok = await askConfirm({
      title: 'Sign out?',
      message: 'You will need to sign in again to continue.',
      confirmLabel: 'Sign out',
    });
    if (ok) logout();
  };

  // FIX 1: handleRoleChange is async and switches session role on backend
  const handleRoleChange = async (nextRole) => {
    try {
      const res = await api.switchPrototypeRole(nextRole);
      if (res?.user) {
        setUser(res.user);
      }
    } catch (err) {
      console.warn('Prototype role switch server response:', err);
    }
    setPrototypeRole(nextRole);
    go(homeFor(nextRole));
    reloadRooms();
  };

  if (user === undefined) return <Loading text="Starting CodeRoom…" />;

  // PHASE 4: Full-bleed Landing Page with Auth Modal Overlay
  if (!user) {
    const handleNeedVerify = (email, devOtpHint = null) => {
      setPendingEmail(email);
      setPendingDevOtp(devOtpHint);
      setAuthView('verify');
      setAuthModalOpen(true);
    };

    return (
      <div className="landing-wrap">
        <Landing
          onOpenAuth={(targetView = 'signin') => {
            setAuthView(targetView);
            setAuthModalOpen(true);
          }}
          onDemoRole={async (role) => {
            try {
              const res = await api.switchPrototypeRole(role);
              if (res?.user) {
                onAuthed(res.user);
              }
            } catch (err) {
              console.warn('Demo launcher switch error:', err);
            }
          }}
        />

        <AnimatePresence>
          {authModalOpen && (
            <motion.div
              className="modal-backdrop auth-overlay-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onMouseDown={(e) => e.target === e.currentTarget && setAuthModalOpen(false)}
            >
              <motion.div
                className="auth-modal-dialog"
                initial={{ opacity: 0, y: 14, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 14, scale: 0.98 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
              >
                {authView === 'verify' && (
                  <VerifyEmail
                    email={pendingEmail}
                    initialDevOtp={pendingDevOtp}
                    onAuthed={(u) => { setAuthModalOpen(false); onAuthed(u); }}
                    switchToSignIn={() => setAuthView('signin')}
                    onClose={() => setAuthModalOpen(false)}
                  />
                )}
                {authView === 'forgot' && (
                  <ForgotPassword
                    switchToSignIn={() => setAuthView('signin')}
                    onResetSuccess={(msg) => {
                      setAuthFlash(msg);
                      setAuthView('signin');
                    }}
                    onClose={() => setAuthModalOpen(false)}
                  />
                )}
                {authView === 'signin' && (
                  <SignIn
                    onAuthed={(u) => { setAuthModalOpen(false); onAuthed(u); }}
                    switchToSignUp={() => { setAuthFlash(''); setAuthView('signup'); }}
                    switchToForgot={() => { setAuthFlash(''); setAuthView('forgot'); }}
                    onNeedVerify={handleNeedVerify}
                    flashMessage={authFlash}
                    onClose={() => setAuthModalOpen(false)}
                  />
                )}
                {authView === 'signup' && (
                  <SignUp
                    switchToSignIn={() => setAuthView('signin')}
                    onNeedVerify={handleNeedVerify}
                    onClose={() => setAuthModalOpen(false)}
                  />
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  const activeRole = prototypeRole || (user.is_admin ? 'admin' : user.role === 'professor' ? 'professor' : 'student');
  const roleLabel = activeRole === 'admin' ? 'Administrator' : activeRole === 'professor' ? 'Professor · Admin' : 'Student';
  const displayRoleLabel = activeRole === 'admin' ? 'Admin' : activeRole === 'professor' ? 'Professor' : 'Student';
  const canEditTerm = activeRole === 'admin' || activeRole === 'professor';
  const initials = `${user.first_name?.[0] || 'E'}${user.last_name?.[0] || 'T'}`.toUpperCase();
  const termYear = termData?.active_school_year || '2026-2027';
  const termSemester = termData?.active_semester || '1st Semester';
  const termSemShort = termSemester.replace(/\s*Semester/i, ' Sem');
  const navTop = NAV_TOP[activeRole] || NAV_TOP.student;
  const navBottom = NAV_BOTTOM[activeRole] || NAV_BOTTOM.student;
  const active = PARENT[view.name] || view.name;
  const currentPageLabel = PAGE_LABEL[view.name] || 'Overview';
  const roomColors = ['#10b981', '#3b82f6', '#6366f1', '#8b5cf6', '#ec4899', '#f59e0b'];

  const p = view.params;
  const props = { user, go, openChallenge: handleOpenChallenge };
  const screens = {
    'student-dashboard': <StudentDashboard {...props} />,
    'student-rooms': <StudentRooms {...props} />,
    'student-room': <StudentRoomView {...props} roomId={p.roomId} />,
    editor: <ChallengeEditor {...props} challengeId={p.challengeId} />,
    result: <ResultView {...props} submissionId={p.submissionId} />,
    'prof-dashboard': <ProfDashboard {...props} />,
    'prof-rooms': <ProfRooms {...props} />,
    'prof-room': <ProfRoomView {...props} roomId={p.roomId} />,
    'create-challenge': <CreateChallenge {...props} roomId={p.roomId} roomName={p.roomName} />,
    submissions: <SubmissionsList {...props} />,
    review: <ReviewScreen {...props} submissionId={p.submissionId} />,
    'admin-overview': <AdminOverview {...props} />,
    'admin-users': <ManageUsers {...props} />,
    'add-professor': <AddProfessorScreen {...props} />,
    subscriptions: <SchoolSubscriptions {...props} />,
    todo: <StudentTodo {...props} />,
    archived: activeRole === 'professor' ? <ProfArchived {...props} /> : <StudentArchived {...props} />,
    settings: (
      <SettingsScreen
        user={user}
        role={activeRole}
        displayRoleLabel={displayRoleLabel}
        avatarColor={avatarColor}
        onAvatarColor={changeAvatarColor}
        onProfileSaved={(patch) => setUser((u) => ({ ...u, ...patch }))}
      />
    ),
  };

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="side-brand">
          <button
            type="button"
            className="sidebar-toggle"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name="menu" size={20} />
          </button>
          <div className="brand-mark">&lt;/&gt;</div>
          <span className="brand-name">CodeRoom</span>
        </div>

        <nav>
          <p className="nav-section-label">Workspace</p>
          {navTop.map((item) => (
            <button
              key={item.page}
              className={active === item.page ? 'active' : ''}
              onClick={() => go(item.page)}
              title={item.label}
              aria-label={item.label}
            >
              <Icon name={item.icon} size={18} />
              <span className="nav-label">{item.label}</span>
            </button>
          ))}

          {/* Enrolled / Teaching quick-jump list (hidden in icon-rail mode) */}
          {activeRole !== 'admin' && !sidebarCollapsed && (
            <div className="sidebar-rooms-section">
              <button
                type="button"
                className="sidebar-rooms-header"
                onClick={() => setRoomsCollapsed(!roomsCollapsed)}
                aria-expanded={!roomsCollapsed}
              >
                <span>{activeRole === 'professor' ? 'Teaching' : 'Enrolled'}</span>
                <span className="sidebar-rooms-badge-count">{sidebarRooms.length}</span>
              </button>

              {!roomsCollapsed && sidebarRooms.length > 0 && (
                <div className="sidebar-rooms-list">
                  {sidebarRooms.map((r, idx) => {
                    const isRoomActive =
                      (view.name === 'student-room' || view.name === 'prof-room') &&
                      Number(view.params?.roomId) === Number(r.room_id);
                    const avatarBg = roomColors[idx % roomColors.length];
                    const badgeText = (r.subject_code || r.name || 'CR').substring(0, 2).toUpperCase();

                    return (
                      <button
                        key={r.room_id}
                        type="button"
                        className={`sidebar-room-item ${isRoomActive ? 'active' : ''}`}
                        onClick={() => go(activeRole === 'professor' ? 'prof-room' : 'student-room', { roomId: r.room_id })}
                        title={`${r.name} (${r.section || ''})`}
                      >
                        <span className="sidebar-room-avatar" style={{ backgroundColor: avatarBg }}>
                          {badgeText}
                        </span>
                        <div className="sidebar-room-info">
                          <span className="sidebar-room-name">{r.subject_code ? `${r.subject_code} · ${r.name}` : r.name}</span>
                          <span className="sidebar-room-sub">{[r.program, r.section].filter(Boolean).join(' · ') || r.section || 'Classroom'}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="nav-divider" />
          {navBottom.map((item) => (
            <button
              key={item.page}
              className={active === item.page ? 'active' : ''}
              onClick={() => go(item.page)}
              title={item.label}
              aria-label={item.label}
            >
              <Icon name={item.icon} size={18} />
              <span className="nav-label">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="role-switch">
          <label>Prototype view</label>
          <select value={activeRole} onChange={(e) => handleRoleChange(e.target.value)}>
            <option value="student">Student portal</option>
            <option value="professor">Professor portal</option>
            <option value="admin">Admin panel</option>
          </select>
        </div>

        <div className="sidebar-user">
          <span className="avatar" style={avatarColor ? { background: avatarColor } : undefined}>{initials}</span>
          <div className="sidebar-user-text">
            <strong>{fullName(user)}</strong>
            <small>{displayRoleLabel}</small>
          </div>
          <button onClick={requestLogout} aria-label="Sign out" title="Sign out"><Icon name="logout" size={16} /></button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="breadcrumb">
            <strong>CodeRoom Lab</strong>
            <span>/</span>
            <span>{currentPageLabel}</span>
          </div>
          <div className="top-spacer" />

          {/* Segmented Academic Term Badge: [ AY 2026-2027 | 1st Sem ] */}
          <div
            className={`term-badge ${canEditTerm ? 'editable' : ''}`}
            onClick={canEditTerm ? () => setEditingTerm(true) : undefined}
            onKeyDown={canEditTerm ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditingTerm(true); } } : undefined}
            role={canEditTerm ? 'button' : undefined}
            tabIndex={canEditTerm ? 0 : undefined}
            title={canEditTerm ? 'Click to switch active academic term' : 'Current active academic term'}
          >
            <span className="term-badge-icon"><Icon name="calendar" size={14} /></span>
            <span className="term-badge-seg">AY {termYear}</span>
            <span className="term-badge-seg term-badge-sem">{termSemShort}</span>
          </div>

          <div style={{ width: 1, height: 26, background: 'var(--line)', marginRight: 16 }} />

          <div className="profile">
            <span className="avatar large" style={avatarColor ? { background: avatarColor } : undefined}>{initials}</span>
            <div>
              <strong>{fullName(user)}</strong>
              <small>{roleLabel}</small>
            </div>
          </div>
        </header>

        <main className="main-content">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${view.name}-${JSON.stringify(view.params)}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              <Suspense fallback={<Loading text="Loading workspace..." />}>
                {screens[view.name] ?? <div className="empty-state"><h3>Page not found</h3></div>}
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <button className="floating-help" title="CodeRoom Help">?</button>

      <AnimatePresence>
        {editingTerm && (
          <AcademicTermSwitcherModal
            currentTerm={termData}
            onClose={() => setEditingTerm(false)}
            onSaved={() => { setEditingTerm(false); reloadTerm(); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

const AVATAR_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#ef4444', '#475569'];
const SETTINGS_KEY = 'coderoom.settings';
const DEFAULT_SETTINGS = {
  emailNotifications: true,
  classComments: true,
  newChallenges: true,
  returnedGrades: true,
  dueReminders: true,
  editorFontSize: 14,
  tabSize: 4,
  autoSaveDraft: true,
};

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="setting-row">
      <span className="setting-text">
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <span className="switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="switch-track" aria-hidden="true" />
      </span>
    </label>
  );
}

function SettingsScreen({ user, role, displayRoleLabel, avatarColor, onAvatarColor, onProfileSaved }) {
  const [settings, setSettings] = useState(loadSettings);
  const [first, setFirst] = useState(user.first_name || '');
  const [last, setLast] = useState(user.last_name || '');
  const [notice, setNotice] = useState({ kind: '', text: '' });
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const color = avatarColor || AVATAR_COLORS[0];
  const initials = `${first?.[0] || 'E'}${last?.[0] || 'T'}`.toUpperCase();
  const hasServerSettings = typeof api.updateSettings === 'function';

  const flash = (kind, text) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice({ kind: '', text: '' }), 3500);
  };

  const update = (key, value) => {
    const next = { ...settings, [key]: value };
    setSettings(next);
    try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    if (hasServerSettings) Promise.resolve(api.updateSettings({ settings: next })).catch(() => {});
  };

  const saveProfile = async () => {
    const patch = { first_name: first.trim(), last_name: last.trim() };
    if (!patch.first_name || !patch.last_name) {
      flash('error', 'First and last name are required.');
      return;
    }
    try {
      if (hasServerSettings) await api.updateSettings(patch);
      onProfileSaved(patch);
      flash('success', hasServerSettings ? 'Profile saved.' : 'Profile updated for this session.');
    } catch (err) {
      flash('error', err.message || 'Could not save profile.');
    }
  };

  const submitPw = async (e) => {
    e.preventDefault();
    if (pw.next.length < 8) { flash('error', 'New password must be at least 8 characters.'); return; }
    if (pw.next !== pw.confirm) { flash('error', 'New passwords do not match.'); return; }
    try {
      if (pw.current && typeof api.changePassword === 'function') {
        await api.changePassword(pw.current, pw.next);
      } else if (hasServerSettings) {
        await api.updateSettings({ password: pw.next });
      }
      setPw({ current: '', next: '', confirm: '' });
      setPwOpen(false);
      flash('success', 'Password changed.');
    } catch (err) {
      flash('error', err.message || 'Could not change password.');
    }
  };

  return (
    <>
      <PageHead title="Settings" eyebrow="Account" subtitle="Manage your profile, notifications and code editor." />
      {notice.text && <Alert kind={notice.kind === 'success' ? 'success' : 'error'}>{notice.text}</Alert>}

      <div className="settings-grid">
      <div className="settings-col">
      <section className="card settings-card">
        <h2>Profile</h2>
        <div className="settings-profile">
          <div className="settings-avatar-col">
            <span className="avatar xl" style={{ background: color }}>{initials}</span>
            <small>Change avatar color</small>
            <div className="avatar-swatches" role="radiogroup" aria-label="Avatar color">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={`Avatar color ${c}`}
                  className={`swatch ${color === c ? 'selected' : ''}`}
                  style={{ background: c }}
                  onClick={() => onAvatarColor(c)}
                />
              ))}
            </div>
          </div>
          <div className="form-grid settings-fields">
            <Field label="First name"><input value={first} onChange={(e) => setFirst(e.target.value)} /></Field>
            <Field label="Last name"><input value={last} onChange={(e) => setLast(e.target.value)} /></Field>
            <Field label="Role"><input value={displayRoleLabel} readOnly /></Field>
            {role === 'student' && (
              <>
                <Field label="Program"><input value={user.program || '—'} readOnly /></Field>
                <Field label="Section"><input value={user.section || '—'} readOnly /></Field>
              </>
            )}
            <Field label="Email"><input value={user.email || ''} readOnly /></Field>
          </div>
        </div>
        <div className="settings-actions">
          <button className="btn btn-primary" onClick={saveProfile}>Save profile</button>
          <button className="btn btn-secondary" onClick={() => setPwOpen((v) => !v)}>Change password</button>
        </div>
        {pwOpen && (
          <form className="settings-pw" onSubmit={submitPw}>
            <Field label="Current password">
              <input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            </Field>
            <Field label="New password">
              <input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            </Field>
            <Field label="Confirm new password">
              <input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
            </Field>
            <button className="btn btn-primary">Update password</button>
          </form>
        )}
      </section>
      </div>

      <div className="settings-col">
      <section className="card settings-card">
        <h2>Notifications</h2>
        <Toggle label="Allow email notifications" checked={settings.emailNotifications} onChange={(v) => update('emailNotifications', v)} />
        <Toggle label="Comments & announcements on your classes" checked={settings.classComments} onChange={(v) => update('classComments', v)} />
        <Toggle label="New coding challenges posted by instructors" checked={settings.newChallenges} onChange={(v) => update('newChallenges', v)} />
        <Toggle label="Returned grades and rubric scores from teachers" checked={settings.returnedGrades} onChange={(v) => update('returnedGrades', v)} />
        <Toggle label="Due-date reminders" hint="24 hours before the deadline" checked={settings.dueReminders} onChange={(v) => update('dueReminders', v)} />
      </section>

      <section className="card settings-card">
        <h2>Code editor &amp; lab preferences</h2>
        <div className="setting-row">
          <span className="setting-text"><strong>Editor font size</strong></span>
          <select value={settings.editorFontSize} onChange={(e) => update('editorFontSize', Number(e.target.value))}>
            {[14, 16, 18].map((n) => <option key={n} value={n}>{n}px</option>)}
          </select>
        </div>
        <div className="setting-row">
          <span className="setting-text"><strong>Tab size</strong></span>
          <select value={settings.tabSize} onChange={(e) => update('tabSize', Number(e.target.value))}>
            {[2, 4].map((n) => <option key={n} value={n}>{n} spaces</option>)}
          </select>
        </div>
        <Toggle
          label="Offline LAN auto-save draft"
          hint="Keep a local draft of your code while working in the lab"
          checked={settings.autoSaveDraft}
          onChange={(v) => update('autoSaveDraft', v)}
        />
      </section>
      </div>
      </div>
    </>
  );
}

function AcademicTermSwitcherModal({ currentTerm, onClose, onSaved }) {
  const [mode, setMode] = useState(currentTerm?.mode || 'auto');
  const [schoolYear, setSchoolYear] = useState(currentTerm?.active_school_year || '2026-2027');
  const [semester, setSemester] = useState(currentTerm?.active_semester || '1st Semester');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const syList = currentTerm?.available_school_years || ['2025-2026', '2026-2027', '2027-2028'];
  const semList = ['1st Semester', '2nd Semester', 'Summer'];

  const advanceSemester = () => {
    setMode('manual');
    if (semester === '1st Semester') {
      setSemester('2nd Semester');
    } else if (semester === '2nd Semester') {
      setSemester('Summer');
    } else {
      setSemester('1st Semester');
      const parts = schoolYear.split('-');
      if (parts.length === 2) setSchoolYear(`${Number(parts[0]) + 1}-${Number(parts[1]) + 1}`);
    }
  };

  const revertSemester = () => {
    setMode('manual');
    if (semester === 'Summer') {
      setSemester('2nd Semester');
    } else if (semester === '2nd Semester') {
      setSemester('1st Semester');
    } else {
      setSemester('Summer');
      const parts = schoolYear.split('-');
      if (parts.length === 2) setSchoolYear(`${Number(parts[0]) - 1}-${Number(parts[1]) - 1}`);
    }
  };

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
    <Modal title="Switch academic term" subtitle="Choose how CodeRoom determines the active school term." onClose={onClose}>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>

        <div className="mode-toggle" style={{ marginTop: 14 }}>
          <button type="button" className={mode === 'auto' ? 'active' : ''} onClick={() => setMode('auto')}>Automatic</button>
          <button type="button" className={mode === 'manual' ? 'active' : ''} onClick={() => setMode('manual')}>Manual override</button>
        </div>

        {mode === 'auto' ? (
          <div className="card" style={{ padding: 14, margin: '14px 0', background: '#f8fafc' }}>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink)' }}>
              <strong>Calendar Calculated:</strong><br />
              • School Year: <strong>{currentTerm?.auto_school_year || '2026-2027'}</strong><br />
              • Semester: <strong>{currentTerm?.auto_semester || '1st Semester'}</strong>
            </p>
          </div>
        ) : (
          <>
            <div className="term-steps">
              <button type="button" className="btn btn-secondary" style={{ fontSize: 11, minHeight: 32 }} onClick={revertSemester}>← Previous semester</button>
              <button type="button" className="btn btn-secondary" style={{ fontSize: 11, minHeight: 32 }} onClick={advanceSemester}>Advance to next semester →</button>
            </div>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <Field label="School year">
                <select value={schoolYear} onChange={(e) => setSchoolYear(e.target.value)}>
                  {syList.map((sy) => <option key={sy} value={sy}>{sy}</option>)}
                </select>
              </Field>
              <Field label="Semester">
                <select value={semester} onChange={(e) => setSemester(e.target.value)}>
                  {semList.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
            </div>
          </>
        )}

        <div className="form-actions" style={{ margin: '20px -22px 0', borderTop: '1px solid var(--line)' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Apply term'}</button>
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
