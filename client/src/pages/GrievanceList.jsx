import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, download } from '../api.js';
import { useAuth } from '../auth.jsx';
import { CATEGORY_LABEL, STATUS, fmtDate, isStaff } from '../format.js';
import { Button, Card, Empty, ErrorMsg, Loading, Pill, StatusBadge } from '../components/ui.jsx';

export default function GrievanceList() {
  const { user } = useAuth();
  const [f, setF] = useState({ status: '', category: '', level: '', q: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, isLoading, error } = useQuery({ queryKey: ['grievances', qs], queryFn: () => api.get(`/grievances?${qs}`), refetchInterval: 20000 });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const staff = isStaff(user);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{staff ? 'Grievance register' : 'My grievances'}</h1>
        <div className="flex gap-2">
          {staff && <Button variant="secondary" onClick={() => download('/export/register.xlsx', 'grievance-register.xlsx')}>Export to Excel</Button>}
          {user.role === 'CONTRACTOR' && <Link to="/new"><Button>Raise a grievance</Button></Link>}
        </div>
      </div>
      <Card>
        <div className="grid gap-3 sm:grid-cols-4">
          <input placeholder="Search number or subject" value={f.q} onChange={set('q')} />
          <select value={f.status} onChange={set('status')}>
            <option value="">All statuses</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <select value={f.category} onChange={set('category')}>
            <option value="">All categories</option>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={f.level} onChange={set('level')}>
            <option value="">All levels</option>
            <option value="1">Level 1</option><option value="2">Level 2</option><option value="3">Level 3</option>
          </select>
        </div>
      </Card>
      <Card className="overflow-x-auto p-0">
        {isLoading ? <Loading /> : error ? <div className="p-4"><ErrorMsg error={error} /></div> : !data.grievances.length ? <Empty>No grievances found.</Empty> : (
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2">Number</th><th className="px-4 py-2">Subject</th>{staff && <th className="px-4 py-2">Contractor</th>}
                <th className="px-4 py-2">Category</th><th className="px-4 py-2">Status</th><th className="px-4 py-2">Level</th>
                <th className="px-4 py-2">Deadline</th><th className="px-4 py-2">With</th>
              </tr>
            </thead>
            <tbody>
              {data.grievances.map((g) => (
                <tr key={g.id} className="border-b last:border-0 hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium"><Link className="text-indigo-600 hover:underline" to={`/grievances/${g.id}`}>{g.number}</Link></td>
                  <td className="max-w-xs truncate px-4 py-2">{g.subject}</td>
                  {staff && <td className="px-4 py-2">{g.company.name}</td>}
                  <td className="px-4 py-2">{CATEGORY_LABEL[g.category]}</td>
                  <td className="px-4 py-2"><StatusBadge status={g.status} /> {g.breached && <Pill tone="red">Breached</Pill>}</td>
                  <td className="px-4 py-2">L{g.level}</td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {['CLOSED', 'RESOLVED'].includes(g.status) ? '-' : fmtDate(g.currentDeadline)}
                    {g.paused && <> <Pill tone="amber">paused</Pill></>}
                    {g.overdue && <> <Pill tone="red">overdue</Pill></>}
                  </td>
                  <td className="px-4 py-2">{g.currentOfficer?.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
