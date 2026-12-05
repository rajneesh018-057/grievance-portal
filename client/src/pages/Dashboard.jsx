import { useQuery } from '@tanstack/react-query';
import { api } from '../api.js';
import { CATEGORY_LABEL, fmtDateTime } from '../format.js';
import { Card, ErrorMsg, Loading } from '../components/ui.jsx';

const Stat = ({ label, value, hint }) => (
  <Card><p className="text-xs uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 text-3xl font-bold">{value}</p>{hint && <p className="text-xs text-slate-500">{hint}</p>}</Card>
);
function Bars({ rows, labelKey, valueKey, label = (x) => x }) {
  const max = Math.max(1, ...rows.map((r) => r[valueKey]));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r[labelKey]} className="text-sm">
          <div className="mb-0.5 flex justify-between"><span>{label(r[labelKey])}</span><b>{r[valueKey]}</b></div>
          <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-indigo-500" style={{ width: `${(r[valueKey] / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export default function Dashboard() {
  const { data, isLoading, error } = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get('/dashboard'), refetchInterval: 20000 });
  if (isLoading) return <Loading />;
  if (error) return <ErrorMsg error={error} />;
  const d = data;
  const levels = [1, 2, 3];
  const cats = Object.keys(CATEGORY_LABEL);
  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-bold">Dashboard</h1><p className="text-xs text-slate-500">As of {fmtDateTime(d.asOf)}</p></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Open grievances" value={d.totals.open} hint={`${d.totals.all} in total`} />
        <Stat label="Breached" value={d.totals.breached} />
        <Stat label="Resolved or closed" value={d.totals.resolvedOrClosed} />
        <Stat label="Avg resolution" value={d.avgResolutionWorkingDays ?? '-'} hint="working days" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Open by level"><Bars rows={d.openByLevel} labelKey="level" valueKey="count" label={(l) => `Level ${l}`} /></Card>
        <Card title="Ageing (working days since raised)"><Bars rows={d.ageing} labelKey="bucket" valueKey="count" /></Card>
      </div>
      <Card title="Open by level and category" className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-sm">
          <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1">Category</th>{levels.map((l) => <th key={l} className="py-1 text-right">Level {l}</th>)}</tr></thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c} className="border-t"><td className="py-1.5">{CATEGORY_LABEL[c]}</td>{levels.map((l) => <td key={l} className="py-1.5 text-right">{d.openByLevelAndCategory[l]?.[c] || 0}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Breach rate per officer" className="overflow-x-auto">
        <table className="w-full min-w-[500px] text-sm">
          <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1">Officer</th><th className="py-1 text-right">Handled</th><th className="py-1 text-right">Missed deadline</th><th className="py-1 text-right">Rate</th></tr></thead>
          <tbody>
            {d.breachRatePerOfficer.map((o) => (
              <tr key={o.officerId} className="border-t"><td className="py-1.5">{o.name} <span className="text-xs text-slate-400">{o.role}</span></td><td className="py-1.5 text-right">{o.handled}</td><td className="py-1.5 text-right">{o.missed}</td><td className="py-1.5 text-right font-medium">{(o.rate * 100).toFixed(0)}%</td></tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
