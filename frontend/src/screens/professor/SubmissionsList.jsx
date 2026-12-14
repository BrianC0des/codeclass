import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, Badge, Empty, IconButton, Loading, PageHead, Paginated, StatusBadge, fmtDate, useLoad } from '../../components.jsx';
import { list } from '../../components/Classes.jsx';

export function SubmissionsList({ go }) {
  const [tab, setTab] = useState('graded');
  const [room, setRoom] = useState('');
  const [query, setQuery] = useState('');
  const { data, error, loading } = useLoad(() => api.submissions());
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;

  const all = list(data, 'submissions');
  const rooms = [...new Set(all.map((s) => s.room_name))].sort();
  const q = query.trim().toLowerCase();
  const matching = all.filter((s) => (!room || s.room_name === room) && (!q || `${s.student_name} ${s.challenge_title}`.toLowerCase().includes(q)));
  const shown = matching.filter((s) => (tab === 'graded') === (s.status !== 'reviewed'));

  return (
    <>
      <PageHead title="Submissions" />
      <div className="tabs">
        {[['graded', 'Waiting for review'], ['reviewed', 'Graded']].map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label} <span>{matching.filter((s) => (key === 'graded') === (s.status !== 'reviewed')).length}</span>
          </button>
        ))}
      </div>
      {all.length > 0 && (
        <div className="search-row">
          <input type="search" placeholder="Search student or challenge" aria-label="Search submissions" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select aria-label="Class" value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">All classes</option>
            {rooms.map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
      )}
      <div className="panel">
        {shown.length === 0 ? (
          <Empty title={tab === 'graded' ? 'Nothing waiting for review' : 'Nothing graded yet'} />
        ) : (
          <Paginated items={shown} pageSize={25}>{(page) => (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Student</th><th>Challenge</th><th>Submitted</th><th>Tests</th><th>Score</th><th><span className="sr-only">Open</span></th></tr></thead>
                <tbody>
                  {page.map((s) => (
                    <tr key={s.submission_id} className="click-row" onClick={() => go('review', { submissionId: s.submission_id })}>
                      <td><strong>{s.student_name}</strong></td>
                      <td>{s.challenge_title}<small>{s.room_name}</small></td>
                      <td>{fmtDate(s.submitted_at)} {Number(s.is_late) === 1 && <Badge tone="red">Late</Badge>}</td>
                      <td className="num">{s.passed_count} / {s.total_count}</td>
                      <td className="num">{s.status === 'reviewed' ? <strong>{s.final_score}</strong> : <StatusBadge status={s.status} />}</td>
                      <td><IconButton name="eye" label={s.status === 'reviewed' ? 'Open submission' : 'Review submission'} onClick={(e) => { e.stopPropagation(); go('review', { submissionId: s.submission_id }); }} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}</Paginated>
        )}
      </div>
    </>
  );
}
