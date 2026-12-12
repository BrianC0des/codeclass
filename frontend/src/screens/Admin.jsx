import { useState } from 'react';
import { api } from '../api.js';
import { useConfirm, Paginated,
  Alert, Badge, Empty, Field, Figures, Icon, Loading, Modal, PageHead, PasswordInput, RowMenu, fmtDate, fullName, useLoad,
} from '../components.jsx';
import { exportToCsv, exportToJson, parseCsvText } from '../utils/exportImport.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROGRAMS = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
const YEAR_LEVELS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);
const PLANS = { department: 'Department', college: 'College', institutional: 'University' };
const STATUSES = { active: ['Active', 'green'], trial: ['Trial', 'blue'], suspended: ['Suspended', 'red'] };

export function SchoolSubscriptions() {
  const { data, error, loading, reload } = useLoad(() => api.adminOverview());
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState('');
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  return (
    <>
      <PageHead title="Schools" subtitle="People join the school that owns their email domain, and classes are only open to people from the same school.">
        <button className="btn btn-primary" onClick={() => setEditing({})}>Add a school</button>
      </PageHead>
      <Alert kind="success">{notice}</Alert>
      <div className="panel">
        {data.schools.length === 0 && <Empty title="No schools yet">Nobody can register until you add a school and its email domain.</Empty>}
        <ul className="list">
          {data.schools.map((x) => {
            const [label, tone] = STATUSES[x.status] || [x.status, ''];
            return (
              <li key={x.id}><div className="list-row">
                <div className="grow">
                  <button type="button" className="title" onClick={() => setEditing(x)}>{x.name}</button>
                  <small>@{x.domain} · {PLANS[x.plan_tier] || x.plan_tier} plan</small>
                </div>
                <div className="side">
                  <span className="num muted">{Number(x.student_count).toLocaleString()} of {Number(x.max_students).toLocaleString()} students</span>
                  <Badge tone={tone}>{label}</Badge>
                  <button className="btn btn-secondary sm" onClick={() => setEditing(x)}>Edit</button>
                </div>
              </div></li>
            );
          })}
        </ul>
      </div>
      {editing && <SchoolForm school={editing} onClose={() => setEditing(null)} onSaved={(name) => { setEditing(null); setNotice(`${name} was saved.`); reload(); }} />}
    </>
  );
}

function SchoolForm({ school, onClose, onSaved }) {
  const [f, setF] = useState({
    name: school.name || '', short_name: school.short_name || '', domain: school.domain || '',
    plan_tier: school.plan_tier || 'department', max_students: school.max_students || 500, status: school.status || 'active',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const body = { ...f, name: f.name.trim(), short_name: f.short_name.trim(), domain: f.domain.trim().toLowerCase().replace(/^@/, ''), max_students: Number(f.max_students) };
    if (!body.name || !body.short_name || !body.domain) return setError('A school needs a name, a short name and an email domain.');
    setBusy(true);
    setError('');
    try {
      if (school.id) await api.updateInstitution(school.id, body); else await api.createInstitution(body);
      onSaved(body.name);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal title={school.id ? 'Edit school' : 'Add a school'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field label="School name"><input value={f.name} onChange={set('name')} autoFocus /></Field>
        <div className="form-grid">
          <Field label="Short name"><input value={f.short_name} onChange={set('short_name')} maxLength={50} /></Field>
          <Field label="Email domain" hint="Everyone with this address belongs to this school"><input value={f.domain} onChange={set('domain')} placeholder="school.edu.ph" /></Field>
          <Field label="Plan"><select value={f.plan_tier} onChange={set('plan_tier')}>{Object.entries(PLANS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Student limit"><input type="number" min={1} value={f.max_students} onChange={set('max_students')} /></Field>
          <Field label="Status" hint="People cannot register with a suspended school"><select value={f.status} onChange={set('status')}>{Object.entries(STATUSES).map(([k, [v]]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save school'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function AdminOverview({ go }) {
  const { data, error, loading } = useLoad(() => api.adminOverview());
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const { logs } = data;
  const readable = (action) => { const t = action.replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1); };
  const exportLogs = () => exportToCsv('coderoom-admin-log.csv', logs, ['created_at', 'actor', 'action', 'details']);
  return (
    <>
      <PageHead title="Overview">
        <button className="btn btn-primary" onClick={() => go('add-professor')}>Add a professor</button>
      </PageHead>
      <Figures items={[['Students', data.students], ['Professors', data.professors], ['Classes', data.rooms], ['Submissions', data.submissions], ['Schools', data.schools.length]]} />
      <section className="panel">
        <div className="section-head">
          <h2>Admin log</h2>
          {logs.length > 0 && <button className="btn btn-secondary sm" onClick={exportLogs}>Export CSV</button>}
        </div>
        {logs.length === 0 ? <Empty title="Nothing logged yet">Imports and class deletions are recorded here.</Empty> : (
          <Paginated items={logs}>{(page) => (
            <div className="table-wrap"><table>
              <thead><tr><th>What</th><th>Who</th><th>When</th></tr></thead>
              <tbody>{page.map((l) => (
                <tr key={l.log_id}><td><strong>{readable(l.action)}</strong><small style={{ overflowWrap: 'anywhere' }}>{l.details}</small></td><td>{l.actor || 'Removed account'}</td><td style={{ whiteSpace: 'nowrap' }}>{fmtDate(l.created_at)}</td></tr>
              ))}</tbody>
            </table></div>
          )}</Paginated>
        )}
      </section>
    </>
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
        title="People"
      >
        <RowMenu items={[
          { label: 'Export as CSV', icon: 'download', onClick: exportUsersCsv },
          { label: 'Export as JSON', icon: 'download', onClick: exportUsersJson },
        ]} />
        <button className="btn btn-secondary" onClick={() => setShowImportModal(true)}>Import from CSV</button>
        <button className="btn btn-primary" onClick={() => go('add-professor')}>Add a professor</button>
      </PageHead>

      {notice && (
        <Alert kind={notice.startsWith('Error') ? 'error' : 'success'}>{notice}</Alert>
      )}

      <div className="search-row">
          <input
            type="search"
            aria-label="Search people"
            placeholder="Name, email or student number"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All roles</option>
            <option value="student">Students</option>
            <option value="professor">Professors</option>
            <option value="admin">Admins</option>
          </select>
          <select aria-label="Program" value={program} onChange={(e) => setProgram(e.target.value)}>
            <option value="">All programs</option>
            {PROGRAMS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select aria-label="Year level" value={yearLevel} onChange={(e) => setYearLevel(e.target.value)}>
            <option value="">All year levels</option>
            {YEAR_LEVELS.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <input
            aria-label="Section"
            placeholder="Section"
            value={section}
            onChange={(e) => setSection(e.target.value)}
            style={{ flex: '0 1 140px' }}
          />
      </div>
      <p className="muted" style={{ marginBottom: 10 }}>{users.length} of {rawUsers.length} people</p>
      <div className="panel">

        {loading ? <Loading /> : error ? <Alert>{error}</Alert> : users.length === 0 ? (
          <Empty title="No users found">Try adjusting your filters or search terms.</Empty>
        ) : (
          <Paginated items={users}>{(pageItems) => (<>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Program</th>
                  <th>Student details</th>
                  <th>Account</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((u) => {
                  const roleStr = u.role === 'professor' && Number(u.is_admin) ? 'Professor, admin' : u.role === 'professor' ? 'Professor' : Number(u.is_admin) ? 'Admin' : 'Student';
                  const studentInfo = u.role === 'student'
                    ? [u.student_number, u.year_level, u.section].filter(Boolean).join(' · ') || '—'
                    : '—';
                                    return (
                    <tr key={u.user_id}>
                      <td>
                        <div className="person-cell">
                          <strong>{fullName(u)}</strong>
                        </div>
                      </td>
                      <td>{u.email}</td>
                      <td>{roleStr}</td>
                      <td>
                        {u.program || '—'}
                      </td>
                      <td>{studentInfo}</td>
                      <td>
                        {u.is_verified === false || Number(u.is_verified) === 0 ? (
                          <Badge tone="amber">Email not verified</Badge>
                        ) : (
                          <Badge>Verified</Badge>
                        )}
                      </td>
                      <td className="menu-cell">
                        {u.user_id !== me.user_id && (
                          <RowMenu items={[
                            ...(u.is_verified === false || Number(u.is_verified) === 0
                              ? [{ label: 'Verify without email code', onClick: () => verifyUserNow(u) }]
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
          onImported={(count, created, skipped) => {
            setShowImportModal(false);
            setNotice([
              `Imported ${count} ${count === 1 ? 'person' : 'people'}.`,
              created > 0 && 'Their temporary passwords were downloaded as a CSV file; CodeRoom cannot show them again.',
              skipped.length > 0 && `Skipped ${skipped.length}: ${skipped.slice(0, 5).map((x) => `row ${x.row} (${x.reason})`).join(', ')}.`,
            ].filter(Boolean).join(' '));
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
      onSuccess(`Password updated for ${fullName(user)}. Give it to them in person.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={`New password for ${fullName(user)}`} onClose={onClose}>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field label="Temporary password" hint="Give it to them in person. They can change it in Settings.">
          <PasswordInput
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="At least 8 characters"
            autoFocus
          />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
        </div>
      </form>
    </Modal>
  );
}

// PHASE 2: Import Users Modal (CSV / JSON)
function ImportUsersModal({ onClose, onImported }) {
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
          role: r.role || '',
          password: r.password || '',
          program: r.program || r.dept || '',
          student_number: r.student_number || r.student_id || r.id_number || '',
          year_level: r.year_level || '',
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
      // New accounts without a password in the file get a random one. This file is the only copy.
      const created = res.users.filter((u) => u.temporary_password);
      if (created.length) exportToCsv('coderoom-temporary-passwords.csv', created, ['last_name', 'first_name', 'email', 'temporary_password']);
      onImported(res.imported, created.length, res.skipped);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Import people" onClose={onClose} wide>
      <div>
        <Alert>{error}</Alert>

        <label className="import-dropzone">
          <Icon name="upload" size={22} />
          <strong>{fileName || 'Choose a CSV or JSON file'}</strong>
          <small>Needs the columns first_name, last_name and email. Can also have role, program, student_number, year_level, section and password. New accounts without a password get a random one to hand out.</small>
          <input type="file" accept=".csv,.json" className="sr-only" onChange={(e) => handleFile(e.target.files[0])} />
        </label>

        {rows.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <p style={{ marginBottom: 8 }}>{rows.length} ready to import</p>
            <div className="table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Program</th>
                    <th>Student number</th>
                    <th>Section</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 10).map((r, i) => (
                    <tr key={i}>
                      <td>{r.first_name} {r.last_name}</td>
                      <td>{r.email}</td>
                      <td>{r.role || 'student'}</td>
                      <td>{r.program || '—'}</td>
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
            {busy ? 'Importing…' : rows.length ? `Import ${rows.length}` : 'Import'}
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
    if (!EMAIL_RE.test(values.email)) return setError('Enter a valid email address.');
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
        People
      </button>
      <PageHead
        title="Add a professor"
      />

      <form className="panel panel-body" style={{ maxWidth: 720 }} onSubmit={submit}>
        <section>
          <div className="form-grid three">
            <Field label="First name">
              <input
                type="text"
                value={values.first}
                onChange={(e) => setValues({ ...values, first: e.target.value })}
                autoFocus
              />
            </Field>
            <Field label="Middle name" optional>
              <input
                type="text"
                value={values.middle}
                onChange={(e) => setValues({ ...values, middle: e.target.value })}
              />
            </Field>
            <Field label="Last name">
              <input
                type="text"
                value={values.last}
                onChange={(e) => setValues({ ...values, last: e.target.value })}
              />
            </Field>
          </div>
        </section>

        <section>
          <div className="form-grid">
            <Field label="School email">
              <input
                type="email"
                placeholder="name@school.edu.ph"
                value={values.email}
                onChange={(e) => setValues({ ...values, email: e.target.value })}
              />
            </Field>
            <Field label="Program">
              <select value={values.program} onChange={(e) => setValues({ ...values, program: e.target.value })}>
                {PROGRAMS.map((p) => <option key={p} value={p}>{p}</option>)}
                <option value="College-Wide">All programs</option>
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
              <small>Admins manage people, schools and the school term. An admin account does not teach classes.</small>
            </span>
          </label>
        </section>

        <Alert>{error}</Alert>
        {submitted && !valid && <Alert>Fill in the name, email and temporary password.</Alert>}
        {success && <Alert kind="success">Account created. They can sign in with the temporary password now.</Alert>}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={() => go('admin-users')}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        </div>
      </form>
    </>
  );
}
