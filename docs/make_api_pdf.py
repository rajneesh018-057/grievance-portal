# Generates docs/API-Reference.pdf  (run: python3 docs/make_api_pdf.py)
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether, Preformatted

ss = getSampleStyleSheet()
H1 = ParagraphStyle('H1', parent=ss['Heading1'], fontSize=16, spaceBefore=10, textColor=colors.HexColor('#312e81'))
H2 = ParagraphStyle('H2', parent=ss['Heading2'], fontSize=12, spaceBefore=8, textColor=colors.HexColor('#1e293b'))
B = ParagraphStyle('B', parent=ss['BodyText'], fontSize=9.5, leading=13)
S = ParagraphStyle('S', parent=B, fontSize=8.5, leading=11)
C = ParagraphStyle('C', parent=B, fontName='Courier', fontSize=8.5, leading=11)

def P(t, st=S): return Paragraph(t, st)

def table(rows, widths, header=True):
    t = Table([[P(c) if isinstance(c, str) else c for c in r] for r in rows], colWidths=widths, repeatRows=1 if header else 0)
    st = [('GRID', (0,0), (-1,-1), 0.4, colors.HexColor('#cbd5e1')), ('VALIGN', (0,0), (-1,-1), 'TOP'),
          ('LEFTPADDING', (0,0), (-1,-1), 4), ('RIGHTPADDING', (0,0), (-1,-1), 4)]
    if header: st += [('BACKGROUND', (0,0), (-1,0), colors.HexColor('#e0e7ff'))]
    t.setStyle(TableStyle(st))
    return t

def endpoint(method, path, who, desc, req=None, res=None):
    col = {'GET': '#047857', 'POST': '#1d4ed8', 'PUT': '#b45309', 'PATCH': '#7c3aed', 'DELETE': '#b91c1c'}[method]
    items = [Table([[P(f'<font color="{col}"><b>{method}</b></font>'), P(f'<font name="Courier"><b>{path}</b></font>'), P(f'<i>{who}</i>')]],
                   colWidths=[16*mm, 100*mm, 54*mm], style=[('BACKGROUND', (0,0), (-1,-1), colors.HexColor('#f1f5f9')), ('VALIGN', (0,0), (-1,-1), 'MIDDLE')]),
             P(desc)]
    if req: items += [P('<b>Request:</b> ' + req)]
    if res: items += [P('<b>Response:</b> ' + res)]
    items.append(Spacer(1, 6))
    return KeepTogether(items)

story = []
story += [Paragraph('Grievance Portal: API Reference', ParagraphStyle('T', parent=ss['Title'], textColor=colors.HexColor('#312e81'))),
          P('How the React frontend talks to the Express backend. Everything the screens need is listed here.', B), Spacer(1, 6)]

story += [Paragraph('1. Basics', H1), table([
    ['Item', 'Value'],
    ['Base URL', '<font name="Courier">/api</font>. In development the Vite server (port 5173) forwards <font name="Courier">/api</font> to Express on port 4000 (see client/vite.config.js), so no CORS setup is needed. Set VITE_API_URL to call the API directly.'],
    ['Format', 'JSON in and out. Endpoints that take files use <font name="Courier">multipart/form-data</font> with the file field named <font name="Courier">files</font> (max 5 files, 10 MB each). Those endpoints also accept plain JSON when there are no files.'],
    ['Auth', 'POST /auth/login returns a token. Send it on every other call as <font name="Courier">Authorization: Bearer &lt;token&gt;</font>. The token lasts 12 hours. The frontend keeps it in localStorage (client/src/api.js).'],
    ['Downloads', 'PDF, Excel and attachment downloads need the token too, so the frontend fetches them as a blob and saves them (function <font name="Courier">download()</font> in api.js). Do not use plain links.'],
    ['Dates', 'All timestamps are ISO 8601 in UTC (for example 2026-12-22T18:29:59.999Z). The frontend shows them in IST. A deadline is the END of an IST working day (23:59:59.999 IST).'],
    ['Errors', 'Every error has the same shape: <font name="Courier">{ "error": "message", "details": ... }</font>. Show <font name="Courier">error</font> to the user.'],
    ['Server time', 'All deadlines use the server clock (the test clock in dev mode). Read it from <font name="Courier">serverNow</font> in GET /meta or in list/detail responses. Never use the browser clock for deadlines.'],
], [30*mm, 140*mm])]

story += [Paragraph('Status codes', H2), table([
    ['Code', 'Meaning'],
    ['200 / 201', 'Success / created'],
    ['400', 'Validation failed (the message names the field)'],
    ['401', 'Missing, expired or invalid token. The frontend clears the token and shows the login page.'],
    ['403', 'Logged in, but this role may not do this (for example a contractor calling /officer/... or /admin/...)'],
    ['404', 'Not found. Also returned for another company\'s grievance, so its existence is not revealed.'],
    ['409', 'The grievance is in the wrong status for this action (for example resolving a closed grievance)'],
    ['413 / 422', 'File too large / business rule failed (for example no routing rule for this package and category)'],
], [30*mm, 140*mm])]

story += [Paragraph('Roles', H2), table([
    ['Role', 'What it can do'],
    ['CONTRACTOR', 'Raise grievances, see only its own company\'s grievances, reply, accept or dispute a resolution. Never sees internal notes, internal files or internal history.'],
    ['L1, L2, L3', 'Officers. See grievances where they are in the officer chain. Only the officer the grievance is currently with can act on it. Can add internal notes on any grievance in their chain.'],
    ['ADMIN', 'Read-only on grievances. Manages users, packages, routing table, holidays and the test clock.'],
], [30*mm, 140*mm])]

story += [Paragraph('Status flow', H2), P(
    'SUBMITTED, then ACKNOWLEDGED, then UNDER_REVIEW. From ACKNOWLEDGED or UNDER_REVIEW the officer can ask the contractor for information, which moves it to AWAITING_CONTRACTOR and stops the clock; the contractor\'s reply moves it back to UNDER_REVIEW and pushes the deadline forward by the working days it was paused. '
    'An officer resolves it (RESOLVED). The contractor then accepts (CLOSED) or disputes within 10 working days (REOPENED, with a fresh deadline). A RESOLVED grievance with no answer for 10 working days closes by itself. '
    'If a deadline passes, the background worker moves the grievance to the next level with a new deadline (5 working days). After Level 3 it is marked <b>breached</b> (a flag, <font name="Courier">breached: true</font>). '
    'The status field never changes to a "Breached" value; use the <font name="Courier">breached</font> flag.', B)]

story += [PageBreak(), Paragraph('2. Authentication and setup', H1)]
story += [endpoint('POST', '/auth/login', 'public', 'Log in.', '{ "email": "...", "password": "..." }', '{ "token": "...", "user": { id, name, email, role, designation, companyId, company } }'),
          endpoint('GET', '/auth/me', 'any logged-in user', 'Current user. Use it on page load to restore the session.', None, '{ "user": {...} }'),
          endpoint('GET', '/meta', 'any logged-in user', 'Data for forms and the top bar.', None,
                   '{ packages: [{id,name}], categories: [{value,label}], sla: {1:{ack:2,resolve:7},2:{resolve:5},3:{resolve:5},autoCloseWorkingDays:10}, devMode: true|false, serverNow }'),
          endpoint('GET', '/health', 'public', 'Returns { "ok": true }. Use to check the API is up.')]

story += [Paragraph('3. Grievances', H1)]
story += [endpoint('GET', '/grievances', 'any logged-in user', 'List grievances the user may see (contractor: own company; officer: chain; admin: all). Newest first, max 500.',
                   'Query (all optional): status, category, level (1-3), breached (true|false), q (search in number or subject)',
                   '{ serverNow, grievances: [ grievance ] }'),
          endpoint('GET', '/grievances/duplicates', 'CONTRACTOR', 'Call this before submitting. Returns earlier grievances from the same company, same package and category, within 30 days, with a similar subject.',
                   'Query: packageId, category, subject', '{ duplicates: [{ id, number, subject, status, raisedAt, similarity }] }  (similarity 0 to 1, shown if 0.5 or more)'),
          endpoint('POST', '/grievances', 'CONTRACTOR', 'Raise a grievance. It is routed with the routing table as it is now, and the officers are copied onto the grievance. To link an earlier grievance instead of duplicating, send linkedGrievanceId.',
                   'packageId, category, subject (5-200 chars), description (10+ chars), amount (optional), refNumber (optional), linkedGrievanceId (optional), files (optional)',
                   '201 { grievance: { id, number, status, currentDeadline, originalDeadline, ackDueAt } }'),
          endpoint('GET', '/grievances/:id', 'any user with access', 'Everything for the detail screen in one call.', None,
                   '{ grievance, initialAttachments, replies, timeline, escalations, linkedGrievance, actions, serverNow }. <b>actions</b> lists what this user may do now: acknowledge, start_review, request_info, resolve, reply, accept, dispute, note. Show only those buttons.')]

story += [Paragraph('The grievance object', H2), table([
    ['Field', 'Notes'],
    ['id, number', 'number looks like GRV-2026-00012'],
    ['subject, description, category, amount, refNumber', 'amount is a string (INR) or null'],
    ['status, level', 'status is one of SUBMITTED, ACKNOWLEDGED, UNDER_REVIEW, AWAITING_CONTRACTOR, RESOLVED, CLOSED, REOPENED. level is 1, 2 or 3.'],
    ['company, package', '{ id, name }'],
    ['currentOfficer', '{ id, name, designation }'],
    ['raisedAt, ackDueAt, acknowledgedAt', 'ackDueAt is the Level 1 acknowledge deadline'],
    ['originalDeadline, currentDeadline', 'The screen shows both. They differ when the clock was paused.'],
    ['paused, pausedAt, pausedWorkingDays', 'paused is true while AWAITING_CONTRACTOR. pausedWorkingDays is how many working days the deadline moved at this level.'],
    ['overdue, ackOverdue', 'Computed with the server clock. Use to show red badges.'],
    ['breached, breachedAt', 'true after the Level 3 deadline was missed'],
    ['resolvedAt, autoCloseAt, closedAt', 'autoCloseAt is the end of the window to accept or dispute'],
    ['reopenCount, rating, ratingComment', ''],
    ['linkedGrievanceId', 'Earlier grievance this one was linked to'],
    ['officers (staff only)', '{ l1, l2, l3 } each { id, name, designation }'],
], [60*mm, 110*mm])]

story += [Paragraph('Actions on a grievance', H2),
          P('All return <font name="Courier">{ ok: true, status, currentDeadline, originalDeadline }</font>. After any action, refetch GET /grievances/:id.', B), Spacer(1, 4)]
story += [endpoint('POST', '/grievances/:id/acknowledge', 'current officer', 'SUBMITTED or REOPENED to ACKNOWLEDGED.'),
          endpoint('POST', '/grievances/:id/start-review', 'current officer', 'To UNDER_REVIEW.'),
          endpoint('POST', '/grievances/:id/request-info', 'current officer', 'To AWAITING_CONTRACTOR. The deadline clock stops.', 'message (required), files (optional)'),
          endpoint('POST', '/grievances/:id/resolve', 'current officer', 'To RESOLVED with a written reply.', 'message (required), files (optional)'),
          endpoint('POST', '/grievances/:id/replies', 'contractor or current officer', 'Public reply. If the contractor replies while AWAITING_CONTRACTOR the clock resumes and the deadline moves forward by the paused working days.', 'message (required), files (optional)'),
          endpoint('POST', '/grievances/:id/accept', 'CONTRACTOR', 'RESOLVED to CLOSED.', '{ rating?: 1-5, comment?: string }'),
          endpoint('POST', '/grievances/:id/dispute', 'CONTRACTOR', 'RESOLVED to REOPENED within the window. A new deadline starts at the current level.', '{ "reason": "..." }')]
story += [endpoint('GET', '/grievances/:id/acknowledgement.pdf', 'any user with access', 'Acknowledgement letter with the grievance number and the deadlines. Download with a token.'),
          endpoint('GET', '/grievances/attachments/:attId/download', 'any user with access to the grievance', 'Download a public attachment (ids come from the attachments arrays).')]

story += [Paragraph('Other objects in the detail response', H2), table([
    ['Object', 'Shape'],
    ['replies[]', '{ id, kind: REPLY|INFO_REQUEST|RESOLUTION|DISPUTE, body, authorName, authorRole, createdAt, attachments: [{id,fileName,mimeType,size}] }'],
    ['timeline[]', '{ id, actorName, action, field, oldValue, newValue, at }. Contractors only get public rows. Officers also get internal rows.'],
    ['escalations[]', '{ fromLevel, toLevel (null = breached), missedDeadline, at }'],
    ['linkedGrievance', '{ id, number, subject, status } or null'],
], [35*mm, 135*mm])]

story += [PageBreak(), Paragraph('4. Officer-only (internal notes)', H1),
          P('Everything under <font name="Courier">/api/officer</font> returns 403 for a contractor token. The data lives in separate tables and is never part of any contractor response, notification or export.', B), Spacer(1, 4),
          endpoint('GET', '/officer/grievances/:id/notes', 'L1, L2, L3, ADMIN', 'Internal notes for a grievance.', None, '{ notes: [{ id, body, authorName, createdAt, attachments }] }'),
          endpoint('POST', '/officer/grievances/:id/notes', 'L1, L2, L3, ADMIN', 'Add an internal note with optional internal files.', 'body (required), files (optional)', '201 { note: { id } }'),
          endpoint('GET', '/officer/internal-attachments/:attId/download', 'L1, L2, L3, ADMIN', 'Download an internal attachment.')]

story += [Paragraph('5. Notifications (outbox)', H1),
          endpoint('GET', '/notifications', 'any logged-in user', 'Your messages, newest first (max 300). Every status change and escalation writes one EMAIL row and one IN_APP row per recipient. Admin can pass all=true to see the whole outbox.',
                   'Query: channel (EMAIL|IN_APP), all (admin only)', '{ notifications: [{ id, channel, subject, body, createdAt, sentAt, readAt, grievance: {id,number}, recipient? }], unread }'),
          endpoint('POST', '/notifications/read-all', 'any logged-in user', 'Mark your messages read.'),
          endpoint('POST', '/notifications/:id/read', 'recipient', 'Mark one message read.')]

story += [Paragraph('6. Dashboard and export', H1),
          endpoint('GET', '/dashboard', 'L1, L2, L3, ADMIN', 'Numbers for the dashboard.', None,
                   '{ asOf, totals:{all,open,breached,resolvedOrClosed}, openByLevel:[{level,count}], openByCategory, openByLevelAndCategory:{level:{category:n}}, ageing:[{bucket:"0-7"|"8-15"|"16-30"|"30+",count}], breachRatePerOfficer:[{officerId,name,role,handled,missed,rate}], avgResolutionWorkingDays }'),
          endpoint('GET', '/export/register.xlsx', 'L1, L2, L3, ADMIN', 'Excel export of the register. Contains no internal notes.')]

story += [PageBreak(), Paragraph('7. Admin', H1)]
story += [endpoint('GET', '/admin/users', 'ADMIN', 'All users.', None, '{ users: [user] }'),
          endpoint('POST', '/admin/users', 'ADMIN', 'Create a user. A contractor needs companyId.', 'name, email, password (6+), role, designation?, companyId?', '201 { user }'),
          endpoint('PATCH', '/admin/users/:id', 'ADMIN', 'Enable or disable, rename, reset the password.', '{ active?, name?, designation?, password? }'),
          endpoint('GET', '/admin/companies', 'ADMIN', 'Companies.'), endpoint('POST', '/admin/companies', 'ADMIN', 'Add a company.', '{ name }'),
          endpoint('GET', '/admin/packages', 'ADMIN', 'Packages.'), endpoint('POST', '/admin/packages', 'ADMIN', 'Add a package.', '{ name }'),
          endpoint('GET', '/admin/routing', 'ADMIN', 'Routing table with the lists the screen needs.', None, '{ rules: [{ category, packageId, l1OfficerId, l2OfficerId, l3OfficerId }], officers, packages, categories }'),
          endpoint('PUT', '/admin/routing', 'ADMIN', 'Create or change a rule. Applies to NEW grievances only; existing ones keep their officers. Each officer must have the matching role.', 'category, packageId, l1OfficerId, l2OfficerId, l3OfficerId'),
          endpoint('GET', '/admin/holidays', 'ADMIN', 'Holiday list.', None, '{ holidays: [{ id, date: "YYYY-MM-DD", name }] }'),
          endpoint('POST', '/admin/holidays', 'ADMIN', 'Add a holiday.', '{ date: "YYYY-MM-DD", name }'),
          endpoint('DELETE', '/admin/holidays/:id', 'ADMIN', 'Remove a holiday.')]

story += [Paragraph('8. Test clock (dev mode only)', H1),
          P('Set <font name="Courier">DEV_MODE=true</font> in server/.env. In any other mode the POST returns 403 and the offset is ignored. The clock is stored in the database, so the API, the worker and a second server copy all see the same time and it survives a restart.', B), Spacer(1, 4),
          endpoint('GET', '/admin/clock', 'ADMIN', 'Current server time.', None, '{ devMode, now, offsetMs }'),
          endpoint('POST', '/admin/clock', 'ADMIN', 'Set or move the clock. It keeps ticking from the new value. After the change a sweep is queued in BullMQ.',
                   '{ "mode": "set", "at": "2026-12-11T17:00:00+05:30" } or { "mode": "jump", "days": 7, "hours": 0 } or { "mode": "reset" }', '{ now, sweepQueued }'),
          endpoint('POST', '/admin/run-sweep', 'ADMIN', 'Run the escalation, auto-close and email-dispatch sweeps right now in the API process. This is the same code the worker runs. Safe to press twice.', None,
                   '{ escalation: { checked, escalations }, autoClose: { closed }, outbox: { sent } }')]

story += [Paragraph('9. How the pieces fit', H1), P(
    '<b>Escalation never needs the frontend.</b> The worker (worker.js) runs a BullMQ repeating job that finds grievances whose deadline has passed and escalates them inside one database transaction. It locks the row (FOR UPDATE SKIP LOCKED) and writes one row to the Escalation table with a unique key (grievanceId, fromLevel), so two servers or a restart can never escalate the same level twice. '
    'The frontend only shows the result; use GET /grievances or GET /grievances/:id (the screens refresh every 20 seconds).', B),
    Spacer(1, 4), P('<b>Typical frontend flow for raising a grievance:</b> GET /meta (fill the form) then GET /grievances/duplicates (if it returns rows, show them and let the user link one) then POST /grievances then open GET /grievances/:id.', B)]

def footer(c, d):
    c.saveState(); c.setFont('Helvetica', 8); c.setFillColor(colors.grey)
    c.drawString(18*mm, 10*mm, 'Grievance Portal API Reference'); c.drawRightString(A4[0]-18*mm, 10*mm, f'Page {d.page}'); c.restoreState()

doc = SimpleDocTemplate('/home/claude/grievance-portal/docs/API-Reference.pdf', pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                        title='Grievance Portal API Reference', author='Grievance Portal')
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print('ok')
