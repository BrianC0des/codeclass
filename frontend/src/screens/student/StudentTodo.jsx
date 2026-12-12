import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, Empty, Loading, PageHead, useLoad } from '../../components.jsx';
import { list } from '../../components/Classes.jsx';
import { WorkList, byDeadline, isDone, isMissing } from './shared.jsx';

const EMPTY = {
  todo: ['Nothing due', 'New challenges from your classes show up here.'],
  missing: ['Nothing missing', 'Work you did not submit before its deadline shows up here.'],
  done: ['Nothing submitted yet', 'Programs you submit show up here with their results.'],
};

export function StudentTodo({ go }) {
  const { data, error, loading } = useLoad(() => api.dashboard());
  const [tab, setTab] = useState('todo');
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const work = list(data?.challenges).sort(byDeadline);
  const groups = {
    todo: work.filter((c) => !isDone(c) && !isMissing(c)),
    missing: work.filter(isMissing),
    done: work.filter(isDone).reverse(),
  };
  return (
    <>
      <PageHead title="To-do" />
      <div className="tabs">
        {[['todo', 'To do'], ['missing', 'Missing'], ['done', 'Submitted']].map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} aria-pressed={tab === key} onClick={() => setTab(key)}>{label} <span>{groups[key].length}</span></button>
        ))}
      </div>
      <WorkList items={groups[tab]} go={go} showClass empty={<Empty title={EMPTY[tab][0]}>{EMPTY[tab][1]}</Empty>} />
    </>
  );
}
