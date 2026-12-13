import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Alert, Field, Modal } from '../../components.jsx';


// Create a class, or edit one when `room` is given.
export function RoomForm({ room, term, onClose, onSaved }) {
  const [academic, setAcademic] = useState({ sections: [] });
  const [terms, setTerms] = useState([]);
  const [f, setF] = useState({
    name: room?.name || '', subject_code: room?.subject_code || '',
    section_id: String(room?.section?.section_id || ''),
    term_id: String(room?.term?.term_id || ''),
  });
  useEffect(() => {
    Promise.all([api.academicStructure(), api.terms()]).then(([structure, termData]) => {
      setAcademic(structure);
      setTerms(termData.terms || []);
      setF((prev) => ({ ...prev, section_id: prev.section_id || String(structure.sections?.[0]?.section_id || ''), term_id: prev.term_id || String(termData.current_term?.term_id || '') }));
    }).catch((err) => setError(err.message));
  }, []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });

  const sectionOptions = room?.section && !academic.sections.some((s) => Number(s.section_id) === Number(room.section.section_id)) ? [room.section, ...academic.sections] : academic.sections;
  const termOptions = room?.term && !terms.some((t) => Number(t.term_id) === Number(room.term.term_id)) ? [room.term, ...terms] : terms;

  const submit = async (e) => {
    e.preventDefault();
    if (!f.name.trim() || !f.subject_code.trim() || !f.section_id || !f.term_id) return setError('A class needs a name, subject code, section and academic term.');
    setBusy(true);
    setError('');
    try {
      const body = { name: f.name.trim(), subject_code: f.subject_code.trim() };
      if (!room || Number(f.section_id) !== Number(room.section?.section_id) || Number(f.term_id) !== Number(room.term?.term_id)) {
        body.section_id = Number(f.section_id);
        body.term_id = Number(f.term_id);
      }
      const res = room ? await api.updateRoom(room.room_id, body) : await api.createRoom({ ...body, section_id: Number(f.section_id), term_id: Number(f.term_id) });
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
          <Field label="Subject code"><input value={f.subject_code} onChange={set('subject_code')} placeholder="CS 121" /></Field>
          <Field label="Section"><select value={f.section_id} onChange={set('section_id')}><option value="">Select section</option>{sectionOptions.map((s) => <option key={s.section_id} value={s.section_id}>{s.label}</option>)}</select></Field>
          <Field label="Academic term"><select value={f.term_id} onChange={set('term_id')}><option value="">Select term</option>{termOptions.filter((t) => t.status !== 'closed' || String(t.term_id) === f.term_id).map((t) => <option key={t.term_id} value={t.term_id}>{t.school_year} · {t.semester}{t.is_current ? ' (Current)' : ''}</option>)}</select></Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : room ? 'Save class' : 'Create class'}</button>
        </div>
      </form>
    </Modal>
  );
}
