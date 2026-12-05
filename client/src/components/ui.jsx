import { STATUS } from '../format.js';

export const Card = ({ title, action, children, className = '' }) => (
  <section className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
    {(title || action) && (
      <div className="mb-3 flex items-center justify-between gap-2">
        {title && <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>}
        {action}
      </div>
    )}
    {children}
  </section>
);

export const StatusBadge = ({ status }) => {
  const s = STATUS[status] || { label: status, cls: 'bg-slate-100 text-slate-700' };
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>;
};
export const Pill = ({ children, tone = 'slate' }) => {
  const tones = { slate: 'bg-slate-100 text-slate-700', red: 'bg-red-100 text-red-700', amber: 'bg-amber-100 text-amber-800', green: 'bg-emerald-100 text-emerald-700', indigo: 'bg-indigo-100 text-indigo-700' };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
};

export const Button = ({ variant = 'primary', className = '', ...p }) => {
  const v = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-indigo-300',
    secondary: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50',
    danger: 'bg-rose-600 text-white hover:bg-rose-700 disabled:bg-rose-300',
  }[variant];
  return <button className={`rounded-md px-3 py-2 text-sm font-medium transition ${v} ${className}`} {...p} />;
};

export const Field = ({ label, hint, children }) => (
  <div>
    <label>{label}</label>
    {children}
    {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
  </div>
);

export const ErrorMsg = ({ error }) => (error ? <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error.message || String(error)}</p> : null);
export const Loading = ({ text = 'Loading...' }) => <p className="p-6 text-sm text-slate-500">{text}</p>;
export const Empty = ({ children }) => <p className="p-6 text-center text-sm text-slate-500">{children}</p>;

export function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="Close">x</button>
        </div>
        {children}
      </div>
    </div>
  );
}
