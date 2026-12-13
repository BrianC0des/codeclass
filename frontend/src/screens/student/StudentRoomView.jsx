import { api } from '../../api.js';
import { Alert, Empty, Loading, PageHead, useLoad } from '../../components.jsx';
import { Posts } from '../../components/Posts.jsx';
import { WorkList } from './shared.jsx';

export function StudentRoomView({ roomId, tab = 'stream', go, user }) {
  const { data, error, loading, reload } = useLoad(() => api.room(roomId), [roomId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const { room, challenges, students, posts } = data;
  const currentTab = { announcements: 'stream', challenges: 'classwork' }[tab] || tab;
  const graded = challenges.filter((c) => ['submitted', 'graded', 'reviewed'].includes(c.status));
  const tabs = [
    ['stream', 'Stream', posts.length],
    ['classwork', 'Classwork', challenges.length],
    ['people', 'People', students.length],
    ['grades', 'Grades', graded.length],
  ];

  return (
    <>
      <section className="classroom-banner">
        <PageHead title={room.name} subtitle={[room.subject_code, room.section, `Taught by ${room.professor_name}`].filter(Boolean).join(' · ')} />
      </section>
      <div className="tabs classroom-tabs">
        {tabs.map(([key, label, count]) => (
          <button key={key} className={currentTab === key ? 'active' : ''} aria-pressed={currentTab === key} onClick={() => go('student-room', { roomId, tab: key })}>{label} <span>{count}</span></button>
        ))}
      </div>
      {currentTab === 'stream' && <Posts roomId={roomId} posts={posts} viewer={`${user.first_name} ${user.last_name}`} onChanged={reload} />}
      {currentTab === 'classwork' && <WorkList items={challenges} go={go} empty={<Empty title="No classwork yet">Coding challenges appear here when your professor posts them.</Empty>} />}
      {currentTab === 'people' && (
        <ul className="panel list" style={{ maxWidth: 620 }}>
          <li><div className="list-row"><strong className="grow">{room.professor_name}</strong><span className="muted">Professor</span></div></li>
          {students.map((s) => (
            <li key={s.user_id}><div className="list-row"><span className="grow">{s.last_name}, {s.first_name}</span><span className="muted">{s.section}</span></div></li>
          ))}
        </ul>
      )}
      {currentTab === 'grades' && <WorkList items={graded} go={go} empty={<Empty title="No grades yet">Submitted and reviewed challenges appear here.</Empty>} />}
    </>
  );
}
