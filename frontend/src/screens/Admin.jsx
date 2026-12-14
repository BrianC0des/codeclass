import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import {
  Alert, Badge, Empty, Field, Figures, IconButton, Loading, Modal, PageHead, RowMenu, fmtDate, fullName, useConfirm, useLoad,
} from '../components.jsx';
import { exportToCsv, parseCsvFile, validateRosterRows } from '../utils/exportImport.js';

const list = (value, key) => (Array.isArray(value) ? value : value?.[key] || []);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SEMESTERS = ['1st Semester', '2nd Semester', 'Summer'];
const YEAR_LABELS = { 1: '1st Year', 2: '2nd Year', 3: '3rd Year', 4: '4th Year', 5: '5th Year' };

export function AdminOverview() {
  const { data, error, loading, reload } = useLoad(() => api.adminOverview());
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  return <>
    <PageHead title="Administrator overview" subtitle="Manage accounts and academic structure. Classroom content and grades remain private to professors." />
    <Figures items={[
      ['Students', data.students], ['Professors', data.professors], ['Administrators', data.admins],
      ['Classrooms', data.classrooms], ['Inactive accounts', data.inactive],
    ]} />
    <section className="panel">
      <div className="section-head"><h2>Recent administrator activity</h2><IconButton name="refresh" label="Refresh activity" onClick={reload} /></div>
      {!data.logs?.length ? <div className="panel-body"><Empty title="No activity recorded yet" /></div> :
        <ul className="list">{data.logs.map((log) => <li key={log.log_id}><div className="list-row"><div className="grow"><strong>{String(log.action).replaceAll('_', ' ')}</strong><small>{log.actor || 'Administrator'} · {fmtDate(log.created_at)}</small></div><small className="muted">{log.target_user_id ? `User #${log.target_user_id}` : 'System'}</small></div></li>)}</ul>}
    </section>
  </>;
}

export function ManageUsers() {
  const askConfirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.adminUsers());
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [editor, setEditor] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const [notice, setNotice] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const users = list(data, 'users');
  const visible = useMemo(() => users.filter((u) => {
    const q = query.toLowerCase();
    const matches = !q || [fullName(u), u.email, u.student_number].filter(Boolean).some((x) => String(x).toLowerCase().includes(q));
    return matches && (!role || u.role === role);
  }), [users, query, role]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;

  const setStatus = async (u) => {
    const next = u.status === 'active' ? 'inactive' : 'active';
    try { await api.setUserStatus(u.user_id, next); reload(); }
    catch (err) { setNotice(['error', err.message]); }
  };
  const reset = async (u) => {
    try { const res = await api.adminResetPassword(u.user_id); setCredentials([{ ...u, temporary_password: res.temporary_password }]); }
    catch (err) { setNotice(['error', err.message]); }
  };
  const remove = async (u) => {
    const ok = await askConfirm({ title: `Delete ${fullName(u)}?`, message: 'Accounts with classroom, submission or academic history cannot be deleted; deactivate them instead.', confirmLabel: 'Delete account', tone: 'danger' });
    if (!ok) return;
    try { await api.removeUser(u.user_id); reload(); }
    catch (err) { setNotice(['error', err.message]); }
  };
  const downloadTemplate = () => exportToCsv('coderoom-account-import-template.csv', [
    { first_name: 'Maria', middle_name: 'Santos', last_name: 'Reyes', email: 'maria.reyes@example.com', role: 'professor' },
  ], ['first_name', 'middle_name', 'last_name', 'email', 'role']);
  const importUsers = async (e) => {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    try {
      const parsed = await parseCsvFile(importFile);
      const problems = validateRosterRows(parsed, { requireStudentNumber: false });
      if (problems.length) throw new Error(problems.join(' '));
      const rows = parsed.map((r) => ({
        first_name: r.first_name, middle_name: r.middle_name || null, last_name: r.last_name, email: r.email,
        role: r.role || 'professor',
      }));
      const result = await api.importAdminUsers(rows);
      setCredentials(result.created || []);
      setNotice(['success', `Import complete: ${result.created?.length || 0} created, ${result.existing?.length || 0} already existed, ${result.skipped?.length || 0} skipped.`]);
      setImportFile(null);
      reload();
    } catch (err) { setNotice(['error', err.message || 'The file could not be imported.']); }
    finally { setImporting(false); }
  };

  return <>
    <PageHead title="People" subtitle="Create, import and manage administrator, professor and student accounts.">
      <button className="btn btn-primary" onClick={() => setEditor({})}>Add account</button>
    </PageHead>
    {notice && <Alert kind={notice[0]}>{notice[1]}</Alert>}
    <section className="panel">
      <div className="panel-body">
        <div className="form-grid">
          <Field label="Search"><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, email or student number" /></Field>
          <Field label="Role"><select value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option><option value="admin">Admin</option><option value="professor">Professor</option><option value="student">Student</option></select></Field>
        </div>
        <div className="row wrap"><span className="muted">{visible.length} of {users.length} accounts</span><IconButton name="download" label="Export account list" onClick={() => exportToCsv('coderoom-users.csv', visible.map((u) => ({ user_id: u.user_id, first_name: u.first_name, last_name: u.last_name, email: u.email, role: u.role, status: u.status, student_number: u.student_number || '' })))} /></div>
      </div>
      {visible.length === 0 ? <div className="panel-body"><Empty title="No matching accounts" /></div> : <div className="table-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>Academic record</th><th>Status</th><th /></tr></thead><tbody>
        {visible.map((u) => <tr key={u.user_id}>
          <td><strong>{fullName(u)}</strong><small>{u.email}</small></td>
          <td>{u.role}</td>
          <td>{u.role === 'student' ? [u.student_number, u.section?.label || u.section_label].filter(Boolean).join(' · ') || '—' : '—'}</td>
          <td><Badge tone={u.status === 'active' ? 'green' : 'red'}>{u.status || 'active'}</Badge></td>
          <td><RowMenu items={[
            ...(u.role === 'student' ? [] : [{ label: 'Edit account', icon: 'edit', onClick: () => setEditor(u) }]),
            { label: 'Reset password', icon: 'key-round', onClick: () => reset(u) },
            { label: u.status === 'active' ? 'Deactivate' : 'Reactivate', icon: 'user-round', onClick: () => setStatus(u) },
            ...(u.role === 'student' ? [] : [{ label: 'Delete account', icon: 'trash', danger: true, onClick: () => remove(u) }]),
          ]} /></td>
        </tr>)}
      </tbody></table></div>}
    </section>
    <section className="panel">
      <div className="section-head"><h2>Batch import</h2></div>
      <div className="panel-body"><form onSubmit={importUsers}>
        <p className="muted">CSV columns: first_name, last_name, email. Optional: middle_name and role (professor or admin). Student accounts are created by professors from their classroom rosters.</p>
        <Field label="CSV file"><input type="file" accept=".csv,text/csv" onChange={(e) => setImportFile(e.target.files?.[0] || null)} /></Field>
        <p className="muted">The template has one sample row. Replace it with real account details before importing. The role column is optional; if you include it, use professor or admin.</p>
        <button type="button" className="btn btn-secondary" onClick={downloadTemplate}>Download CSV Template</button>{' '}
        <button className="btn btn-secondary" disabled={!importFile || importing}>{importing ? 'Importing…' : 'Import accounts'}</button>
      </form></div>
    </section>
    {editor && <UserForm user={editor} onClose={() => setEditor(null)} onSaved={(res) => { setEditor(null); reload(); if (res?.temporary_password) setCredentials([{ ...res.user, temporary_password: res.temporary_password }]); }} />}
    {credentials && <CredentialsModal rows={credentials} onClose={() => setCredentials(null)} />}
  </>;
}

export function AddProfessorScreen({ go }) {
  const [credentials, setCredentials] = useState(null);
  return <>{!credentials && <UserForm user={{ role: 'professor' }} onClose={() => go('admin-users')} onSaved={(res) => { if (res?.temporary_password) setCredentials([{ ...res.user, temporary_password: res.temporary_password }]); else go('admin-users'); }} />}{credentials && <CredentialsModal rows={credentials} onClose={() => { setCredentials(null); go('admin-users'); }} />}</>;
}

function UserForm({ user, onClose, onSaved }) {
  const editing = !!user.user_id;
  const [f, setF] = useState({
    first_name: user.first_name || '', middle_name: user.middle_name || '', last_name: user.last_name || '',
    email: user.email || '', role: user.role || 'professor',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setF((prev) => ({ ...prev, [key]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (!f.first_name.trim() || !f.last_name.trim() || !EMAIL_RE.test(f.email.trim())) return setError('Enter first name, last name and a valid email.');
    setBusy(true); setError('');
    try {
      const payload = { ...f };
      const result = editing ? await api.updateUser(user.user_id, payload) : await api.addUser(payload);
      onSaved(result);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return <Modal title={editing ? 'Edit account' : 'Create account'} onClose={onClose} wide><form onSubmit={submit}>
    <Alert>{error}</Alert>
    <div className="form-grid"><Field label="First name"><input value={f.first_name} onChange={set('first_name')} /></Field><Field label="Middle name" optional><input value={f.middle_name} onChange={set('middle_name')} /></Field><Field label="Last name"><input value={f.last_name} onChange={set('last_name')} /></Field><Field label="Email"><input type="email" value={f.email} onChange={set('email')} /></Field></div>
    <Field label="Role"><select value={f.role} onChange={set('role')}><option value="professor">Professor</option><option value="admin">Administrator</option></select></Field>
    {!editing && <p className="muted">A temporary password will be generated and shown once after creation.</p>}
    <div className="form-actions"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save account' : 'Create account'}</button></div>
  </form></Modal>;
}

function CredentialsModal({ rows, onClose }) {
  return <Modal title="Temporary passwords — save these now" onClose={onClose} wide>
    <p>These credentials are shown only once. Copy or export them and distribute them securely.</p>
    {rows.length ? <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Temporary password</th></tr></thead><tbody>{rows.map((u, i) => <tr key={u.user_id || i}><td>{fullName(u)}</td><td>{u.email}</td><td><code>{u.temporary_password}</code></td></tr>)}</tbody></table></div> : <Empty title="No new accounts were created" />}
    <div className="form-actions"><button className="btn btn-secondary" disabled={!rows.length} onClick={() => exportToCsv('coderoom-temporary-passwords.csv', rows)}>Export CSV</button><button className="btn btn-primary" onClick={onClose}>I saved these</button></div>
  </Modal>;
}

export function AcademicStructure() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [programData, sectionData, termData] = await Promise.all([api.adminPrograms(), api.adminSections(), api.adminTerms()]);
    return { programs: programData.programs || [], sections: sectionData.sections || [], terms: termData.terms || [], current_term: termData.current_term };
  });
  const [notice, setNotice] = useState(null);
  const [program, setProgram] = useState({ code: '', name: '' });
  const [section, setSection] = useState({ program_id: '', year_level: '1', name: '' });
  const [term, setTerm] = useState({ school_year: '', semester: '1st Semester', make_current: true });
  const [busy, setBusy] = useState(false);
  const askConfirm = useConfirm();
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const run = async (fn, message) => { setBusy(true); setNotice(null); try { await fn(); setNotice(['success', message]); reload(); } catch (err) { setNotice(['error', err.message]); } finally { setBusy(false); } };
  const removeSection = async (s) => { if (await askConfirm({ title: `Delete ${s.label}?`, message: 'Sections referenced by classrooms or academic records are retained as history.', confirmLabel: 'Delete section', tone: 'danger' })) run(() => api.deleteSection(s.section_id), 'Section deleted.'); };
  return <>
    <PageHead title="Academic structure" subtitle="Programs and sections are managed by administrators. Academic terms organize classroom offerings." />
    {notice && <Alert kind={notice[0]}>{notice[1]}</Alert>}
    <div className="two-col">
      <section className="panel"><div className="section-head"><h2>Programs</h2></div><div className="panel-body"><form onSubmit={(e) => { e.preventDefault(); run(async () => { await api.createProgram(program); setProgram({ code: '', name: '' }); }, 'Program created.'); }}>
        <Field label="Program code"><input value={program.code} onChange={(e) => setProgram({ ...program, code: e.target.value.toUpperCase() })} placeholder="BSCS" /></Field><Field label="Program name"><input value={program.name} onChange={(e) => setProgram({ ...program, name: e.target.value })} placeholder="Bachelor of Science in Computer Science" /></Field><button className="btn btn-primary" disabled={busy}>Add program</button>
      </form></div><ul className="list">{data.programs.map((p) => <li key={p.program_id}><div className="list-row"><div className="grow"><strong>{p.code}</strong><small>{p.name}</small></div><Badge tone={p.is_active ? 'green' : 'neutral'}>{p.is_active ? 'Active' : 'Inactive'}</Badge><IconButton name={p.is_active ? 'lock' : 'unlock'} label={p.is_active ? 'Deactivate program' : 'Activate program'} onClick={() => run(() => api.updateProgram(p.program_id, { is_active: !p.is_active }), 'Program updated.')} /></div></li>)}</ul></section>
      <section className="panel"><div className="section-head"><h2>Sections</h2></div><div className="panel-body"><form onSubmit={(e) => { e.preventDefault(); run(async () => { await api.createSection({ ...section, program_id: Number(section.program_id), year_level: Number(section.year_level) }); setSection({ ...section, name: '' }); }, 'Section created.'); }}>
        <Field label="Program"><select value={section.program_id} onChange={(e) => setSection({ ...section, program_id: e.target.value })}><option value="">Select program</option>{data.programs.filter((p) => p.is_active).map((p) => <option key={p.program_id} value={p.program_id}>{p.code}</option>)}</select></Field><div className="form-grid"><Field label="Year level"><select value={section.year_level} onChange={(e) => setSection({ ...section, year_level: e.target.value })}>{Object.entries(YEAR_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field><Field label="Section name"><input value={section.name} onChange={(e) => setSection({ ...section, name: e.target.value.toUpperCase() })} placeholder="A" /></Field></div><button className="btn btn-primary" disabled={busy || !section.program_id}>Add section</button>
      </form></div><ul className="list">{data.sections.map((s) => <li key={s.section_id}><div className="list-row"><div className="grow"><strong>{s.label}</strong><small>{YEAR_LABELS[s.year_level] || `Year ${s.year_level}`}</small></div><IconButton name="trash" label={`Delete section ${s.label}`} onClick={() => removeSection(s)} /></div></li>)}</ul></section>
    </div>
    <section className="panel"><div className="section-head"><h2>Academic terms</h2>{data.current_term && <Badge tone="green">Current: {data.current_term.school_year} · {data.current_term.semester}</Badge>}</div><div className="panel-body"><form onSubmit={(e) => { e.preventDefault(); run(() => api.createTerm(term), 'Academic term created.'); }}>
      <div className="form-grid"><Field label="School year"><input value={term.school_year} onChange={(e) => setTerm({ ...term, school_year: e.target.value })} placeholder="2026-2027" /></Field><Field label="Semester"><select value={term.semester} onChange={(e) => setTerm({ ...term, semester: e.target.value })}>{SEMESTERS.map((s) => <option key={s}>{s}</option>)}</select></Field></div><label className="check-row"><input type="checkbox" checked={term.make_current} onChange={(e) => setTerm({ ...term, make_current: e.target.checked })} /> Make this the current term</label><button className="btn btn-primary" disabled={busy}>Add term</button>
    </form></div><ul className="list">{data.terms.map((t) => <li key={t.term_id}><div className="list-row"><div className="grow"><strong>{t.school_year} · {t.semester}</strong><small>{t.status}</small></div>{t.is_current && <Badge tone="green">Current</Badge>}{!t.is_current && t.status !== 'closed' && <IconButton name="checkCircle" label={`Make ${t.school_year} ${t.semester} current`} onClick={() => run(() => api.setCurrentTerm(t.term_id), 'Current term updated.')} />}{t.status !== 'closed' && <IconButton name="lock" label={`Close ${t.school_year} ${t.semester}`} onClick={() => run(() => api.closeTerm(t.term_id), 'Term closed.')} />}</div></li>)}</ul></section>
  </>;
}
