import { useState } from 'react';
import { api } from '../../api.js';
import { useConfirm, Alert, Empty, Field, Icon, Loading, Modal, PageHead, Stat, useLoad, RowMenu } from '../../components.jsx';
import { list, PROGRAMS, BANNER_THEMES, isArchived, roomKey, uniqSorted, EMPTY_FILTERS, setRoomArchived, removeRoom } from './shared.jsx';


function filterRooms(rooms, query, f) {
  const q = query.trim().toLowerCase();
  return rooms.filter((r) => {
    const hay = [r.name, r.subject_code, r.professor_name, r.section].map((x) => (x || '').toLowerCase());
    return (!q || hay.some((h) => h.includes(q)))
      && (!f.program || (r.program || '').toUpperCase() === f.program.toUpperCase())
      && (!f.schoolYear || r.school_year === f.schoolYear)
      && (!f.semester || r.semester === f.semester)
      && (!f.yearLevel || r.year_level === f.yearLevel)
      && (!f.section || r.section === f.section);
  });
}


// Identical in structure to the filter bar in Student.jsx.
function RoomFilterBar({ query, onQuery, filters, onFilters, options }) {
  const [draft, setDraft] = useState(query);
  const apply = (e) => { e.preventDefault(); onQuery(draft.trim()); };
  const clear = () => { setDraft(''); onQuery(''); };
  const dirty = query || Object.values(filters).some(Boolean);
  const pick = (key, label, items) => (
    <select className="filter-pill" value={filters[key]} onChange={(e) => onFilters({ ...filters, [key]: e.target.value })}>
      <option value="">{label}</option>
      {items.map((v) => <option key={v} value={v}>{v}</option>)}
    </select>
  );
  return (
    <div className="filter-toolbar">
      <form onSubmit={apply} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          type="text"
          placeholder="Search by subject code, title, or instructor..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="filter-search-input"
          style={{ minWidth: 300 }}
        />
        {draft && (
          <button type="button" className="filter-reset" onClick={clear} aria-label="Clear search">
            <Icon name="x" size={13} />
          </button>
        )}
        <button type="submit" className="btn btn-secondary" style={{ minHeight: 36 }}>Search</button>
      </form>
      {pick('program', 'All Programs', options.programs)}
      {pick('schoolYear', 'All School Years', options.schoolYears)}
      {pick('semester', 'All Semesters', options.semesters)}
      {pick('yearLevel', 'All Year Levels', options.yearLevels)}
      {pick('section', 'All Sections', options.sections)}
      {dirty && (
        <button type="button" className="filter-reset" onClick={() => { clear(); onFilters(EMPTY_FILTERS); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Icon name="refresh" size={13} /> Reset Filters
        </button>
      )}
    </div>
  );
}


function ProfRoomCard({ r, idx, go, onChanged, onError }) {
  const askConfirm = useConfirm();
  const theme = BANNER_THEMES[idx % BANNER_THEMES.length];
  const instructorName = r.professor_name || 'Prof. Faculty';
  const initials = instructorName.split(' ').map((n) => n[0]).join('').substring(0, 2);
  const archived = isArchived(r);

  const act = async (e, fn) => {
    e.stopPropagation();
    try { await fn(); onChanged(); } catch (err) { onError(err.message); }
  };
  const toggleArchive = async (e) => {
    e.stopPropagation();
    const ok = await askConfirm(archived
      ? { title: 'Restore class?', message: `Restore "${r.name}" to your active classes?`, confirmLabel: 'Restore class' }
      : { title: 'Archive class?', message: `Archive "${r.name}"? It moves to Archived classes and you can restore it later.`, confirmLabel: 'Archive class' });
    if (!ok) return;
    act(e, () => setRoomArchived(r, !archived));
  };
  const remove = async (e) => {
    e.stopPropagation();
    const res = await askConfirm({
      title: 'Delete class?',
      message: `Delete "${r.name}"? All of its challenges and submissions will be removed. This cannot be undone.`,
      confirmLabel: 'Delete class',
      tone: 'danger',
      withReason: true,
      reasonPlaceholder: 'Reason for deleting class (e.g. End of semester, duplicate section, testing)...',
    });
    if (!res) return;
    const reason = typeof res === 'object' ? res.reason : '';
    act(e, () => removeRoom(r, reason));
  };

  return (
    <div className="room-card classroom-banner-card" onClick={() => go('prof-room', { roomId: roomKey(r) })}>
      <div className="classroom-card-banner" style={{ background: theme.bg, opacity: archived ? 0.75 : 1 }}>
        <div className="classroom-banner-head">
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="classroom-subject-code">{r.subject_code || 'CS LAB'}</span>
            <span className="classroom-program-pill">{r.program || 'BSCS'}</span>
          </div>
          <div className="classroom-card-actions" onClick={(e) => e.stopPropagation()}>
            <RowMenu
              icon="dots"
              items={[
                {
                  label: archived ? 'Restore Class' : 'Archive Class',
                  icon: 'archive',
                  onClick: toggleArchive,
                },
                {
                  label: 'Delete Class',
                  icon: 'xCircle',
                  danger: true,
                  onClick: remove,
                },
              ]}
            />
          </div>
        </div>
        <h3 className="classroom-room-title">{r.name}</h3>
        <p className="classroom-section-sub">
          {[r.section, r.year_level].filter(Boolean).join(' · ') || 'Class Section'}
        </p>
        <p className="classroom-instructor-name">{instructorName}</p>
        <div className="classroom-instructor-avatar" title={instructorName}>{initials}</div>
      </div>

      <div className="room-body">
        <div className="room-stats-row">
          <span><b>{r.challenge_count ?? 0}</b> challenges</span>
          <span><b>{r.student_count ?? 0}</b> students</span>
        </div>
        <div className="metadata-badges">
          {r.school_year && <span>{r.school_year}</span>}
          {r.semester && <span>{r.semester}</span>}
        </div>
        <div className="join-code">
          <span>JOIN CODE</span>
          <strong>{r.join_code}</strong>
        </div>
      </div>
    </div>
  );
}


// Unified Professor Home: KPIs + Coding Rooms grid. Also renders the Archived classes screen.
function ProfHome({ go, archivedView = false }) {
  const { data: dash } = useLoad(() => (archivedView ? Promise.resolve(null) : api.dashboard()), [archivedView]);
  const { data: termData } = useLoad(() => api.academicTerm());
  const { data, error, loading, reload } = useLoad(
    () => api.rooms(archivedView ? { archived: 1 } : {}),
    [archivedView]
  );
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [actionError, setActionError] = useState('');

  const d = dash || {};
  const pendingCount = d.pending_count ?? list(d.pending_reviews, 'items').length;
  const allRooms = list(data, 'rooms');
  const scoped = allRooms.filter((r) => (archivedView ? isArchived(r) : !isArchived(r)));
  const rooms = filterRooms(scoped, query, filters);

  const options = {
    programs: uniqSorted(PROGRAMS, scoped.map((r) => r.program)),
    schoolYears: uniqSorted(termData?.available_school_years || [], scoped.map((r) => r.school_year)),
    semesters: uniqSorted(termData?.available_semesters || [], scoped.map((r) => r.semester)),
    yearLevels: uniqSorted(termData?.available_year_levels || [], scoped.map((r) => r.year_level)),
    sections: uniqSorted(termData?.available_sections || [], scoped.map((r) => r.section)),
  };

  return (
    <>
      {archivedView ? (
        <PageHead eyebrow="Faculty" title="Archived classes" subtitle="Restore a class to bring it back to Home, or delete it permanently.">
          <button className="btn btn-secondary" onClick={() => go('prof-dashboard')}>Back to Home</button>
        </PageHead>
      ) : (
        <PageHead eyebrow="Professor workspace" title="Coding Rooms" subtitle="Manage your classes, challenges, and gradebooks.">
          <button className="btn btn-secondary" onClick={() => go('submissions')}>
            Review submissions{pendingCount ? ` (${pendingCount})` : ''}
          </button>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Icon name="plus" size={15} /> Create room
          </button>
        </PageHead>
      )}

      {!archivedView && (
        <div className="stats-grid">
          <Stat icon="book" label="Active rooms" value={d.rooms ?? scoped.length} subtext="Assigned classes" />
          <Stat icon="users" label="Total students" value={d.students} subtext="Enrolled students" />
          <Stat icon="file" label="Submissions" value={d.submissions} subtext="This semester" />
          <Stat icon="award" tone="success" label="Average score" value={d.average_score != null ? `${Math.round(d.average_score)}%` : '—'} subtext="Across reviewed work" />
          <Stat icon="clock" tone="warning" label="Pending reviews" value={pendingCount} subtext="Awaiting grade check" />
        </div>
      )}

      <RoomFilterBar query={query} onQuery={setQuery} filters={filters} onFilters={setFilters} options={options} />
      <Alert>{actionError}</Alert>

      {loading ? <Loading /> : error ? <Alert>{error}</Alert> : rooms.length === 0 ? (
        <div className="card">
          <Empty title={archivedView ? 'No archived classes' : 'No rooms found'}>
            {archivedView ? 'Classes you archive will show up here.' : 'Create a room or adjust your filters.'}
          </Empty>
        </div>
      ) : (
        <div className="room-grid">
          {rooms.map((r, idx) => (
            <ProfRoomCard
              key={roomKey(r)}
              r={r}
              idx={idx}
              go={go}
              onChanged={() => { setActionError(''); reload(); }}
              onError={setActionError}
            />
          ))}
        </div>
      )}

      {creating && (
        <CreateRoomModal
          termData={termData}
          onClose={() => setCreating(false)}
          onCreated={() => { setCreating(false); reload(); }}
        />
      )}
    </>
  );
}


export function ProfDashboard(props) { return <ProfHome {...props} />; }

export function ProfRooms(props) { return <ProfHome {...props} />; }

export function ProfArchived(props) { return <ProfHome {...props} archivedView />; }


// PHASE 6: CreateRoomModal with Program, Subject Code, Year & Section
function CreateRoomModal({ termData, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [subjectCode, setSubjectCode] = useState('');
  const [program, setProgram] = useState('BSCS');
  const [schoolYear, setSchoolYear] = useState(termData?.active_school_year || '2026-2027');
  const [semester, setSemester] = useState(termData?.active_semester || '1st Semester');
  const [yearLevel, setYearLevel] = useState('2nd Year');
  const [section, setSection] = useState('BSCS 2B');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const syList = termData?.available_school_years || ['2025-2026', '2026-2027', '2027-2028'];
  const semList = termData?.available_semesters || ['1st Semester', '2nd Semester', 'Summer'];
  const ylList = termData?.available_year_levels || ['1st Year', '2nd Year', '3rd Year', '4th Year'];

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setError('Give the room a course name.');
    if (!section.trim()) return setError('Please specify a section.');
    setBusy(true);
    setError('');
    try {
      await api.createRoom({
        name: name.trim(),
        subject_code: subjectCode.trim() || undefined,
        program,
        school_year: schoolYear,
        semester,
        year_level: yearLevel,
        section: section.trim(),
      });
      onCreated();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Create Coding Room" subtitle="Set up a Google Classroom-style laboratory space." onClose={onClose} wide>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="form-grid">
          <Field label="Subject Code" hint="e.g. CS 211 or IT 203">
            <input
              type="text"
              value={subjectCode}
              onChange={(e) => setSubjectCode(e.target.value)}
              placeholder="e.g. CS 211"
              autoFocus
            />
          </Field>
          <Field label="Department / Program">
            <select value={program} onChange={(e) => setProgram(e.target.value)}>
              {PROGRAMS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
        </div>

        <Field label="Course / Subject Room Title" hint="e.g. Data Structures &amp; Algorithms">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Data Structures & Algorithms"
          />
        </Field>

        <div className="form-grid">
          <Field label="School Year">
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

        <div className="form-grid">
          <Field label="Year Level">
            <select value={yearLevel} onChange={(e) => setYearLevel(e.target.value)}>
              {ylList.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
          <Field label="Section" hint="e.g. BSCS 2B">
            <input
              type="text"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="e.g. BSCS 2B"
            />
          </Field>
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create room'}</button>
        </div>
      </form>
    </Modal>
  );
}
