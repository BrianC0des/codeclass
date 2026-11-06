import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LayoutGrid,
  Box,
  Code2,
  Users,
  FileText,
  ShieldCheck,
  Plus,
  ArrowRight,
  Clock,
  Award,
  BookOpen,
  Check,
  X,
  AlertTriangle,
  Menu,
  LogOut,
  ChevronRight,
  HelpCircle,
  MoreHorizontal,
} from 'lucide-react';

export const LANGUAGES = ['C++', 'Python', 'Java'];

export function fullName(u) {
  if (!u) return '';
  return [u.first_name, u.middle_name, u.last_name].filter(Boolean).join(' ');
}

// MySQL DATETIME ("2026-11-10 17:00:00") or ISO -> readable local string
export function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

// <input type="datetime-local"> value -> MySQL DATETIME
export function toMysqlDate(local) {
  return local ? `${local.replace('T', ' ')}:00` : '';
}

const LUCIDE_ICONS = {
  grid: LayoutGrid,
  rooms: Box,
  code: Code2,
  users: Users,
  file: FileText,
  shield: ShieldCheck,
  plus: Plus,
  arrow: ArrowRight,
  clock: Clock,
  award: Award,
  book: BookOpen,
  check: Check,
  x: X,
  warning: AlertTriangle,
  menu: Menu,
  logout: LogOut,
  chevron: ChevronRight,
  help: HelpCircle,
  more: MoreHorizontal,
};

export function Icon({ name, size = 18 }) {
  const Comp = LUCIDE_ICONS[name] || FileText;
  return <Comp size={size} strokeWidth={1.8} aria-hidden="true" />;
}

export function Loading({ text = 'Loading…' }) {
  return <div className="loading-screen">{text}</div>;
}

export function Empty({ title, children }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon name="file" /></div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Alert({ kind = 'error', children }) {
  if (!children) return null;
  return <div className={`form-alert ${kind}`}>{children}</div>;
}

export function Badge({ children, tone = '' }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function StatusBadge({ status }) {
  const map = {
    in_progress: ['In progress', 'amber'],
    submitted: ['Submitted', 'blue'],
    graded: ['Auto-graded', 'blue'],
    reviewed: ['Reviewed', 'green'],
    not_started: ['Not started', ''],
  };
  const [label, tone] = map[status] || [status || 'Not started', ''];
  return <Badge tone={tone}>{label}</Badge>;
}

export function Field({ label, hint, error, optional, children }) {
  return (
    <div className="field">
      {label && (
        <span>
          <span style={{ fontWeight: 600, fontSize: 11, color: '#343c4c' }}>{label}</span>
          {optional && <small>Optional</small>}
        </span>
      )}
      {children}
      {hint && !error && <small style={{ display: 'block', marginTop: 4, color: '#9299a6', fontSize: '9px' }}>{hint}</small>}
      {error && <em>{error}</em>}
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        className={`modal${wide ? ' wide' : ''}`}
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
      >
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button>
        </div>
        <div className="modal-form">{children}</div>
      </motion.div>
    </motion.div>
  );
}

export function PageHead({ title, eyebrow, subtitle, children }) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {subtitle && <p className="page-description">{subtitle}</p>}
      </div>
      <div style={{ display: 'flex', gap: 9, alignItems: 'center', flexShrink: 0 }}>{children}</div>
    </div>
  );
}

export function Stat({ label, value, subtext, icon, tone }) {
  return (
    <motion.div
      className="stat-card"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      whileHover={{ y: -2, transition: { duration: 0.14 } }}
    >
      {icon && <div className={`stat-icon${tone ? ` ${tone}` : ''}`}><Icon name={icon} /></div>}
      <div>
        <p className="stat-label">{label}</p>
        <strong>{value ?? '—'}</strong>
        {subtext && <p className="stat-detail">{subtext}</p>}
      </div>
    </motion.div>
  );
}

export function RowMenu({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      <button className="more-btn" onClick={() => setOpen(!open)} aria-label="Actions">
        <Icon name="more" size={16} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="menu"
            initial={{ opacity: 0, y: -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: 0.12 }}
          >
            {items.map((it) => (
              <button
                key={it.label}
                className={it.danger ? 'danger' : ''}
                onClick={() => { setOpen(false); it.onClick(); }}
              >
                {it.label}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// Small data-loading hook: { data, error, loading, reload }
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    fn()
      .then((data) => alive && setState({ data, error: '', loading: false }))
      .catch((e) => alive && setState({ data: null, error: e.message, loading: false }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
