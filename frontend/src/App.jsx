import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from './api.js';
import { Loading, fullName, Modal, Alert, Field, Icon } from './components.jsx';
import { SignIn, SignUp } from './screens/Auth.jsx';
import {
  StudentDashboard, StudentRooms, StudentRoomView, ChallengeEditor, ResultView,
} from './screens/Student.jsx';
import {
  ProfDashboard, ProfRooms, ProfRoomView, CreateChallenge, SubmissionsList, ReviewScreen,
} from './screens/Professor.jsx';
import { AdminOverview, ManageUsers, AddProfessorScreen } from './screens/Admin.jsx';

const NAV_CONFIG = {
  student: [
    { label: 'Dashboard', page: 'student-dashboard', icon: 'grid' },
    { label: 'My rooms', page: 'student-rooms', icon: 'rooms' },
  ],
  professor: [
    { label: 'Dashboard', page: 'prof-dashboard', icon: 'grid' },
    { label: 'My rooms', page: 'prof-rooms', icon: 'rooms' },
    { label: 'Submissions', page: 'submissions', icon: 'file', badge: 7 },
  ],
  admin: [
    { label: 'Overview', page: 'admin-overview', icon: 'grid' },
    { label: 'Manage users', page: 'admin-users', icon: 'users' },
    { label: 'Add professor', page: 'add-professor', icon: 'plus' },
  ],
};

function homeFor(role) {
  if (role === 'admin') return 'admin-overview';
  return role === 'professor' ? 'prof-dashboard' : 'student-dashboard';
}

const PARENT = {
  'student-room': 'student-rooms',
  editor: 'student-rooms',
  result: 'student-rooms',
  'prof-room': 'prof-rooms',
  'create-challenge': 'prof-rooms',
  review: 'submissions',
  'add-professor': 'add-professor',
};

const PAGE_LABEL = {
  'admin-overview': 'Overview',
  'admin-users': 'Manage users',
  'add-professor': 'Add professor',
  'prof-dashboard': 'Dashboard',
  'prof-rooms': 'Rooms',
  'student-dashboard': 'Dashboard',
  'student-rooms': 'My rooms',
  submissions: 'Submissions',
  'student-room': 'Room details',
  'prof-room': 'Room management',
  editor: 'Code lab',
  result: 'Submission result',
  'create-challenge': 'Create challenge',
  review: 'Submission review',
};

export default function App() {
  const [user, setUser] = useState(undefined);
  const [authView, setAuthView] = useState(() => (window.location.hash === '#signup' ? 'signup' : 'signin'));
  const [view, setView] = useState({ name: '', params: {} });
  const [termData, setTermData] = useState(null);
  const [editingTerm, setEditingTerm] = useState(false);
  const [prototypeRole, setPrototypeRole] = useState(null);

  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === '#signup') setAuthView('signup');
      else if (window.location.hash === '#signin') setAuthView('signin');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const reloadTerm = useCallback(() => {
    api.academicTerm().then(setTermData).catch(() => {});
  }, []);

  const go = useCallback((name, params = {}) => {
    setView({ name, params });
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    api.me()
      .then((res) => {
        const u = res.user || res;
        setUser(u);
        const userRole = u.is_admin ? 'admin' : u.role === 'professor' ? 'professor' : 'student';
        setPrototypeRole(userRole);
        go(homeFor(userRole));
        reloadTerm();
      })
      .catch(() => setUser(null));
  }, [go, reloadTerm]);

  const onAuthed = (u) => {
    setUser(u);
    const userRole = u.is_admin ? 'admin' : u.role === 'professor' ? 'professor' : 'student';
    setPrototypeRole(userRole);
    go(homeFor(userRole));
    reloadTerm();
  };

  const logout = async () => {
    try { await api.logout(); } catch { /* session */ }
    setUser(null);
    setAuthView('signin');
  };

  if (user === undefined) return <Loading text="Starting CodeRoom…" />;

  if (!user) {
    return authView === 'signin'
      ? <SignIn onAuthed={onAuthed} switchToSignUp={() => setAuthView('signup')} />
      : <SignUp onAuthed={onAuthed} switchToSignIn={() => setAuthView('signin')} />;
  }

  const activeRole = prototypeRole || (user.is_admin ? 'admin' : user.role === 'professor' ? 'professor' : 'student');

  const handleRoleChange = (nextRole) => {
    setPrototypeRole(nextRole);
    go(homeFor(nextRole));
  };

  const p = view.params;
  const props = { user, go };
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
  };

  const active = PARENT[view.name] || view.name;
  const roleLabel = activeRole === 'admin' ? 'Administrator' : activeRole === 'professor' ? 'Professor · Admin' : 'Student';
  const displayRoleLabel = activeRole === 'admin' ? 'Admin' : activeRole === 'professor' ? 'Professor' : 'Student';
  const canEditTerm = activeRole === 'admin' || activeRole === 'professor';
  const initials = `${user.first_name?.[0] || 'E'}${user.last_name?.[0] || 'T'}`.toUpperCase();
  const termLabel = termData ? `SY ${termData.active_school_year} · ${termData.active_semester}` : 'SY 2026-2027 · 1st Semester';
  const currentPageLabel = PAGE_LABEL[view.name] || 'Overview';

  const navItems = NAV_CONFIG[activeRole] || NAV_CONFIG.student;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="side-brand">
          <div className="brand-mark">&lt;/&gt;</div>
          CodeRoom
        </div>
        <nav>
          <p>Workspace</p>
          {navItems.map((item) => (
            <button
              key={item.page}
              className={active === item.page ? 'active' : ''}
              onClick={() => go(item.page)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.badge && <b>{item.badge}</b>}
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
          <span className="avatar">{initials}</span>
          <div>
            <strong>{fullName(user)}</strong>
            <small>{displayRoleLabel}</small>
          </div>
          <button onClick={logout} aria-label="Sign out"><Icon name="logout" size={16} /></button>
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
          <div className="term-indicator">
            <i /> <span>{termLabel}</span>
          </div>
          {canEditTerm && (
            <button className="btn btn-secondary" onClick={() => setEditingTerm(true)}>
              Switch term
            </button>
          )}
          <div className="profile">
            <span className="avatar large">{initials}</span>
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
              {screens[view.name] ?? <div className="empty-state"><h3>Page not found</h3></div>}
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
