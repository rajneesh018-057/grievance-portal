import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from './auth.jsx';
import { api } from './api.js';
import { fmtDateTime, isStaff, ROLE_LABEL } from './format.js';
import { Loading, Pill } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import GrievanceList from './pages/GrievanceList.jsx';
import NewGrievance from './pages/NewGrievance.jsx';
import GrievanceDetail from './pages/GrievanceDetail.jsx';
import Notifications from './pages/Notifications.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Admin from './pages/Admin.jsx';

function Protected({ children, roles }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

function Shell({ children }) {
  const { user, logout } = useAuth();
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api.get('/meta'), refetchInterval: 15000 });
  const unread = useQuery({ queryKey: ['unread'], queryFn: () => api.get('/notifications'), refetchInterval: 20000 });
  const link = ({ isActive }) => `block rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'}`;
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white p-4 md:flex">
        <h1 className="mb-6 text-base font-bold text-slate-900">Grievance Portal</h1>
        <nav className="space-y-1">
          <NavLink to="/" end className={link}>{user.role === 'CONTRACTOR' ? 'My grievances' : 'Grievances'}</NavLink>
          {user.role === 'CONTRACTOR' && <NavLink to="/new" className={link}>Raise a grievance</NavLink>}
          {isStaff(user) && <NavLink to="/dashboard" className={link}>Dashboard</NavLink>}
          <NavLink to="/notifications" className={link}>
            Notifications {unread.data?.unread > 0 && <span className="ml-1 rounded-full bg-rose-600 px-1.5 text-xs text-white">{unread.data.unread}</span>}
          </NavLink>
          {user.role === 'ADMIN' && <NavLink to="/admin" className={link}>Admin</NavLink>}
        </nav>
        <div className="mt-auto border-t border-slate-100 pt-4 text-sm">
          <p className="font-medium">{user.name}</p>
          <p className="text-xs text-slate-500">{ROLE_LABEL[user.role]}</p>
          {user.company && <p className="text-xs text-slate-500">{user.company.name}</p>}
          <button onClick={logout} className="mt-2 text-xs text-indigo-600 hover:underline">Log out</button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 text-xs text-slate-500">
          <span className="md:hidden font-semibold text-slate-800">Grievance Portal</span>
          <span className="flex items-center gap-2">
            Server time: <b className="text-slate-700">{meta.data ? fmtDateTime(meta.data.serverNow) : '...'}</b>
            {meta.data?.devMode && <Pill tone="amber">test clock</Pill>}
          </span>
          <span className="md:hidden"><button onClick={logout} className="text-indigo-600">Log out</button></span>
        </header>
        <nav className="flex gap-2 overflow-x-auto border-b bg-white px-3 py-2 md:hidden">
          <NavLink to="/" end className={link}>Grievances</NavLink>
          {user.role === 'CONTRACTOR' && <NavLink to="/new" className={link}>Raise</NavLink>}
          {isStaff(user) && <NavLink to="/dashboard" className={link}>Dashboard</NavLink>}
          <NavLink to="/notifications" className={link}>Alerts</NavLink>
          {user.role === 'ADMIN' && <NavLink to="/admin" className={link}>Admin</NavLink>}
        </nav>
        <main className="mx-auto max-w-6xl p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/*" element={
        <Protected>
          <Shell>
            <Routes>
              <Route path="/" element={<GrievanceList />} />
              <Route path="/new" element={<Protected roles={['CONTRACTOR']}><NewGrievance /></Protected>} />
              <Route path="/grievances/:id" element={<GrievanceDetail />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/dashboard" element={<Protected roles={['L1', 'L2', 'L3', 'ADMIN']}><Dashboard /></Protected>} />
              <Route path="/admin" element={<Protected roles={['ADMIN']}><Admin /></Protected>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Shell>
        </Protected>
      } />
    </Routes>
  );
}
