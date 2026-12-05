import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Button, ErrorMsg, Field } from '../components/ui.jsx';

const DEMO = [
  ['Contractor (Rajdhani Infra)', 'contractor.a@portal.test'],
  ['Contractor (Shree Constructions)', 'contractor.b@portal.test'],
  ['Level 1: Package 1 engineer', 'l1.pkg1@portal.test'],
  ['Level 2: Project Director', 'l2@portal.test'],
  ['Level 3: Chief Engineer', 'l3@portal.test'],
  ['Admin', 'admin@portal.test'],
];

export default function Login() {
  const { user, login, signup } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signup') {
        await signup({ name, companyName, email, password });
      } else {
        await login(email, password);
      }
      nav(loc.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto mt-16 max-w-md px-4">
      <h1 className="mb-1 text-2xl font-bold">Contractor Grievance Portal</h1>
      <p className="mb-6 text-sm text-slate-500">Raise, track and resolve grievances with deadlines and automatic escalation.</p>
      <form onSubmit={submit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        {mode === 'signup' && (
          <>
            <Field label="Full name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoComplete="name" autoFocus /></Field>
            <Field label="Company name" hint="Sign up creates a new company. Existing companies require an administrator to add your account.">
              <input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} required minLength={2} maxLength={120} autoComplete="organization" />
            </Field>
          </>
        )}
        <Field label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={mode === 'login'} autoComplete="email" /></Field>
        <Field label="Password">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'signup' ? 8 : undefined} maxLength={mode === 'signup' ? 72 : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
        </Field>
        <ErrorMsg error={error} />
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? (mode === 'signup' ? 'Creating account...' : 'Signing in...') : (mode === 'signup' ? 'Create contractor account' : 'Sign in')}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-slate-600">
        {mode === 'signup' ? 'Already registered?' : 'New contractor?'}{' '}
        <button type="button" className="font-medium text-indigo-600 hover:underline" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(null); }}>
          {mode === 'signup' ? 'Sign in' : 'Create an account'}
        </button>
      </p>
      {mode === 'login' && <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Demo accounts (password: demo1234)</p>
        <div className="grid gap-1">
          {DEMO.map(([label, mail]) => (
            <button key={mail} type="button" onClick={() => { setEmail(mail); setPassword('demo1234'); }} className="rounded-md px-2 py-1.5 text-left text-sm hover:bg-slate-50">
              <span className="font-medium">{label}</span> <span className="text-slate-500">{mail}</span>
            </button>
          ))}
        </div>
      </div>}
    </div>
  );
}
