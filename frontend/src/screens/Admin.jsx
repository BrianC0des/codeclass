import { useRef, useState } from 'react';
import { api } from '../api.js';
import { useConfirm, Paginated,
  Alert, Badge, Empty, Field, Icon, Loading, Modal, PageHead, PasswordInput, RowMenu, Stat, fullName, useLoad,
} from '../components.jsx';
import { exportToCsv, exportToJson, parseCsvText } from '../utils/exportImport.js';
import { SubscriptionModal } from '../components/SubscriptionModal.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROGRAMS = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
const YEAR_LEVELS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);

// Placeholder tenants shown only when the backend has no institutions yet.
// Generic on purpose: no real school is hardcoded into the platform admin UI.
const SAMPLE_TENANTS = [
  { id: 'sample-1', name: 'Sample University', code: 'SU', domain: 'school.edu.ph', tier: 'University Enterprise', max_students: 1500, enrolled: 340, status: 'active', onboarding_stage: 4 },
  { id: 'sample-2', name: 'Sample College', code: 'SC', domain: 'college.edu.ph', tier: 'College Suite', max_students: 500, enrolled: 0, status: 'pending', onboarding_stage: 3 },
  { id: 'sample-3', name: 'Sample Institute', code: 'SI', domain: 'institute.edu.ph', tier: 'Department Lab', max_students: 200, enrolled: 0, status: 'pending', onboarding_stage: 2 },
];

const ONBOARDING_STEPS = [
  'Application',
  'Domain DNS/OTP verified',
  'Offline lab key issued',
  'Active subscription',
];

function tenantsFrom(instData) {
  return Array.isArray(instData) && instData.length > 0 ? instData : SAMPLE_TENANTS;
}

function onboardingStage(inst) {
  const raw = Number(inst.onboarding_stage);
  if (raw >= 1 && raw <= 4) return raw;
  return inst.status === 'active' ? 4 : 1;
}

function OnboardingStepper({ stage }) {
  return (
    <ol className="onboard-stepper" aria-label={`Onboarding step ${stage} of 4: ${ONBOARDING_STEPS[stage - 1]}`}>
      {ONBOARDING_STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < stage || stage === 4 ? 'done' : n === stage ? 'current' : '';
        return (
          <li key={label} className={`onboard-step ${state}`} title={label}>
            <span className="dot">{state === 'done' ? '\u2713' : n}</span>
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

// Platform Subscription Admin view: billing-level data only, never tenant content.
export function SchoolSubscriptions() {
  const { data: instData, loading, reload } = useLoad(() => api.getInstitutions().catch(() => null));
  const [showAddSchool, setShowAddSchool] = useState(false);
  const [showSubscriptionCheckout, setShowSubscriptionCheckout] = useState(false);
  const [schoolNotice, setSchoolNotice] = useState('');

  if (loading) return <Loading />;
  const institutions = tenantsFrom(instData);

  return (
    <>
      <PageHead
        eyebrow="ADMINISTRATION"
        title="School subscriptions"
        subtitle="Licensed institutions, verified domains and seat utilization across all tenants."
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" onClick={() => setShowSubscriptionCheckout(true)}>
            <Icon name="award" size={14} /> Subscribe / Upgrade Plan
          </button>
          <button className="btn btn-primary" onClick={() => setShowAddSchool(true)}>
            <Icon name="plus" size={14} /> Add school tenant
          </button>
        </div>
      </PageHead>

      <section className="card" style={{ marginTop: 8 }}>
        <div className="section-head">
          <div>
            <h2>School subscriptions &amp; tenants</h2>
            <p>Each subscribing school runs its own isolated School Admin.</p>
          </div>
        </div>

        <div className="tenant-privacy-notice" role="note">
          <Icon name="shield" size={18} />
          <div>
            <strong>Tenant data isolation &amp; privacy</strong>
            Platform subscription admins only see high-level SaaS information: billing, verified domain
            (@school.edu.ph), plan tier, seat utilization (e.g. 340 / 1,500 seats) and license status.
            Private student code, grades and internal classes of another school are never visible here.
          </div>
        </div>

        {schoolNotice && (
          <div className="inline-notice" style={{ margin: '0 20px 14px' }}>
            <Icon name="check" size={16} /> {schoolNotice}
          </div>
        )}

        <Paginated items={institutions}>{(pageItems) => (<>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>INSTITUTION</th>
                <th>VERIFIED DOMAIN</th>
                <th>PLAN TIER</th>
                <th>SEAT UTILIZATION</th>
                <th>LICENSE &amp; ONBOARDING</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((inst) => {
                const stage = onboardingStage(inst);
                const seats = Number(inst.max_students) || 0;
                const used = Number(inst.enrolled) || 0;
                const pct = seats ? Math.min(100, Math.round((used / seats) * 100)) : 0;
                const active = inst.status === 'active' && stage === 4;
                return (
                  <tr key={inst.id || inst.code}>
                    <td>
                      <div className="person-cell">
                        <span className="avatar" style={{ background: '#e0e7ff', color: '#4338ca', fontWeight: 700 }}>
                          {inst.code?.substring(0, 2) || 'SC'}
                        </span>
                        <div>
                          <strong>{inst.name}</strong>
                          <small style={{ color: 'var(--muted)', display: 'block' }}>Code: {inst.code}</small>
                        </div>
                      </div>
                    </td>
                    <td><code>@{inst.domain}</code></td>
                    <td>
                      <Badge tone={inst.tier?.includes('Enterprise') ? 'blue' : inst.tier?.includes('College') ? 'green' : ''}>
                        {inst.tier}
                      </Badge>
                    </td>
                    <td>
                      <strong>{used.toLocaleString()}</strong> / {seats ? seats.toLocaleString() : 'Unlimited'} seats
                      {seats > 0 && <div className="seat-meter"><span style={{ width: `${pct}%` }} /></div>}
                    </td>
                    <td>
                      <span className={`status ${active ? 'status-success' : ''}`}>
                        <span className="status-dot" />{active ? 'Active' : 'Onboarding'}
                      </span>
                      <OnboardingStepper stage={stage} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>)}</Paginated>
      </section>

      {showAddSchool && (
        <AddSchoolModal
          onClose={() => setShowAddSchool(false)}
          onAdded={(msg) => {
            setShowAddSchool(false);
            setSchoolNotice(msg);
            reload?.();
          }}
        />
      )}

      {showSubscriptionCheckout && (
        <SubscriptionModal
          initialTier="college"
          onClose={() => setShowSubscriptionCheckout(false)}
          onSuccess={(sub) => {
            setSchoolNotice(`Successfully provisioned ${sub.institution_name} (${sub.plan_tier}) via ${sub.payment_provider}!`);
            reload?.();
          }}
        />
      )}
    </>
  );
}

// Screen 15: Admin Overview (with System Logs Export & Multi-School Subscriptions)
export function AdminOverview({ go }) {
  const { data, error, loading } = useLoad(() => api.adminOverview());
  const { data: instData } = useLoad(() => api.getInstitutions().catch(() => null));
  const [logCategory, setLogCategory] = useState('All activity');

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const d = data || {};

  const logs = [
    { time: 'Today, 10:42 AM', actor: 'Elena Torres', action: 'Reset a user password', target: 'maya.chen@school.edu.ph', category: 'User', tone: 'info' },
    { time: 'Today, 9:18 AM', actor: 'System', action: 'Blocked repeated sign-in attempts', target: 'IP 203.177.12.84', category: 'Security', tone: 'warning' },
    { time: 'Today, 8:30 AM', actor: 'Prof. Marcus Lee', action: 'Created a coding room', target: 'CS 211 Data Structures', category: 'Room', tone: 'success' },
    { time: 'Yesterday, 4:06 PM', actor: 'System', action: 'Automatic database backup completed', target: '8,492 submissions', category: 'System', tone: 'success' },
    { time: 'Yesterday, 2:24 PM', actor: 'Elena Torres', action: 'Added a professor account', target: 'adrian.reyes@school.edu.ph', category: 'User', tone: 'info' },
    { time: 'Sep 17, 11:52 AM', actor: 'System', action: 'Academic calendar configuration updated', target: 'SY 2026-2027', category: 'Academic term', tone: 'neutral' },
  ];

  const filteredLogs = logs.filter((log) => {
    if (logCategory === 'All activity') return true;
    return log.category.toLowerCase().includes(logCategory.toLowerCase());
  });

  const exportLogsCsv = () => {
    exportToCsv('system-audit-logs.csv', filteredLogs, [
      { key: 'time', label: 'Timestamp' },
      { key: 'actor', label: 'Actor' },
      { key: 'category', label: 'Category' },
      { key: 'action', label: 'Action' },
      { key: 'target', label: 'Target' },
    ]);
  };

  const exportLogsJson = () => {
    exportToJson('system-audit-logs.json', filteredLogs);
  };

  const institutions = tenantsFrom(instData);

  return (
    <>
      <PageHead
        eyebrow="ADMINISTRATION"
        title="Admin overview"
        subtitle="Manage your CodeRoom community, multi-school tenants, and platform access."
      >
        <button className="btn btn-primary" onClick={() => go('add-professor')}>
          <Icon name="plus" size={15} /> Add professor
        </button>
      </PageHead>

      <div className="stats-grid">
        <Stat icon="users" label="Total students" value={d.students || '1,284'} subtext="+84 this semester" />
        <Stat icon="book" label="Professors" value={d.professors || '48'} subtext="4 computing programs" />
        <Stat icon="rooms" label="Coding rooms" value={d.rooms || '142'} subtext="96 currently active" />
        <Stat icon="building" label="School tenants" value={institutions.length} subtext="Multi-tenant domains" />
      </div>

      <div className="admin-overview-grid">
        <section className="card system-logs">
          <div className="section-head">
            <div>
              <h2>Recent system logs</h2>
              <p>Administrative, security, and automated system activity</p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-secondary" onClick={exportLogsCsv}>
                <Icon name="download" size={14} /> Export CSV
              </button>
              <button className="btn btn-secondary" onClick={exportLogsJson}>
                <Icon name="download" size={14} /> Export JSON
              </button>
            </div>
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

          <Paginated items={filteredLogs}>{(pageItems) => (<>
          <div className="table-wrap" style={{ overflowX: 'visible' }}>
            <table style={{ minWidth: 0, width: '100%', tableLayout: 'auto' }}>
              <thead>
                <tr>
                  <th style={{ width: '72%' }}>Event &amp; activity</th>
                  <th style={{ width: '28%', textAlign: 'right' }}>Logged time</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((log) => (
                  <tr key={`${log.time}-${log.action}`}>
                    <td style={{ padding: '14px 20px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                        <span className={`status status-${log.tone}`} style={{ fontSize: 11, padding: '3px 9px' }}>
                          <span className="status-dot" />{log.category}
                        </span>
                        <strong style={{ color: 'var(--ink)', fontSize: 14 }}>{log.actor}</strong>
                      </div>
                      <div style={{ color: '#4b5567', fontSize: 13, lineHeight: 1.45 }}>
                        {log.action} {log.target && <span style={{ color: 'var(--muted)' }}>· {log.target}</span>}
                      </div>
                    </td>
                    <td style={{ padding: '14px 20px', textAlign: 'right', verticalAlign: 'top', color: 'var(--muted)', fontSize: 13, whiteSpace: 'nowrap' }}>
                      {log.time}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>)}</Paginated>
          <div className="log-footer">
            <span>Showing the {filteredLogs.length} most recent events</span>
            <button className="text-link" onClick={() => exportToCsv('coderoom-audit-log.csv', filteredLogs)}>
              Export audit log CSV <Icon name="arrow" size={14} />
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
                <span><i className="healthy" />LAN Sync Daemon</span>
                <strong>Online</strong>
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
                <small>View &amp; import platform accounts</small>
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

function AddSchoolModal({ onClose, onAdded }) {
  const [f, setF] = useState({
    name: '',
    code: '',
    domain: '',
    tier: 'College Suite',
    max_students: 2500,
    contact_email: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (!f.name.trim() || !f.domain.trim() || !f.code.trim()) {
      return setError('Please fill in Institution Name, Code, and Domain.');
    }
    setBusy(true);
    setError('');
    try {
      await api.createInstitution({
        name: f.name.trim(),
        code: f.code.trim().toUpperCase(),
        domain: f.domain.trim().toLowerCase().replace(/^@/, ''),
        tier: f.tier,
        max_students: Number(f.max_students) || 1000,
        contact_email: f.contact_email.trim() || null,
      });
      onAdded(`School tenant "${f.name}" has been registered.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Add School Tenant" subtitle="Provision a new university or college for CodeRoom." onClose={onClose} wide>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="form-grid">
          <Field label="Institution Name">
            <input type="text" value={f.name} onChange={set('name')} placeholder="e.g. Example State University" autoFocus />
          </Field>
          <Field label="School Code">
            <input type="text" value={f.code} onChange={set('code')} placeholder="e.g. ESU" />
          </Field>
        </div>
        <div className="form-grid">
          <Field label="Email Domain (@...)" hint="Allowed institutional email suffix">
            <input type="text" value={f.domain} onChange={set('domain')} placeholder="school.edu.ph" />
          </Field>
          <Field label="Subscription Tier">
            <select value={f.tier} onChange={set('tier')}>
              <option value="Department Lab">Department Lab Plan</option>
              <option value="College Suite">College Suite</option>
              <option value="University Enterprise">University Enterprise</option>
            </select>
          </Field>
        </div>
        <div className="form-grid">
          <Field label="Max Student Seats">
            <input type="number" value={f.max_students} onChange={set('max_students')} min={50} max={50000} />
          </Field>
          <Field label="Dean / Administrator Contact Email" optional>
            <input type="email" value={f.contact_email} onChange={set('contact_email')} placeholder="dean@school.edu.ph" />
          </Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Register Institution'}</button>
        </div>
      </form>
    </Modal>
  );
}

// Screen 16: Manage Users Directory (PHASE 2 & PHASE 6: Import/Export + Programs + Filtering)
export function ManageUsers({ user: me, go }) {
  const askConfirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.adminUsers());
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [program, setProgram] = useState('');
  const [yearLevel, setYearLevel] = useState('');
  const [section, setSection] = useState('');
  const [notice, setNotice] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [resetTargetUser, setResetTargetUser] = useState(null);
  const [editTargetUser, setEditTargetUser] = useState(null);

  const rawUsers = list(data, 'users');
  const users = rawUsers.filter((u) => {
    const q = search.trim().toLowerCase();
    const matchesQ = !q || fullName(u).toLowerCase().includes(q) || u.email?.toLowerCase().includes(q) || u.student_number?.toLowerCase().includes(q);
    const matchesRole = !role || (role === 'admin' ? !!Number(u.is_admin) : u.role === role);
    const matchesProgram = !program || (u.program || '').toUpperCase() === program.toUpperCase();
    const matchesYear = !yearLevel || (u.year_level || '').toLowerCase() === yearLevel.toLowerCase();
    const matchesSection = !section || (u.section || '').toLowerCase().includes(section.toLowerCase());
    return matchesQ && matchesRole && matchesProgram && matchesYear && matchesSection;
  });

  const exportUsersCsv = () => {
    exportToCsv('coderoom-users.csv', users, [
      { key: 'user_id', label: 'User ID' },
      { key: 'first_name', label: 'First Name' },
      { key: 'last_name', label: 'Last Name' },
      { key: 'email', label: 'Email' },
      { key: 'role', label: 'Role' },
      { key: 'program', label: 'Program' },
      { key: 'student_number', label: 'Student Number' },
      { key: 'year_level', label: 'Year Level' },
      { key: 'section', label: 'Section' },
      { key: 'is_verified', label: 'Verified' },
    ]);
  };

  const exportUsersJson = () => {
    exportToJson('coderoom-users.json', users);
  };

  const verifyUserNow = async (u) => {
    const ok = await askConfirm({
      title: 'Verify user?',
      message: `Mark ${fullName(u)} (${u.email}) as verified without an email code?`,
      confirmLabel: 'Verify user',
    });
    if (!ok) return;
    try {
      await api.verifyUser(u.user_id);
      setNotice(`${fullName(u)} (${u.email}) has been verified.`);
      reload();
    } catch (err) {
      setNotice(`Error: ${err.message}`);
    }
  };

  const remove = async (u) => {
    const ok = await askConfirm({
      title: 'Remove user?',
      message: `Remove ${fullName(u)}? This cannot be undone.`,
      confirmLabel: 'Remove user',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.removeUser(u.user_id);
      setNotice(`${fullName(u)} was removed.`);
      reload();
    } catch (err) {
      setNotice(`Error: ${err.message}`);
    }
  };

  return (
    <>
      <PageHead
        eyebrow="DIRECTORY"
        title="Manage users"
        subtitle="Review platform accounts, configure access roles, and batch import/export roster."
      >
        <button className="btn btn-secondary" onClick={exportUsersCsv}>
          <Icon name="download" size={15} /> Export CSV
        </button>
        <button className="btn btn-secondary" onClick={exportUsersJson}>
          <Icon name="download" size={15} /> Export JSON
        </button>
        <button className="btn btn-secondary" onClick={() => setShowImportModal(true)}>
          <Icon name="upload" size={15} /> Import users
        </button>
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
        {/* PHASE 6: Advanced Filter Bar */}
        <div className="filter-bar user-filter-bar">
          <input
            placeholder="Search by name, email, or Student ID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All roles</option>
            <option value="student">Students</option>
            <option value="professor">Professors</option>
            <option value="admin">Admins</option>
          </select>
          <select value={program} onChange={(e) => setProgram(e.target.value)}>
            <option value="">All Programs</option>
            {PROGRAMS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select value={yearLevel} onChange={(e) => setYearLevel(e.target.value)}>
            <option value="">All Year Levels</option>
            {YEAR_LEVELS.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <input
            placeholder="Section (e.g. BSCS 2B)"
            value={section}
            onChange={(e) => setSection(e.target.value)}
            style={{ maxWidth: 160 }}
          />
          <span>{users.length} of {rawUsers.length} users</span>
        </div>

        {loading ? <Loading /> : error ? <Alert>{error}</Alert> : users.length === 0 ? (
          <Empty title="No users found">Try adjusting your filters or search terms.</Empty>
        ) : (
          <Paginated items={users}>{(pageItems) => (<>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>USER</th>
                  <th>EMAIL</th>
                  <th>ROLE</th>
                  <th>PROGRAM</th>
                  <th>STUDENT INFO</th>
                  <th>STATUS</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((u) => {
                  const roleStr = u.role === 'professor' && Number(u.is_admin) ? 'Professor · Admin' : u.role === 'professor' ? 'Professor' : Number(u.is_admin) ? 'Admin' : 'Student';
                  const studentInfo = u.role === 'student'
                    ? [u.student_number, u.year_level, u.section].filter(Boolean).join(' · ') || '—'
                    : 'Faculty account';
                  const programBadge = u.program || (u.role === 'student' ? 'BSCS' : 'CCS');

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
                      <td>
                        <Badge tone="blue">{programBadge}</Badge>
                      </td>
                      <td>{studentInfo}</td>
                      <td>
                        {u.is_verified === false || Number(u.is_verified) === 0 ? (
                          <span className="status status-warning"><span className="status-dot" />Pending OTP</span>
                        ) : (
                          <span className="status status-success"><span className="status-dot" />Verified</span>
                        )}
                      </td>
                      <td className="menu-cell">
                        {u.user_id !== me.user_id && (
                          <RowMenu items={[
                            ...(u.is_verified === false || Number(u.is_verified) === 0
                              ? [{ label: 'Verify account (Lab override)', onClick: () => verifyUserNow(u) }]
                              : []),
                            { label: 'Edit user', onClick: () => setEditTargetUser(u) },
                            { label: 'Reset password', onClick: () => setResetTargetUser(u) },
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
          </>)}</Paginated>
        )}
      </div>

      {showImportModal && (
        <ImportUsersModal
          onClose={() => setShowImportModal(false)}
          onImported={(count) => {
            setShowImportModal(false);
            setNotice(`Successfully imported ${count} user(s).`);
            reload();
          }}
        />
      )}

      {editTargetUser && (
        <EditUserModal
          user={editTargetUser}
          onClose={() => setEditTargetUser(null)}
          onSuccess={(msg) => {
            setEditTargetUser(null);
            setNotice(msg);
            reload();
          }}
        />
      )}

      {resetTargetUser && (
        <ResetUserPasswordModal
          user={resetTargetUser}
          onClose={() => setResetTargetUser(null)}
          onSuccess={(msg) => {
            setResetTargetUser(null);
            setNotice(msg);
            reload();
          }}
        />
      )}
    </>
  );
}


function EditUserModal({ user, onClose, onSuccess }) {
  const [values, setValues] = useState({
    first_name: user.first_name || '',
    last_name: user.last_name || '',
    email: user.email || '',
    role: user.role || 'student',
    program: user.program || 'BSCS',
    student_number: user.student_number || '',
    year_level: user.year_level || '',
    section: user.section || '',
    is_verified: Number(user.is_verified) === 1 || user.is_verified === true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    if (!values.first_name.trim() || !values.last_name.trim() || !EMAIL_RE.test(values.email.trim())) {
      setError('Enter a first name, last name, and valid email address.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.updateUser(user.user_id, {
        ...values,
        first_name: values.first_name.trim(),
        last_name: values.last_name.trim(),
        email: values.email.trim(),
        student_number: values.student_number.trim(),
        year_level: values.year_level,
        section: values.section.trim(),
      });
      onSuccess(`${values.first_name.trim()} ${values.last_name.trim()} was updated.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit user" subtitle={`Update account details for ${fullName(user)}.`} onClose={onClose} wide>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="form-grid">
          <Field label="First name">
            <input value={values.first_name} onChange={set('first_name')} required />
          </Field>
          <Field label="Last name">
            <input value={values.last_name} onChange={set('last_name')} required />
          </Field>
          <Field label="Email address">
            <input type="email" value={values.email} onChange={set('email')} required />
          </Field>
          <Field label="Role">
            <select value={values.role} onChange={set('role')} disabled={!!Number(user.is_admin)}>
              <option value="student">Student</option>
              <option value="professor">Professor</option>
            </select>
          </Field>
          <Field label="Program">
            <select value={values.program} onChange={set('program')}>
              {PROGRAMS.map((program) => <option key={program} value={program}>{program}</option>)}
            </select>
          </Field>
          <Field label="Student number">
            <input value={values.student_number} onChange={set('student_number')} />
          </Field>
          <Field label="Year level">
            <select value={values.year_level} onChange={set('year_level')}>
              <option value="">Not applicable</option>
              {YEAR_LEVELS.map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
          </Field>
          <Field label="Section">
            <input value={values.section} onChange={set('section')} placeholder="e.g. BSCS 2A" />
          </Field>
        </div>
        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={values.is_verified}
            onChange={(event) => setValues((current) => ({ ...current, is_verified: event.target.checked }))}
          />
          Mark account as verified
        </label>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}

// Reset User Password Modal using PasswordInput
function ResetUserPasswordModal({ user, onClose, onSuccess }) {
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) return setError('Password must be at least 8 characters.');
    setBusy(true);
    setError('');
    try {
      await api.resetPassword(user.user_id, newPassword);
      onSuccess(`Password updated for ${fullName(user)}. Hand credentials securely in person.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={`Reset Password: ${fullName(user)}`} subtitle="Provide temporary credentials for this user." onClose={onClose}>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field label="New Temporary Password" hint="Hand this to the student or professor in person.">
          <PasswordInput
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="At least 8 characters"
            autoFocus
          />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Update Password'}</button>
        </div>
      </form>
    </Modal>
  );
}

// PHASE 2: Import Users Modal (CSV / JSON)
function ImportUsersModal({ onClose, onImported }) {
  const fileInputRef = useRef(null);
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleFile = (file) => {
    if (!file) return;
    setFileName(file.name);
    setError('');
    const reader = new FileReader();

    reader.onload = (e) => {
      const text = e.target.result;
      try {
        let parsed = [];
        if (file.name.endsWith('.json')) {
          const json = JSON.parse(text);
          parsed = Array.isArray(json) ? json : json.users || [];
        } else {
          parsed = parseCsvText(text);
        }

        if (!Array.isArray(parsed) || parsed.length === 0) {
          setError('No valid user records found in file. Ensure proper CSV header row or JSON array.');
          setRows([]);
          return;
        }

        // Normalize rows
        const normalized = parsed.map((r) => ({
          first_name: r.first_name || r.firstname || '',
          last_name: r.last_name || r.lastname || '',
          email: r.email || '',
          role: r.role || 'student',
          program: r.program || r.dept || 'BSCS',
          student_number: r.student_number || r.student_id || r.id_number || '',
          year_level: r.year_level || '1st Year',
          section: r.section || '',
        })).filter((r) => r.email && r.first_name);

        if (normalized.length === 0) {
          setError('Could not extract required fields (first_name, email). Check header names.');
        }

        setRows(normalized);
      } catch (err) {
        setError(`Failed to parse file: ${err.message}`);
        setRows([]);
      }
    };

    reader.readAsText(file);
  };

  const submit = async () => {
    if (rows.length === 0) return setError('No records to import.');
    setBusy(true);
    setError('');
    try {
      const res = await api.importAdminUsers(rows);
      const count = res?.imported_count ?? rows.length;
      onImported(count);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Import Users" subtitle="Upload CSV or JSON roster to batch-create student or faculty accounts." onClose={onClose} wide>
      <div>
        <Alert>{error}</Alert>

        <div className="import-dropzone" onClick={() => fileInputRef.current?.click()}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json"
            style={{ display: 'none' }}
            onChange={(e) => handleFile(e.target.files[0])}
          />
          <Icon name="upload" size={28} />
          <strong>{fileName ? `Selected: ${fileName}` : 'Choose CSV or JSON file'}</strong>
          <small>Required columns: first_name, last_name, email. Optional: program, student_number, year_level, section.</small>
        </div>

        {rows.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)', marginBottom: 8 }}>
              Preview: {rows.length} valid user(s) ready for import
            </p>
            <div className="table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
              <table style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>NAME</th>
                    <th>EMAIL</th>
                    <th>ROLE</th>
                    <th>PROGRAM</th>
                    <th>STUDENT ID</th>
                    <th>SECTION</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 10).map((r, i) => (
                    <tr key={i}>
                      <td>{r.first_name} {r.last_name}</td>
                      <td>{r.email}</td>
                      <td>{r.role}</td>
                      <td>{r.program}</td>
                      <td>{r.student_number || '—'}</td>
                      <td>{r.section || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 10 && (
              <small style={{ color: 'var(--muted)', display: 'block', marginTop: 4 }}>
                Showing 10 of {rows.length} records.
              </small>
            )}
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy || rows.length === 0}>
            {busy ? 'Importing…' : `Import ${rows.length} User(s)`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// Full page: Add Professor Screen (with PasswordInput and Program Department Assignment)
export function AddProfessorScreen({ go }) {
  const [values, setValues] = useState({
    first: '',
    middle: '',
    last: '',
    email: '',
    password: '',
    program: 'BSCS',
    is_admin: false,
  });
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
    if (!EMAIL_RE.test(values.email)) return setError('Enter a valid institutional email address.');
    if (values.password.length < 8) return setError('Temporary password must be at least 8 characters.');

    setBusy(true);
    try {
      await api.addProfessor({
        first_name: values.first.trim(),
        middle_name: values.middle.trim() || null,
        last_name: values.last.trim(),
        email: values.email.trim(),
        password: values.password,
        program: values.program,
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
        subtitle="Create an account and provision department credentials securely."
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
          <h2>Account &amp; Department details</h2>
          <p>Assign institutional email, primary program, and temporary credentials.</p>
          <div className="form-grid">
            <Field label="Institutional email">
              <input
                type="email"
                placeholder="name@school.edu.ph"
                value={values.email}
                onChange={(e) => setValues({ ...values, email: e.target.value })}
              />
            </Field>
            <Field label="Primary Program / Department">
              <select value={values.program} onChange={(e) => setValues({ ...values, program: e.target.value })}>
                {PROGRAMS.map((p) => <option key={p} value={p}>{p}</option>)}
                <option value="College-Wide">College-Wide / All Programs</option>
              </select>
            </Field>
          </div>
          <Field label="Temporary password" hint="At least 8 characters. Hand this in person; the lab has no email.">
            <PasswordInput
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
              <small>Admins can manage platform users and academic term settings.</small>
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
