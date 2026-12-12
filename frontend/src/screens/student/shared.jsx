import { Badge, StatusBadge, Paginated, fmtDate, fromNow, isPast } from '../../components.jsx';

// A challenge is done once it has been submitted.
export const isDone = (c) => !!c.submission_id && !!c.status && c.status !== 'in_progress';
export const isMissing = (c) => !isDone(c) && isPast(c.deadline);
export const isSealed = (c) => !!c.starts_at && !isPast(c.starts_at);
export const byDeadline = (a, b) => String(a.deadline).localeCompare(String(b.deadline));

export function WorkList({ items, go, showClass = false, empty }) {
  if (items.length === 0) return <div className="panel">{empty}</div>;
  return (
    <div className="panel">
      <Paginated items={items}>{(page) => (
        <ul className="list">
          {page.map((c) => {
            const done = isDone(c);
            const open = () => (done ? go('result', { submissionId: c.submission_id }) : go('editor', { challengeId: c.challenge_id }));
            return (
              <li key={c.challenge_id}>
                <div className="list-row">
                  <div className="grow">
                    <button type="button" className="title" onClick={open}>{c.title}</button>
                    <small>
                      {[showClass && c.room_name, c.language].filter(Boolean).join(' · ')}
                      {' · '}
                      {isSealed(c) ? `Opens ${fmtDate(c.starts_at)}`
                        : <span className={isMissing(c) ? 'late' : ''}>{isPast(c.deadline) ? 'Was due' : 'Due'} {fmtDate(c.deadline)}{!done && ` (${fromNow(c.deadline)})`}</span>}
                    </small>
                  </div>
                  <div className="side">
                    {c.status === 'reviewed' && <strong className="num">{c.final_score} / 100</strong>}
                    {isSealed(c) ? <Badge>Not open yet</Badge> : isMissing(c) ? <Badge tone="red">Missing</Badge> : <StatusBadge status={c.status || 'not_started'} />}
                    <button type="button" className={`btn sm ${done || isSealed(c) ? 'btn-secondary' : 'btn-primary'}`} onClick={open}>
                      {done ? 'View result' : isSealed(c) ? 'Details' : c.status === 'in_progress' ? 'Continue' : 'Start'}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}</Paginated>
    </div>
  );
}

