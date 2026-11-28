import { useState, useId } from 'react';
import { Icon } from '../components.jsx';

// Format helper to YYYY-MM-DDTHH:mm for state & MySQL
function toDateTimeLocalString(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function DeadlinePicker({ value, onChange, error }) {
  const [mode, setMode] = useState('preset');
  const fieldId = useId();

  // Helper to format friendly relative description
  const getFriendlyDescription = (val) => {
    if (!val) return 'No deadline set';
    const d = new Date(val);
    if (isNaN(d.getTime())) return 'Invalid date';

    const now = new Date();
    const diffMs = d.getTime() - now.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    const dateStr = d.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    const timeStr = d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });

    const relStr =
      diffDays === 0
        ? 'today'
        : diffDays === 1
        ? 'tomorrow'
        : diffDays > 1
        ? `in ${diffDays} days`
        : `${Math.abs(diffDays)} days ago`;

    return `${dateStr} at ${timeStr} (${relStr})`;
  };

  const setPreset = (daysFromNow, hour, minute) => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    d.setHours(hour, minute, 0, 0);
    onChange(toDateTimeLocalString(d));
    setMode('preset');
  };

  const setDayOfWeek = (targetDayIndex, hour, minute) => {
    const d = new Date();
    const currentDay = d.getDay();
    let distance = targetDayIndex - currentDay;
    if (distance <= 0) distance += 7;
    d.setDate(d.getDate() + distance);
    d.setHours(hour, minute, 0, 0);
    onChange(toDateTimeLocalString(d));
    setMode('preset');
  };

  // Extract current date and time for custom inputs
  const currentDate = value ? value.split('T')[0] : '';
  const currentTime = value ? value.split('T')[1] || '23:59' : '23:59';

  const handleCustomDateChange = (newDate) => {
    if (!newDate) return;
    onChange(`${newDate}T${currentTime}`);
  };

  const handleCustomTimeChange = (newTime) => {
    const dStr = currentDate || toDateTimeLocalString(new Date()).split('T')[0];
    onChange(`${dStr}T${newTime}`);
  };

  return (
    <div className="field" style={{ marginBottom: 14 }}>
      <label htmlFor={fieldId} style={{ display: 'block', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.07em', color: '#737e98', marginBottom: 6 }}>
        Assignment deadline
      </label>

      {/* Selected Deadline Capsule Card */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 14px',
          background: value ? '#f0f5ff' : '#f8f9fb',
          border: error ? '1px solid var(--danger)' : '1px solid var(--line)',
          borderRadius: 8,
          marginBottom: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              background: value ? 'var(--indigo)' : '#e2e6ee',
              color: 'white',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <Icon name="clock" size={16} />
          </div>
          <div>
            <strong style={{ display: 'block', fontSize: 12, color: 'var(--ink)' }}>
              {value ? getFriendlyDescription(value) : 'Select a course deadline'}
            </strong>
            <small style={{ color: 'var(--muted)', fontSize: 10 }}>
              {value ? `Stored value: ${value}` : 'Students will not be able to submit after this time'}
            </small>
          </div>
        </div>

        {value && (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: '4px 8px', minHeight: 24, fontSize: 10 }}
            onClick={() => onChange('')}
          >
            Clear
          </button>
        )}
      </div>

      {/* Preset Quick Chips */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ minHeight: 28, padding: '0 10px', fontSize: 11 }}
          onClick={() => setPreset(1, 23, 59)}
        >
          Tomorrow 11:59 PM
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ minHeight: 28, padding: '0 10px', fontSize: 11 }}
          onClick={() => setPreset(3, 23, 59)}
        >
          In 3 days
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ minHeight: 28, padding: '0 10px', fontSize: 11 }}
          onClick={() => setDayOfWeek(5, 17, 0)} // Friday 5:00 PM
        >
          Friday 5:00 PM
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ minHeight: 28, padding: '0 10px', fontSize: 11 }}
          onClick={() => setDayOfWeek(1, 23, 59)} // Monday 11:59 PM
        >
          Next Monday
        </button>
        <button
          type="button"
          className={`btn ${mode === 'custom' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ minHeight: 28, padding: '0 10px', fontSize: 11 }}
          onClick={() => setMode(mode === 'custom' ? 'preset' : 'custom')}
        >
          {mode === 'custom' ? 'Presets' : 'Custom date & time'}
        </button>
      </div>

      {/* Custom Date & Time Sub-Panel */}
      {mode === 'custom' && (
        <div
          style={{
            padding: 12,
            background: '#ffffff',
            border: '1px solid var(--line)',
            borderRadius: 8,
            marginTop: 6,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 12,
          }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--muted)', marginBottom: 4 }}>
              Calendar date
            </label>
            <input
              id={fieldId}
              type="date"
              value={currentDate}
              onChange={(e) => handleCustomDateChange(e.target.value)}
              style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--muted)', marginBottom: 4 }}>
              Submission cutoff time
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="time"
                value={currentTime}
                onChange={(e) => handleCustomTimeChange(e.target.value)}
                style={{ flex: 1, padding: '7px 9px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12 }}
              />
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 28, padding: '0 8px', fontSize: 10 }}
                onClick={() => handleCustomTimeChange('23:59')}
              >
                11:59 PM
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 28, padding: '0 8px', fontSize: 10 }}
                onClick={() => handleCustomTimeChange('17:00')}
              >
                5:00 PM
              </button>
            </div>
          </div>
        </div>
      )}

      {error && <em style={{ display: 'block', color: 'var(--danger)', fontSize: 10, marginTop: 4 }}>{error}</em>}
    </div>
  );
}
