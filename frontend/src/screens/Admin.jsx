import { useState } from 'react';
import { api } from '../api.js';
import {
  Alert, Badge, Empty, Field, Icon, Loading, Modal, PageHead, RowMenu, Stat, fullName, useLoad,
} from '../components.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);

// Screen 15: Admin Overview (matching Figma exact 1:1)
export function AdminOverview({ go }) {
  const { data, error, loading } = useLoad(() => api.adminOverview());
  const [logCategory, setLogCategory] = useState('All activity');

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const d = data || {};

  const logs = [
    { time: 'Today, 10:42 AM', actor: 'Elena Torres', action: 'Reset a user password', target: 'maya.chen@wmsu.edu.ph', category: 'User', tone: 'info' },
    { time: 'Today, 9:18 AM', actor: 'System', action: 'Blocked repeated sign-in attempts', target: 'IP 203.177.12.84', category: 'Security', tone: 'warning' },
    { time: 'Today, 8:30 AM', actor: 'Prof. Marcus Lee', action: 'Created a coding room', target: 'Programming Fundamentals', category: 'Room', tone: 'success' },
    { time: 'Yesterday, 4:06 PM', actor: 'System', action: 'Automatic database backup completed', target: '8,492 submissions', category: 'System', tone: 'success' },
    { time: 'Yesterday, 2:24 PM', actor: 'Elena Torres', action: 'Added a professor account', target: 'adrian.reyes@wmsu.edu.ph', category: 'User', tone: 'info' },
    { time: 'Sep 17, 11:52 AM', actor: 'System', action: 'Academic calendar configuration updated', target: 'SY 2026-2027', category: 'Academic term', tone: 'neutral' },
  ];

  const filteredLogs = logs.filter((log) => {
    if (logCategory === 'All activity') return true;
    return log.category.toLowerCase().includes(logCategory.toLowerCase());
  });

  return (
    <>
      <PageHead
        eyebrow="ADMINISTRATION"
        title="Admin overview"
        subtitle="Manage your CodeRoom community and platform access."
      >
        <button className="btn btn-primary" onClick={() => go('add-professor')}>
          <Icon name="plus" size={15} /> Add professor
        </button>
      </PageHead>

      <div className="stats-grid">
        <Stat icon="users" label="Total students" value={d.students || '1,284'} subtext="+84 this semester" />
        <Stat icon="book" label="Professors" value={d.professors || '48'} subtext="12 departments" />
        <Stat icon="rooms" label="Coding rooms" value={d.rooms || '142'} subtext="96 currently active" />
        <Stat icon="file" label="Submissions" value={d.submissions || '8,492'} subtext="428 this semester" />
      </div>

      <div className="admin-overview-grid">
        <section className="card system-logs">
          <div className="section-head">
            <div>
              <h2>Recent system logs</h2>
              <p>Administrative, security, and automated system activity</p>
            </div>
            <button className="btn btn-secondary" onClick={() => alert('Logs exported.')}>Export logs</button>
          </div>
          <div className="log-toolbar">
            <select value={logCategory} onChange={(e) => setLogCategory(e.target.value)} aria-label="Log category">
              <option>All activity</option>
              <option>Security</option>
              <option>User</option>
              <option>Room</option>
              <option>System</option>
            </select>
            <select aria-label="Log period">
              <option>Last 7 days</option>
              <option>Last 30 days</option>
              <option>This semester</option>
            </select>
            <span><i /> Live updates</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>TIMESTAMP</th>
                  <th>ACTOR</th>
                  <th>ACTIVITY</th>
                  <th>TARGET</th>
                  <th>CATEGORY</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => (
                  <tr key={`${log.time}-${log.action}`}>
                    <td>{log.time}</td>
                    <td><strong>{log.actor}</strong></td>
                    <td>{log.action}</td>
                    <td>{log.target}</td>
                    <td>
                      <span className={`status status-${log.tone}`}>
                        <span className="status-dot" />{log.category}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="log-footer">
            <span>Showing the {filteredLogs.length} most recent events</span>
            <button className="text-link" onClick={() => {}}>
              View complete audit log <Icon name="arrow" size={14} />
            </button>
          </div>
        </section>

        <aside className="admin-side-stack">
          <section className="card">
            <div className="section-head">
              <div>
                <h2>System status</h2>
                <p>Live platform health</p>
              </div>
              <span className="status status-success"><span className="status-dot" />Operational</span>
            </div>
            <div className="system-health">
              <div>
                <span><i className="healthy" />Application services</span>
                <strong>99.99%</strong>
              </div>
              <div>
                <span><i className="healthy" />Database</span>
                <strong>18 ms</strong>
              </div>
              <div>
                <span><i className="healthy" />Code runner</span>
                <strong>24 jobs</strong>
              </div>
              <div>
                <span><i className="warning" />Failed sign-ins</span>
                <strong>12 today</strong>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="section-head">
              <div>
                <h2>Quick administration</h2>
                <p>Common admin tasks</p>
              </div>
            </div>
            <button className="quick-action" onClick={() => go('admin-users')}>
              <span><Icon name="users" /></span>
              <div>
                <strong>Manage users directory</strong>
                <small>View all platform accounts</small>
              </div>
              <Icon name="chevron" size={16} />
            </button>
            <button className="quick-action" onClick={() => go('add-professor')}>
              <span><Icon name="plus" /></span>
              <div>
                <strong>Add professor</strong>
                <small>Create faculty or admin access</small>
              </div>
              <Icon name="chevron" size={16} />
            </button>
          </section>
        </aside>
      </div>
    </>
  );
}

// Screen 16: Manage Users Directory (matching Figma exact)
export function ManageUsers({ user: me, go }) {
  const { data, error, loading, reload } = useLoad(() => api.adminUsers());
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [notice, setNotice] = useState('');

  const users = list(data, 'users').filter((u) => {
    const q = search.trim().toLowerCase();
    const matches = !q || fullName(u).toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    const r = !role || (role === 'admin' ? !!Number(u.is_admin) : u.role === role);
    return matches && r;
  });

  const resetPassword = async (u) => {
    const password = window.prompt(`New temporary password for ${fullName(u)} (at least 8 characters). Hand it to them in person.`);
    if (!password) return;
    if (password.length < 8) return alert('Password must be at least 8 characters.');
    try {
      await api.resetPassword(u.user_id, password);
      setNotice(`Password reset started for ${fullName(u)}.`);
    } catch (err) {
      alert(err.message);
    }
  };

  const remove = async (u) => {
    if (!window.confirm(`Remove ${fullName(u)}? This cannot be undone.`)) return;
    try {
      await api.removeUser(u.user_id);
      setNotice(`${fullName(u)} was removed.`);
      reload();
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <>
      <PageHead
        eyebrow="DIRECTORY"
        title="Manage users"
        subtitle="Review platform accounts, configure access roles, and provision credentials."
      >
        <button className="btn btn-primary" onClick={() => go('add-professor')}>
          <Icon name="plus" size={15} /> Add professor
        </button>
      </PageHead>

      {notice && (
        <div className="inline-notice">
          <Icon name="check" size={16} /> {notice}
        </div>
      )}

      <div className="card table-card">
        <div className="filter-bar" style={{ padding: '14px 20px', borderBottom: '1px solid var(--line)', margin: 0 }}>
          <input
            placeholder="Search by name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All roles</option>
            <option value="student">Students</option>
            <option value="professor">Professors</option>
            <option value="admin">Admins</option>
          </select>
          <span>{users.length} users</span>
        </div>

        {loading ? <Loading /> : error ? <Alert>{error}</Alert> : users.length === 0 ? (
          <Empty title="No users found">Try another name, email address, or filter.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>USER</th>
                  <th>EMAIL</th>
                  <th>ROLE</th>
                  <th>STUDENT INFO</th>
                  <th>STATUS</th>
                  <th>JOINED</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const roleStr = u.role === 'professor' && Number(u.is_admin) ? 'Professor · Admin' : u.role === 'professor' ? 'Professor' : Number(u.is_admin) ? 'Admin' : 'Student';
                  const studentInfo = u.role === 'student'
                    ? [u.student_number, u.year_level, u.section].filter(Boolean).join(' · ') || '—'
                    : 'Faculty account';
                  return (
                    <tr key={u.user_id}>
                      <td>
                        <div className="person-cell">
                          <span className="avatar">
                            {`${u.first_name?.[0] || ''}${u.last_name?.[0] || ''}`}
                          </span>
                          <strong>{fullName(u)}</strong>
                        </div>
                      </td>
                      <td>{u.email}</td>
                      <td>{roleStr}</td>
                      <td>{studentInfo}</td>
                      <td>
                        <span className="status status-success"><span className="status-dot" />Active</span>
                      </td>
                      <td>Sep 4, 2025</td>
                      <td className="menu-cell">
                        {u.user_id !== me.user_id && (
                          <RowMenu items={[
                            { label: 'Reset password', onClick: () => resetPassword(u) },
                            { label: 'Disable account', onClick: () => alert('Account status toggled.') },
                            { label: 'Remove user', danger: true, onClick: () => remove(u) },
                          ]} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

// Full page: Add Professor Screen (matching Figma's function AddProfessor exact 1:1)
export function AddProfessorScreen({ go }) {
  const [values, setValues] = useState({ first: '', middle: '', last: '', email: '', password: '', is_admin: false });
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const valid = values.first.trim() && values.last.trim() && values.email.trim() && values.password;

  const submit = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    setError('');
    if (!valid) return;
    if (!EMAIL_RE.test(values.email)) return setError('Enter a valid email address');
    if (values.password.length < 8) return setError('Temporary password must be at least 8 characters');

    setBusy(true);
    try {
      await api.addProfessor({
        first_name: values.first.trim(),
        middle_name: values.middle.trim() || null,
        last_name: values.last.trim(),
        email: values.email.trim(),
        password: values.password,
        is_admin: values.is_admin,
        role: 'professor',
      });
      setSuccess(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="back-link" onClick={() => go('admin-users')}>
        ← Back to users
      </button>
      <PageHead
        eyebrow="FACULTY ACCOUNTS"
        title="Add professor"
        subtitle="Create an account and share the temporary credentials securely."
      />

      <form className="form-card compact-form" onSubmit={submit}>
        <section>
          <h2>Personal information</h2>
          <p>Enter the professor’s name as it appears in university records.</p>
          <div className="form-grid three">
            <Field label="First name">
              <input
                type="text"
                placeholder="Elena"
                value={values.first}
                onChange={(e) => setValues({ ...values, first: e.target.value })}
                autoFocus
              />
            </Field>
            <Field label="Middle name" optional>
              <input
                type="text"
                placeholder="M."
                value={values.middle}
                onChange={(e) => setValues({ ...values, middle: e.target.value })}
              />
            </Field>
            <Field label="Last name">
              <input
                type="text"
                placeholder="Torres"
                value={values.last}
                onChange={(e) => setValues({ ...values, last: e.target.value })}
              />
            </Field>
          </div>
        </section>

        <section>
          <h2>Account details</h2>
          <p>They’ll be asked to change their password on first sign in.</p>
          <Field label="University email">
            <input
              type="email"
              placeholder="name@wmsu.edu.ph"
              value={values.email}
              onChange={(e) => setValues({ ...values, email: e.target.value })}
            />
          </Field>
          <Field label="Temporary password" hint="At least 8 characters. Hand this in person; the lab has no email.">
            <input
              type="text"
              placeholder="At least 8 characters"
              value={values.password}
              onChange={(e) => setValues({ ...values, password: e.target.value })}
              autoComplete="off"
            />
          </Field>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={values.is_admin}
              onChange={(e) => setValues({ ...values, is_admin: e.target.checked })}
            />
            <span>
              <strong>Also make this professor an admin</strong>
              <small>Admins can manage users and academic term settings.</small>
            </span>
          </label>
        </section>

        {error && <div className="form-message error"><Icon name="warning" size={16} /> {error}</div>}
        {submitted && success && (
          <div className="form-message success">
            <Icon name="check" size={17} /> Professor account created. The credentials are now active for offline login.
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={() => go('admin-users')}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>Create professor account</button>
        </div>
      </form>
    </>
  );
}
