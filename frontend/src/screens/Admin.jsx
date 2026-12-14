import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import {
  Alert, Badge, Empty, Field, Figures, Icon, IconButton, Loading, Modal, PageHead, RowMenu, fmtDate, fullName, useConfirm, useLoad,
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
  const [selected, setSelected] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importError, setImportError] = useState('');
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
  // Admins are left out so a bulk action can never lock everyone out. Only rows on screen count as selected.
  const selectable = visible.filter((u) => u.role !== 'admin');
  const picked = selectable.filter((u) => selected.has(u.user_id));
  const allPicked = selectable.length > 0 && picked.length === selectable.length;
  const toggle = (id) => setSelected((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  const bulkStatus = async (status) => {
    const targets = picked.filter((u) => (status === 'active') !== (u.status === 'active'));
    const noun = `${targets.length} account${targets.length === 1 ? '' : 's'}`;
    const off = status === 'inactive';
    const ok = await askConfirm({
      title: `${off ? 'Deactivate' : 'Reactivate'} ${noun}?`,
      message: off ? 'They cannot sign in until you reactivate them. Their classes, submissions and grades are kept.' : 'They will be able to sign in again.',
      confirmLabel: `${off ? 'Deactivate' : 'Reactivate'} ${noun}`,
      tone: off ? 'danger' : 'primary',
    });
    if (!ok) return;
    setBulkBusy(true);
    const failed = [];
    for (const u of targets) {
      try { await api.setUserStatus(u.user_id, status); }
      catch (err) { failed.push(`${fullName(u)}: ${err.message}`); }
    }
    setBulkBusy(false);
    setSelected(new Set());
    const done = targets.length - failed.length;
    const summary = `${done} account${done === 1 ? '' : 's'} ${off ? 'deactivated' : 'reactivated'}.`;
    setNotice(failed.length ? ['error', `${summary} ${failed.length} could not be changed. ${failed.join(' ')}`] : ['success', summary]);
    reload();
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
  const exportAccounts = () => exportToCsv('coderoom-users.csv', visible.map((u) => ({ user_id: u.user_id, first_name: u.first_name, last_name: u.last_name, email: u.email, role: u.role, status: u.status, student_number: u.student_number || '' })));
  const openImport = () => { setImportFile(null); setImportError(''); setImportOpen(true); };
  const importUsers = async (e) => {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    setImportError('');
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
      setImportOpen(false);
      reload();
    } catch (err) { setImportError(err.message || 'The file could not be imported.'); }
    finally { setImporting(false); }
  };

  return <>
    <PageHead title="People" subtitle="Create, import and manage administrator, professor and student accounts.">
      <button className="btn btn-primary" onClick={() => setEditor({})}>Add account</button>
      <RowMenu items={[
        { label: 'Import accounts (CSV)', icon: 'upload', onClick: openImport },
        { label: 'Export accounts (CSV)', icon: 'download', onClick: exportAccounts },
      ]} />
    </PageHead>
    {notice && <Alert kind={notice[0]}>{notice[1]}</Alert>}
    <section className="panel">
      <div className="panel-body">
        <div className="form-grid">
          <Field label="Search"><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, email or student number" /></Field>
          <Field label="Role"><select value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option><option value="admin">Admin</option><option value="professor">Professor</option><option value="student">Student</option></select></Field>
        </div>
        <div className="row wrap"><span className="muted">{visible.length} of {users.length} accounts</span><IconButton name="download" label="Export account list" onClick={() => exportToCsv('coderoom-users.csv', visible.map((u) => ({ user_id: u.user_id, first_name: u.first_name, last_name: u.last_name, email: u.email, role: u.role, status: u.status, student_number: u.student_number || '' })))} /></div>
        {picked.length > 0 && <div className="row wrap bulk-bar" role="group" aria-label="Selected accounts">
          <strong>{picked.length} selected</strong>
          <button type="button" className="btn btn-secondary sm" disabled={bulkBusy || !picked.some((u) => u.status === 'active')} onClick={() => bulkStatus('inactive')}>{bulkBusy ? 'Saving…' : 'Deactivate selected'}</button>
          <button type="button" className="btn btn-secondary sm" disabled={bulkBusy || !picked.some((u) => u.status !== 'active')} onClick={() => bulkStatus('active')}>Reactivate selected</button>
          <button type="button" className="btn btn-ghost sm" disabled={bulkBusy} onClick={() => setSelected(new Set())}>Clear</button>
        </div>}
      </div>
      {visible.length === 0 ? <div className="panel-body"><Empty title="No matching accounts" /></div> : <div className="table-wrap"><table><thead><tr><th className="pick"><input type="checkbox" aria-label="Select all students and professors shown" checked={allPicked} disabled={!selectable.length || bulkBusy} ref={(el) => { if (el) el.indeterminate = picked.length > 0 && !allPicked; }} onChange={() => setSelected(allPicked ? new Set() : new Set(selectable.map((u) => u.user_id)))} /></th><th>Name</th><th>Role</th><th>Academic record</th><th>Status</th><th /></tr></thead><tbody>
        {visible.map((u) => <tr key={u.user_id}>
          <td className="pick">{u.role !== 'admin' && <input type="checkbox" aria-label={`Select ${fullName(u)}`} checked={selected.has(u.user_id)} disabled={bulkBusy} onChange={() => toggle(u.user_id)} />}</td>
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
    {importOpen && <Modal title="Import accounts" onClose={() => setImportOpen(false)}><form onSubmit={importUsers}>
      <Alert>{importError}</Alert>
      <p className="muted">Required CSV columns: first_name, last_name, email. Optional: middle_name, role (professor or admin). Professors import students from their own classes.</p>
      <Field label="CSV file"><input type="file" accept=".csv,text/csv" onChange={(e) => setImportFile(e.target.files?.[0] || null)} /></Field>
      <p className="muted">The template has one sample row. Replace it with real account details before importing.</p>
      <button type="button" className="btn btn-secondary" onClick={downloadTemplate}>Download CSV Template</button>
      <div className="form-actions"><button type="button" className="btn btn-ghost" onClick={() => setImportOpen(false)}>Cancel</button><button className="btn btn-primary" disabled={!importFile || importing}>{importing ? 'Importing…' : 'Import accounts'}</button></div>
    </form></Modal>}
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

// Terms first (everything is scheduled in one), then each program with its own sections.
// Adding is occasional, so each form opens in place, next to the list it adds to.
export function AcademicStructure() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [programData, sectionData, termData] = await Promise.all([api.adminPrograms(), api.adminSections(), api.adminTerms()]);
    return { programs: programData.programs || [], sections: sectionData.sections || [], terms: termData.terms || [] };
  });
  const [notice, setNotice] = useState(null);
  const [adding, setAdding] = useState(null); // 'term', 'program', or the program_id that gets a section
  const [busy, setBusy] = useState(false);
  const askConfirm = useConfirm();
  if (loading && !data) return <Loading />;
  if (error) return <Alert>{error}</Alert>;

  const run = async (fn, message) => {
    setBusy(true);
    setNotice(null);
    try { await fn(); setAdding(null); setNotice(['success', message]); reload(); }
    catch (err) { setNotice(['error', err.message]); }
    finally { setBusy(false); }
  };
  const open = (key) => { setNotice(null); setAdding(adding === key ? null : key); };
  const removeSection = async (s) => {
    if (await askConfirm({ title: `Delete ${s.label}?`, message: 'Sections referenced by classrooms or academic records are retained as history.', confirmLabel: 'Delete section', tone: 'danger' })) {
      run(() => api.deleteSection(s.section_id), 'Section deleted.');
    }
  };
  const form = { busy, error: notice?.[0] === 'error' ? notice[1] : '', onCancel: () => open(adding) };

  return <>
    <PageHead title="Academic structure" subtitle="The terms, programs and sections that classes are created in." />
    {notice && !(adding && notice[0] === 'error') && <Alert kind={notice[0]}>{notice[1]}</Alert>}
    <div className="stack academic">
      <section className="panel">
        <div className="section-head"><h2>Academic terms</h2><AddButton label="Add term" expanded={adding === 'term'} onClick={() => open('term')} /></div>
        {adding === 'term' && <TermForm {...form} onSubmit={(term) => run(() => api.createTerm(term), 'Academic term created.')} />}
        {data.terms.length === 0 ? <Empty title="No terms yet">Add the current school year and semester so professors can create classes.</Empty> : (
          <ul className="list">{data.terms.map((t) => (
            <li key={t.term_id}><div className="list-row">
              <div className="grow"><strong>{t.school_year} · {t.semester}</strong></div>
              <div className="side">
                {t.is_current ? <Badge tone="green">Current</Badge> : t.status === 'closed' && <Badge tone="neutral">Closed</Badge>}
                {!t.is_current && t.status !== 'closed' && <IconButton name="checkCircle" label={`Make ${t.school_year} ${t.semester} current`} disabled={busy} onClick={() => run(() => api.setCurrentTerm(t.term_id), 'Current term updated.')} />}
                {t.status !== 'closed' && <IconButton name="lock" label={`Close ${t.school_year} ${t.semester}`} disabled={busy} onClick={() => run(() => api.closeTerm(t.term_id), 'Term closed.')} />}
              </div>
            </div></li>
          ))}</ul>
        )}
      </section>

      <section className="panel">
        <div className="section-head"><h2>Programs and sections</h2><AddButton label="Add program" expanded={adding === 'program'} onClick={() => open('program')} /></div>
        {adding === 'program' && <ProgramForm {...form} onSubmit={(program) => run(() => api.createProgram(program), 'Program created.')} />}
        {data.programs.length === 0 ? <Empty title="No programs yet">Add a program, then give it sections.</Empty> : (
          <ul className="list">{data.programs.map((p) => {
            const sections = data.sections.filter((s) => Number(s.program_id) === Number(p.program_id));
            const years = [...new Set(sections.map((s) => Number(s.year_level)))].sort((a, b) => a - b);
            return (
              <li key={p.program_id} className="program">
                <div className="program-head">
                  <div className="grow"><h3>{p.code}</h3>{p.name !== p.code && <small>{p.name}</small>}</div>
                  <div className="side">
                    {!p.is_active && <Badge tone="neutral">Inactive</Badge>}
                    {p.is_active && <AddButton label="Add section" expanded={adding === p.program_id} onClick={() => open(p.program_id)} />}
                    <IconButton name={p.is_active ? 'lock' : 'unlock'} label={p.is_active ? 'Deactivate program' : 'Activate program'} disabled={busy} onClick={() => run(() => api.updateProgram(p.program_id, { is_active: !p.is_active }), 'Program updated.')} />
                  </div>
                </div>
                {adding === p.program_id && <SectionForm {...form} onSubmit={(section) => run(() => api.createSection({ ...section, program_id: Number(p.program_id) }), 'Section created.')} />}
                {years.length === 0 ? <p className="muted program-empty">No sections yet.</p> : (
                  <dl className="program-years">{years.map((year) => (
                    <div key={year}>
                      <dt>{YEAR_LABELS[year] || `Year ${year}`}</dt>
                      <dd>{sections.filter((s) => Number(s.year_level) === year).map((s) => (
                        <span className="section-tag" key={s.section_id}>{s.name}
                          <IconButton name="trash" label={`Delete section ${s.label}`} disabled={busy} onClick={() => removeSection(s)} />
                        </span>
                      ))}</dd>
                    </div>
                  ))}</dl>
                )}
              </li>
            );
          })}</ul>
        )}
      </section>
    </div>
  </>;
}

function AddButton({ label, expanded, onClick }) {
  return <button type="button" className="btn btn-secondary sm" aria-expanded={expanded} onClick={onClick}><Icon name="plus" size={15} /> {label}</button>;
}

function InlineForm({ submitLabel, busy, error, onCancel, onSubmit, children }) {
  return (
    <form className="inline-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      {error && <Alert>{error}</Alert>}
      <div className="inline-form-fields">
        {children}
        <div className="row">
          <button className="btn btn-primary" disabled={busy}>{submitLabel}</button>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </form>
  );
}

function TermForm({ onSubmit, ...form }) {
  const [term, setTerm] = useState({ school_year: '', semester: SEMESTERS[0], make_current: true });
  return (
    <InlineForm {...form} submitLabel="Save term" onSubmit={() => onSubmit(term)}>
      <Field label="School year"><input required autoFocus value={term.school_year} onChange={(e) => setTerm({ ...term, school_year: e.target.value })} placeholder="2026-2027" /></Field>
      <Field label="Semester"><select value={term.semester} onChange={(e) => setTerm({ ...term, semester: e.target.value })}>{SEMESTERS.map((s) => <option key={s}>{s}</option>)}</select></Field>
      <label className="check-row"><input type="checkbox" checked={term.make_current} onChange={(e) => setTerm({ ...term, make_current: e.target.checked })} /> Make this the current term</label>
    </InlineForm>
  );
}

function ProgramForm({ onSubmit, ...form }) {
  const [program, setProgram] = useState({ code: '', name: '' });
  return (
    <InlineForm {...form} submitLabel="Save program" onSubmit={() => onSubmit(program)}>
      <Field label="Program code"><input required autoFocus value={program.code} onChange={(e) => setProgram({ ...program, code: e.target.value.toUpperCase() })} placeholder="BSCS" /></Field>
      <Field label="Program name"><input required value={program.name} onChange={(e) => setProgram({ ...program, name: e.target.value })} placeholder="Bachelor of Science in Computer Science" /></Field>
    </InlineForm>
  );
}

function SectionForm({ onSubmit, ...form }) {
  const [section, setSection] = useState({ year_level: '1', name: '' });
  return (
    <InlineForm {...form} submitLabel="Save section" onSubmit={() => onSubmit({ year_level: Number(section.year_level), name: section.name })}>
      <Field label="Year level"><select autoFocus value={section.year_level} onChange={(e) => setSection({ ...section, year_level: e.target.value })}>{Object.entries(YEAR_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
      <Field label="Section name"><input required value={section.name} onChange={(e) => setSection({ ...section, name: e.target.value.toUpperCase() })} placeholder="2A" /></Field>
    </InlineForm>
  );
}
