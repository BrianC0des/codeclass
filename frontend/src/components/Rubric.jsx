// One rubric, read the same way everywhere: before the work, while grading and in the result.
export function RubricLevels({ levels, selected, onSelect }) {
  if (!levels?.length) return null;

  return (
    <div className="levels">
      <div className="levels-head" aria-hidden="true">
        <span>Description</span>
        <span>Score</span>
      </div>
      {levels.map((level) => {
        const className = `level-row ${selected === level.points ? 'picked' : ''}`;
        const content = <><span>{level.label}</span><b>{level.points}</b></>;
        return onSelect ? (
          <button key={level.label} className={className} type="button" aria-pressed={selected === level.points} onClick={() => onSelect(level.points)}>
            {content}
          </button>
        ) : (
          <div key={level.label} className={className}>{content}</div>
        );
      })}
    </div>
  );
}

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
            <RubricLevels levels={c.levels} selected={got} />
          </li>
        );
      })}
    </ul>
  );
}
