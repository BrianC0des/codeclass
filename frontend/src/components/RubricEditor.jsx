import { Icon } from '../components.jsx';

let counter = 0;
const newId = () => `n${Date.now().toString(36)}${(counter += 1)}`;
const blank = () => ({ id: newId(), criterion: '', description: '', max_points: 10, is_auto: false, levels: [] });

export const PRESETS = {
  'Tests only': [{ criterion: 'Correct output', description: 'Share of test cases that pass.', max_points: 100, is_auto: true, levels: [] }],
  'Tests and code review': [
    { criterion: 'Correct output', description: 'Share of test cases that pass.', max_points: 60, is_auto: true, levels: [] },
    { criterion: 'Approach', description: 'The solution fits the problem and avoids needless work.', max_points: 25, is_auto: false, levels: [{ label: 'Sound', points: 25 }, { label: 'Works but roundabout', points: 15 }, { label: 'Major gaps', points: 5 }, { label: 'Missing', points: 0 }] },
    { criterion: 'Readable code', description: 'Clear names, consistent indentation, no leftover code.', max_points: 15, is_auto: false, levels: [{ label: 'Clear', points: 15 }, { label: 'Needs work', points: 8 }, { label: 'Hard to follow', points: 0 }] },
  ],
};
export const withIds = (rubric) => rubric.map((c) => ({ ...c, id: newId(), levels: c.levels.map((l) => ({ ...l })) }));
export const rubricTotal = (rubric) => rubric.reduce((sum, c) => sum + (Number(c.max_points) || 0), 0);

// Criteria that add up to 100 points. Auto criteria come from tests; the rest are scored by a person.
export function RubricEditor({ rubric, onChange }) {
  const total = rubricTotal(rubric);
  const patch = (i, change) => onChange(rubric.map((c, k) => (k === i ? { ...c, ...change } : c)));
  const setLevel = (i, k, change) => patch(i, { levels: rubric[i].levels.map((l, n) => (n === k ? { ...l, ...change } : l)) });

  return (
    <div className="panel">
      <div className="section-head">
        <div className="grow">
          <div className="points-bar" aria-hidden="true">
            {rubric.map((c) => <i key={c.id} className={c.is_auto ? 'auto' : ''} style={{ width: `${Math.min(100, Number(c.max_points) || 0)}%` }} />)}
          </div>
          <p role="status" style={{ marginTop: 7 }} className={total === 100 ? '' : 'late'}>
            {total === 100 ? '100 points in total.' : total < 100 ? `${total} of 100 points. Add ${100 - total} more.` : `${total} points. Take away ${total - 100}.`}
          </p>
        </div>
      </div>
      {rubric.map((c, i) => (
        <div className="crit-edit" key={c.id}>
          <div className="top">
            <input aria-label={`Criterion ${i + 1} name`} placeholder="What you are grading" value={c.criterion} onChange={(e) => patch(i, { criterion: e.target.value })} maxLength={120} />
            <select aria-label={`Criterion ${i + 1} scoring`} value={c.is_auto ? 'auto' : 'manual'} onChange={(e) => patch(i, { is_auto: e.target.value === 'auto' })}>
              <option value="auto">Scored by tests</option>
              <option value="manual">Scored by you</option>
            </select>
            <input aria-label={`Criterion ${i + 1} points`} type="number" min={1} max={100} value={c.max_points} onChange={(e) => patch(i, { max_points: e.target.value === '' ? '' : Number(e.target.value) })} />
            <button type="button" className="icon-btn" aria-label={`Remove criterion ${i + 1}`} disabled={rubric.length === 1} onClick={() => onChange(rubric.filter((_, k) => k !== i))}><Icon name="trash" size={16} /></button>
          </div>
          <textarea aria-label={`Criterion ${i + 1} description`} rows={2} placeholder="What earns full points (students see this)" value={c.description} onChange={(e) => patch(i, { description: e.target.value })} maxLength={600} />
          {!c.is_auto && (
            <div style={{ marginTop: 8 }}>
              {c.levels.map((l, k) => (
                <div className="level-edit" key={k}>
                  <input aria-label={`Level ${k + 1} name`} placeholder="Level name" value={l.label} onChange={(e) => setLevel(i, k, { label: e.target.value })} maxLength={80} />
                  <input aria-label={`Level ${k + 1} points`} type="number" min={0} max={c.max_points || 0} value={l.points} onChange={(e) => setLevel(i, k, { points: e.target.value === '' ? '' : Number(e.target.value) })} />
                  <button type="button" className="icon-btn" aria-label={`Remove level ${k + 1}`} onClick={() => patch(i, { levels: c.levels.filter((_, n) => n !== k) })}><Icon name="x" size={15} /></button>
                </div>
              ))}
              <button
                type="button"
                className="text-link"
                style={{ marginTop: 8 }}
                onClick={() => patch(i, {
                  levels: c.levels.length ? [...c.levels, { label: '', points: 0 }]
                    : [{ label: 'Full credit', points: Number(c.max_points) || 0 }, { label: 'Partial', points: Math.round((Number(c.max_points) || 0) / 2) }, { label: 'None', points: 0 }],
                })}
              >
                {c.levels.length ? 'Add a level' : 'Add levels to click while grading'}
              </button>
            </div>
          )}
        </div>
      ))}
      <div className="panel-body"><button type="button" className="btn btn-secondary sm" disabled={rubric.length >= 12} onClick={() => onChange([...rubric, blank()])}>Add a criterion</button></div>
    </div>
  );
}
