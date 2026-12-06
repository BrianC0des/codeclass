import { useState } from 'react';
import { api } from '../../api.js';
import { Paginated, Alert, Empty, Loading, PageHead, fmtDate, LANGUAGES, useLoad } from '../../components.jsx';
import { list } from './shared.jsx';


// Screen 13: Submissions List
export function SubmissionsList({ go }) {
  const [language, setLanguage] = useState('');
  const [status, setStatus] = useState('');
  const [schoolYear, setSchoolYear] = useState('');
  const [semester, setSemester] = useState('');
  const [yearLevel, setYearLevel] = useState('');
  const [section, setSection] = useState('');

  const { data: termData } = useLoad(() => api.academicTerm());
  const { data, error, loading } = useLoad(
    () => api.submissions({ language, status, school_year: schoolYear, semester, year_level: yearLevel, section }),
    [language, status, schoolYear, semester, yearLevel, section]
  );
  const rows = list(data, 'submissions');

  const syList = termData?.available_school_years || [];
  const semList = termData?.available_semesters || [];
  const ylList = termData?.available_year_levels || [];
  const secList = termData?.available_sections || [];

  return (
    <>
      <PageHead title="Submissions" subtitle="Review scores, rubric evaluations, and academic integrity warnings." />

      <div className="filter-bar submission-filters">
        <select value={schoolYear} onChange={(e) => setSchoolYear(e.target.value)}>
          <option value="">All School Years</option>
          {syList.map((sy) => <option key={sy} value={sy}>{sy}</option>)}
        </select>
        <select value={semester} onChange={(e) => setSemester(e.target.value)}>
          <option value="">All Semesters</option>
          {semList.map((sm) => <option key={sm} value={sm}>{sm}</option>)}
        </select>
        <select value={yearLevel} onChange={(e) => setYearLevel(e.target.value)}>
          <option value="">All Year Levels</option>
          {ylList.map((yl) => <option key={yl} value={yl}>{yl}</option>)}
        </select>
        <select value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">All Sections</option>
          {secList.map((sc) => <option key={sc} value={sc}>{sc}</option>)}
        </select>
        <select value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">All Languages</option>
          {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="graded">Needs review</option>
          <option value="reviewed">Reviewed</option>
        </select>
        <span>{rows.length} submission{rows.length !== 1 ? 's' : ''}</span>
      </div>

      <div className="card table-card">
        {loading ? <Loading /> : error ? <Alert>{error}</Alert> : rows.length === 0 ? (
          <Empty title="No submissions yet">Student submissions will appear here after they submit solutions.</Empty>
        ) : (
          <Paginated items={rows}>{(pageItems) => (<>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Challenge / Room</th>
                  <th>Submitted</th>
                  <th>Language</th>
                  <th>Auto / Final</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((s) => {
                  const isReviewed = s.status === 'reviewed';
                  return (
                    <tr key={s.submission_id} className="click-row" onClick={() => go('review', { submissionId: s.submission_id })}>
                      <td>
                        <div className="person-cell">
                          <span className="avatar">
                            {(s.student_name || 'S').split(' ').map((x) => x[0]).join('')}
                          </span>
                          <strong>{s.student_name}</strong>
                        </div>
                      </td>
                      <td>
                        <strong>{s.challenge_title}</strong>
                        <small>{s.room_name}</small>
                      </td>
                      <td>{fmtDate(s.submitted_at)}</td>
                      <td>{s.language}</td>
                      <td><strong className="score">{s.final_score != null ? `${s.final_score}%` : '—'}</strong></td>
                      <td>
                        <span className={`status status-${isReviewed ? 'success' : 'warning'}`}>
                          <span className="status-dot" />{isReviewed ? 'Reviewed' : 'Needs review'}
                        </span>
                      </td>
                      <td>
                        <button className="btn btn-secondary" style={{ fontSize: 11, minHeight: 30, padding: '0 9px' }} onClick={() => go('review', { submissionId: s.submission_id })}>
                          Review &amp; Grade
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>)}</Paginated>
        )}
      </div>
    </>
  );
}
