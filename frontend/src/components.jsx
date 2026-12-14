import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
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
  Copy,
  X,
  AlertTriangle,
  Menu,
  LogOut,
  ChevronRight,
  HelpCircle,
  MoreHorizontal,
  MoreVertical,
  Eye,
  EyeOff,
  Download,
  Upload,
  Play,
  Lock,
  Unlock,
  Sparkles,
  Building2,
  Search,
  SlidersHorizontal,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Home,
  ListTodo,
  Archive,
  Settings,
  CalendarDays,
  Zap,
  Smartphone,
  CreditCard,
  RefreshCw,
  Activity,
  ArrowLeft,
  Square,
  Pencil,
  Trash2,
  Sun,
  Moon,
} from 'lucide-react';

// A screen with unsaved work sets `message`; navigation asks before leaving while it is set.
export const leaveGuard = { message: '' };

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

const toDate = (value) => new Date(String(value).replace(' ', 'T'));

// "in 3 hours", "2 days ago"; `now` lets the workspace use the server's clock
export function fromNow(value, now = Date.now()) {
  const mins = Math.round((toDate(value).getTime() - now) / 60000);
  const abs = Math.abs(mins);
  // Round down: "in 1 day" must never mean less than a day.
  const [n, unit] = abs < 60 ? [abs, 'minute'] : abs < 60 * 48 ? [Math.floor(abs / 60), 'hour'] : [Math.floor(abs / 1440), 'day'];
  const text = `${n} ${unit}${n === 1 ? '' : 's'}`;
  return mins >= 0 ? `in ${text}` : `${text} ago`;
}

export const isPast = (value, now = Date.now()) => !!value && toDate(value).getTime() < now;

// <input type="datetime-local"> value -> MySQL DATETIME
export function toMysqlDate(local) {
  if (!local) return '';
  const s = String(local).replace('T', ' ').trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) return `${s}:00`;
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 19).replace('T', ' ');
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
  copy: Copy,
  x: X,
  warning: AlertTriangle,
  menu: Menu,
  logout: LogOut,
  chevron: ChevronRight,
  help: HelpCircle,
  more: MoreHorizontal,
  moreVertical: MoreVertical,
  dots: MoreVertical,
  eye: Eye,
  eyeOff: EyeOff,
  download: Download,
  upload: Upload,
  play: Play,
  lock: Lock,
  unlock: Unlock,
  sparkles: Sparkles,
  building: Building2,
  search: Search,
  sliders: SlidersHorizontal,
  checkCircle: CheckCircle2,
  xCircle: XCircle,
  external: ExternalLink,
  home: Home,
  todo: ListTodo,
  archive: Archive,
  settings: Settings,
  calendar: CalendarDays,
  zap: Zap,
  smartphone: Smartphone,
  creditCard: CreditCard,
  refresh: RefreshCw,
  activity: Activity,
  back: ArrowLeft,
  stop: Square,
  edit: Pencil,
  trash: Trash2,
  sun: Sun,
  moon: Moon,
};

export function Icon({ name, size = 18 }) {
  const Comp = LUCIDE_ICONS[name] || FileText;
  return <Comp size={size} strokeWidth={1.8} aria-hidden="true" />;
}

export function IconButton({ name, label, onClick, size = 17, className = '', disabled = false, type = 'button', ...props }) {
  return (
    <button
      type={type}
      className={`icon-btn ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      {...props}
    >
      <Icon name={name} size={size} />
    </button>
  );
}

Icon.Eye = Eye;
Icon.EyeOff = EyeOff;

// Password input with integrated show/hide toggle button
export function PasswordInput({
  value,
  onChange,
  placeholder = '••••••••',
  autoComplete,
  className = '',
  disabled = false,
  id,
  name,
  required,
  ...props
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-input-wrap">
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        disabled={disabled}
        id={id}
        name={name}
        required={required}
        className={`password-input ${className}`}
        {...props}
      />
      <button
        type="button"
        className="password-toggle-btn"
        onClick={() => setVisible(!visible)}
        title={visible ? 'Hide password' : 'Show password'}
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} size={16} />
      </button>
    </div>
  );
}

export function Loading({ text = 'Loading…' }) {
  return <div className="loading-screen">{text}</div>;
}

export function Empty({ title, children }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Alert({ kind = 'error', children }) {
  if (!children) return null;
  return <div className={`form-alert ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function Badge({ children, tone = '' }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function StatusBadge({ status }) {
  const map = {
    in_progress: ['In progress', 'blue'],
    submitted: ['Submitted', 'blue'],
    graded: ['Waiting for review', 'amber'],
    reviewed: ['Graded', 'green'],
    not_started: ['Not started', ''],
  };
  const [label, tone] = map[status] || [status || 'Not started', ''];
  return <Badge tone={tone}>{label}</Badge>;
}

export function Field({ label, hint, error, optional, children }) {
  return (
    <label className="field">
      {label && (
        <span>{label}{optional && <small>Optional</small>}</span>
      )}
      {children}
      {hint && !error && <small>{hint}</small>}
      {error && <em>{error}</em>}
    </label>
  );
}

export function Modal({ title, subtitle, onClose, children, wide }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = dialogRef.current;
    const focusable = () => [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')];
    if (!dialog.contains(document.activeElement)) focusable()[0]?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
      if (e.key === 'Tab') {
        const items = focusable();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        className={`modal${wide ? ' wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button>
        </div>
        <div className="modal-form">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Confirmation dialogs: const askConfirm = useConfirm();
//   if (!(await askConfirm({ title, message, confirmLabel, tone: 'danger' }))) return;
// ---------------------------------------------------------------------------
const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [req, setReq] = useState(null);
  const [reasonText, setReasonText] = useState('');
  const pending = useRef(null);

  const askConfirm = useCallback((opts) => new Promise((resolve) => {
    // A newer request replaces an open one, which counts as cancelled.
    if (pending.current) pending.current(false);
    pending.current = resolve;
    setReasonText('');
    setReq(typeof opts === 'string' ? { message: opts } : opts);
  }), []);

  const close = (result) => {
    const resolve = pending.current;
    pending.current = null;
    setReq(null);
    if (!resolve) return;

    if (!result) {
      resolve(false);
    } else if (req?.withReason) {
      resolve({ confirmed: true, reason: reasonText.trim() });
    } else {
      resolve(true);
    }
  };

  const danger = req?.tone === 'danger';
  return (
    <ConfirmContext.Provider value={askConfirm}>
      {children}
      {req && (
        <Modal title={req.title || 'Are you sure?'} onClose={() => close(false)}>
          <p className="confirm-message">{req.message}</p>
          {req.withReason && (
            <label className="field" style={{ marginTop: 14 }}>
              <span>{req.reasonLabel || 'Reason'}<small>Kept in the admin log</small></span>
              <textarea
                className="confirm-reason-input"
                rows={3}
                placeholder={req.reasonPlaceholder || ''}
                value={reasonText}
                onChange={(e) => setReasonText(e.target.value)}
                autoFocus
              />
            </label>
          )}
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" autoFocus={danger && !req.withReason} onClick={() => close(false)}>
              {req.cancelLabel || 'Cancel'}
            </button>
            <button
              type="button"
              className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
              autoFocus={!danger && !req.withReason}
              onClick={() => close(true)}
            >
              {req.confirmLabel || 'Confirm'}
            </button>
          </div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  // Fallback keeps screens working if rendered outside the provider.
  return ctx || ((opts) => Promise.resolve(window.confirm(typeof opts === 'string' ? opts : opts.message)));
}

const PAGE_SIZES = [10, 25, 50];

function pageWindow(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current - 1, current, current + 1]);
  const sorted = [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push('gap-' + n);
    out.push(n);
  });
  return out;
}

export function Pagination({ page, totalPages, total, pageSize, onPage, onPageSize }) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <nav className="pagination" aria-label="Table pagination">
      <span className="pagination-info">Showing {from}–{to} of {total}</span>
      <div className="pagination-pages">
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹ Prev</button>
        {pageWindow(page, totalPages).map((n) => (
          typeof n === 'string'
            ? <span key={n} className="pagination-gap">…</span>
            : (
              <button
                key={n}
                type="button"
                className={n === page ? 'active' : ''}
                aria-current={n === page ? 'page' : undefined}
                onClick={() => onPage(n)}
              >
                {n}
              </button>
            )
        ))}
        <button type="button" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next ›</button>
      </div>
      <label className="pagination-size">
        Rows per page
        <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </nav>
  );
}

// Wraps a table: children(pageItems) renders the table for the current page,
// and a pagination footer is shown when there is more than one page of rows.
export function Paginated({ items, pageSize = 10, children }) {
  const rows = Array.isArray(items) ? items : [];
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(pageSize);
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, totalPages);

  // Filters / searches change the row count: go back to the first page.
  useEffect(() => { setPage(1); }, [rows.length, size]);

  const start = (current - 1) * size;
  const pageItems = rows.slice(start, start + size);
  return (
    <>
      {children(pageItems)}
      {rows.length > PAGE_SIZES[0] && (
        <Pagination
          page={current}
          totalPages={totalPages}
          total={rows.length}
          pageSize={size}
          onPage={setPage}
          onPageSize={setSize}
        />
      )}
    </>
  );
}

export function PageHead({ title, titleId, subtitle, children }) {
  return (
    <div className="page-head">
      <div>
        <h1 id={titleId}>{title}</h1>
        {subtitle && <p className="page-description">{subtitle}</p>}
      </div>
      {children && <div className="page-head-actions">{children}</div>}
    </div>
  );
}

// A plain row of figures: [[label, value], ...]
export function Figures({ items }) {
  return (
    <dl className="figures">
      {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
    </dl>
  );
}

// Copies a class code and says so.
export function CopyCode({ code }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await copyText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button type="button" className="copy-code" onClick={copy} aria-label={`Copy class code ${code}`}>
      <span className="join-code">{code}</span>
      <small className="muted" aria-live="polite">{copied ? 'Copied' : 'Copy'}</small>
    </button>
  );
}

// The Clipboard API needs HTTPS; lab PCs reach the server over plain HTTP, so keep the fallback.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

export function RowMenu({ items = [], icon = 'dots', className = '' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className={`menu-wrap ${open ? 'open' : ''} ${className}`} ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="more-btn"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        aria-label="Actions"
        aria-expanded={open}
        title="More actions"
      >
        <Icon name={icon} size={20} />
      </button>
      
        {open && (
          <div
            className="menu"
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                className={it.danger ? 'danger' : ''}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  it.onClick?.(e);
                }}
              >
                {it.icon && <Icon name={it.icon} size={14} />}
                <span>{it.label}</span>
              </button>
            ))}
          </div>
        )}
      
    </div>
  );
}

// Small data-loading hook: { data, error, loading, reload }
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const [tick, setTick] = useState(0);
  const silent = useRef(false); // reload() keeps the current content on screen
  useEffect(() => {
    let alive = true;
    const quiet = silent.current;
    silent.current = false;
    setState((s) => ({ ...s, loading: s.data === null || !quiet, error: '' }));
    fn()
      .then((data) => alive && setState({ data, error: '', loading: false }))
      .catch((e) => alive && setState({ data: null, error: e.message, loading: false }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => { silent.current = true; setTick((t) => t + 1); } };
}
