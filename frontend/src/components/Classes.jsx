import { useState } from 'react';
import { Empty } from '../components.jsx';

export const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);
export const isArchived = (r) => Number(r?.is_archived) === 1;

// Search box plus a term filter that only appears once there is more than one term to choose from.
export function ClassList({ rooms, empty, renderSide, onOpen, describe, headerStyleFor }) {
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const termOf = (r) => [r.term?.semester || r.semester, r.term?.school_year || r.school_year].filter(Boolean).join(', ');
  const sectionOf = (r) => r.section?.label || r.section || '';
  const terms = [...new Set(rooms.map(termOf).filter(Boolean))];
  const q = query.trim().toLowerCase();
  const shown = rooms.filter((r) => (!term || termOf(r) === term)
    && (!q || [r.name, r.subject_code, r.professor_name, sectionOf(r)].some((v) => String(v || '').toLowerCase().includes(q))));

  if (rooms.length === 0) return <div className="panel">{empty}</div>;
  return (
    <>
      {(rooms.length > 5 || terms.length > 1) && (
        <div className="search-row">
          <input type="search" placeholder="Search classes" aria-label="Search classes" value={query} onChange={(e) => setQuery(e.target.value)} />
          {terms.length > 1 && (
            <select aria-label="Term" value={term} onChange={(e) => setTerm(e.target.value)}>
              <option value="">All terms</option>
              {terms.map((t) => <option key={t}>{t}</option>)}
            </select>
          )}
        </div>
      )}
      <ul className="class-grid">
        {shown.map((r) => (
          <li className="class-card" key={r.room_id}>
            <div className="class-card-header" style={headerStyleFor?.(r) ? { background: headerStyleFor(r) } : undefined}>
              <button type="button" className="title" onClick={() => onOpen(r)}>{r.name}</button>
              <small>{describe(r)}</small>
            </div>
            <div className="class-card-actions">{renderSide(r)}</div>
          </li>
        ))}
        {shown.length === 0 && <li className="panel class-grid-empty"><Empty title="No class matches">Try another search.</Empty></li>}
      </ul>
    </>
  );
}
