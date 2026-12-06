import { useState } from 'react';
import { api } from '../../api.js';
import { Paginated, Alert, Empty, Loading, PageHead, StatusBadge, fmtDate, useLoad } from '../../components.jsx';
import { list, cid, isDone, isMissing, byDeadline } from './shared.jsx';


// ---------------------------------------------------------------------------
// To-do: Assigned / Missing / Completed across all enrolled rooms
// ---------------------------------------------------------------------------
export function StudentTodo({ go }) {
  const { data, error, loading } = useLoad(() => api.dashboard());
  const [tab, setTab] = useState('assigned');
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;

  const rows = list(data?.challenges, 'items');
  const groups = {
    assigned: rows.filter((c) => !isDone(c) && !isMissing(c)).sort(byDeadline),
    missing: rows.filter(isMissing).sort(byDeadline),
    completed: rows.filter(isDone),
  };
  const current = groups[tab];
  const tabs = [
    ['assigned', 'Assigned'],
    ['missing', 'Missing'],
    ['completed', 'Completed / Graded'],
  ];

  return (
    <>
      <PageHead eyebrow="Student workspace" title="To-do" subtitle="Everything assigned to you across your enrolled classes." />

      <div className="tabs room-tabs">
        {tabs.map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label} <span>{groups[key].length}</span>
          </button>
        ))}
      </div>

      <section className="card table-card">
        {current.length === 0 ? (
          <Empty title={tab === 'assigned' ? 'All caught up' : tab === 'missing' ? 'Nothing missing' : 'No completed work yet'}>
            {tab === 'assigned' ? 'No open challenges right now.' : tab === 'missing' ? 'You have no overdue challenges.' : 'Submitted and graded work will appear here.'}
          </Empty>
        ) : (
          <Paginated items={current}>{(pageItems) => (<>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Challenge</th><th>Deadline</th><th>Status</th><th>Score</th><th /></tr>
              </thead>
              <tbody>
                {pageItems.map((c) => (
                  <tr key={cid(c)}>
                    <td>
                      <strong>{c.title}</strong>
                      <small style={{ display: 'block', color: 'var(--muted)' }}>{c.room_name}</small>
                    </td>
                    <td>{fmtDate(c.deadline)}</td>
                    <td><StatusBadge status={c.status || 'not_started'} /></td>
                    <td><strong className="score">{c.final_score != null ? `${c.final_score}%` : '—'}</strong></td>
                    <td style={{ textAlign: 'right' }}>
                      {isDone(c) ? (
                        <button className="btn btn-secondary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={() => go('result', { submissionId: c.submission_id })}>
                          View Result
                        </button>
                      ) : (
                        <button className="btn btn-primary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={() => go('editor', { challengeId: cid(c) })}>
                          {c.status === 'in_progress' ? 'Continue' : 'Solve Now'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>)}</Paginated>
        )}
      </section>
    </>
  );
}
