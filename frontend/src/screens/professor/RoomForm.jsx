import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, Field, Modal } from '../../components.jsx';

const PROGRAMS = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
const SEMESTERS = ['1st Semester', '2nd Semester', 'Summer'];
const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
const withCurrent = (items, value) => (value && !items.includes(value) ? [value, ...items] : items);

// Create a class, or edit one when `room` is given.
export function RoomForm({ room, term, onClose, onSaved }) {
  const [f, setF] = useState({
    name: room?.name || '',
    subject_code: room?.subject_code || '',
    section: room?.section || '',
    program: room?.program || 'BSCS',
    year_level: room?.year_level || '1st Year',
    semester: room?.semester || term?.active_semester || SEMESTERS[0],
    school_year: room?.school_year || term?.active_school_year || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const pick = (key, items) => (
    <select value={f[key]} onChange={set(key)}>{withCurrent(items, f[key]).map((v) => <option key={v}>{v}</option>)}</select>
  );

  const submit = async (e) => {
    e.preventDefault();
    if (!f.name.trim() || !f.section.trim()) return setError('A class needs a name and a section.');
    setBusy(true);
    setError('');
    try {
      const body = { ...f, name: f.name.trim(), subject_code: f.subject_code.trim(), section: f.section.trim() };
      const res = room ? await api.updateRoom(room.room_id, body) : await api.createRoom(body);
      onSaved(res.room || res);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={room ? 'Edit class' : 'Create a class'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field label="Class name"><input value={f.name} onChange={set('name')} placeholder="Data Structures" autoFocus /></Field>
        <div className="form-grid">
          <Field label="Subject code" optional><input value={f.subject_code} onChange={set('subject_code')} placeholder="CS 121" /></Field>
          <Field label="Section"><input value={f.section} onChange={set('section')} placeholder="BSCS 2A" /></Field>
          <Field label="Program">{pick('program', PROGRAMS)}</Field>
          <Field label="Year level">{pick('year_level', YEARS)}</Field>
          <Field label="Semester">{pick('semester', SEMESTERS)}</Field>
          <Field label="School year">{pick('school_year', term?.available_school_years || [])}</Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : room ? 'Save class' : 'Create class'}</button>
        </div>
      </form>
    </Modal>
  );
}
