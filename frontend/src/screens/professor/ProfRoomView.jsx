import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useConfirm, Paginated, Alert, Badge, Empty, Icon, Loading, Modal, PageHead, Stat, fmtDate, useLoad, RowMenu } from '../../components.jsx';
import { exportToCsv, exportToJson } from '../../utils/exportImport.js';
import { isArchived, setRoomArchived, removeRoom } from './shared.jsx';


// Button that opens a small menu of actions (used for Export / Import in the room header).
function ActionDropdown({ icon, label, items }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(-1);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn btn-secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name={icon} size={14} /> {label}
        <span style={{ display: 'inline-flex', marginLeft: 2, transform: open ? 'rotate(-90deg)' : 'rotate(90deg)', transition: 'transform .15s' }}>
          <Icon name="chevron" size={13} />
        </span>
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 40, minWidth: 230,
            background: 'var(--surface, #fff)', border: '1px solid var(--line)', borderRadius: 10,
            boxShadow: '0 10px 28px rgba(15, 23, 42, .14)', padding: 6,
          }}
        >
          {items.map((it, i) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(-1)}
              onClick={() => { setOpen(false); it.onClick(); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left',
                border: 0, borderRadius: 7, padding: '9px 10px', fontSize: 13, fontWeight: 500,
                color: 'var(--ink)', cursor: 'pointer', background: hover === i ? '#f0f2f5' : 'transparent',
              }}
            >
              <Icon name={it.icon || icon} size={15} /> {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}


// Room detail page (with PHASE 2 Gradebook CSV & Challenge JSON Export/Import)
export function ProfRoomView({ roomId, go }) {
  const askConfirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.room(roomId), [roomId]);
  const [tab, setTab] = useState('stream');
  const [announcement, setAnnouncement] = useState('');
  const [posts, setPosts] = useState([
    { text: 'Remember to run your sample tests before submitting challenge solutions. Code must compile without errors.', time: 'Today, 8:30 AM' }
  ]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showEditRoom, setShowEditRoom] = useState(false);
  const [editChallengeTarget, setEditChallengeTarget] = useState(null);
  const [notice, setNotice] = useState('');

  // Live monitor state
  const [monitorChallengeId, setMonitorChallengeId] = useState(0);
  const [monitorSectionFilter, setMonitorSectionFilter] = useState('');
  const [monitorAutoRefresh, setMonitorAutoRefresh] = useState(false);
  const [monitorBusy, setMonitorBusy] = useState(false);
  const [monitorMsg, setMonitorMsg] = useState('');
  const { data: monitorData, loading: monitorLoading, error: monitorError, reload: monitorReload } = useLoad(
    () => (tab === 'monitor' ? api.liveMonitor(roomId, monitorChallengeId) : Promise.resolve(null)),
    [tab, roomId, monitorChallengeId]
  );

  // Auto-refresh every 10 seconds when on monitor tab
  useEffect(() => {
    if (tab !== 'monitor' || !monitorAutoRefresh) return undefined;
    const id = setInterval(() => monitorReload(), 10000);
    return () => clearInterval(id);
  }, [tab, monitorAutoRefresh, monitorReload]);

  const batchApproveAll = async () => {
    setMonitorBusy(true);
    setMonitorMsg('');
    try {
      const res = await api.batchApprove(roomId, monitorChallengeId || (monitorData?.active_challenge?.challenge_id), 100);
      setMonitorMsg(`${res.approved_count} submission${res.approved_count !== 1 ? 's' : ''} approved with 100% score.`);
      monitorReload();
    } catch (err) {
      setMonitorMsg(err.message);
    } finally {
      setMonitorBusy(false);
    }
  };

  const exportRegistrarCsv = () => {
    if (!monitorData?.students) return;
    const rows = monitorData.students.map((st) => ({
      student_number: st.student_number || '—',
      full_name: st.full_name,
      section: st.section || '—',
      status: st.status,
      score: st.score != null ? `${st.score}%` : '—',
      passed_tests: `${st.passed_count}/${st.total_count}`,
      tab_switches: st.tab_switches,
      flagged: st.is_flagged ? 'YES' : 'no',
    }));
    exportToCsv(`${(monitorData.room?.name || 'Room').replace(/\s+/g, '_')}_Exam_Monitor.csv`, rows);
  };

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const room = data.room || data;
  const challenges = data.challenges || room.challenges || [];
  const students = data.students || [];

  const publishAnnouncement = () => {
    if (!announcement.trim()) return;
    setPosts([{ text: announcement.trim(), time: 'Just now' }, ...posts]);
    setAnnouncement('');
  };

  const exportGradebookCsv = () => {
    const rows = students.map((st) => ({
      student_id: st.student_number || '—',
      student_name: `${st.first_name} ${st.last_name}`,
      email: st.email,
      program: st.program || room.program || 'BSCS',
      year_level: st.year_level || room.year_level || '—',
      section: st.section || room.section || '—',
      room_name: room.name,
      completed_challenges: st.completed_count ?? 0,
      average_score: st.avg_score != null ? `${st.avg_score}%` : '—',
    }));
    exportToCsv(`${room.name.replace(/\s+/g, '_')}_Gradebook.csv`, rows);
  };

  const exportChallengesJson = () => {
    exportToJson(`${room.name.replace(/\s+/g, '_')}_Challenges.json`, challenges);
  };

  const roomArchived = isArchived(room);

  const toggleArchiveRoom = async () => {
    const ok = await askConfirm(roomArchived
      ? { title: 'Restore class?', message: `Restore "${room.name}" to your active classes?`, confirmLabel: 'Restore class' }
      : { title: 'Archive class?', message: `Archive "${room.name}"? It moves to Archived classes and you can restore it later.`, confirmLabel: 'Archive class' });
    if (!ok) return;
    setNotice('');
    try {
      await setRoomArchived({ ...room, room_id: room.room_id ?? roomId }, !roomArchived);
      go(roomArchived ? 'prof-room' : 'archived', roomArchived ? { roomId } : {});
      if (roomArchived) { setNotice('Class restored.'); reload(); }
    } catch (err) {
      setNotice(`Error: ${err.message}`);
    }
  };

  const deleteChallenge = async (challenge) => {
    const ok = await askConfirm({
      title: 'Delete challenge?',
      message: `Delete "${challenge.title}"? Its test cases, submissions, grades, and review records will also be removed. This cannot be undone.`,
      confirmLabel: 'Delete challenge',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.deleteChallenge(challenge.challenge_id);
      setNotice(`Challenge "${challenge.title}" was deleted.`);
      reload();
    } catch (err) {
      setNotice(`Error: ${err.message}`);
    }
  };

  const deleteThisRoom = async () => {
    const res = await askConfirm({
      title: 'Delete class?',
      message: `Delete "${room.name}"? All of its challenges and submissions will be removed. This cannot be undone.`,
      confirmLabel: 'Delete class',
      tone: 'danger',
      withReason: true,
      reasonPlaceholder: 'Reason for deleting class (e.g. End of academic semester, duplicate section)...',
    });
    if (!res) return;
    const reason = typeof res === 'object' ? res.reason : '';
    try {
      await removeRoom({ ...room, room_id: room.room_id ?? roomId }, reason);
      go('prof-dashboard');
    } catch (err) {
      setNotice(`Error: ${err.message}`);
    }
  };

  return (
    <>
      <button className="back-link" onClick={() => go(roomArchived ? 'archived' : 'prof-dashboard')}>
        <Icon name="arrow" size={13} /> {roomArchived ? 'Back to archived classes' : 'Back to classes'}
      </button>

      <PageHead
        eyebrow={`Join code ${room.join_code} · ${room.subject_code ? `${room.subject_code} · ` : ''}${room.school_year || ''}`}
        title={room.name}
        subtitle={`${students.length || room.student_count || 0} students · ${room.program || 'BSCS'} · ${room.section || ''}`}
      >
        <ActionDropdown
          icon="download"
          label="Export"
          items={[
            { label: 'Gradebook (CSV)', icon: 'file', onClick: exportGradebookCsv },
            { label: 'Challenges (JSON)', icon: 'code', onClick: exportChallengesJson },
          ]}
        />
        <ActionDropdown
          icon="upload"
          label="Import"
          items={[
            { label: 'Challenges (JSON)', icon: 'code', onClick: () => setShowImportModal(true) },
          ]}
        />
        <RowMenu
          icon="dots"
          items={[
            {
              label: 'Edit Class',
              icon: 'edit',
              onClick: () => setShowEditRoom(true),
            },
            {
              label: roomArchived ? 'Restore Class' : 'Archive Class',
              icon: 'archive',
              onClick: toggleArchiveRoom,
            },
            {
              label: 'Delete Class',
              icon: 'xCircle',
              danger: true,
              onClick: deleteThisRoom,
            },
          ]}
        />
        {tab !== 'classwork' && (
          <button className="btn btn-primary" onClick={() => go('create-challenge', { roomId: room.room_id, roomName: room.name })}>
            <Icon name="plus" size={15} /> New challenge
          </button>
        )}
      </PageHead>

      {notice && (
        <div className="inline-notice">
          <Icon name="check" size={16} /> {notice}
        </div>
      )}

      <div className="tabs room-tabs">
        <button className={tab === 'stream' ? 'active' : ''} onClick={() => setTab('stream')}>Stream</button>
        <button className={tab === 'classwork' ? 'active' : ''} onClick={() => setTab('classwork')}>
          Classwork <span>{challenges.length}</span>
        </button>
        <button className={tab === 'people' ? 'active' : ''} onClick={() => setTab('people')}>
          People <span>{students.length}</span>
        </button>
        <button className={tab === 'monitor' ? 'active' : ''} onClick={() => setTab('monitor')}>
          <Icon name="activity" size={14} /> Live Exam Monitor
        </button>
      </div>

      {tab === 'stream' && (
        <div className="stream-layout professor-stream">
          <aside className="card room-code-card">
            <span>Room join code</span>
            <strong>{room.join_code}</strong>
            <small>Share this code with students to join</small>
            <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
              <small style={{ color: 'var(--muted)', display: 'block' }}>Program: <b>{room.program || 'BSCS'}</b></small>
              <small style={{ color: 'var(--muted)', display: 'block' }}>Section: <b>{room.section || '—'}</b></small>
            </div>
          </aside>

          <div className="stream-feed">
            <section className="card announcement-composer">
              <div className="announcement-author">
                <span className="avatar">P</span>
                <strong>Share something with your class</strong>
              </div>
              <textarea
                rows={3}
                placeholder="Write an announcement to your class..."
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setAnnouncement('')}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={publishAnnouncement}>Post announcement</button>
              </div>
            </section>

            {posts.map((post, idx) => (
              <article className="card announcement-card" key={idx}>
                <div className="announcement-author">
                  <span className="avatar">P</span>
                  <div>
                    <strong>Instructor</strong>
                    <small>{post.time}</small>
                  </div>
                </div>
                <p>{post.text}</p>
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === 'classwork' && (
        <div className="card">
          <div className="section-head">
            <div>
              <h2>Challenges &amp; Assignments</h2>
              <p>Problem sets assigned to students in this room</p>
            </div>
            <button className="btn btn-primary" onClick={() => go('create-challenge', { roomId: room.room_id, roomName: room.name })}>
              <Icon name="plus" size={15} /> New challenge
            </button>
          </div>
          {challenges.length === 0 ? (
            <Empty title="No challenges yet">Post the first challenge for this room.</Empty>
          ) : (
            <Paginated items={challenges}>{(pageItems) => (<>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Challenge</th>
                    <th>Language</th>
                    <th>Deadline</th>
                    <th>Rubric Points</th>
                    <th>Test Cases</th>
                    <th>Submissions</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((c) => (
                    <tr key={c.challenge_id}>
                      <td><strong>{c.title}</strong></td>
                      <td><Badge tone="blue">{c.language}</Badge></td>
                      <td>{fmtDate(c.deadline)}</td>
                      <td>
                        <Badge tone="green">100 pts</Badge>
                      </td>
                      <td>{c.test_case_count ?? '—'}</td>
                      <td><strong>{c.submission_count ?? 0}</strong></td>
                      <td>
                        <RowMenu items={[
                          { label: 'Edit challenge', onClick: () => setEditChallengeTarget(c.challenge_id) },
                          { label: 'Delete challenge', danger: true, onClick: () => deleteChallenge(c) },
                        ]} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>)}</Paginated>
          )}
        </div>
      )}

      {tab === 'monitor' && (
        <div className="card live-monitor-cockpit">
          <div className="section-head" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="live-indicator-dot" />
                <h2 style={{ margin: 0 }}>Live Lab Proctoring Cockpit</h2>
              </div>
              <p style={{ margin: '4px 0 0', color: 'var(--muted)' }}>
                Real-time active student coding matrix, test progress, and integrity telemetry.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-secondary ${monitorAutoRefresh ? 'active' : ''}`}
                style={{ fontSize: 12, padding: '6px 12px' }}
                onClick={() => setMonitorAutoRefresh((v) => !v)}
              >
                <Icon name="refresh" size={13} /> {monitorAutoRefresh ? 'Auto-refresh: ON (10s)' : 'Auto-refresh: OFF'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: 12, padding: '6px 12px' }}
                onClick={exportRegistrarCsv}
              >
                <Icon name="download" size={13} /> Export Registrar CSV
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ fontSize: 12, padding: '6px 14px' }}
                disabled={monitorBusy || !monitorData?.summary?.perfect_scores}
                onClick={batchApproveAll}
              >
                <Icon name="check" size={14} /> Batch Approve 100% Passes ({monitorData?.summary?.perfect_scores || 0})
              </button>
            </div>
          </div>

          {monitorMsg && (
            <div style={{ margin: '0 0 16px', padding: '10px 14px', borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: 13, color: '#166534' }}>
              {monitorMsg}
            </div>
          )}

          {/* Filters Bar: Challenge Selector & Section Filter */}
          <div className="proctor-filter-bar" style={{ display: 'flex', gap: 14, alignItems: 'center', margin: '0 0 18px', padding: '12px 14px', background: 'var(--surface-sunken, #f8fafc)', borderRadius: 8, border: '1px solid var(--line)' }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', display: 'block', marginBottom: 4 }}>
                Active Challenge
              </label>
              <select
                value={monitorChallengeId || (monitorData?.active_challenge?.challenge_id || '')}
                onChange={(e) => setMonitorChallengeId(Number(e.target.value))}
                style={{ width: '100%', padding: '6px 10px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 13 }}
              >
                {challenges.map((c) => (
                  <option key={c.challenge_id} value={c.challenge_id}>
                    {c.title} ({c.language}) — Due {fmtDate(c.deadline)}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ minWidth: 160 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', display: 'block', marginBottom: 4 }}>
                Section Filter
              </label>
              <select
                value={monitorSectionFilter}
                onChange={(e) => setMonitorSectionFilter(e.target.value)}
                style={{ width: '100%', padding: '6px 10px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 13 }}
              >
                <option value="">All Sections</option>
                {Array.from(new Set(students.map((s) => s.section).filter(Boolean))).map((sec) => (
                  <option key={sec} value={sec}>{sec}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Real-time Summary Stat Cards */}
          {monitorData?.summary && (
            <div className="proctor-stat-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12, marginBottom: 20 }}>
              <div className="proctor-stat-card total" style={{ padding: '12px 14px', borderRadius: 8, background: '#f8fafc', border: '1px solid var(--line)' }}>
                <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>Enrolled</span>
                <strong style={{ display: 'block', fontSize: 20, color: '#0f172a' }}>{monitorData.summary.total}</strong>
              </div>
              <div className="proctor-stat-card submitted" style={{ padding: '12px 14px', borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                <span style={{ fontSize: 11, color: '#166534', fontWeight: 600 }}>Submitted</span>
                <strong style={{ display: 'block', fontSize: 20, color: '#15803d' }}>{monitorData.summary.submitted}</strong>
              </div>
              <div className="proctor-stat-card coding" style={{ padding: '12px 14px', borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                <span style={{ fontSize: 11, color: '#1e40af', fontWeight: 600 }}>In Progress</span>
                <strong style={{ display: 'block', fontSize: 20, color: '#2563eb' }}>{monitorData.summary.in_progress}</strong>
              </div>
              <div className="proctor-stat-card not-started" style={{ padding: '12px 14px', borderRadius: 8, background: '#fefce8', border: '1px solid #fef08a' }}>
                <span style={{ fontSize: 11, color: '#854d0e', fontWeight: 600 }}>Not Started</span>
                <strong style={{ display: 'block', fontSize: 20, color: '#ca8a04' }}>{monitorData.summary.not_started}</strong>
              </div>
              <div className="proctor-stat-card flagged" style={{ padding: '12px 14px', borderRadius: 8, background: monitorData.summary.flagged ? '#fef2f2' : '#f8fafc', border: monitorData.summary.flagged ? '1px solid #fecaca' : '1px solid var(--line)' }}>
                <span style={{ fontSize: 11, color: monitorData.summary.flagged ? '#991b1b' : 'var(--muted)', fontWeight: 600 }}>Flagged Integrity</span>
                <strong style={{ display: 'block', fontSize: 20, color: monitorData.summary.flagged ? '#dc2626' : '#64748b' }}>{monitorData.summary.flagged}</strong>
              </div>
            </div>
          )}

          {/* Student Matrix Table */}
          {monitorLoading && !monitorData && <Loading />}
          {monitorError && <Alert>{monitorError}</Alert>}

          {monitorData?.students && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Student ID</th>
                    <th>Section</th>
                    <th>Status</th>
                    <th>Test Progress</th>
                    <th>Score</th>
                    <th>Integrity Telemetry</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {monitorData.students
                    .filter((st) => !monitorSectionFilter || st.section === monitorSectionFilter)
                    .map((st) => (
                      <tr key={st.user_id} className={st.is_flagged ? 'proctor-row-flagged' : ''}>
                        <td>
                          <strong>{st.full_name}</strong>
                        </td>
                        <td>{st.student_number || '—'}</td>
                        <td><span className="badge">{st.section || '—'}</span></td>
                        <td>
                          {st.status === 'submitted' && <span className="status status-success"><Icon name="check" size={11} /> Submitted</span>}
                          {st.status === 'in_progress' && <span className="status status-info"><Icon name="play" size={11} /> Coding</span>}
                          {st.status === 'not_started' && <span className="status status-neutral"><Icon name="clock" size={11} /> Not Started</span>}
                        </td>
                        <td>
                          {st.total_count > 0 ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontSize: 12, fontWeight: 700 }}>
                                {st.passed_count}/{st.total_count}
                              </span>
                              <div style={{ width: 60, height: 6, background: '#e2e8f0', borderRadius: 3, overflow: 'hidden' }}>
                                <div
                                  style={{
                                    height: '100%',
                                    width: `${(st.passed_count / st.total_count) * 100}%`,
                                    background: st.passed_count === st.total_count ? '#10b981' : '#3b82f6',
                                  }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--muted)', fontSize: 12 }}>—</span>
                          )}
                        </td>
                        <td>
                          <strong style={{ fontSize: 13, color: st.score != null ? (st.score >= 75 ? '#15803d' : '#b91c1c') : 'var(--muted)' }}>
                            {st.score != null ? `${st.score} pts` : '—'}
                          </strong>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            {st.tab_switches > 0 && (
                              <span className={`telemetry-pill ${st.tab_switches >= 3 ? 'warn' : ''}`} title={`${st.tab_switches} tab switches`}>
                                {st.tab_switches >= 3 && <Icon name="warning" size={11} />}
                                {st.tab_switches} tabs
                              </span>
                            )}
                            {st.window_blurs > 0 && (
                              <span className="telemetry-pill" title={`${st.window_blurs} window blurs`}>
                                {st.window_blurs} blurs
                              </span>
                            )}
                            {st.copy_attempts > 0 && (
                              <span className="telemetry-pill warn" title={`${st.copy_attempts} copy attempts`}>
                                {st.copy_attempts} copy
                              </span>
                            )}
                            {!st.tab_switches && !st.window_blurs && !st.copy_attempts && (
                              <span style={{ color: 'var(--muted)', fontSize: 11 }}>Clean</span>
                            )}
                          </div>
                        </td>
                        <td>
                          {st.submission_id ? (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ minHeight: 28, fontSize: 11, padding: '0 10px' }}
                              onClick={() => go('review', { submissionId: st.submission_id })}
                            >
                              Review
                            </button>
                          ) : (
                            <span style={{ color: 'var(--muted)', fontSize: 11 }}>No submission</span>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'people' && (
        <div className="card table-card">
          <div className="section-head">
            <div>
              <h2>Student roster</h2>
              <p>{students.length} enrolled student{students.length !== 1 ? 's' : ''}</p>
            </div>
            <button className="btn btn-secondary" onClick={exportGradebookCsv}>
              <Icon name="download" size={14} /> Export roster CSV
            </button>
          </div>
          {students.length === 0 ? (
            <Empty title="No students enrolled yet">Students can join using the room code: {room.join_code}</Empty>
          ) : (
            <Paginated items={students}>{(pageItems) => (<>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Student ID</th>
                    <th>Program &amp; Section</th>
                    <th>Email</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((st) => (
                    <tr key={st.user_id}>
                      <td>
                        <div className="person-cell">
                          <span className="avatar">
                            {`${st.first_name?.[0] || ''}${st.last_name?.[0] || ''}`}
                          </span>
                          <strong>{`${st.first_name} ${st.last_name}`}</strong>
                        </div>
                      </td>
                      <td>{st.student_number || '—'}</td>
                      <td>{[st.program || room.program, st.year_level, st.section].filter(Boolean).join(' · ') || room.section || '—'}</td>
                      <td>{st.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>)}</Paginated>
          )}
        </div>
      )}

      {editChallengeTarget && (
        <EditChallengeModal
          challengeId={editChallengeTarget}
          onClose={() => setEditChallengeTarget(null)}
          onSaved={() => {
            setEditChallengeTarget(null);
            setNotice('Challenge details updated.');
            reload();
          }}
        />
      )}

      {showEditRoom && (
        <EditRoomModal
          room={room}
          onClose={() => setShowEditRoom(false)}
          onSaved={() => {
            setShowEditRoom(false);
            setNotice('Class details updated.');
            reload();
          }}
        />
      )}

      {showImportModal && (
        <ImportChallengesModal
          roomId={room.room_id}
          onClose={() => setShowImportModal(false)}
          onImported={(count) => {
            setShowImportModal(false);
            setNotice(`Imported ${count} challenge(s) into this room.`);
            reload();
          }}
        />
      )}
    </>
  );
}


// PHASE 2: Import Challenges JSON Modal
function EditChallengeModal({ challengeId, onClose, onSaved }) {
  const [values, setValues] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.challenge(challengeId).then((result) => {
      if (!active) return;
      const challenge = result.challenge || result;
      const parsed = challenge.deadline ? new Date(String(challenge.deadline).replace(' ', 'T')) : null;
      const localDeadline = parsed && !Number.isNaN(parsed.getTime())
        ? new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
        : '';
      setValues({
        title: challenge.title || '',
        description: challenge.description || '',
        language: challenge.language || 'Python',
        difficulty: challenge.difficulty || 'Medium',
        deadline: localDeadline,
      });
    }).catch((err) => setError(err.message));
    return () => { active = false; };
  }, [challengeId]);

  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    if (!values?.title.trim() || !values?.description.trim() || !values?.deadline) {
      setError('Title, description, and deadline are required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.updateChallenge(challengeId, {
        ...values,
        title: values.title.trim(),
        description: values.description.trim(),
        deadline: values.deadline.replace('T', ' '),
      });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit challenge" subtitle="Update challenge instructions and assignment settings. Existing test cases and rubric criteria are preserved." onClose={onClose} wide>
      {error && <Alert>{error}</Alert>}
      {!values ? <Loading /> : (
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="field">
              <span>Challenge title</span>
              <input value={values.title} onChange={set('title')} required />
            </label>
            <label className="field">
              <span>Language</span>
              <select value={values.language} onChange={set('language')}>
                {['Python', 'C++', 'Java'].map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Difficulty</span>
              <select value={values.difficulty} onChange={set('difficulty')}>
                {['Easy', 'Medium', 'Hard'].map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Deadline</span>
              <input type="datetime-local" value={values.deadline} onChange={set('deadline')} required />
            </label>
          </div>
          <label className="field">
            <span>Problem description</span>
            <textarea rows={5} value={values.description} onChange={set('description')} required />
          </label>
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function EditRoomModal({ room, onClose, onSaved }) {
  const [values, setValues] = useState({
    name: room.name || '',
    subject_code: room.subject_code || '',
    program: room.program || 'ALL',
    school_year: room.school_year || '',
    semester: room.semester || '1st Semester',
    year_level: room.year_level || 'All Years',
    section: room.section || 'All Sections',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    if (!values.name.trim()) return setError('Class name is required.');
    setBusy(true);
    setError('');
    try {
      await api.updateRoom(room.room_id, {
        ...values,
        name: values.name.trim(),
        subject_code: values.subject_code.trim(),
        section: values.section.trim(),
      });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit class details" subtitle="Update the classroom information without changing its join code or student enrollments." onClose={onClose} wide>
      <form onSubmit={submit}>
        {error && <Alert>{error}</Alert>}
        <div className="form-grid">
          <label className="field">
            <span>Class name</span>
            <input value={values.name} onChange={set('name')} required />
          </label>
          <label className="field">
            <span>Subject code</span>
            <input value={values.subject_code} onChange={set('subject_code')} />
          </label>
          <label className="field">
            <span>Program</span>
            <select value={values.program} onChange={set('program')}>
              {['ALL', 'BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'].map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>School year</span>
            <input value={values.school_year} onChange={set('school_year')} placeholder="2026-2027" />
          </label>
          <label className="field">
            <span>Semester</span>
            <select value={values.semester} onChange={set('semester')}>
              {['1st Semester', '2nd Semester', 'Summer'].map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Year level</span>
            <select value={values.year_level} onChange={set('year_level')}>
              {['All Years', '1st Year', '2nd Year', '3rd Year', '4th Year'].map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Section</span>
            <input value={values.section} onChange={set('section')} placeholder="e.g. BSCS 2A" />
          </label>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ImportChallengesModal({ roomId, onClose, onImported }) {
  const fileRef = useRef(null);
  const [challenges, setChallenges] = useState([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleFile = (file) => {
    if (!file) return;
    setFileName(file.name);
    setError('');
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const json = JSON.parse(e.target.result);
        const parsed = Array.isArray(json) ? json : json.challenges || [];
        if (!Array.isArray(parsed) || parsed.length === 0) {
          return setError('No valid challenge array found in JSON file.');
        }
        setChallenges(parsed);
      } catch (err) {
        setError(`Failed to parse JSON: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  const submit = async () => {
    if (challenges.length === 0) return setError('No challenges to import.');
    setBusy(true);
    setError('');
    try {
      const res = await api.importRoomChallenges(roomId, challenges);
      onImported(res?.imported_count ?? challenges.length);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Import Challenges" subtitle="Upload a JSON challenge bank to populate assignments." onClose={onClose}>
      <div>
        <Alert>{error}</Alert>
        <div className="import-dropzone" onClick={() => fileRef.current?.click()}>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={(e) => handleFile(e.target.files[0])}
          />
          <Icon name="upload" size={28} />
          <strong>{fileName ? `Selected: ${fileName}` : 'Choose JSON challenges file'}</strong>
          <small>Contains challenge title, description, language, test_cases, and rubrics.</small>
        </div>

        {challenges.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <p style={{ fontSize: 13, fontWeight: 600 }}>{challenges.length} challenge(s) found in file:</p>
            <ul style={{ margin: '6px 0 0 16px', fontSize: 12, color: 'var(--muted)' }}>
              {challenges.map((c, i) => (
                <li key={i}><b>{c.title}</b> ({c.language || 'C++'})</li>
              ))}
            </ul>
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy || challenges.length === 0}>
            {busy ? 'Importing…' : `Import ${challenges.length} Challenge(s)`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
