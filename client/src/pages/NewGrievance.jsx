import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, toForm } from '../api.js';
import { fmtDate } from '../format.js';
import { Button, Card, ErrorMsg, Field, Loading, Modal, StatusBadge } from '../components/ui.jsx';

export default function NewGrievance() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api.get('/meta') });
  const [form, setForm] = useState({ packageId: '', category: 'PAYMENT_DELAY', subject: '', description: '', amount: '', refNumber: '' });
  const [files, setFiles] = useState([]);
  const [dupes, setDupes] = useState(null); // earlier similar grievances found
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const create = useMutation({
    mutationFn: (linkedGrievanceId) => api.form('/grievances', toForm({ ...form, linkedGrievanceId }, files)),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['grievances'] }); nav(`/grievances/${r.grievance.id}`); },
    onError: setError,
  });

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const qs = new URLSearchParams({ packageId: form.packageId, category: form.category, subject: form.subject });
      const r = await api.get(`/grievances/duplicates?${qs}`);
      if (r.duplicates.length) return setDupes(r.duplicates);
      create.mutate(undefined);
    } catch (err) {
      setError(err);
    }
  };

  if (meta.isLoading) return <Loading />;
  const sla = meta.data.sla;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-bold">Raise a grievance</h1>
      <p className="text-sm text-slate-500">Level 1 must acknowledge within {sla[1].ack} working days and resolve within {sla[1].resolve}. If a deadline is missed it moves up automatically. Grievances raised after 18:00 IST count from the next working day.</p>
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Package *">
              <select value={form.packageId} onChange={set('packageId')} required>
                <option value="">Select package</option>
                {meta.data.packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Category *">
              <select value={form.category} onChange={set('category')}>
                {meta.data.categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Subject *"><input value={form.subject} onChange={set('subject')} required minLength={5} maxLength={200} placeholder="e.g. Running bill 14 unpaid for 60 days" /></Field>
          <Field label="Description *"><textarea rows={5} value={form.description} onChange={set('description')} required minLength={10} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount involved (INR, optional)"><input type="number" min="0" step="any" value={form.amount} onChange={set('amount')} /></Field>
            <Field label="Related reference (bill or RFI number)"><input value={form.refNumber} onChange={set('refNumber')} /></Field>
          </div>
          <Field label="Attachments" hint="Up to 5 files, 10 MB each"><input type="file" multiple onChange={(e) => setFiles([...e.target.files].slice(0, 5))} /></Field>
          <ErrorMsg error={error} />
          <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Submitting...' : 'Submit grievance'}</Button>
        </form>
      </Card>

      {dupes && (
        <Modal title="You may have raised this already" onClose={() => setDupes(null)}>
          <p className="mb-3 text-sm text-slate-600">An earlier grievance on the same package and category in the last 30 days looks similar. Link to it instead of raising a duplicate, or raise a new one.</p>
          <ul className="mb-4 space-y-2">
            {dupes.map((d) => (
              <li key={d.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/grievances/${d.id}`} target="_blank" className="font-medium text-indigo-600 hover:underline">{d.number}</Link>
                  <StatusBadge status={d.status} />
                </div>
                <p>{d.subject}</p>
                <p className="text-xs text-slate-500">Raised {fmtDate(d.raisedAt)} · {Math.round(d.similarity * 100)}% similar</p>
                <Button variant="secondary" className="mt-2" onClick={() => create.mutate(d.id)} disabled={create.isPending}>Link to this and submit</Button>
              </li>
            ))}
          </ul>
          <Button variant="secondary" onClick={() => create.mutate(undefined)} disabled={create.isPending}>Raise as a new grievance anyway</Button>
          <div className="mt-3"><ErrorMsg error={error} /></div>
        </Modal>
      )}
    </div>
  );
}
