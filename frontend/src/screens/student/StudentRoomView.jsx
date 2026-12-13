import { api } from '../../api.js';
import { Alert, Empty, Loading, PageHead, useLoad } from '../../components.jsx';
import { Posts } from '../../components/Posts.jsx';
import { WorkList } from './shared.jsx';

export function StudentRoomView({ roomId, tab = 'challenges', go }) {
  const { data, error, loading } = useLoad(() => api.room(roomId), [roomId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const { room, challenges, students, posts } = data;
  if (data.enrollment_status && data.enrollment_status !== 'active') {
    const statusText = { pending: 'Your request is waiting for professor approval.', rejected: 'Your request was not approved. Contact your professor if you think this was a mistake.', removed: 'Your professor has disabled your access to this class. Contact your professor if you need access restored.' };
    return <><PageHead title={room.name} subtitle={[room.subject_code, room.section?.label, `Taught by ${room.professor_name}`].filter(Boolean).join(' · ')} /><section className="panel"><div className="panel-body"><h2>{data.enrollment_status === 'pending' ? 'Request pending' : data.enrollment_status === 'rejected' ? 'Request not approved' : data.enrollment_status === 'removed' ? 'Class access disabled' : 'Enrollment inactive'}</h2><p>{statusText[data.enrollment_status] || 'You do not currently have access to this class.'}</p><button className="btn btn-secondary" onClick={() => go('student-dashboard')}>Back to classes</button></div></section></>;
  }
  const currentTab = { classwork: 'challenges', stream: 'announcements' }[tab] || tab;
  const tabs = [['challenges', 'Challenges', challenges.length], ['announcements', 'Announcements', posts.length], ['people', 'People', students.length]];

  return (
    <>
      <section className="classroom-banner">
        <PageHead title={room.name} subtitle={[room.subject_code, room.section?.label || room.section, `Taught by ${room.professor_name}`].filter(Boolean).join(' · ')} />
      </section>
      <div className="tabs classroom-tabs">
        {tabs.map(([key, label, count]) => (
          <button key={key} className={currentTab === key ? 'active' : ''} aria-pressed={currentTab === key} onClick={() => go('student-room', { roomId, tab: key })}>{label} <span>{count}</span></button>
        ))}
      </div>
      {currentTab === 'challenges' && <WorkList items={challenges} go={go} empty={<Empty title="No challenges yet">They appear here when your professor posts them.</Empty>} />}
      {currentTab === 'announcements' && <Posts roomId={roomId} posts={posts} />}
      {currentTab === 'people' && (
        <ul className="panel list" style={{ maxWidth: 620 }}>
          <li><div className="list-row"><strong className="grow">{room.professor_name}</strong><span className="muted">Professor</span></div></li>
          {students.map((s) => (
            <li key={s.user_id}><div className="list-row"><span className="grow">{s.last_name}, {s.first_name}</span><span className="muted">{s.section}</span></div></li>
          ))}
        </ul>
      )}
    </>
  );
}
