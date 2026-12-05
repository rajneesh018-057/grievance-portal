import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, download, toForm } from '../api.js';
import { useAuth } from '../auth.jsx';
import { CATEGORY_LABEL, fmtDate, fmtDateTime, fmtMoney, isStaff } from '../format.js';
import { Button, Card, ErrorMsg, Field, Loading, Pill, StatusBadge } from '../components/ui.jsx';

const Files = ({ files, base }) =>
  files?.length ? (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((f) => (
        <button key={f.id} onClick={() => download(`${base}/${f.id}/download`, f.fileName).catch((e) => alert(e.message))} className="rounded border border-slate-200 px-2 py-1 text-xs text-indigo-700 hover:bg-indigo-50">
          {f.fileName}
        </button>
      ))}
    </div>
  ) : null;

function DeadlineCard({ g }) {
  const moved = g.pausedWorkingDays > 0;
  return (
    <Card title="Deadline (working days, IST)">
      <dl className="grid gap-3 sm:grid-cols-2">
        <div><dt className="text-xs text-slate-500">Original deadline</dt><dd className="font-medium">{fmtDate(g.originalDeadline)}</dd></div>
        <div>
          <dt className="text-xs text-slate-500">Current deadline</dt>
          <dd className="font-semibold">{fmtDate(g.currentDeadline)} {g.overdue && <Pill tone="red">overdue</Pill>}</dd>
          {moved && <p className="text-xs text-slate-500">Moved by {g.pausedWorkingDays} working day(s) while waiting for the contractor</p>}
        </div>
        {g.level === 1 && g.ackDueAt && <div><dt className="text-xs text-slate-500">Acknowledge by</dt><dd>{g.acknowledgedAt ? <>Acknowledged {fmtDateTime(g.acknowledgedAt)}</> : <>{fmtDate(g.ackDueAt)} {g.ackOverdue && <Pill tone="red">overdue</Pill>}</>}</dd></div>}
        {g.status === 'RESOLVED' && g.autoCloseAt && <div><dt className="text-xs text-slate-500">Closes on its own after</dt><dd>{fmtDate(g.autoCloseAt)}</dd></div>}
      </dl>
      {g.paused && <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">The clock is stopped since {fmtDateTime(g.pausedAt)} while we wait for the contractor to reply.</p>}
      {g.breached && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">Breached: the Level 3 deadline was missed ({fmtDateTime(g.breachedAt)}).</p>}
    </Card>
  );
}

function MessageForm({ label, button, onSubmit, pending, error, withFiles = true, placeholder }) {
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState([]);
  const [key, setKey] = useState(0);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await onSubmit(message, files);
        if (ok !== false) { setMessage(''); setFiles([]); setKey((k) => k + 1); }
      }}
    >
      <Field label={label}><textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} required minLength={2} placeholder={placeholder} /></Field>
      {withFiles && <input key={key} type="file" multiple onChange={(e) => setFiles([...e.target.files].slice(0, 5))} />}
      <ErrorMsg error={error} />
      <Button type="submit" disabled={pending}>{pending ? 'Saving...' : button}</Button>
    </form>
  );
}

function Actions({ id, actions }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(null);
  const [error, setError] = useState(null);
  const [rating, setRating] = useState('5');
  const [comment, setComment] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['grievance', id] }); qc.invalidateQueries({ queryKey: ['grievances'] }); qc.invalidateQueries({ queryKey: ['unread'] }); };
  const run = useMutation({
    mutationFn: ({ path, body, isForm }) => (isForm ? api.form(`/grievances/${id}/${path}`, body) : api.post(`/grievances/${id}/${path}`, body)),
    onSuccess: () => { setOpen(null); setError(null); refresh(); },
    onError: setError,
  });
  const send = (path) => async (message, files) => {
    try { await run.mutateAsync({ path, isForm: true, body: toForm({ message }, files) }); return true; } catch { return false; }
  };
  if (!actions.length || (actions.length === 1 && actions[0] === 'note')) return null;
  const has = (a) => actions.includes(a);
  const tabs = [
    ['acknowledge', 'Acknowledge'], ['start_review', 'Start review'], ['request_info', 'Ask contractor for information'],
    ['resolve', 'Resolve'], ['reply', 'Reply'], ['accept', 'Accept resolution'], ['dispute', 'Dispute'],
  ].filter(([k]) => has(k));
  return (
    <Card title="Actions">
      <div className="mb-3 flex flex-wrap gap-2">
        {tabs.map(([k, label]) =>
          k === 'acknowledge' || k === 'start_review' ? (
            <Button key={k} disabled={run.isPending} onClick={() => run.mutate({ path: k === 'start_review' ? 'start-review' : k })}>{label}</Button>
          ) : (
            <Button key={k} variant={open === k ? 'primary' : 'secondary'} onClick={() => { setOpen(open === k ? null : k); setError(null); }}>{label}</Button>
          ),
        )}
      </div>
      {!open && <ErrorMsg error={error} />}
      {open === 'request_info' && <MessageForm label="What do you need from the contractor? (the clock stops until they reply)" button="Send request" onSubmit={send('request-info')} pending={run.isPending} error={error} />}
      {open === 'resolve' && <MessageForm label="Written reply (resolution)" button="Resolve grievance" onSubmit={send('resolve')} pending={run.isPending} error={error} />}
      {open === 'reply' && <MessageForm label="Your reply" button="Post reply" onSubmit={send('replies')} pending={run.isPending} error={error} />}
      {open === 'dispute' && (
        <MessageForm label="Why do you dispute the resolution?" button="Dispute and reopen" withFiles={false} pending={run.isPending} error={error}
          onSubmit={async (reason) => { try { await run.mutateAsync({ path: 'dispute', body: { reason } }); return true; } catch { return false; } }} />
      )}
      {open === 'accept' && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run.mutate({ path: 'accept', body: { rating: Number(rating), comment: comment || undefined } }); }}>
          <Field label="How satisfied are you with the resolution?">
            <select value={rating} onChange={(e) => setRating(e.target.value)}>
              {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n > 1 ? 's' : ''}</option>)}
            </select>
          </Field>
          <Field label="Comment (optional)"><input value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
          <ErrorMsg error={error} />
          <Button type="submit" disabled={run.isPending}>Accept and close</Button>
        </form>
      )}
    </Card>
  );
}

function InternalNotes({ id }) {
  const qc = useQueryClient();
  const notes = useQuery({ queryKey: ['notes', id], queryFn: () => api.get(`/officer/grievances/${id}/notes`) });
  const add = useMutation({
    mutationFn: (fd) => api.form(`/officer/grievances/${id}/notes`, fd),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['notes', id] }); qc.invalidateQueries({ queryKey: ['grievance', id] }); },
  });
  return (
    <Card title="Internal notes (officers only, never shown to the contractor)" className="border-amber-300 bg-amber-50/40">
      {notes.isLoading ? <Loading /> : (
        <ul className="mb-4 space-y-3">
          {notes.data?.notes.length === 0 && <li className="text-sm text-slate-500">No internal notes yet.</li>}
          {notes.data?.notes.map((n) => (
            <li key={n.id} className="rounded-md border border-amber-200 bg-white p-3 text-sm">
              <p className="whitespace-pre-wrap">{n.body}</p>
              <p className="mt-1 text-xs text-slate-500">{n.authorName} · {fmtDateTime(n.createdAt)}</p>
              <Files files={n.attachments} base="/officer/internal-attachments" />
            </li>
          ))}
        </ul>
      )}
      <MessageForm label="Add internal note" button="Add note" error={add.error} pending={add.isPending}
        onSubmit={async (body, files) => { try { await add.mutateAsync(toForm({ body }, files)); return true; } catch { return false; } }} />
    </Card>
  );
}

export default function GrievanceDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({ queryKey: ['grievance', id], queryFn: () => api.get(`/grievances/${id}`), refetchInterval: 20000 });
  if (isLoading) return <Loading />;
  if (error) return <div className="space-y-3"><ErrorMsg error={error} /><Link to="/" className="text-sm text-indigo-600">Back to list</Link></div>;
  const { grievance: g, replies, timeline, escalations, linkedGrievance, actions, initialAttachments } = data;
  const staff = isStaff(user);
  return (
    <div className="space-y-4">
      <Link to="/" className="text-sm text-indigo-600 hover:underline">Back to list</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">{g.number}</p>
          <h1 className="text-xl font-bold">{g.subject}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={g.status} /><Pill tone="indigo">Level {g.level}</Pill>
            {g.breached && <Pill tone="red">Breached</Pill>}
            {g.reopenCount > 0 && <Pill tone="amber">Reopened {g.reopenCount}x</Pill>}
          </div>
        </div>
        <Button variant="secondary" onClick={() => download(`/grievances/${g.id}/acknowledgement.pdf`, `Acknowledgement-${g.number}.pdf`).catch((e) => alert(e.message))}>Acknowledgement letter (PDF)</Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Details">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500">Contractor</dt><dd>{g.company.name}</dd></div>
              <div><dt className="text-xs text-slate-500">Package</dt><dd>{g.package.name}</dd></div>
              <div><dt className="text-xs text-slate-500">Category</dt><dd>{CATEGORY_LABEL[g.category]}</dd></div>
              <div><dt className="text-xs text-slate-500">Raised</dt><dd>{fmtDateTime(g.raisedAt)}</dd></div>
              <div><dt className="text-xs text-slate-500">Amount involved</dt><dd>{fmtMoney(g.amount)}</dd></div>
              <div><dt className="text-xs text-slate-500">Reference</dt><dd>{g.refNumber || '-'}</dd></div>
            </dl>
            <p className="mt-4 whitespace-pre-wrap text-sm">{g.description}</p>
            <Files files={initialAttachments} base="/grievances/attachments" />
            {linkedGrievance && <p className="mt-3 text-sm">Linked to earlier grievance: <Link className="text-indigo-600 hover:underline" to={`/grievances/${linkedGrievance.id}`}>{linkedGrievance.number}</Link> ({linkedGrievance.subject})</p>}
          </Card>

          <Card title="Conversation">
            {!replies.length ? <p className="text-sm text-slate-500">No replies yet.</p> : (
              <ul className="space-y-3">
                {replies.map((r) => (
                  <li key={r.id} className={`rounded-lg border p-3 text-sm ${r.authorRole === 'CONTRACTOR' ? 'border-sky-200 bg-sky-50' : 'border-slate-200 bg-white'}`}>
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <b className="text-slate-700">{r.authorName}</b>
                      {r.kind !== 'REPLY' && <Pill tone={r.kind === 'RESOLUTION' ? 'green' : r.kind === 'DISPUTE' ? 'red' : 'amber'}>{{ INFO_REQUEST: 'Information requested', RESOLUTION: 'Resolution', DISPUTE: 'Disputed' }[r.kind]}</Pill>}
                      <span>{fmtDateTime(r.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap">{r.body}</p>
                    <Files files={r.attachments} base="/grievances/attachments" />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Actions id={g.id} actions={actions} />
          {staff && actions.includes('note') && <InternalNotes id={g.id} />}
        </div>

        <div className="space-y-4">
          <DeadlineCard g={g} />
          <Card title="Who has it">
            <p className="text-sm"><b>{g.currentOfficer?.name}</b><br /><span className="text-slate-500">{g.currentOfficer?.designation}</span></p>
            {staff && g.officers && (
              <ul className="mt-3 space-y-1 text-xs text-slate-500">
                {['l1', 'l2', 'l3'].map((k, i) => <li key={k}>Level {i + 1}: {g.officers[k]?.name}</li>)}
              </ul>
            )}
          </Card>
          {escalations.length > 0 && (
            <Card title="Escalations">
              <ul className="space-y-2 text-sm">
                {escalations.map((e) => (
                  <li key={e.fromLevel}>{e.toLevel ? `Level ${e.fromLevel} to Level ${e.toLevel}` : `Breached after Level ${e.fromLevel}`}
                    <p className="text-xs text-slate-500">Missed {fmtDate(e.missedDeadline)} · moved {fmtDateTime(e.at)}</p></li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="History">
            <ol className="max-h-96 space-y-2 overflow-auto text-xs">
              {timeline.map((t) => (
                <li key={t.id} className="border-l-2 border-slate-200 pl-3">
                  <p className="font-medium text-slate-700">{t.action.replaceAll('_', ' ')}</p>
                  {t.field && <p className="text-slate-500">{t.field}: {t.oldValue ? fmtMaybe(t.oldValue) : '(none)'} to {t.newValue ? fmtMaybe(t.newValue) : '(none)'}</p>}
                  <p className="text-slate-400">{t.actorName} · {fmtDateTime(t.at)}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}

// Show ISO timestamps as IST dates, leave other values alone
const fmtMaybe = (v) => (/^\d{4}-\d{2}-\d{2}T/.test(v) ? fmtDateTime(v) : v);
