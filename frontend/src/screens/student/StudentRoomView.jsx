import { api } from '../../api.js';
import { Alert, Empty, Loading, PageHead, useLoad } from '../../components.jsx';
import { Posts } from '../../components/Posts.jsx';
import { WorkList } from './shared.jsx';

export function StudentRoomView({ roomId, tab = 'challenges', go }) {
  const { data, error, loading } = useLoad(() => api.room(roomId), [roomId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const { room, challenges, students, posts } = data;
  const tabs = [['challenges', 'Challenges', challenges.length], ['announcements', 'Announcements', posts.length], ['people', 'People', students.length]];

  return (
    <>
      <PageHead title={room.name} subtitle={[room.subject_code, room.section, `Taught by ${room.professor_name}`].filter(Boolean).join(' · ')} />
      <div className="tabs">
        {tabs.map(([key, label, count]) => (
          <button key={key} className={tab === key ? 'active' : ''} aria-pressed={tab === key} onClick={() => go('student-room', { roomId, tab: key })}>{label} <span>{count}</span></button>
        ))}
      </div>
      {tab === 'challenges' && <WorkList items={challenges} go={go} empty={<Empty title="No challenges yet">They appear here when your professor posts them.</Empty>} />}
      {tab === 'announcements' && <Posts roomId={roomId} posts={posts} />}
      {tab === 'people' && (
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
