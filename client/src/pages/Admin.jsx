import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, download } from '../api.js';
import { CATEGORY_LABEL, ROLE_LABEL, fmtDateTime } from '../format.js';
import { Button, Card, ErrorMsg, Field, Loading, Pill } from '../components/ui.jsx';

const TABS = [['clock', 'Test clock'], ['routing', 'Routing table'], ['holidays', 'Holidays'], ['users', 'Users and packages']];

export default function Admin() {
  const [tab, setTab] = useState('clock');
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Admin</h1>
      <div className="flex flex-wrap gap-2 border-b pb-2">
        {TABS.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === k ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>)}
      </div>
      {tab === 'clock' && <ClockPanel />}
      {tab === 'routing' && <RoutingPanel />}
      {tab === 'holidays' && <HolidaysPanel />}
      {tab === 'users' && <UsersPanel />}
    </div>
  );
}

// ---------- test clock ----------
function ClockPanel() {
  const qc = useQueryClient();
  const clock = useQuery({ queryKey: ['clock'], queryFn: () => api.get('/admin/clock'), refetchInterval: 5000 });
  const [local, setLocal] = useState('2026-12-11T17:00');
  const [result, setResult] = useState(null);
  const after = () => { qc.invalidateQueries(); };
  const post = useMutation({ mutationFn: (b) => api.post('/admin/clock', b), onSuccess: (r) => { setResult({ text: `Clock is now ${fmtDateTime(r.now)}. ${r.sweepQueued ? 'Escalation sweep queued.' : 'Could not queue the sweep (is Redis running?). Use "Run sweep now".'}` }); after(); }, onError: (e) => setResult({ error: e }) });
  const sweep = useMutation({ mutationFn: () => api.post('/admin/run-sweep'), onSuccess: (r) => { setResult({ text: `Sweep done: ${r.escalation.escalations} escalation(s), ${r.autoClose.closed} auto-closed, ${r.outbox.sent} email(s) sent.` }); after(); }, onError: (e) => setResult({ error: e }) });
  if (clock.isLoading) return <Loading />;
  if (!clock.data.devMode) return <Card><p className="text-sm">The test clock is only available in dev mode (set DEV_MODE=true in server/.env).</p></Card>;
  return (
    <div className="space-y-4">
      <Card title="Server time (IST)">
        <p className="text-2xl font-bold">{fmtDateTime(clock.data.now)}</p>
        <p className="mt-1 text-sm text-slate-500">All deadlines, pauses, escalations and auto-close use this clock. It keeps ticking from the value you set.</p>
      </Card>
      <Card title="Set the time">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Date and time (IST)"><input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} /></Field>
          <Button onClick={() => post.mutate({ mode: 'set', at: `${local}:00+05:30` })} disabled={post.isPending}>Set time</Button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {[['+1 hour', { hours: 1 }], ['+1 day', { days: 1 }], ['+3 days', { days: 3 }], ['+1 week', { days: 7 }], ['+2 weeks', { days: 14 }], ['+1 month', { days: 30 }]].map(([l, b]) => (
            <Button key={l} variant="secondary" onClick={() => post.mutate({ mode: 'jump', ...b })} disabled={post.isPending}>{l}</Button>
          ))}
          <Button variant="secondary" onClick={() => post.mutate({ mode: 'reset' })} disabled={post.isPending}>Back to real time</Button>
        </div>
      </Card>
      <Card title="Escalation">
        <p className="mb-3 text-sm text-slate-500">The background worker sweeps every few seconds by itself, and a sweep is queued when you move the clock. This button runs the same sweep right now (safe to press twice: it never escalates a level twice).</p>
        <Button onClick={() => sweep.mutate()} disabled={sweep.isPending}>Run sweep now</Button>
      </Card>
      {result?.text && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result.text}</p>}
      {result?.error && <ErrorMsg error={result.error} />}
    </div>
  );
}

// ---------- routing ----------
function RoutingPanel() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['routing'], queryFn: () => api.get('/admin/routing') });
  const [pkg, setPkg] = useState('');
  const [edits, setEdits] = useState({});
  const [msg, setMsg] = useState(null);
  const save = useMutation({
    mutationFn: (body) => api.put('/admin/routing', body),
    onSuccess: () => { setMsg({ text: 'Saved. This applies to new grievances only; existing ones keep their officers.' }); qc.invalidateQueries({ queryKey: ['routing'] }); },
    onError: (e) => setMsg({ error: e }),
  });
  if (isLoading) return <Loading />;
  if (error) return <ErrorMsg error={error} />;
  const pkgId = pkg || data.packages[0]?.id;
  const rule = (cat) => data.rules.find((r) => r.packageId === pkgId && r.category === cat);
  const val = (cat, k) => edits[`${pkgId}/${cat}`]?.[k] ?? rule(cat)?.[k] ?? '';
  const setVal = (cat, k, v) => setEdits({ ...edits, [`${pkgId}/${cat}`]: { ...edits[`${pkgId}/${cat}`], [k]: v } });
  const officers = (role) => data.officers.filter((o) => o.role === role);
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">Category + package decides the officer at each level. A change applies only to grievances raised after you save it.</p>
      <div className="max-w-sm"><Field label="Package"><select value={pkgId} onChange={(e) => setPkg(e.target.value)}>{data.packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field></div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[800px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">Category</th><th className="px-3 py-2">Level 1</th><th className="px-3 py-2">Level 2</th><th className="px-3 py-2">Level 3</th><th /></tr></thead>
          <tbody>
            {data.categories.map((cat) => (
              <tr key={cat} className="border-t">
                <td className="px-3 py-2">{CATEGORY_LABEL[cat]}</td>
                {[['l1OfficerId', 'L1'], ['l2OfficerId', 'L2'], ['l3OfficerId', 'L3']].map(([k, role]) => (
                  <td key={k} className="px-3 py-2">
                    <select value={val(cat, k)} onChange={(e) => setVal(cat, k, e.target.value)}>
                      <option value="">Select</option>
                      {officers(role).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </td>
                ))}
                <td className="px-3 py-2"><Button variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ category: cat, packageId: pkgId, l1OfficerId: val(cat, 'l1OfficerId'), l2OfficerId: val(cat, 'l2OfficerId'), l3OfficerId: val(cat, 'l3OfficerId') })}>Save</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {msg?.text && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg.text}</p>}
      {msg?.error && <ErrorMsg error={msg.error} />}
    </div>
  );
}

// ---------- holidays ----------
function HolidaysPanel() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['holidays'], queryFn: () => api.get('/admin/holidays') });
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['holidays'] });
  const add = useMutation({ mutationFn: () => api.post('/admin/holidays', { date, name }), onSuccess: () => { setDate(''); setName(''); refresh(); } });
  const del = useMutation({ mutationFn: (id) => api.del(`/admin/holidays/${id}`), onSuccess: refresh });
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">Working days skip Sundays, the 2nd and 4th Saturdays, and the holidays below. New deadlines use this list as it is when they are calculated.</p>
      <Card title="Add a holiday">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
          <Button type="submit" disabled={add.isPending}>Add</Button>
        </form>
        <div className="mt-3"><ErrorMsg error={add.error} /></div>
      </Card>
      <Card className="p-0">
        {isLoading ? <Loading /> : (
          <ul className="divide-y text-sm">
            {data.holidays.map((h) => (
              <li key={h.id} className="flex items-center justify-between px-4 py-2"><span><b>{h.date}</b> {h.name}</span><button className="text-xs text-rose-600 hover:underline" onClick={() => del.mutate(h.id)}>Remove</button></li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// ---------- users, companies, packages ----------
function UsersPanel() {
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ['admin-users'], queryFn: () => api.get('/admin/users') });
  const companies = useQuery({ queryKey: ['admin-companies'], queryFn: () => api.get('/admin/companies') });
  const packages = useQuery({ queryKey: ['admin-packages'], queryFn: () => api.get('/admin/packages') });
  const [u, setU] = useState({ name: '', email: '', password: '', role: 'CONTRACTOR', companyId: '', designation: '' });
  const [company, setCompany] = useState('');
  const [pkg, setPkg] = useState('');
  const refresh = () => qc.invalidateQueries();
  const addUser = useMutation({ mutationFn: () => api.post('/admin/users', { ...u, companyId: u.role === 'CONTRACTOR' ? u.companyId : undefined, designation: u.designation || undefined }), onSuccess: () => { setU({ ...u, name: '', email: '', password: '' }); refresh(); } });
  const toggle = useMutation({ mutationFn: (x) => api.patch(`/admin/users/${x.id}`, { active: !x.active }), onSuccess: refresh });
  const addCompany = useMutation({ mutationFn: () => api.post('/admin/companies', { name: company }), onSuccess: () => { setCompany(''); refresh(); } });
  const addPkg = useMutation({ mutationFn: () => api.post('/admin/packages', { name: pkg }), onSuccess: () => { setPkg(''); refresh(); } });
  const s = (k) => (e) => setU({ ...u, [k]: e.target.value });
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Add a company">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addCompany.mutate(); }}><input value={company} onChange={(e) => setCompany(e.target.value)} required placeholder="Company name" /><Button type="submit">Add</Button></form>
          <div className="mt-2"><ErrorMsg error={addCompany.error} /></div>
          <p className="mt-2 text-xs text-slate-500">{companies.data?.companies.map((c) => c.name).join(' · ')}</p>
        </Card>
        <Card title="Add a package">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addPkg.mutate(); }}><input value={pkg} onChange={(e) => setPkg(e.target.value)} required placeholder="Package name" /><Button type="submit">Add</Button></form>
          <div className="mt-2"><ErrorMsg error={addPkg.error} /></div>
          <p className="mt-2 text-xs text-slate-500">After adding a package, add its routing rules in the Routing table tab.</p>
          <p className="mt-1 text-xs text-slate-500">{packages.data?.packages.map((p) => p.name).join(' · ')}</p>
        </Card>
      </div>
      <Card title="Add a user">
        <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); addUser.mutate(); }}>
          <Field label="Name"><input value={u.name} onChange={s('name')} required /></Field>
          <Field label="Email"><input type="email" value={u.email} onChange={s('email')} required /></Field>
          <Field label="Password (min 6)"><input type="text" value={u.password} onChange={s('password')} required minLength={6} /></Field>
          <Field label="Role"><select value={u.role} onChange={s('role')}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {u.role === 'CONTRACTOR' && <Field label="Company"><select value={u.companyId} onChange={s('companyId')} required><option value="">Select</option>{companies.data?.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
          <Field label="Designation"><input value={u.designation} onChange={s('designation')} /></Field>
          <div className="sm:col-span-3"><Button type="submit" disabled={addUser.isPending}>Add user</Button></div>
        </form>
        <div className="mt-3"><ErrorMsg error={addUser.error} /></div>
      </Card>
      <Card className="overflow-x-auto p-0">
        {users.isLoading ? <Loading /> : (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Company</th><th /></tr></thead>
            <tbody>
              {users.data.users.map((x) => (
                <tr key={x.id} className="border-t"><td className="px-3 py-2">{x.name}</td><td className="px-3 py-2">{x.email}</td><td className="px-3 py-2">{ROLE_LABEL[x.role]}</td><td className="px-3 py-2">{x.company?.name || '-'}</td>
                  <td className="px-3 py-2 text-right">{x.active ? <button className="text-xs text-rose-600 hover:underline" onClick={() => toggle.mutate(x)}>Disable</button> : <><Pill tone="red">disabled</Pill> <button className="text-xs text-indigo-600 hover:underline" onClick={() => toggle.mutate(x)}>Enable</button></>}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Button variant="secondary" onClick={() => download('/export/register.xlsx', 'grievance-register.xlsx')}>Export register to Excel</Button>
    </div>
  );
}
