// All times are shown in IST, whatever the browser's time zone is.
const TZ = 'Asia/Kolkata';
export const fmtDate = (v) => (v ? new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', weekday: 'short' }).format(new Date(v)) : '-');
export const fmtDateTime = (v) => (v ? new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(v)) + ' IST' : '-');
export const fmtMoney = (v) => (v == null ? '-' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(v)));

export const STATUS = {
  SUBMITTED: { label: 'Submitted', cls: 'bg-slate-100 text-slate-700' },
  ACKNOWLEDGED: { label: 'Acknowledged', cls: 'bg-sky-100 text-sky-700' },
  UNDER_REVIEW: { label: 'Under review', cls: 'bg-indigo-100 text-indigo-700' },
  AWAITING_CONTRACTOR: { label: 'Awaiting contractor', cls: 'bg-amber-100 text-amber-800' },
  RESOLVED: { label: 'Resolved', cls: 'bg-emerald-100 text-emerald-700' },
  CLOSED: { label: 'Closed', cls: 'bg-slate-200 text-slate-600' },
  REOPENED: { label: 'Reopened', cls: 'bg-rose-100 text-rose-700' },
};
export const CATEGORY_LABEL = {
  PAYMENT_DELAY: 'Payment delay', RFI_INSPECTION_DELAY: 'RFI or inspection delay', DRAWING_APPROVAL_DELAY: 'Drawing approval delay',
  LAND_SITE_HINDRANCE: 'Land or site hindrance', UTILITY_SHIFTING: 'Utility shifting', EXTENSION_OF_TIME: 'Extension of time', OTHER: 'Other',
};
export const ROLE_LABEL = { CONTRACTOR: 'Contractor', L1: 'Level 1 officer', L2: 'Level 2 (Project Director)', L3: 'Level 3 (Chief Engineer)', ADMIN: 'Admin' };
export const isStaff = (u) => u && u.role !== 'CONTRACTOR';
