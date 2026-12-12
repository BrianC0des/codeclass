// One rubric, read the same way everywhere: before the work, while grading and in the result.
export function RubricView({ rubric, scores }) {
  return (
    <ul className="rubric">
      {rubric.map((c) => {
        const got = scores?.[c.id];
        return (
          <li key={c.id}>
            <div className="rubric-head">
              <strong>{c.criterion}</strong>
              <span className="pts">{scores ? `${got ?? '–'} / ${c.max_points}` : `${c.max_points} points`}</span>
            </div>
            {c.description && <p>{c.description}</p>}
            {c.is_auto && <p>Scored by the test cases.</p>}
            {!c.is_auto && scores && got === undefined && <p>Waiting for your professor.</p>}
            {c.levels.length > 0 && (
              <div className="levels">
                {c.levels.map((l) => <span key={l.label} className={got === l.points ? 'picked' : ''}><b>{l.points}</b>{l.label}</span>)}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
