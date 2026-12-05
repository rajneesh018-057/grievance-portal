import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fmtDateTime } from '../format.js';
import { Button, Card, Empty, ErrorMsg, Loading, Pill } from '../components/ui.jsx';

export default function Notifications() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [channel, setChannel] = useState('');
  const [all, setAll] = useState(false);
  const qs = new URLSearchParams({ ...(channel && { channel }), ...(all && { all: 'true' }) }).toString();
  const { data, isLoading, error } = useQuery({ queryKey: ['notifications', qs], queryFn: () => api.get(`/notifications?${qs}`), refetchInterval: 15000 });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: () => { qc.invalidateQueries({ queryKey: ['notifications'] }); qc.invalidateQueries({ queryKey: ['unread'] }); } });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Notifications</h1>
        <div className="flex flex-wrap items-center gap-2">
          <select className="!w-auto" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">Email and in-app</option><option value="IN_APP">In-app</option><option value="EMAIL">Email (outbox)</option>
          </select>
          {user.role === 'ADMIN' && <label className="mb-0 flex items-center gap-2"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Whole outbox</label>}
          {!all && <Button variant="secondary" onClick={() => readAll.mutate()}>Mark all read</Button>}
        </div>
      </div>
      <p className="text-sm text-slate-500">Every status change and escalation writes a message here. Real email is not sent: the outbox shows what would be emailed.</p>
      <Card className="p-0">
        {isLoading ? <Loading /> : error ? <div className="p-4"><ErrorMsg error={error} /></div> : !data.notifications.length ? <Empty>Nothing yet.</Empty> : (
          <ul className="divide-y">
            {data.notifications.map((n) => (
              <li key={n.id} className={`p-4 text-sm ${n.channel === 'IN_APP' && !n.readAt && !all ? 'bg-indigo-50/50' : ''}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={n.channel === 'EMAIL' ? 'slate' : 'indigo'}>{n.channel === 'EMAIL' ? (n.sentAt ? 'Email sent' : 'Email queued') : 'In-app'}</Pill>
                  <b>{n.subject}</b>
                  {all && n.recipient && <span className="text-xs text-slate-500">to {n.recipient.name} ({n.recipient.email})</span>}
                </div>
                <p className="mt-1 text-slate-600">{n.body}</p>
                <p className="mt-1 text-xs text-slate-400">{fmtDateTime(n.createdAt)} {n.grievance && <>· <Link className="text-indigo-600 hover:underline" to={`/grievances/${n.grievance.id}`}>{n.grievance.number}</Link></>}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
