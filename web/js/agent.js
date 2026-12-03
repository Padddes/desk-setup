/* Northwind Service Desk – worker (agent) GUI.
 * Plain browser JS. Uses the global Desk (store.js) and Desk.catalog (catalog.js).
 * Every piece of user-provided text goes through E() (Desk.escape) before it reaches innerHTML.
 * Interaction uses event delegation on data-action / data-change / data-input attributes.
 * Layout follows a ServiceNow-style agent console: application navigator, list pages, form pages, activity streams.
 * Routes (hash):  #/dashboard · #/tickets/<queue> · #/team/<team> · #/mail/queue/<queue> · #/mail/mine|open|processed
 *                 #/ticket/<id> · #/email/<id> · #/customers · #/customer/<id> · #/sla · #/reports
 */
(function () {
  'use strict';

  var Desk = window.Desk;
  var SEV = ['A', 'B', 'C', 'D'];
  var RANK = { breached: 0, warning: 1, ok: 2, paused: 3, met: 4 };
  var STATE_LABEL = { breached: 'Breached', warning: 'At risk', ok: 'On track', paused: 'Paused', met: 'Met' };
  var STATUS_CLS = { 'New': 'brand', 'Open': 'info', 'Waiting on customer': 'warn', 'Waiting on Microsoft': '', 'Resolved': 'ok', 'Closed': '' };
  var EMAIL_CLS = { 'New': 'brand', 'In progress': 'info', 'Converted': 'ok', 'Linked': 'ok', 'Closed': '' };
  var DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var QUEUES = [
    ['mine', 'Assigned to me'], ['unassigned', 'Unassigned'], ['open', 'All open'],
    ['waiting-customer', 'Waiting on customer'], ['waiting-ms', 'Waiting on Microsoft'],
    ['resolved', 'Resolved / Closed'], ['all', 'All']
  ];
  var TCOLS = [
    ['id', 'Number'], ['sev', 'Priority'], ['title', 'Short description'], ['product', 'Product'], ['status', 'State'],
    ['assignee', 'Assigned to'], ['resp', 'Response SLA'], ['resol', 'Resolution SLA'], ['updated', 'Updated']
  ];
  var MCOLS = [
    ['id', 'Number'], ['', ''], ['received', 'Received'], ['from', 'From'], ['customer', 'Customer'], ['', 'Authorized'],
    ['subject', 'Subject'], ['queue', 'Queue'], ['', 'Suggested'], ['status', 'State'], ['assignee', 'Assigned to']
  ];
  var TICKET_SEARCH = [['any', 'Any field'], ['id', 'Number'], ['title', 'Short description'], ['customer', 'Customer'], ['product', 'Product'], ['assignee', 'Assigned to']];
  var MAIL_SEARCH = [['any', 'Any field'], ['id', 'Number'], ['from', 'From'], ['subject', 'Subject'], ['customer', 'Customer']];
  var MS_OPTIONS = [['open', 'State: Open'], ['processed', 'State: Processed'], ['all', 'State: All']];
  var CANNED = [
    ['Investigating', 'Thanks for your patience. We are investigating this and will update you shortly.'],
    ['Need logs', 'Could you please send us the logs, screenshots or the exact error message? This will help us narrow down the cause.'],
    ['Escalated to MS', 'We have escalated this case to Microsoft Support. We will share the Microsoft case number as soon as it is confirmed.'],
    ['Confirm resolved', 'Could you please confirm whether the issue is resolved on your side? We will close the ticket once we hear from you.']
  ];
  /* ready-made emails for the "Simulate incoming email" dialog */
  var SAMPLES = [
    { id: 's1', label: 'Authorized contact reports an incident', fname: 'Markus Steiner', faddr: 'm.steiner@alpenblick.example',
      subject: 'Warehouse VPN tunnel to Azure down since 06:00',
      body: 'Hello,\n\nthe site-to-site VPN tunnel between warehouse 1 and our Azure VNet has been down since 06:00. The scanners cannot reach the SAP servers.\n\nMarkus Steiner\nHead of IT' },
    { id: 's2', label: 'Contact who is not authorized', fname: 'Felix Braun', faddr: 'f.braun@alpenblick.example',
      subject: 'Please reset my password',
      body: 'Hi,\n\ncan you reset my password for the dispatch portal? I locked myself out again.\n\nFelix' },
    { id: 's3', label: 'Unknown sender asks for a licence quote', fname: 'Procurement Team', faddr: 'procurement@brightwave-retail.example',
      subject: 'Quote for 25 Microsoft 365 Business Premium licences',
      body: 'Good morning,\n\nwe are looking for a Microsoft partner to supply 25 Microsoft 365 Business Premium licences. Could you send us a quote?\n\nKind regards\nProcurement' },
    { id: 's4', label: 'Reply to ticket CS-10007', fname: 'Ben Whitfield', faddr: 'b.whitfield@marigoldhealth.example',
      subject: 'RE: [CS-10007] Inbound mail from external senders delayed by 2+ hours',
      body: 'Hello,\n\nattached are the two message IDs from the external lab. The delay is still there this morning.\n\nBen' }
  ];

  var view = document.getElementById('view');
  var navEl = document.getElementById('nav');
  var navFilterEl = document.getElementById('nav-filter');
  var modalRoot = document.getElementById('modal-root');
  var toastRoot = document.getElementById('toasts');
  var gs = document.getElementById('gsearch');
  var gres = document.getElementById('gsearch-res');
  var agentSwitch = document.getElementById('agent-switch');

  var state = {
    agentId: null,
    routeKey: '',        // changes when the user moves to another list / record: resets list search and filters
    lastList: '',       // canonical href of the last list or module page (highlighted in the navigator)
    navFilter: '',
    collapsed: {},      // navigator groups the user collapsed
    filters: { sev: '', customer: '', team: '', category: '' },
    sort: { key: 'sla', dir: 1 },
    msort: { key: 'received', dir: -1 },   // newest first
    ls: { col: 'any', q: '' },              // "search this list"
    mstate: 'open',                         // State filter on queue / mine email lists
    relTab: 'emails',
    composer: { tid: null, text: '', internal: false, waiting: false },
    nc: null,            // new-ticket modal form
    cm: null,            // contact modal form
    mdl: null,           // generic mailbox modals { kind, id, d, error }
    modalOpen: false,
    pendingRender: false,
    suppressToasts: false,
    prev: null           // snapshot used to detect changes made in other tabs
  };

  /* ---------- small helpers ---------- */
  function E(s) { return Desk.escape(s); }
  function now() { return Date.now(); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function enc(s) { return encodeURIComponent(s); }
  function isOpen(t) { return t.status !== 'Resolved' && t.status !== 'Closed'; }
  function isEOpen(e) { return Desk.isEmailOpen(e); }
  function isTech(name) { return Desk.BUSINESS_QUEUES.indexOf(name) === -1; }
  function techTeams() { return Desk.db().teams.filter(isTech); }
  function agentActor() { return { type: 'agent', id: state.agentId }; }
  function agentName(id) { var a = id ? Desk.agent(id) : null; return a ? a.name : 'Unassigned'; }
  function custName(id) { var c = Desk.customer(id); return c ? c.name : '–'; }
  function custPlan(id) { var c = Desk.customer(id); return c ? c.plan : 'Standard'; }
  function catList() { return (Desk.catalog && Desk.catalog.categories()) || []; }
  function catName(id) { var c = id && Desk.catalog ? Desk.catalog.category(id) : null; return c ? c.name : ''; }
  function prodList(cid) { return cid && Desk.catalog ? (Desk.catalog.products(cid) || []) : []; }
  function reasonList(cid, p) { return cid && p && Desk.catalog ? (Desk.catalog.reasons(cid, p) || []) : []; }
  function clampRem(r) { return r === Infinity ? 1e11 : Math.max(-1e11, Math.min(1e11, r)); }
  function coverageLabel(cov) { return cov === '24x7' ? '24x7' : 'Business hours'; }
  function planBadge(plan) { return '<span class="badge brand">' + E(plan) + '</span>'; }
  function statusBadge(s) { return '<span class="badge ' + (STATUS_CLS[s] || '') + '">' + E(s) + '</span>'; }
  function sevChip(s) { return '<span class="sev ' + E(s) + '">' + E(s) + '</span>'; }
  function prioCell(s) {
    var d = Desk.SEVERITIES[s];
    return '<span class="prio"><span class="sev ' + E(s) + '">' + E(s) + '</span><span>' + E(s + ' - ' + (d ? d.label : '')) + '</span></span>';
  }
  function authBadge(v) {
    if (v === true) return '<span class="badge ok">Authorized</span>';
    if (v === false) return '<span class="badge warn">Not authorized</span>';
    return '<span class="badge">Unknown</span>';
  }
  function teamHref(t) { return '#/team/' + enc(t); }
  function mailHref(kind, name) { return kind === 'queue' ? '#/mail/queue/' + enc(name) : '#/mail/' + kind; }
  function cbCell() { return '<td class="cb"><input type="checkbox" aria-label="Select row"></td>'; }
  function btn(label, action, id, cls, queue) {
    return '<button class="btn' + (cls ? ' ' + cls : '') + '" data-action="' + action + '"' +
      (id ? ' data-id="' + E(id) + '"' : '') + (queue ? ' data-queue="' + E(queue) + '"' : '') + '>' + E(label) + '</button>';
  }
  function ro(text, cls) { return '<span class="ro' + (cls ? ' ' + cls : '') + '">' + E(text) + '</span>'; }
  function ref(href, text) { return '<a class="ref" href="' + E(href) + '">' + E(text) + '</a>'; }
  function fRow(label, control, cls) {
    return '<div class="fr' + (cls ? ' ' + cls : '') + '"><span class="fl">' + E(label) + '</span><div class="fc">' + control + '</div></div>';
  }

  function options(pairs, cur) {
    var c = cur == null ? '' : String(cur);
    return pairs.map(function (p) {
      return '<option value="' + E(p[0]) + '"' + (String(p[0]) === c ? ' selected' : '') + '>' + E(p[1]) + '</option>';
    }).join('');
  }
  function select(attrs, pairs, cur, disabled) {
    return '<select ' + attrs + (disabled ? ' disabled' : '') + '>' + options(pairs, cur) + '</select>';
  }
  function field(label, control, cls) {
    return '<label class="field ' + (cls || '') + '"><span>' + E(label) + '</span>' + control + '</label>';
  }
  function notFound(what, id, back) {
    return '<div class="empty">' + E(what) + ' "' + E(id) + '" was not found.<br><a href="' + E(back) + '">Go back</a></div>';
  }
  function pageHead(title, extra) {
    return '<div class="form-h"><h1>' + E(title) + '</h1>' + (extra || '') + '</div>';
  }

  /* ---------- SLA helpers ---------- */
  function clockHtml(c) {
    var pct = Math.max(0, Math.min(100, Math.round(c.pct * 100)));
    var rem;
    if (c.stoppedAt) rem = 'Took ' + Desk.fmtDuration(c.usedMs);
    else if (c.remainingMs < 0) rem = 'Overdue ' + Desk.fmtDuration(-c.remainingMs);
    else rem = Desk.fmtDuration(c.remainingMs) + ' left';
    return '<div class="sla ' + c.state + '"><div class="sla-top"><span class="sla-state">' + E(STATE_LABEL[c.state] || c.state) +
      '</span><span>' + E(rem) + '</span></div><div class="bar"><i style="width:' + pct + '%"></i></div></div>';
  }
  function clockBlock(title, c, targetMin) {
    var due = c.stoppedAt ? 'Stopped ' + Desk.fmtDate(c.stoppedAt) : 'Due ' + Desk.fmtDate(c.dueAt);
    return '<div class="clock"><div class="row"><strong>' + E(title) + '</strong><span class="spacer"></span>' +
      '<span class="small muted">Target ' + E(Desk.fmtMinutes(targetMin)) + '</span></div>' + clockHtml(c) +
      '<div class="small muted">' + E(due) + '</div></div>';
  }
  /** Urgency: rank of the most critical active clock (0 = breached ... 4 = nothing running) and the least remaining ms. */
  function urgency(t, n) {
    var s = Desk.sla(t, n || now()), rank = 4, rem = Infinity;
    [s.response, s.resolution].forEach(function (c) {
      if (c.stoppedAt) return;
      rank = Math.min(rank, RANK[c.state]);
      if (c.state !== 'paused') rem = Math.min(rem, c.remainingMs);
    });
    return { rank: rank, rem: rem };
  }
  /** The clock that deserves attention first for a ticket. */
  function focusClock(s) {
    var a = s.response, b = s.resolution;
    if (a.stoppedAt && !b.stoppedAt) return b;
    if (b.stoppedAt && !a.stoppedAt) return a;
    if (RANK[a.state] !== RANK[b.state]) return RANK[a.state] < RANK[b.state] ? a : b;
    return a.remainingMs <= b.remainingMs ? a : b;
  }
  function clockVal(c) { return RANK[c.state] * 1e12 + clampRem(c.stoppedAt ? Infinity : c.remainingMs); }

  /* ---------- routing ---------- */
  function safeDecode(p) { try { return decodeURIComponent(p); } catch (e) { return p; } }
  function parseRoute() {
    var parts = (location.hash || '').replace(/^#\/?/, '').split('/').map(safeDecode);
    var name = parts[0] || 'dashboard';
    switch (name) {
      case 'tickets': return { name: 'tickets', sub: parts[1] || 'mine' };
      case 'ticket': case 'customer': case 'email': case 'team': return { name: name, id: parts[1] || '' };
      case 'mail': return { name: 'mail', sub: parts[1] || 'open', id: parts[2] || '' };
      case 'customers': case 'sla': case 'reports': case 'dashboard': return { name: name };
      default: return { name: 'dashboard' };
    }
  }
  /** Canonical navigator href of a route; record pages return the last list instead. */
  function canonHref(r) {
    switch (r.name) {
      case 'tickets': return '#/tickets/' + r.sub;
      case 'team': return teamHref(r.id);
      case 'mail': return mailHref(r.sub, r.id);
      case 'customers': case 'customer': return '#/customers';
      case 'sla': return '#/sla';
      case 'reports': return '#/reports';
      case 'dashboard': return '#/dashboard';
      default: return '';
    }
  }
  function routeHtml(r) {
    switch (r.name) {
      case 'tickets': return renderTickets(r.sub);
      case 'team': return renderTeam(r.id);
      case 'mail': return renderMail(r.sub, r.id);
      case 'ticket': return renderTicket(r.id);
      case 'email': return renderEmail(r.id);
      case 'customers': return renderCustomers();
      case 'customer': return renderCustomer(r.id);
      case 'sla': return renderSla();
      case 'reports': return renderReports();
      default: return renderDashboard();
    }
  }

  /* ---------- render with focus / scroll preservation ---------- */
  function saveFocus() {
    var a = document.activeElement;
    if (!a || !a.getAttribute || !a.getAttribute('data-keep') || !view.contains(a)) return null;
    return { key: a.getAttribute('data-keep'), start: a.selectionStart, end: a.selectionEnd };
  }
  function restoreFocus(k) {
    if (!k) return;
    var el = view.querySelector('[data-keep="' + k.key + '"]');
    if (!el) return;
    el.focus();
    try { if (k.start != null) el.setSelectionRange(k.start, k.end); } catch (e) { /* select and radio elements */ }
  }
  function render() {
    if (state.modalOpen) { state.pendingRender = true; return; }
    var r = parseRoute();
    if (r.name === 'ticket') {
      var tk = Desk.ticket(r.id);
      if (tk && tk.unreadAgent > 0) { Desk.markRead(tk.id, 'agent'); return; } // store notifies, which re-renders
    }
    if (r.name === 'email') {
      var em = Desk.email(r.id);
      if (em && em.unread) { Desk.markEmailRead(em.id); return; }
    }
    var key = r.name + '|' + (r.sub || '') + '|' + (r.id || '');
    if (key !== state.routeKey) {
      state.routeKey = key;
      state.ls = { col: 'any', q: '' };
      state.filters = { sev: '', customer: '', team: '', category: '' };
      state.mstate = 'open';
    }
    var canon = canonHref(r);
    if (canon) state.lastList = canon;
    renderNav();
    var focus = saveFocus(), y = window.pageYOffset || 0, html;
    try { html = routeHtml(r); } catch (e) { console.error(e); html = '<div class="notice bad">This view could not be displayed.</div>'; }
    view.innerHTML = html;
    restoreFocus(focus);
    window.scrollTo(0, y);
  }

  /* ---------- application navigator ---------- */
  function navModel() {
    var db = Desk.db(), openEm = db.emails.filter(isEOpen);
    function emOpen(fn) { return openEm.filter(fn).length; }
    var tickets = QUEUES.map(function (q) {
      return { label: q[1], href: '#/tickets/' + q[0], count: db.tickets.filter(function (t) { return queuePred(q[0], t); }).length };
    });
    var teams = techTeams().map(function (team) {
      return { label: team, href: teamHref(team), count: db.tickets.filter(function (t) { return t.team === team && isOpen(t); }).length +
        emOpen(function (e) { return e.queue === team; }) };
    });
    return [
      { id: 'self', title: 'Self-Service', items: [{ label: 'Dashboard', href: '#/dashboard' }] },
      { id: 'mail', title: 'Mailbox', sub: Desk.MAILBOX, items: [
        { label: 'Email – Service Desk queue', href: mailHref('queue', 'Service Desk'), count: emOpen(function (e) { return e.queue === 'Service Desk'; }) },
        { label: 'Email – Assigned to me', href: '#/mail/mine', count: emOpen(function (e) { return e.assigneeId === state.agentId; }) },
        { label: 'Email – All open', href: '#/mail/open', count: openEm.length },
        { label: 'Email – Processed', href: '#/mail/processed', count: db.emails.length - openEm.length }
      ] },
      { id: 'tickets', title: 'Tickets', items: tickets },
      { id: 'teams', title: 'Team queues', items: teams },
      { id: 'sales', title: 'Sales & Accounts', items: [
        { label: 'Sales queue', href: mailHref('queue', 'Sales'), count: emOpen(function (e) { return e.queue === 'Sales'; }) },
        { label: 'Account Management queue', href: mailHref('queue', 'Account Management'), count: emOpen(function (e) { return e.queue === 'Account Management'; }) }
      ] },
      { id: 'cust', title: 'Customers', items: [{ label: 'Customers', href: '#/customers', count: db.customers.length }] },
      { id: 'sla', title: 'Service Levels', items: [{ label: 'SLA policies', href: '#/sla' }] },
      { id: 'rep', title: 'Reports', items: [{ label: 'Overview', href: '#/reports' }] }
    ];
  }
  function renderNav() {
    var side = document.getElementById('side-agent');
    if (side) { var a = Desk.agent(state.agentId); side.textContent = a ? a.name : '–'; }
    var f = state.navFilter.trim().toLowerCase(), cur = state.lastList || '';
    var html = navModel().map(function (g) {
      var items = g.items.filter(function (it) {
        return !f || it.label.toLowerCase().indexOf(f) !== -1 || g.title.toLowerCase().indexOf(f) !== -1;
      });
      if (!items.length) return '';
      var open = !!f || !state.collapsed[g.id];
      return '<div class="nav-group">' +
        '<button type="button" class="nav-gh" data-action="nav-group" data-g="' + E(g.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="chev">' + (open ? '▾' : '▸') + '</span><span>' + E(g.title) + '</span></button>' +
        (open ? (g.sub ? '<div class="nav-sub">' + E(g.sub) + '</div>' : '') + '<ul class="nav-items">' + items.map(function (it) {
          var on = it.href === cur;
          return '<li><a class="nav-link' + (on ? ' active' : '') + '" href="' + E(it.href) + '"' + (on ? ' aria-current="page"' : '') + ' title="' + E(it.label) + '">' +
            '<span class="nav-label">' + E(it.label) + '</span>' + (it.count != null ? '<span class="nav-count">' + it.count + '</span>' : '') + '</a></li>';
        }).join('') + '</ul>' : '') + '</div>';
    }).join('');
    navEl.innerHTML = html || '<div class="nav-empty">No module matches “' + E(state.navFilter) + '”</div>';
  }

  /* ---------- shared list layout (ServiceNow-like list header, breadcrumb and footer) ---------- */
  function thead(cols, st, action) {
    return '<tr><th class="cb"></th>' + cols.map(function (c) {
      if (!c[0]) return '<th>' + E(c[1]) + '</th>';
      var on = st.key === c[0], arrow = on ? (st.dir > 0 ? ' ▲' : ' ▼') : '';
      return '<th class="sortable' + (on ? ' sorted' : '') + '" data-action="' + action + '" data-key="' + E(c[0]) + '" aria-sort="' +
        (on ? (st.dir > 0 ? 'ascending' : 'descending') : 'none') + '">' + E(c[1]) + arrow + '</th>';
    }).join('') + '</tr>';
  }
  function sortLabel(cols, st, slaName) {
    if (st.key === 'sla') return 'SLA urgency';
    var c = cols.filter(function (x) { return x[0] === st.key; })[0];
    return (c ? c[1] : st.key) + (st.dir > 0 ? ' ▲' : ' ▼');
  }
  function crumbHtml(parts) {
    return parts.map(function (p) { return E(p); }).join(' <span class="sep">&gt;</span> ');
  }
  /** o: { title, shown, total, search (cols) | null, filters, actions, crumb[], head, body, colspan } */
  function listShell(o) {
    var search = o.search ? '<div class="list-search">' +
        select('data-change="ls-col" data-keep="ls-col" aria-label="Search column"', o.search, state.ls.col) +
        '<input type="search" data-lsearch="1" data-keep="ls-q" value="' + E(state.ls.q) + '" placeholder="Search this list" aria-label="Search this list" autocomplete="off">' +
      '</div>' : '';
    var foot = o.shown ? 'Rows 1 - ' + o.shown + ' of ' + o.total : 'Rows 0 of ' + o.total;
    return '<section class="list">' +
      '<div class="list-h"><div class="list-title"><h2>' + E(o.title) + '</h2><span class="rec-count">' + o.shown + (o.shown === 1 ? ' record' : ' records') + '</span></div>' +
        '<span class="spacer"></span>' + search + (o.filters || '') + (o.actions || '') + '</div>' +
      '<div class="list-crumb">' + crumbHtml(o.crumb) + '</div>' +
      '<div class="tbl-wrap"><table class="tbl list-tbl"><thead>' + o.head + '</thead><tbody>' +
        (o.body || '<tr><td colspan="' + o.colspan + '"><div class="empty">Nothing to show in this view.</div></td></tr>') + '</tbody></table></div>' +
      '<div class="list-foot">' + E(foot) + '</div>' +
    '</section>';
  }
  /** Search this list: texts = { any, id, title, ... }; the column is chosen in the list header. */
  function lsMatch(texts) {
    var q = state.ls.q.trim().toLowerCase();
    if (!q) return true;
    var v = texts[state.ls.col];
    if (v == null) v = texts.any;
    return String(v || '').toLowerCase().indexOf(q) !== -1;
  }

  /* ---------- dashboard ---------- */
  function hbars(rows) {
    var max = 1;
    rows.forEach(function (r) { if (r.value > max) max = r.value; });
    if (!rows.length) return '<div class="muted">No data</div>';
    return rows.map(function (r) {
      return '<div class="hbar"><span class="hbar-l">' + E(r.label) + '</span><span class="hbar-t"><i class="' + (r.cls || '') +
        '" style="width:' + Math.round(r.value / max * 100) + '%"></i></span><span class="hbar-v">' + r.value + '</span></div>';
    }).join('');
  }
  function assigneeCell(id) {
    if (!id) return '<span class="muted">Unassigned</span>';
    return '<span class="row"><span class="avatar sm">' + E(Desk.initials(agentName(id))) + '</span><span>' + E(agentName(id)) + '</span></span>';
  }

  function renderDashboard() {
    var n = now(), db = Desk.db(), open = db.tickets.filter(isOpen), emOpen = db.emails.filter(isEOpen);
    var k = { open: open.length, unassigned: 0, breached: 0, risk: 0, waiting: 0, mine: 0 };
    var sevCount = { A: 0, B: 0, C: 0, D: 0 }, attention = [];
    open.forEach(function (t) {
      var w = Desk.slaWorst(t, n), reasons = [];
      if (!t.assigneeId) k.unassigned++;
      if (t.assigneeId === state.agentId) k.mine++;
      if (t.status === 'Waiting on customer') k.waiting++;
      if (w === 'breached') { k.breached++; reasons.push('<span class="badge bad">SLA breached</span>'); }
      else if (w === 'warning') { k.risk++; reasons.push('<span class="badge warn">SLA at risk</span>'); }
      if (t.unreadAgent > 0) reasons.push('<span class="badge info">' + t.unreadAgent + ' new customer ' + (t.unreadAgent === 1 ? 'reply' : 'replies') + '</span>');
      if (sevCount[t.severity] !== undefined) sevCount[t.severity]++;
      if (reasons.length) attention.push({ t: t, reasons: reasons, u: urgency(t, n) });
    });
    attention.sort(function (a, b) { return (a.u.rank - b.u.rank) || (clampRem(a.u.rem) - clampRem(b.u.rem)); });
    var unreadSD = emOpen.filter(function (e) { return e.queue === 'Service Desk' && e.unread; }).length;
    var myEm = emOpen.filter(function (e) { return e.assigneeId === state.agentId; }).length;

    var tiles = [
      ['Open tickets', k.open, '', '#/tickets/open'],
      ['Unassigned', k.unassigned, k.unassigned ? 'warn' : '', '#/tickets/unassigned'],
      ['SLA breached', k.breached, k.breached ? 'bad' : '', '#/tickets/open'],
      ['SLA at risk', k.risk, k.risk ? 'warn' : '', '#/tickets/open'],
      ['Waiting on customer', k.waiting, '', '#/tickets/waiting-customer'],
      ['My open tickets', k.mine, '', '#/tickets/mine'],
      ['Unread emails in Service Desk queue', unreadSD, unreadSD ? 'warn' : '', mailHref('queue', 'Service Desk')],
      ['Emails assigned to me', myEm, '', '#/mail/mine']
    ];
    var tileHtml = tiles.map(function (x) {
      return '<button type="button" class="card tile ' + x[2] + '" data-action="go" data-href="' + E(x[3]) + '"><span class="tile-v">' + x[1] +
        '</span><span class="tile-l">' + E(x[0]) + '</span></button>';
    }).join('');

    var rows = attention.map(function (x) {
      var t = x.t, c = focusClock(Desk.sla(t, n));
      return '<tr class="click' + (t.unreadAgent > 0 ? ' unread' : '') + '" data-action="go" data-href="#/ticket/' + E(t.id) + '">' +
        '<td>' + prioCell(t.severity) + '</td>' +
        '<td class="rec"><a href="#/ticket/' + E(t.id) + '">' + E(t.id) + '</a></td>' +
        '<td><div class="ell">' + E(t.title) + '</div><div class="small muted">' + E(custName(t.customerId)) + '</div></td>' +
        '<td>' + x.reasons.join(' ') + '</td>' +
        '<td>' + assigneeCell(t.assigneeId) + '</td>' +
        '<td class="sla-cell">' + clockHtml(c) + '</td></tr>';
    }).join('');
    var attentionCard = '<div class="card"><div class="card-h"><h3>Needs attention</h3><span class="small muted">Most urgent first: breached, then at risk, then new customer replies</span></div>' +
      (rows ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Priority</th><th>Number</th><th>Ticket</th><th>Reason</th><th>Assignee</th><th>Clock</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty">Nothing needs attention right now.</div>') + '</div>';

    var sevCard = '<div class="card"><div class="card-h"><h3>Open tickets by severity</h3></div><div class="card-b">' +
      hbars(SEV.map(function (s) { return { label: s + ' – ' + Desk.SEVERITIES[s].label, value: sevCount[s], cls: 'sev-' + s }; })) + '</div></div>';

    var newest = emOpen.slice().sort(function (a, b) { return b.receivedAt - a.receivedAt; }).slice(0, 5);
    var newestCard = '<div class="card"><div class="card-h"><h3>Newest emails</h3><span class="spacer"></span>' +
      '<a class="small" href="#/mail/open">All open emails</a></div>' +
      (newest.length ? '<ul class="mini-list">' + newest.map(function (e) {
        return '<li class="mini-row click" data-action="go" data-href="#/email/' + E(e.id) + '" tabindex="0">' +
          '<div class="row"><span class="strong ell">' + E(e.from.name) + '</span><span class="spacer"></span>' +
          '<span class="small muted nowrap">' + E(Desk.fmtAgo(e.receivedAt)) + '</span></div>' +
          '<div class="ell">' + E(e.subject) + '</div>' +
          '<div class="small muted">' + E(e.queue) + (e.unread ? ' · <span class="badge info">Unread</span>' : '') + '</div></li>';
      }).join('') + '</ul>' : '<div class="empty">No open emails.</div>') + '</div>';

    return pageHead('Dashboard', '<span class="spacer"></span><span class="small muted">Signed in as ' + E(agentName(state.agentId)) + ' · refreshes every 30 s</span>') +
      '<div class="tiles">' + tileHtml + '</div>' +
      '<div class="dash-grid">' + attentionCard + '<div class="stack">' + sevCard + newestCard + '</div></div>';
  }

  /* ---------- tickets: queues, lists ---------- */
  function queuePred(q, t) {
    var open = isOpen(t);
    switch (q) {
      case 'mine': return open && t.assigneeId === state.agentId;
      case 'unassigned': return open && !t.assigneeId;
      case 'open': return open;
      case 'waiting-customer': return t.status === 'Waiting on customer';
      case 'waiting-ms': return t.status === 'Waiting on Microsoft';
      case 'resolved': return !open;
      default: return true;
    }
  }
  function passFilters(t, skipTeam) {
    var f = state.filters;
    if (f.sev && t.severity !== f.sev) return false;
    if (f.customer && t.customerId !== f.customer) return false;
    if (!skipTeam && f.team && t.team !== f.team) return false;
    if (f.category && t.categoryId !== f.category) return false;
    return true;
  }
  function anyFilter() {
    var f = state.filters;
    return !!(f.sev || f.customer || f.team || f.category);
  }
  function ticketText(t) {
    return { any: [t.id, t.title, custName(t.customerId), t.product, agentName(t.assigneeId)].join(' '), id: t.id, title: t.title,
      customer: custName(t.customerId), product: t.product, assignee: agentName(t.assigneeId) };
  }
  function sortItems(list, valOf, dir, idOf) {
    return list.map(function (x) { return { x: x, v: valOf(x) }; })
      .sort(function (a, b) {
        if (a.v < b.v) return -dir;
        if (a.v > b.v) return dir;
        return idOf(a.x) < idOf(b.x) ? -1 : 1;
      })
      .map(function (o) { return o.x; });
  }
  function ticketSortVal(t, k, n) {
    var s;
    switch (k) {
      case 'sla': s = urgency(t, n); return s.rank * 1e12 + clampRem(s.rem);
      case 'unread': return t.unreadAgent || 0;
      case 'id': return parseInt(String(t.id).replace(/\D/g, ''), 10) || 0;
      case 'sev': return t.severity;
      case 'title': return String(t.title).toLowerCase();
      case 'product': return String(t.product || '').toLowerCase();
      case 'status': return Desk.STATUSES.indexOf(t.status);
      case 'assignee': return agentName(t.assigneeId).toLowerCase();
      case 'resp': return clockVal(Desk.sla(t, n).response);
      case 'resol': return clockVal(Desk.sla(t, n).resolution);
      case 'updated': return t.updatedAt;
      default: return 0;
    }
  }
  function sortTickets(list, n) {
    var k = state.sort.key;
    return sortItems(list, function (t) { return ticketSortVal(t, k, n); }, state.sort.dir, function (t) { return t.id; });
  }
  function ticketRow(t, n) {
    var s = Desk.sla(t, n);
    return '<tr class="click' + (t.unreadAgent > 0 ? ' unread' : '') + '" data-action="go" data-href="#/ticket/' + E(t.id) + '">' + cbCell() +
      '<td class="rec"><a href="#/ticket/' + E(t.id) + '">' + E(t.id) + '</a>' + (t.unreadAgent > 0 ? ' <span class="count" title="Unread customer replies">' + t.unreadAgent + '</span>' : '') + '</td>' +
      '<td>' + prioCell(t.severity) + '</td>' +
      '<td><div class="ell">' + E(t.title) + '</div><div class="small muted">' + E(custName(t.customerId)) + '</div></td>' +
      '<td class="small">' + E(t.product || '–') + '</td>' +
      '<td class="nowrap">' + E(t.status) + '</td>' +
      '<td>' + assigneeCell(t.assigneeId) + '</td>' +
      '<td class="sla-cell">' + clockHtml(s.response) + '</td>' +
      '<td class="sla-cell">' + clockHtml(s.resolution) + '</td>' +
      '<td class="small muted nowrap">' + E(Desk.fmtAgo(t.updatedAt)) + '</td></tr>';
  }
  function ticketFilterBar(fixedTeam) {
    var db = Desk.db(), f = state.filters;
    return select('data-change="filter" data-f="sev" data-keep="f-sev" aria-label="Priority"', [['', 'All priorities']].concat(SEV.map(function (s) { return [s, s + ' – ' + Desk.SEVERITIES[s].label]; })), f.sev) +
      select('data-change="filter" data-f="customer" data-keep="f-customer" aria-label="Customer"', [['', 'All customers']].concat(db.customers.map(function (c) { return [c.id, c.name]; })), f.customer) +
      (fixedTeam ? '' : select('data-change="filter" data-f="team" data-keep="f-team" aria-label="Team"', [['', 'All teams']].concat(db.teams.map(function (x) { return [x, x]; })), f.team)) +
      select('data-change="filter" data-f="category" data-keep="f-category" aria-label="Category"', [['', 'All categories']].concat(catList().map(function (c) { return [c.id, c.name]; })), f.category);
  }
  function queueCrumb(q) {
    switch (q) {
      case 'mine': return ['Assigned to = ' + agentName(state.agentId), 'State is open'];
      case 'unassigned': return ['Assigned to is empty', 'State is open'];
      case 'open': return ['State is open'];
      case 'waiting-customer': return ['State = Waiting on customer'];
      case 'waiting-ms': return ['State = Waiting on Microsoft'];
      case 'resolved': return ['State is Resolved or Closed'];
      default: return [];
    }
  }
  function ticketCrumb(parts) {
    var f = state.filters;
    if (f.sev) parts.push('Priority = ' + f.sev + ' - ' + (Desk.SEVERITIES[f.sev] || {}).label);
    if (f.customer) parts.push('Customer = ' + custName(f.customer));
    if (f.team) parts.push('Team = ' + f.team);
    if (f.category) parts.push('Category = ' + catName(f.category));
    parts.push('Sorted by ' + sortLabel(TCOLS, state.sort));
    return parts;
  }
  function ticketTable(list, fixedTeam, total) {
    var n = now();
    return {
      shown: list.length, total: total,
      head: thead(TCOLS, state.sort, 'sort'),
      body: list.map(function (t) { return ticketRow(t, n); }).join(''),
      colspan: TCOLS.length + 1
    };
  }
  function renderTickets(sub) {
    var q = QUEUES.filter(function (x) { return x[0] === sub; })[0] ? sub : 'mine';
    var label = QUEUES.filter(function (x) { return x[0] === q; })[0][1];
    var db = Desk.db(), base = db.tickets.filter(function (t) { return queuePred(q, t); });
    var list = sortTickets(base.filter(function (t) { return passFilters(t) && lsMatch(ticketText(t)); }), now());
    var tb = ticketTable(list, null, base.length);
    return listShell({
      title: 'Tickets – ' + label, shown: tb.shown, total: tb.total, search: TICKET_SEARCH,
      filters: ticketFilterBar(null),
      actions: anyFilter() ? '<button class="btn sm ghost" data-action="clear-filters">Clear filters</button>' : '',
      crumb: ticketCrumb(['All'].concat(queueCrumb(q))),
      head: tb.head, body: tb.body, colspan: tb.colspan
    });
  }

  /* ---------- team queues: open tickets and open emails of one team ---------- */
  function renderTeam(team) {
    var db = Desk.db(), n = now();
    var tickets = db.tickets.filter(function (t) { return t.team === team && isOpen(t); });
    var list = sortTickets(tickets.filter(function (t) { return passFilters(t, true) && lsMatch(ticketText(t)); }), n);
    var tb = ticketTable(list, team, tickets.length);
    var emails = sortItems(db.emails.filter(function (e) { return e.queue === team && isEOpen(e); }),
      function (e) { return mailSortVal(e, state.msort.key); }, state.msort.dir, function (e) { return e.id; });
    var ebody = emails.map(emailRow).join('');
    return '<div class="stack">' +
      listShell({
        title: 'Team queue – ' + team, shown: tb.shown, total: tb.total, search: TICKET_SEARCH,
        filters: ticketFilterBar(team),
        actions: anyFilter() ? '<button class="btn sm ghost" data-action="clear-filters">Clear filters</button>' : '',
        crumb: ticketCrumb(['All', 'Team = ' + team, 'State is open']),
        head: tb.head, body: tb.body, colspan: tb.colspan
      }) +
      listShell({
        title: 'Open emails – ' + team + ' queue', shown: emails.length, total: emails.length, search: null, filters: '', actions: '',
        crumb: ['Queue = ' + team, 'State is New or In progress', 'Sorted by ' + sortLabel(MCOLS, state.msort)],
        head: thead(MCOLS, state.msort, 'msort'), body: ebody, colspan: MCOLS.length + 1
      }) +
      '</div>';
  }

  /* ---------- mailbox: email lists ---------- */
  function emailText(e) {
    var cust = e.customerId ? custName(e.customerId) : 'Unknown sender';
    return { any: [e.id, e.from.name, e.from.address, e.subject, cust, e.queue].join(' '), id: e.id,
      from: e.from.name + ' ' + e.from.address, subject: e.subject, customer: cust };
  }
  function mailSortVal(e, k) {
    switch (k) {
      case 'id': return parseInt(String(e.id).replace(/\D/g, ''), 10) || 0;
      case 'received': return e.receivedAt;
      case 'from': return String(e.from.name).toLowerCase();
      case 'customer': return e.customerId ? custName(e.customerId).toLowerCase() : '~';
      case 'subject': return String(e.subject).toLowerCase();
      case 'queue': return e.queue;
      case 'status': return Desk.EMAIL_STATUSES.indexOf(e.status);
      case 'assignee': return agentName(e.assigneeId).toLowerCase();
      default: return 0;
    }
  }
  function sortEmails(list) {
    return sortItems(list, function (e) { return mailSortVal(e, state.msort.key); }, state.msort.dir, function (e) { return e.id; });
  }
  function stateMatch(e, ms) { return ms === 'all' || (ms === 'open') === isEOpen(e); }
  function mailMatch(e, kind, key, ms) {
    switch (kind) {
      case 'queue': return e.queue === key && stateMatch(e, ms);
      case 'mine': return e.assigneeId === state.agentId && stateMatch(e, ms);
      case 'open': return isEOpen(e);
      case 'processed': return !isEOpen(e);
      default: return false;
    }
  }
  function emailRow(e) {
    var cust = e.customerId ? custName(e.customerId) : '';
    var sugg = e.suggestedQueue && e.suggestedQueue !== e.queue && isEOpen(e) ? '<span class="badge info">→ ' + E(e.suggestedQueue) + '</span>' : '';
    return '<tr class="click' + (e.unread ? ' unread' : '') + '" data-action="go" data-href="#/email/' + E(e.id) + '">' + cbCell() +
      '<td class="rec"><a href="#/email/' + E(e.id) + '">' + E(e.id) + '</a></td>' +
      '<td class="dotc">' + (e.unread ? '<span class="unread-dot" title="Unread"></span>' : '') + '</td>' +
      '<td class="nowrap" title="' + E(Desk.fmtDate(e.receivedAt)) + '">' + E(Desk.fmtAgo(e.receivedAt)) + '</td>' +
      '<td><div class="ell">' + E(e.from.name) + '</div><div class="small muted ell">' + E(e.from.address) + '</div></td>' +
      '<td>' + (e.customerId ? E(cust) : '<span class="muted">Unknown sender</span>') + '</td>' +
      '<td>' + authBadge(e.authorized) + '</td>' +
      '<td><div class="ell">' + E(e.subject) + '</div></td>' +
      '<td class="nowrap">' + E(e.queue) + '</td>' +
      '<td>' + sugg + '</td>' +
      '<td class="nowrap">' + E(e.status) + '</td>' +
      '<td>' + assigneeCell(e.assigneeId) + '</td></tr>';
  }
  function renderMail(kind, key) {
    var db = Desk.db();
    var hasState = kind === 'queue' || kind === 'mine';
    var ms = hasState ? state.mstate : (kind === 'open' ? 'open' : 'processed');
    var base = db.emails.filter(function (e) { return mailMatch(e, kind, key, ms); });
    var list = sortEmails(base.filter(function (e) { return lsMatch(emailText(e)); }));
    var title = kind === 'queue' ? 'Email – ' + key + ' queue' : kind === 'mine' ? 'Email – Assigned to me'
      : kind === 'open' ? 'Email – All open' : 'Email – Processed';
    var crumb = [kind === 'queue' ? 'Queue = ' + key : kind === 'mine' ? 'Assigned to = ' + agentName(state.agentId)
      : kind === 'open' ? 'State is New or In progress' : 'State is Converted, Linked or Closed'];
    if (hasState) crumb.push(ms === 'all' ? 'State is any' : ms === 'open' ? 'State is open' : 'State is processed');
    crumb.push('Sorted by ' + sortLabel(MCOLS, state.msort));
    var filters = hasState ? select('data-change="mstate" aria-label="State"', MS_OPTIONS, state.mstate) : '';
    var actions = '<button class="btn primary" data-action="simulate">Simulate incoming email</button>';
    return listShell({
      title: title, shown: list.length, total: base.length, search: MAIL_SEARCH, filters: filters, actions: actions,
      crumb: crumb, head: thead(MCOLS, state.msort, 'msort'), body: list.map(emailRow).join(''), colspan: MCOLS.length + 1
    });
  }

  /* ---------- ticket detail (form layout) ---------- */
  function eventHtml(h) {
    return '<div class="event"><span class="ev-type">Field changes</span> · ' + E(Desk.fmtDate(h.at)) + ' · ' + E(h.text) + '</div>';
  }
  function msgHtml(m) {
    var viaEmail = m.via === 'email';
    var name = viaEmail && !m.authorId ? 'Unknown sender (email)' : Desk.authorName(m.authorType, m.authorId);
    var mine = m.authorType === 'agent' && !viaEmail;
    var label = viaEmail ? 'Email received' : m.internal ? 'Work notes' : 'Additional comments';
    var cls = 'msg' + (mine ? ' mine' : '') + (m.internal && !viaEmail ? ' internal' : '');
    return '<div class="' + cls + '"><span class="avatar sm">' + E(Desk.initials(name)) + '</span><div class="msg-body">' +
      '<div class="msg-top"><span class="meta">' + E(name) + ' · ' + E(Desk.fmtDate(m.at)) + '</span><span class="spacer"></span>' +
      '<span class="msg-label">' + E(label) + '</span></div>' +
      '<div class="bubble">' + E(m.body) + '</div></div></div>';
  }
  function propSelect(key, pairs, cur, t, disabled) {
    return select('data-change="prop" data-prop="' + key + '" data-id="' + E(t.id) + '" data-keep="p-' + key + '" aria-label="' + E(key) + '"', pairs, cur, disabled);
  }
  function sendReply() {
    var c = state.composer, t = Desk.ticket(c.tid), body = (c.text || '').trim();
    if (!t || !body) return;
    var internal = c.internal, waiting = c.waiting && !c.internal;
    state.composer = { tid: t.id, text: '', internal: internal, waiting: false }; // clear before the store notifies
    Desk.addMessage(t.id, { authorType: 'agent', authorId: state.agentId, body: body, internal: internal });
    if (waiting) Desk.updateTicket(t.id, { status: 'Waiting on customer' }, agentActor());
    render();
  }

  function renderTicket(id) {
    var t = Desk.ticket(id);
    if (!t) return notFound('Ticket', id, '#/tickets/mine');
    if (state.composer.tid !== t.id) state.composer = { tid: t.id, text: '', internal: false, waiting: false };
    var c = state.composer, n = now(), s = Desk.sla(t, n), tg = s.targets;
    var cust = Desk.customer(t.customerId), contact = Desk.contact(t.contactId);
    var paused = (t.pauses || []).some(function (p) { return !p.to; });
    var mine = t.assigneeId === state.agentId;
    var back = state.lastList || '#/tickets/mine';

    /* header bar: back chevron, title, actions */
    var header = '<div class="form-h"><a class="chev" href="' + E(back) + '" title="Back to list" aria-label="Back to list">‹</a>' +
      '<h1>Ticket ' + E(t.id) + '</h1>' + statusBadge(t.status) + sevChip(t.severity) +
      '<span class="spacer"></span><div class="form-acts">' +
      (mine ? '' : btn('Assign to me', 'assign-me', t.id)) +
      (isOpen(t) ? btn('Resolve', 'ticket-resolve', t.id) : btn('Reopen', 'ticket-reopen', t.id)) +
      btn('Update', 'ticket-update', t.id, 'primary') + '</div></div>';

    /* ticket information: two columns, labels right-aligned to the left of each control */
    var pairsSev = SEV.map(function (x) { return [x, x + ' – ' + Desk.SEVERITIES[x].label]; });
    var pairsAssignee = [['', 'Unassigned']].concat(Desk.db().agents.map(function (a) { return [a.id, a.name]; }));
    var pairsCat = [['', '– Select –']].concat(catList().map(function (x) { return [x.id, x.name]; }));
    var pairsProd = [['', '– Select –']].concat(prodList(t.categoryId).map(function (p) { return [p, p]; }));
    var pairsReason = [['', '– Select –']].concat(reasonList(t.categoryId, t.product).map(function (r) { return [r, r]; }));
    var sevInfo = Desk.SEVERITIES[t.severity] || { label: '', desc: '' };
    var reqBy = contact
      ? '<span class="ro">' + E(contact.name) + (contact.role ? ' <span class="muted">· ' + E(contact.role) + '</span>' : '') + '</span> ' + authBadge(!!contact.authorized)
      : ro('–');
    var left = fRow('Number', ro(t.id, 'mono')) +
      fRow('Customer', cust ? ref('#/customer/' + cust.id, cust.name) + ' ' + planBadge(cust.plan) : ro('–')) +
      fRow('Requested by', reqBy) +
      fRow('Case type', propSelect('caseType', Desk.CASE_TYPES.map(function (x) { return [x, x]; }), t.caseType, t)) +
      fRow('Category', propSelect('categoryId', pairsCat, t.categoryId, t)) +
      fRow('Product', propSelect('product', pairsProd, t.product, t, !t.categoryId)) +
      fRow('Reason', propSelect('reason', pairsReason, t.reason, t, !t.product)) +
      fRow('Microsoft case no.', '<input type="text" data-change="ms-case" data-id="' + E(t.id) + '" data-keep="p-ms" value="' +
        E(t.msCaseNumber) + '" placeholder="e.g. 2612030040001234" aria-label="Microsoft case number">');
    var right = fRow('Opened', ro(Desk.fmtDate(t.createdAt))) +
      fRow('Source', ro(t.source)) +
      fRow('State', propSelect('status', Desk.STATUSES.map(function (x) { return [x, x]; }), t.status, t)) +
      fRow('Severity', propSelect('severity', pairsSev, t.severity, t) + '<div class="hint">' + E(sevInfo.desc) + '</div>') +
      fRow('Team', propSelect('team', Desk.db().teams.map(function (x) { return [x, x]; }), t.team, t)) +
      fRow('Assigned to', propSelect('assigneeId', pairsAssignee, t.assigneeId || '', t)) +
      fRow('Environment', ro(t.environment || '–'));
    var full = fRow('Short description', '<input type="text" class="ro-input" readonly value="' + E(t.title) + '">', 'full') +
      fRow('Description', '<div class="ro-block pre">' + E(t.description || 'No description provided.') + '</div>', 'full') +
      fRow('Impact', ro(t.impact || '–'), 'full');
    var info = '<section class="form-sec"><div class="form-sec-h"><h3>Ticket information</h3></div>' +
      '<div class="form-cols"><div class="fcol">' + left + '</div><div class="fcol">' + right + '</div></div>' +
      '<div class="form-full">' + full + '</div></section>';

    /* service levels: both clocks side by side */
    var covTxt = tg.cov === '24x7' ? '24x7, around the clock'
      : 'Business hours, Mon–Fri ' + pad(Desk.BUSINESS.startHour) + ':00–' + pad(Desk.BUSINESS.endHour) + ':00';
    var sla = '<section class="form-sec"><div class="form-sec-h"><h3>Service levels</h3><span class="spacer"></span>' +
      planBadge(custPlan(t.customerId)) + '<span class="small muted">Coverage: ' + E(covTxt) + '</span></div>' +
      '<div class="sla-strip">' + clockBlock('First response', s.response, tg.response) + clockBlock('Resolution', s.resolution, tg.resolution) + '</div>' +
      (paused ? '<div class="card-b"><div class="notice">Resolution clock paused while waiting on the customer.</div></div>' : '') + '</section>';

    /* activity: composer on top, stream newest first */
    var internal = c.internal;
    var composer = '<div class="composer' + (internal ? ' is-internal' : '') + '">' +
      '<div class="comp-modes" role="radiogroup" aria-label="Entry type">' +
        '<label class="radio"><input type="radio" name="cmode" value="public" data-change="cmode" data-keep="cm-public"' + (internal ? '' : ' checked') + '>' +
          '<span><strong>Additional comments</strong> <span class="muted">(customer visible)</span></span></label>' +
        '<label class="radio"><input type="radio" name="cmode" value="internal" data-change="cmode" data-keep="cm-internal"' + (internal ? ' checked' : '') + '>' +
          '<span><strong>Work notes</strong> <span class="muted">(internal, not visible to ' + E(custName(t.customerId)) + ')</span></span></label>' +
      '</div>' +
      '<div class="row wrap canned"><span class="small muted">Canned responses:</span>' +
        CANNED.map(function (cn, i) { return '<button class="btn sm" data-action="canned" data-idx="' + i + '">' + E(cn[0]) + '</button>'; }).join('') +
      '</div>' +
      '<textarea data-keep="composer" data-input="composer" class="' + (internal ? 'internal' : '') + '" aria-label="Entry text" placeholder="' +
        (internal ? 'Write an internal note for the team…' : 'Write a reply to the customer…') + '">' + E(c.text) + '</textarea>' +
      '<div class="row">' +
        '<label class="check"><input type="checkbox" data-keep="waiting" data-change="waiting"' + (c.waiting && !internal ? ' checked' : '') +
        (internal ? ' disabled' : '') + '> Set state to Waiting on customer after posting</label>' +
        '<span class="spacer"></span>' +
        '<button class="btn primary" data-action="send-reply"' + (c.text.trim() ? '' : ' disabled') + '>Post</button>' +
      '</div></div>';

    var items = t.messages.map(function (m) { return { at: m.at, m: m }; })
      .concat(t.history.map(function (h) { return { at: h.at, h: h }; }))
      .sort(function (a, b) { return b.at - a.at; });
    var thread = items.map(function (it) { return it.h ? eventHtml(it.h) : msgHtml(it.m); }).join('') ||
      '<div class="muted small">No activity yet.</div>';
    var activity = '<section class="form-sec"><div class="form-sec-h"><h3>Activity</h3><span class="spacer"></span>' +
      '<span class="small muted">' + t.messages.length + ' messages · ' + t.history.length + ' events</span></div>' +
      '<div class="card-b stack-sm">' + composer + '</div>' +
      '<div class="thread-scroll"><div class="thread">' + thread + '</div></div></section>';

    /* related lists */
    var relEmails = Desk.db().emails.filter(function (e) { return e.ticketId === t.id; });
    var relOthers = Desk.ticketsOf(t.customerId).filter(function (x) { return x.id !== t.id; }).sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    var tab = state.relTab === 'others' ? 'others' : 'emails';
    var relBody = tab === 'emails'
      ? (relEmails.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Number</th><th>Received</th><th>From</th><th>Subject</th><th>State</th></tr></thead><tbody>' +
          relEmails.map(function (e) {
            return '<tr class="click' + (e.unread ? ' unread' : '') + '" data-action="go" data-href="#/email/' + E(e.id) + '"><td class="rec"><a href="#/email/' + E(e.id) + '">' + E(e.id) + '</a></td>' +
              '<td class="nowrap">' + E(Desk.fmtDate(e.receivedAt)) + '</td><td>' + E(e.from.name) + '</td><td>' + E(e.subject) + '</td><td>' + E(e.status) + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '<div class="empty">No emails are linked to this ticket.</div>')
      : (relOthers.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Number</th><th>Priority</th><th>Short description</th><th>State</th><th>Assigned to</th><th>Updated</th></tr></thead><tbody>' +
          relOthers.map(function (x) {
            return '<tr class="click" data-action="go" data-href="#/ticket/' + E(x.id) + '"><td class="rec"><a href="#/ticket/' + E(x.id) + '">' + E(x.id) + '</a></td>' +
              '<td>' + prioCell(x.severity) + '</td><td>' + E(x.title) + '</td><td>' + E(x.status) + '</td><td>' + assigneeCell(x.assigneeId) + '</td>' +
              '<td class="small muted nowrap">' + E(Desk.fmtAgo(x.updatedAt)) + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '<div class="empty">No other tickets for this customer.</div>');
    var related = '<section class="form-sec related"><div class="form-sec-h rel-tabs" role="tablist">' +
      '<button type="button" role="tab" class="rtab' + (tab === 'emails' ? ' on' : '') + '" data-action="rel-tab" data-tab="emails" aria-selected="' + (tab === 'emails') + '">Emails (' + relEmails.length + ')</button>' +
      '<button type="button" role="tab" class="rtab' + (tab === 'others' ? ' on' : '') + '" data-action="rel-tab" data-tab="others" aria-selected="' + (tab === 'others') + '">Other tickets of this customer (' + relOthers.length + ')</button>' +
      '</div>' + relBody + '</section>';

    return '<div class="record">' + header + info + sla + activity + related + '</div>';
  }

  /* ---------- email record (form layout) ---------- */
  function emailEventHtml(h) {
    return '<div class="event"><span class="ev-type">' + E(Desk.authorName(h.actorType, h.actorId)) + '</span> · ' + E(Desk.fmtDate(h.at)) + ' · ' + E(h.text) + '</div>';
  }
  function renderEmail(id) {
    var e = Desk.email(id);
    if (!e) return notFound('Email', id, '#/mail/open');
    var open = isEOpen(e), mine = e.assigneeId === state.agentId;
    var cust = e.customerId ? Desk.customer(e.customerId) : null;
    var contact = e.contactId ? Desk.contact(e.contactId) : null;
    var linked = e.ticketId ? Desk.ticket(e.ticketId) : null;
    var back = state.lastList || '#/mail/open';

    var acts = '';
    if (open) {
      acts += mine ? btn('Return to queue', 'em-return', e.id) : btn('Pick up', 'em-pickup', e.id);
      if (!linked) acts += btn('Create ticket', 'em-create', e.id, 'primary');
      if (!linked) acts += btn('Add to existing ticket', 'em-link', e.id);
      if (e.queue !== 'Sales') acts += btn('Route to Sales', 'em-route', e.id, '', 'Sales');
      if (e.queue !== 'Account Management') acts += btn('Route to account manager', 'em-route', e.id, '', 'Account Management');
      acts += btn('Forward to team', 'em-forward', e.id);
      acts += btn('Reply', 'em-reply', e.id);
      acts += btn('Close without ticket', 'em-close', e.id);
    } else {
      acts += btn('Reply', 'em-reply', e.id);
      acts += btn('Reopen', 'em-reopen', e.id, 'primary');
    }
    var header = '<div class="form-h"><a class="chev" href="' + E(back) + '" title="Back to list" aria-label="Back to list">‹</a>' +
      '<h1>Email ' + E(e.id) + '</h1><span class="badge ' + (EMAIL_CLS[e.status] || '') + '">' + E(e.status) + '</span>' +
      '<span class="spacer"></span><div class="form-acts">' + acts + '</div></div>';

    /* notices */
    var authNames = cust ? Desk.contactsOf(cust.id).filter(function (c) { return c.authorized; }).map(function (c) { return c.name; }).join(', ') : '';
    var notices = '';
    if (e.authorized === false && cust) {
      notices += '<div class="notice warn">The sender is a contact of <strong>' + E(cust.name) + '</strong> but NOT an authorized contact. ' +
        'Verify with an authorized contact (' + E(authNames || 'none registered') + ') before opening a ticket.</div>';
    }
    if (e.authorized === null && cust) {
      notices += '<div class="notice">Sender\'s domain belongs to <strong>' + E(cust.name) + '</strong>, but the person is not a registered contact.</div>';
    }
    if (!cust) notices += '<div class="notice">Unknown sender – no customer matched.</div>';
    if (e.mentionsTicketId && !e.ticketId) {
      notices += '<div class="notice"><div class="row wrap">This email refers to ticket <strong>' + E(e.mentionsTicketId) + '</strong>. ' +
        '<button class="btn sm" data-action="em-link-ticket" data-id="' + E(e.id) + '" data-ticket="' + E(e.mentionsTicketId) + '">Add to ' + E(e.mentionsTicketId) + '</button></div></div>';
    }
    if (open && e.suggestedQueue && e.suggestedQueue !== e.queue) {
      notices += '<div class="notice"><div class="row wrap">Suggested routing: <strong>' + E(e.suggestedQueue) + '</strong> (from subject and body). ' +
        '<button class="btn sm" data-action="em-route-now" data-id="' + E(e.id) + '" data-queue="' + E(e.suggestedQueue) + '">Route to ' + E(e.suggestedQueue) + '</button></div></div>';
    }

    /* form: two columns */
    var contactCell = contact
      ? ro(contact.name) + ' ' + authBadge(!!contact.authorized)
      : (e.customerId ? '<span class="muted">Not a registered contact</span> ' + authBadge(null) : authBadge(null));
    var left = fRow('Number', ro(e.id, 'mono')) +
      fRow('Received', ro(Desk.fmtDate(e.receivedAt) + ' (' + Desk.fmtAgo(e.receivedAt) + ')')) +
      fRow('Mailbox', ro(e.mailbox)) +
      fRow('From', '<span class="ro">' + E(e.from.name) + ' <span class="muted">&lt;' + E(e.from.address) + '&gt;</span></span>') +
      fRow('Customer', cust ? ref('#/customer/' + cust.id, cust.name) : '<span class="muted">Unknown sender</span>') +
      fRow('Contact', contactCell);
    var right = fRow('State', ro(e.status)) +
      fRow('Queue', ro(e.queue)) +
      fRow('Suggested queue', ro(e.suggestedQueue || '–')) +
      fRow('Assigned to', assigneeCell(e.assigneeId)) +
      fRow('Linked ticket', linked ? ref('#/ticket/' + linked.id, linked.id + ' · ' + linked.title) : ro('–'));
    var full = fRow('Subject', '<input type="text" class="ro-input" readonly value="' + E(e.subject) + '">', 'full') +
      fRow('Body', '<div class="ro-block pre">' + E(e.body || '(empty)') + '</div>', 'full');
    var form = '<section class="form-sec"><div class="form-sec-h"><h3>Email</h3></div>' +
      '<div class="form-cols"><div class="fcol">' + left + '</div><div class="fcol">' + right + '</div></div>' +
      '<div class="form-full">' + full + '</div></section>';

    var replies = e.replies.length
      ? '<section class="form-sec"><div class="form-sec-h"><h3>Replies sent</h3><span class="spacer"></span><span class="small muted">Mock – nothing is actually sent</span></div>' +
        '<div class="card-b thread">' + e.replies.slice().reverse().map(function (r) {
          return '<div class="msg mine"><span class="avatar sm">' + E(Desk.initials(agentName(r.agentId))) + '</span><div class="msg-body">' +
            '<div class="msg-top"><span class="meta">' + E(agentName(r.agentId)) + ' · ' + E(Desk.fmtDate(r.at)) + '</span><span class="spacer"></span><span class="msg-label">Reply</span></div>' +
            '<div class="bubble">' + E(r.body) + '</div></div></div>';
        }).join('') + '</div></section>'
      : '';

    var hist = e.history.slice().reverse().map(emailEventHtml).join('') || '<div class="muted small">No history.</div>';
    var activity = '<section class="form-sec"><div class="form-sec-h"><h3>Activity</h3><span class="spacer"></span>' +
      '<span class="small muted">' + e.history.length + ' events, newest first</span></div><div class="card-b thread">' + hist + '</div></section>';

    return '<div class="record">' + header + '<div class="stack-xs notices">' + notices + '</div>' + form + replies + activity + '</div>';
  }

  /* ---------- customers ---------- */
  function renderCustomers() {
    var db = Desk.db();
    var rows = db.customers.map(function (c) {
      var contacts = Desk.contactsOf(c.id);
      var auth = contacts.filter(function (x) { return x.authorized; }).length;
      var open = Desk.ticketsOf(c.id).filter(isOpen).length;
      return '<tr class="click" data-action="go" data-href="#/customer/' + E(c.id) + '">' + cbCell() + '<td class="mono">' + E(c.number) + '</td>' +
        '<td><strong>' + E(c.name) + '</strong><div class="small muted">' + E(c.tenant) + '</div></td>' +
        '<td>' + planBadge(c.plan) + '</td><td>' + contacts.length + '</td><td>' + auth + '</td><td>' + open + '</td></tr>';
    }).join('');
    var head = '<tr><th class="cb"></th><th>Number</th><th>Customer</th><th>SLA plan</th><th>Contacts</th><th>Authorized</th><th>Open tickets</th></tr>';
    return listShell({
      title: 'Customers', shown: db.customers.length, total: db.customers.length, search: null, filters: '', actions: '',
      crumb: ['All'], head: head, body: rows, colspan: 7
    });
  }
  function renderCustomer(id) {
    var c = Desk.customer(id);
    if (!c) return notFound('Customer', id, '#/customers');
    var plan = Desk.SLA_PLANS[c.plan] || Desk.SLA_PLANS.Standard;
    var contacts = Desk.contactsOf(c.id);
    var tickets = Desk.ticketsOf(c.id).slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    var am = Desk.agent(c.accountManagerId);

    var slaRows = SEV.map(function (s) {
      var p = plan[s];
      return '<tr><td>' + sevChip(s) + ' ' + E(Desk.SEVERITIES[s].label) + '</td><td>' + E(Desk.fmtMinutes(p.response)) + '</td>' +
        '<td>' + E(Desk.fmtMinutes(p.resolution)) + '</td><td>' + E(coverageLabel(p.cov)) + '</td></tr>';
    }).join('');
    var contactRows = contacts.map(function (k) {
      return '<tr><td><strong>' + E(k.name) + '</strong></td><td>' + E(k.role) + '</td><td>' + E(k.email) + '</td><td>' + E(k.phone) + '</td>' +
        '<td><button class="btn sm ghost" data-action="toggle-auth" data-id="' + E(k.id) + '" title="Click to change">' +
        (k.authorized ? '<span class="badge ok">Authorized</span>' : '<span class="badge warn">Not authorized</span>') + '</button></td>' +
        '<td class="right"><button class="btn sm ghost" data-action="edit-contact" data-id="' + E(k.id) + '" data-customer="' + E(c.id) + '">Edit</button> ' +
        '<button class="btn sm ghost danger" data-action="remove-contact" data-id="' + E(k.id) + '">Remove</button></td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">No contacts yet.</td></tr>';
    var ticketRows = tickets.map(function (t) {
      return '<tr class="click' + (t.unreadAgent > 0 ? ' unread' : '') + '" data-action="go" data-href="#/ticket/' + E(t.id) + '">' +
        '<td class="rec"><a href="#/ticket/' + E(t.id) + '">' + E(t.id) + '</a></td><td>' + prioCell(t.severity) + '</td><td>' + E(t.title) + '</td>' +
        '<td class="nowrap">' + E(t.status) + '</td><td>' + assigneeCell(t.assigneeId) + '</td><td class="small muted nowrap">' + E(Desk.fmtAgo(t.updatedAt)) + '</td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">No tickets for this customer.</td></tr>';

    var info = '<div class="card"><div class="card-h"><h3>Customer details</h3></div><div class="card-b"><dl class="dl">' +
      '<dt>Customer number</dt><dd class="mono">' + E(c.number) + '</dd>' +
      '<dt>Tenant domain</dt><dd>' + E(c.tenant) + '</dd>' +
      '<dt>SLA plan</dt><dd>' + planBadge(c.plan) + '</dd>' +
      '<dt>Account manager</dt><dd>' + E(am ? am.name : '–') + '</dd>' +
      '<dt>Notes</dt><dd>' + E(c.notes || '–') + '</dd></dl></div></div>';
    var slaCard = '<div class="card"><div class="card-h"><h3>SLA plan: ' + E(c.plan) + '</h3></div><div class="tbl-wrap"><table class="tbl">' +
      '<thead><tr><th>Priority</th><th>First response</th><th>Resolution</th><th>Coverage</th></tr></thead><tbody>' + slaRows + '</tbody></table></div></div>';
    var contactsCard = '<div class="card"><div class="card-h"><h3>Contacts</h3><span class="small muted">Only authorized contacts can open tickets</span><span class="spacer"></span>' +
      '<button class="btn sm primary" data-action="add-contact" data-customer="' + E(c.id) + '">Add contact</button></div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Phone</th><th>Authorization</th><th></th></tr></thead>' +
      '<tbody>' + contactRows + '</tbody></table></div></div>';
    var ticketsCard = '<div class="card"><div class="card-h"><h3>Tickets</h3><span class="spacer"></span><span class="small muted">' + tickets.length + ' total</span></div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Number</th><th>Priority</th><th>Short description</th><th>State</th><th>Assigned to</th><th>Updated</th></tr></thead>' +
      '<tbody>' + ticketRows + '</tbody></table></div></div>';

    return '<div class="form-h"><a class="chev" href="#/customers" title="Back to customers" aria-label="Back to customers">‹</a>' +
      '<h1>' + E(c.name) + '</h1>' + planBadge(c.plan) + '<span class="small muted">' + E(c.number) + '</span><span class="spacer"></span>' +
      '<div class="form-acts"><button class="btn primary" data-action="new-ticket" data-customer="' + E(c.id) + '">New ticket for this customer</button></div></div>' +
      '<div class="stack">' +
        '<div class="grid-2">' + info + slaCard + '</div>' +
        contactsCard + ticketsCard +
      '</div>';
  }

  /* ---------- SLA policies (read-only) ---------- */
  function renderSla() {
    var plans = Object.keys(Desk.SLA_PLANS);
    var head1 = '<tr><th rowspan="2">Priority</th>' + plans.map(function (p) { return '<th colspan="3" class="center">' + E(p) + '</th>'; }).join('') + '</tr>';
    var head2 = '<tr>' + plans.map(function () { return '<th>First response</th><th>Resolution</th><th>Coverage</th>'; }).join('') + '</tr>';
    var body = SEV.map(function (s) {
      return '<tr><td>' + sevChip(s) + ' <strong>' + E(Desk.SEVERITIES[s].label) + '</strong></td>' + plans.map(function (p) {
        var x = Desk.SLA_PLANS[p][s];
        return '<td>' + E(Desk.fmtMinutes(x.response)) + '</td><td>' + E(Desk.fmtMinutes(x.resolution)) + '</td><td>' + E(coverageLabel(x.cov)) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var days = Desk.BUSINESS.days;
    var dayTxt = DAYN[days[0]] + '–' + DAYN[days[days.length - 1]];
    var hours = pad(Desk.BUSINESS.startHour) + ':00–' + pad(Desk.BUSINESS.endHour) + ':00';

    var matrix = '<div class="card"><div class="card-h"><h3>Response and resolution targets by plan</h3></div><div class="tbl-wrap">' +
      '<table class="tbl sla-matrix"><thead>' + head1 + head2 + '</thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="card-b small muted">Targets are read-only here. Clocks are measured in the coverage window shown per cell.</div></div>';

    var sevDefs = '<div class="card"><div class="card-h"><h3>Severity definitions</h3></div><div class="card-b sev-def">' +
      SEV.map(function (s) {
        return sevChip(s) + '<div><strong>' + E(Desk.SEVERITIES[s].label) + '</strong><div class="desc">' + E(Desk.SEVERITIES[s].desc) + '</div></div>';
      }).join('') + '</div></div>';

    var hoursCard = '<div class="card"><div class="card-h"><h3>Business hours</h3></div><div class="card-b stack-sm">' +
      '<div>' + E(dayTxt) + ', ' + E(hours) + ' local time</div>' +
      '<div class="small muted">Clocks with business-hours coverage only run inside this window. 24x7 clocks run around the clock.</div></div></div>';

    var rules = '<div class="card"><div class="card-h"><h3>How the clocks work</h3></div><div class="card-b">' +
      '<ul class="list-plain">' +
        '<li><strong>Response clock</strong> starts when the ticket is created and stops at the first public reply from an agent. Internal notes do not stop it.</li>' +
        '<li><strong>Resolution clock</strong> stops when the ticket is set to Resolved or Closed.</li>' +
        '<li><strong>Pause:</strong> the resolution clock pauses while the status is ' + E(Desk.PAUSE_STATUSES.join(', ')) +
          '. It resumes when the customer replies or the status changes.</li>' +
        '<li><strong>Waiting on Microsoft does not pause the clock.</strong> Time spent waiting for Microsoft counts against our SLA.</li>' +
        '<li><strong>At risk:</strong> the clock shows a warning once ' + Math.round(Desk.WARN_AT * 100) + '% of the target has been used.</li>' +
        '<li><strong>Breached:</strong> the target has been exceeded. Raising a ticket\'s severity changes its targets.</li>' +
      '</ul></div></div>';

    return pageHead('SLA policies', '<span class="spacer"></span><span class="small muted">Read-only reference</span>') +
      '<div class="stack">' + matrix + '<div class="grid-2">' + sevDefs + '<div class="stack">' + hoursCard + '</div></div>' + rules + '</div>';
  }

  /* ---------- reports ---------- */
  function renderReports() {
    var db = Desk.db(), all = db.tickets, n = now();
    function count(pred) { return all.filter(pred).length; }
    function slaStats(key) {
      var st = { met: 0, breached: 0, prog: 0 };
      all.forEach(function (t) {
        var st1 = Desk.sla(t, n)[key].state;
        if (st1 === 'met') st.met++; else if (st1 === 'breached') st.breached++; else st.prog++;
      });
      return st;
    }
    function compliance(title, st) {
      var closed = st.met + st.breached, total = all.length || 1;
      var pct = closed ? Math.round(st.met / closed * 100) + '%' : '–';
      return '<div class="stack-xs"><div class="row"><strong>' + E(title) + '</strong><span class="spacer"></span><span class="big-pct">' + pct + '</span></div>' +
        '<div class="stack-bar"><i class="ok" style="width:' + (st.met / total * 100) + '%"></i><i class="bad" style="width:' + (st.breached / total * 100) + '%"></i>' +
        '<i class="prog" style="width:' + (st.prog / total * 100) + '%"></i></div>' +
        '<div class="small muted">Met ' + st.met + ' · Breached ' + st.breached + ' · In progress ' + st.prog + '</div></div>';
    }
    var sevRows = SEV.map(function (s) {
      return { label: s + ' – ' + Desk.SEVERITIES[s].label, value: count(function (t) { return t.severity === s; }), cls: 'sev-' + s };
    });
    var statusRows = Desk.STATUSES.map(function (s) { return { label: s, value: count(function (t) { return t.status === s; }), cls: '' }; });
    var catRows = catList().map(function (c) { return { label: c.name, value: count(function (t) { return t.categoryId === c.id; }), cls: '' }; });
    var custRows = db.customers.map(function (c) { return { label: c.name, value: count(function (t) { return t.customerId === c.id; }), cls: '' }; });
    var emQueueRows = db.teams.map(function (q) { return { label: q, value: db.emails.filter(function (e) { return e.queue === q; }).length, cls: '' }; });
    var emStatusRows = Desk.EMAIL_STATUSES.map(function (s) { return { label: s, value: db.emails.filter(function (e) { return e.status === s; }).length, cls: '' }; });

    function card(title, inner) { return '<div class="card"><div class="form-sec-h"><h3>' + E(title) + '</h3></div><div class="card-b">' + inner + '</div></div>'; }
    return pageHead('Reports', '<span class="spacer"></span><span class="small muted">' + all.length + ' tickets · ' + db.emails.length + ' emails in the store</span>') +
      '<div class="grid-2">' +
        card('SLA compliance (all tickets)', '<div class="stack">' + compliance('First response', slaStats('response')) +
          compliance('Resolution', slaStats('resolution')) +
          '<div class="small muted">Percentage = met / (met + breached). Bars show all tickets.</div></div>') +
        card('Tickets by severity', hbars(sevRows)) +
        card('Tickets by status', hbars(statusRows)) +
        card('Tickets by category', hbars(catRows)) +
        card('Tickets per customer', hbars(custRows)) +
        card('Emails by queue (all emails)', hbars(emQueueRows)) +
        card('Emails by status', hbars(emStatusRows)) +
      '</div>';
  }

  /* ---------- modals ---------- */
  function showModal(inner) {
    modalRoot.innerHTML = '<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">' + inner + '</div></div>';
  }
  function closeModal() {
    state.modalOpen = false;
    state.nc = null;
    state.cm = null;
    state.mdl = null;
    state.pendingRender = false;
    modalRoot.innerHTML = '';
    render();
  }
  function firstContactId(cid) {
    var list = Desk.contactsOf(cid), auth = list.filter(function (c) { return c.authorized; })[0];
    return auth ? auth.id : (list[0] ? list[0].id : '');
  }
  function openNewTicket(customerId) {
    var custs = Desk.db().customers;
    var cid = customerId && Desk.customer(customerId) ? customerId : (custs[0] ? custs[0].id : '');
    state.nc = {
      customerId: cid, contactId: firstContactId(cid), source: 'Phone', title: '', description: '',
      severity: 'C', caseType: Desk.CASE_TYPES[0], categoryId: '', product: '', reason: '',
      environment: 'Production', impact: '', error: '', emailId: null, team: ''
    };
    state.modalOpen = true;
    renderNewTicketModal();
    var ti = modalRoot.querySelector('[data-nc="title"]');
    if (ti) ti.focus();
  }
  /** "Create ticket" on an email: the new-ticket dialog, prefilled from the email. */
  function openTicketFromEmail(id) {
    var e = Desk.email(id);
    if (!e) return;
    state.nc = {
      customerId: e.customerId || '', contactId: e.contactId || '', source: 'Email', title: e.subject, description: e.body,
      severity: 'C', caseType: Desk.CASE_TYPES[0], categoryId: '', product: '', reason: '', environment: 'Production', impact: '', error: '',
      emailId: e.id, team: isTech(e.queue) ? e.queue : 'Service Desk'
    };
    state.modalOpen = true;
    renderNewTicketModal();
    var ti = modalRoot.querySelector('[data-nc="title"]');
    if (ti) ti.focus();
  }
  function renderNewTicketModal() {
    var f = state.nc;
    var custs = Desk.db().customers;
    var contacts = Desk.contactsOf(f.customerId);
    var contact = Desk.contact(f.contactId);
    var em = f.emailId ? Desk.email(f.emailId) : null;
    var warn = '';
    if (!contact) warn = '<div class="notice warn full">Select the contact who reported the issue.</div>';
    else if (!contact.authorized) warn = '<div class="notice warn full">This contact is not authorized to open tickets – verify with an authorized contact before proceeding.</div>';
    var ncSel = function (name, pairs, cur, disabled) { return select('data-change="nc" data-nc="' + name + '"', pairs, cur, disabled); };
    var custPairs = (f.customerId ? [] : [['', '– Select customer –']]).concat(custs.map(function (c) { return [c.id, c.name]; }));
    var contactPairs = (f.contactId && contact ? [] : [['', '– Select contact –']]).concat(contacts.map(function (c) {
      return [c.id, c.name + (c.role ? ' – ' + c.role : '') + (c.authorized ? ' (authorized)' : ' (not authorized)')];
    }));
    var emailNote = em ? '<div class="notice full">Created from email <strong>' + E(em.id) + '</strong> (' + E(em.from.address) +
      '). The email is marked as converted and linked to the new ticket.</div>' : '';
    var inner = '<div class="modal-h"><h2>New ticket</h2><span class="spacer"></span><span class="small muted">' +
        (em ? 'From email ' + E(em.id) : 'Logged on behalf of a customer') + '</span></div>' +
      '<div class="modal-b stack"><div class="form-grid">' + emailNote +
        field('Customer', ncSel('customerId', custPairs, f.customerId)) +
        field('Contact', ncSel('contactId', contactPairs, f.contactId, !contacts.length)) +
        warn +
        field('Source', em
          ? select('data-nc="source" aria-label="Source" disabled', [['Email', 'Email']], 'Email')
          : ncSel('source', [['Phone', 'Phone'], ['Email', 'Email'], ['Monitoring', 'Monitoring']], f.source)) +
        (em ? field('Team', ncSel('team', Desk.db().teams.map(function (x) { return [x, x]; }), f.team)) : '') +
        field('Case type', ncSel('caseType', Desk.CASE_TYPES.map(function (x) { return [x, x]; }), f.caseType)) +
        field('Severity', ncSel('severity', SEV.map(function (s) { return [s, s + ' – ' + Desk.SEVERITIES[s].label]; }), f.severity) +
          '<span class="hint">' + E(Desk.SEVERITIES[f.severity] ? Desk.SEVERITIES[f.severity].desc : '') + '</span>', 'full') +
        field('Category', ncSel('categoryId', [['', '– Select –']].concat(catList().map(function (c) { return [c.id, c.name]; })), f.categoryId)) +
        field('Product', ncSel('product', [['', '– Select –']].concat(prodList(f.categoryId).map(function (p) { return [p, p]; })), f.product, !f.categoryId)) +
        field('Reason', ncSel('reason', [['', '– Select –']].concat(reasonList(f.categoryId, f.product).map(function (r) { return [r, r]; })), f.reason, !f.product), 'full') +
        field('Title *', '<input type="text" data-nc="title" value="' + E(f.title) + '" placeholder="Short summary of the issue">', 'full') +
        field('Description', '<textarea data-nc="description" placeholder="What happened, since when, who is affected">' + E(f.description) + '</textarea>', 'full') +
        field('Environment', '<input type="text" data-nc="environment" value="' + E(f.environment) + '">') +
        field('Impact', '<input type="text" data-nc="impact" value="' + E(f.impact) + '">') +
      '</div>' + (f.error ? '<div class="notice bad">' + E(f.error) + '</div>' : '') + '</div>' +
      '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button>' +
      '<button class="btn primary" data-action="nc-create">Create ticket</button></div>';
    state.modalOpen = true;
    showModal(inner);
  }
  function ncChanged(el) {
    if (!state.nc) return;
    var key = el.getAttribute('data-nc');
    state.nc[key] = el.value;
    if (el.tagName !== 'SELECT') return;
    if (key === 'customerId') state.nc.contactId = firstContactId(el.value);
    if (key === 'categoryId') { state.nc.product = ''; state.nc.reason = ''; }
    if (key === 'product') state.nc.reason = '';
    renderNewTicketModal();
  }
  function setNcError(msg) { state.nc.error = msg; renderNewTicketModal(); }
  function createFromModal() {
    var f = state.nc;
    var contact = Desk.contact(f.contactId);
    if (!f.customerId) return setNcError('Please select a customer.');
    if (!contact || contact.customerId !== f.customerId) return setNcError('Please select a contact of this customer.');
    if (!f.title.trim()) return setNcError('Please enter a title.');
    var data = {
      customerId: f.customerId, contactId: f.contactId, title: f.title.trim(), description: f.description.trim(),
      severity: f.severity, caseType: f.caseType, categoryId: f.categoryId, product: f.product, reason: f.reason,
      environment: f.environment.trim(), impact: f.impact.trim(), source: f.source
    };
    var t = f.emailId ? (data.team = f.team, Desk.emailToTicket(f.emailId, data, agentActor())) : Desk.createTicket(data, agentActor());
    closeModal();
    location.hash = '#/ticket/' + t.id;
  }

  function openContactModal(customerId, contactId) {
    var c = contactId ? Desk.contact(contactId) : null;
    state.cm = {
      id: c ? c.id : null, customerId: customerId, name: c ? c.name : '', role: c ? c.role : '',
      email: c ? c.email : '', phone: c ? c.phone : '', authorized: c ? !!c.authorized : false, error: ''
    };
    state.modalOpen = true;
    renderContactModal();
    var ni = modalRoot.querySelector('[data-cm="name"]');
    if (ni) ni.focus();
  }
  function renderContactModal() {
    var c = state.cm;
    var inner = '<div class="modal-h"><h2>' + (c.id ? 'Edit contact' : 'Add contact') + '</h2></div>' +
      '<div class="modal-b stack"><div class="form-grid">' +
        field('Name *', '<input type="text" data-cm="name" value="' + E(c.name) + '">') +
        field('Role', '<input type="text" data-cm="role" value="' + E(c.role) + '">') +
        field('Email', '<input type="email" data-cm="email" value="' + E(c.email) + '">') +
        field('Phone', '<input type="tel" data-cm="phone" value="' + E(c.phone) + '">') +
        '<label class="check full"><input type="checkbox" data-change="cm-auth"' + (c.authorized ? ' checked' : '') +
          '> Authorized to open and manage tickets</label>' +
      '</div>' +
      (c.authorized ? '' : '<div class="notice warn">Unauthorized contacts cannot open tickets. They can still be listed for reference.</div>') +
      (c.error ? '<div class="notice bad">' + E(c.error) + '</div>' : '') +
      '</div>' +
      '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button>' +
      '<button class="btn primary" data-action="cm-save">Save contact</button></div>';
    state.modalOpen = true;
    showModal(inner);
  }
  function saveContactFromModal() {
    var c = state.cm;
    if (!c.name.trim()) { c.error = 'Please enter a name.'; return renderContactModal(); }
    var data = { customerId: c.customerId, name: c.name.trim(), role: c.role.trim(), email: c.email.trim(), phone: c.phone.trim(), authorized: !!c.authorized };
    if (c.id) data.id = c.id;
    Desk.saveContact(data);
    closeModal();
  }
  function removeContact(id) {
    var k = Desk.contact(id);
    if (k) Desk.confirm('Remove ' + k.name + ' from this customer? Existing tickets keep their history.', 'Remove contact', function () { Desk.removeContact(id); });
  }

  /* ---------- mailbox modals ---------- */
  var MDL = {
    sim: function (m) {
      var d = m.d;
      var sampleOpts = [['', '– Choose a ready-made sample –']].concat(SAMPLES.map(function (s) { return [s.id, s.label]; }));
      return '<div class="modal-h"><h2>Simulate incoming email</h2><span class="spacer"></span><span class="small muted">' + E(Desk.MAILBOX) + '</span></div>' +
        '<div class="modal-b stack"><div class="form-grid">' +
          field('Sample', select('data-change="sample" aria-label="Sample"', sampleOpts, d.sample), 'full') +
          field('From name', '<input type="text" data-mf="fname" value="' + E(d.fname) + '" placeholder="Sender name">') +
          field('From address', '<input type="email" data-mf="faddr" value="' + E(d.faddr) + '" placeholder="name@example.com">') +
          field('Subject', '<input type="text" data-mf="subject" value="' + E(d.subject) + '">', 'full') +
          field('Body', '<textarea data-mf="body" style="min-height:140px">' + E(d.body) + '</textarea>', 'full') +
        '</div>' + (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') +
        '<div class="hint">The email is tracked like one from Microsoft Graph: sender matched to a customer, queued in the shared mailbox, and linked automatically if it quotes an open ticket number.</div></div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Receive email</button></div>';
    },
    link: function (m) {
      var e = Desk.email(m.id), db = Desk.db();
      var cid = e && e.customerId;
      var tickets = db.tickets.filter(isOpen).sort(function (a, b) {
        return ((b.customerId === cid) - (a.customerId === cid)) || (b.updatedAt - a.updatedAt);
      });
      var pairs = [['', '– Select open ticket –']].concat(tickets.map(function (t) {
        return [t.id, t.id + ' · ' + t.title + ' (' + custName(t.customerId) + ')'];
      }));
      return '<div class="modal-h"><h2>Add to existing ticket</h2><span class="spacer"></span><span class="small muted">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack">' +
          field('Open ticket', select('data-change="mdl" data-mf="ticketId" aria-label="Open ticket"', pairs, m.d.ticketId), '') +
          '<div class="hint">The email is added to the ticket conversation as “Email received”. Tickets of the sender’s customer are listed first.</div>' +
          (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') +
        '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Add to ticket</button></div>';
    },
    route: function (m) {
      var e = Desk.email(m.id), q = m.d.queue;
      var cust = e && e.customerId ? Desk.customer(e.customerId) : null;
      var hint = q === 'Account Management'
        ? (cust && cust.accountManagerId ? 'The email is assigned to the account manager of ' + cust.name + ': ' + agentName(cust.accountManagerId) + '.'
          : 'No account manager is registered for this sender. The email stays unassigned in the Account Management queue.')
        : 'The Sales team picks the email up from the Sales queue.';
      return '<div class="modal-h"><h2>Route to ' + E(q) + '</h2><span class="spacer"></span><span class="small muted">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack">' +
          '<div class="hint">' + E(hint) + '</div>' +
          field('Note for the team (optional)', '<textarea data-mf="note" placeholder="Why this is routed here">' + E(m.d.note) + '</textarea>') +
        '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Route to ' + E(q) + '</button></div>';
    },
    forward: function (m) {
      var e = Desk.email(m.id);
      var teams = techTeams().filter(function (x) { return !e || x !== e.queue; });
      return '<div class="modal-h"><h2>Forward to team</h2><span class="spacer"></span><span class="small muted">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack"><div class="form-grid">' +
          field('Team', select('data-change="mdl" data-mf="team" aria-label="Team"', teams.map(function (x) { return [x, x]; }), m.d.team), 'full') +
          field('Note for the team (optional)', '<textarea data-mf="note" placeholder="What the team should look at">' + E(m.d.note) + '</textarea>', 'full') +
        '</div></div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Forward</button></div>';
    },
    reply: function (m) {
      return '<div class="modal-h"><h2>Reply by email</h2><span class="spacer"></span><span class="small muted">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack">' +
          field('Reply', '<textarea data-mf="body" style="min-height:170px">' + E(m.d.body) + '</textarea>') +
          '<div class="hint">Mock – the reply is recorded on the email. Nothing is sent.</div>' +
          (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') +
        '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Record reply</button></div>';
    },
    close: function (m) {
      var reasons = ['Answered by email', 'Spam / newsletter', 'Duplicate', 'No action needed'];
      return '<div class="modal-h"><h2>Close without ticket</h2><span class="spacer"></span><span class="small muted">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack">' +
          field('Reason', select('data-change="mdl" data-mf="reason" aria-label="Reason"', reasons.map(function (x) { return [x, x]; }), m.d.reason)) +
          '<div class="hint">The email stays in the processed list and can be reopened later.</div>' +
        '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Close email</button></div>';
    }
  };
  function openMdl(kind, id, extra) {
    var e = id ? Desk.email(id) : null, d = {};
    if (kind === 'sim') d = { fname: '', faddr: '', subject: '', body: '', sample: '' };
    if (kind === 'link') d = { ticketId: e && e.mentionsTicketId ? e.mentionsTicketId : '' };
    if (kind === 'route') d = { queue: extra.queue, note: '' };
    if (kind === 'forward') {
      var teams = techTeams().filter(function (x) { return !e || x !== e.queue; });
      d = { team: e && teams.indexOf(e.suggestedQueue) !== -1 ? e.suggestedQueue : (teams[0] || ''), note: '' };
    }
    if (kind === 'reply') d = { body: 'Hello ' + (e && e.from.name.indexOf('@') === -1 ? e.from.name.split(' ')[0] : '') + ',\n\n' };
    if (kind === 'close') d = { reason: 'Answered by email' };
    state.mdl = { kind: kind, id: id, d: d, error: '' };
    state.modalOpen = true;
    showModal(MDL[kind](state.mdl));
    var first = modalRoot.querySelector('[data-mf]');
    if (first && kind !== 'reply') first.focus();
  }
  function renderMdl() {
    if (state.mdl) showModal(MDL[state.mdl.kind](state.mdl));
  }
  function mdlError(msg) { state.mdl.error = msg; renderMdl(); }
  function applySample(sid) {
    var s = SAMPLES.filter(function (x) { return x.id === sid; })[0];
    if (!s || !state.mdl) return;
    state.mdl.d = { fname: s.fname, faddr: s.faddr, subject: s.subject, body: s.body, sample: s.id };
    renderMdl();
  }
  /** Route an email to a queue. Account Management assigns the customer's account manager (Desk.routeEmail). */
  function doRoute(id, queue, note) {
    var e = Desk.routeEmail(id, queue, note || '', agentActor());
    if (!e) return;
    if (queue === 'Account Management' && e.assigneeId) toast('Routed to Account Management – assigned to account manager ' + agentName(e.assigneeId));
    else toast((isTech(queue) ? 'Forwarded to ' : 'Routed to ') + queue);
  }
  function submitMdl() {
    var m = state.mdl, d = m.d;
    switch (m.kind) {
      case 'sim': {
        var addr = String(d.faddr || '').trim(), subject = String(d.subject || '').trim();
        if (addr.indexOf('@') < 1) return mdlError('Enter the sender address.');
        if (!subject) return mdlError('Enter a subject.');
        var raw = { from: { name: String(d.fname || '').trim() || addr, address: addr }, subject: subject, body: String(d.body || '') };
        closeModal();
        Desk.receiveEmail(raw);
        return;
      }
      case 'link': {
        if (!d.ticketId) return mdlError('Select an open ticket.');
        closeModal();
        state.suppressToasts = true;
        Desk.linkEmail(m.id, d.ticketId, agentActor());
        toast('Linked to ' + d.ticketId);
        return;
      }
      case 'route':
        closeModal();
        return doRoute(m.id, d.queue, String(d.note || '').trim());
      case 'forward':
        closeModal();
        return doRoute(m.id, d.team, String(d.note || '').trim());
      case 'reply': {
        var body = String(d.body || '').trim();
        if (!body || body === 'Hello,' || /^Hello\s*,$/.test(body)) return mdlError('Write the reply first.');
        closeModal();
        Desk.replyEmail(m.id, body, agentActor());
        toast('Reply recorded (mock – no email is sent)');
        return;
      }
      case 'close':
        closeModal();
        Desk.closeEmail(m.id, d.reason, agentActor());
        return;
      default:
        closeModal();
    }
  }

  /* ---------- ticket property changes ---------- */
  function propChange(tid, key, val) {
    var t = Desk.ticket(tid);
    if (!t) return;
    var patch = {};
    if (key === 'severity') {
      var upward = SEV.indexOf(val) < SEV.indexOf(t.severity);
      if (upward) {
        Desk.confirm('Raise severity from ' + t.severity + ' (' + Desk.SEVERITIES[t.severity].label + ') to ' + val +
          ' (' + Desk.SEVERITIES[val].label + ')? This changes the SLA targets for this ticket.', 'Raise severity',
          function () { Desk.updateTicket(tid, { severity: val }, agentActor()); }, render);
        return;
      }
      patch.severity = val;
    } else if (key === 'assigneeId') {
      patch.assigneeId = val || null;
    } else if (key === 'categoryId') {
      patch.categoryId = val; patch.product = ''; patch.reason = '';
    } else if (key === 'product') {
      patch.product = val; patch.reason = '';
    } else {
      patch[key] = val;
    }
    Desk.updateTicket(tid, patch, agentActor());
  }

  /* ---------- global search ---------- */
  function searchItem(href, title, sub) {
    return '<a class="search-item" href="' + E(href) + '"><div>' + E(title) + '</div><div class="small muted">' + E(sub) + '</div></a>';
  }
  function showSearch() {
    var q = gs.value.trim().toLowerCase();
    if (!q) { gres.classList.add('hidden'); gres.innerHTML = ''; return; }
    var db = Desk.db(), html = [];
    db.tickets.forEach(function (t) {
      if (html.length >= 6) return;
      if (t.id.toLowerCase().indexOf(q) !== -1 || t.title.toLowerCase().indexOf(q) !== -1 || custName(t.customerId).toLowerCase().indexOf(q) !== -1) {
        html.push(searchItem('#/ticket/' + t.id, t.id + ' · ' + t.title, custName(t.customerId)));
      }
    });
    var emails = 0;
    db.emails.forEach(function (e) {
      if (emails >= 5) return;
      if (e.id.toLowerCase().indexOf(q) !== -1 || e.subject.toLowerCase().indexOf(q) !== -1 ||
          e.from.name.toLowerCase().indexOf(q) !== -1 || e.from.address.toLowerCase().indexOf(q) !== -1) {
        emails++;
        html.push(searchItem('#/email/' + e.id, e.id + ' · ' + e.subject, 'Email from ' + e.from.name + ' · ' + e.queue));
      }
    });
    db.customers.forEach(function (c) {
      if (html.length >= 12) return;
      if (c.name.toLowerCase().indexOf(q) !== -1) html.push(searchItem('#/customer/' + c.id, c.name, 'Customer · ' + c.number));
    });
    gres.innerHTML = html.length ? html.join('') : '<div class="search-empty">No matches</div>';
    gres.classList.remove('hidden');
  }
  function hideSearch() { gres.classList.add('hidden'); }

  /* ---------- live sync ---------- */
  function snapshot() {
    var snap = { ids: {}, unread: {}, emails: {} };
    Desk.db().tickets.forEach(function (t) { snap.ids[t.id] = true; snap.unread[t.id] = t.unreadAgent || 0; });
    Desk.db().emails.forEach(function (e) { snap.emails[e.id] = true; });
    return snap;
  }
  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.textContent = msg;
    toastRoot.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 5000);
  }
  function lastCustomerName(t) {
    for (var i = t.messages.length - 1; i >= 0; i--) {
      if (t.messages[i].authorType === 'contact') return Desk.authorName('contact', t.messages[i].authorId);
    }
    return Desk.authorName('contact', t.contactId);
  }
  function onDataChanged() {
    var prev = state.prev, cur = snapshot(), newOnes = [], newMail = [];
    if (!state.suppressToasts) {
      Desk.db().tickets.forEach(function (t) {
        if (prev.ids[t.id]) {
          if ((t.unreadAgent || 0) > (prev.unread[t.id] || 0)) toast('New reply from ' + lastCustomerName(t) + ' on ' + t.id);
        } else {
          newOnes.push(t);
        }
      });
      // A large jump in ticket count means a reset or bulk import, not a new portal ticket.
      if (newOnes.length && newOnes.length <= 3) {
        newOnes.forEach(function (t) {
          if (t.source === 'Portal') toast('New portal ticket ' + t.id + ' from ' + custName(t.customerId));
        });
      }
      Desk.db().emails.forEach(function (e) { if (!prev.emails[e.id]) newMail.push(e); });
      if (newMail.length && newMail.length <= 3) {
        newMail.forEach(function (e) { toast('New email from ' + e.from.name + ': ' + e.subject); });
      }
    }
    state.suppressToasts = false;
    state.prev = cur;
    renderNav();
    if (state.modalOpen) { state.pendingRender = true; return; }
    render();
  }
  function resetDemo() {
    Desk.confirm('Reset all demo data to the original seed? Changes made in both GUIs will be lost.', 'Reset data', function () {
      state.suppressToasts = true;
      Desk.reset();
      location.hash = '#/dashboard';
    });
  }

  /* ---------- event delegation ---------- */
  function action(name, el) {
    var id = el.getAttribute('data-id');
    switch (name) {
      case 'go':
        location.hash = el.getAttribute('data-href');
        break;
      case 'nav-group': {
        var g = el.getAttribute('data-g');
        state.collapsed[g] = !state.collapsed[g];
        renderNav();
        break;
      }
      case 'sort': {
        var key = el.getAttribute('data-key');
        if (state.sort.key === key) state.sort = { key: key, dir: -state.sort.dir };
        else state.sort = { key: key, dir: 1 };
        render();
        break;
      }
      case 'msort': {
        var mk = el.getAttribute('data-key');
        if (state.msort.key === mk) state.msort = { key: mk, dir: -state.msort.dir };
        else state.msort = { key: mk, dir: mk === 'received' ? -1 : 1 };
        render();
        break;
      }
      case 'clear-filters':
        state.filters = { sev: '', customer: '', team: '', category: '' };
        render();
        break;
      case 'assign-me':
        Desk.updateTicket(id, { assigneeId: state.agentId }, agentActor());
        break;
      case 'ticket-resolve':
        Desk.updateTicket(id, { status: 'Resolved' }, agentActor());
        break;
      case 'ticket-reopen':
        Desk.updateTicket(id, { status: 'Open' }, agentActor());
        break;
      case 'ticket-update':
        toast('Saved');
        break;
      case 'rel-tab':
        state.relTab = el.getAttribute('data-tab') === 'others' ? 'others' : 'emails';
        render();
        break;
      case 'canned': {
        var cn = CANNED[parseInt(el.getAttribute('data-idx'), 10)];
        if (cn) {
          var prevText = state.composer.text.replace(/\s+$/, '');
          state.composer.text = (prevText ? prevText + '\n\n' : '') + cn[1];
        }
        render();
        break;
      }
      case 'send-reply':
        sendReply();
        break;
      case 'new-ticket': {
        var r = parseRoute();
        openNewTicket(el.getAttribute('data-customer') || (r.name === 'customer' ? r.id : null));
        break;
      }
      case 'modal-close':
        closeModal();
        break;
      case 'nc-create':
        createFromModal();
        break;
      case 'cm-save':
        saveContactFromModal();
        break;
      case 'mdl-submit':
        submitMdl();
        break;
      case 'simulate':
        openMdl('sim', null);
        break;
      case 'add-contact':
        openContactModal(el.getAttribute('data-customer'), null);
        break;
      case 'edit-contact':
        openContactModal(el.getAttribute('data-customer'), id);
        break;
      case 'remove-contact':
        removeContact(id);
        break;
      case 'toggle-auth': {
        var k = Desk.contact(id);
        if (k) Desk.setAuthorized(id, !k.authorized);
        break;
      }
      case 'em-pickup':
        Desk.assignEmail(id, state.agentId, agentActor());
        break;
      case 'em-return':
        Desk.assignEmail(id, null, agentActor());
        break;
      case 'em-create':
        openTicketFromEmail(id);
        break;
      case 'em-link':
        openMdl('link', id);
        break;
      case 'em-link-ticket':
        state.suppressToasts = true;
        Desk.linkEmail(id, el.getAttribute('data-ticket'), agentActor());
        toast('Linked to ' + el.getAttribute('data-ticket'));
        break;
      case 'em-route':
        openMdl('route', id, { queue: el.getAttribute('data-queue') });
        break;
      case 'em-route-now':
        doRoute(id, el.getAttribute('data-queue'), '');
        break;
      case 'em-forward':
        openMdl('forward', id);
        break;
      case 'em-reply':
        openMdl('reply', id);
        break;
      case 'em-close':
        openMdl('close', id);
        break;
      case 'em-reopen':
        Desk.reopenEmail(id, agentActor());
        break;
      case 'reset-demo':
        resetDemo();
        break;
      default:
        break;
    }
  }
  function onClick(e) {
    var tgt = e.target;
    if (tgt.classList && tgt.classList.contains('modal-back')) { closeModal(); return; }
    if (tgt.tagName === 'INPUT') return; // checkboxes in lists are visual only; the row must not navigate
    var el = tgt.closest ? tgt.closest('[data-action]') : null;
    if (el) action(el.getAttribute('data-action'), el);
  }
  function onChange(e) {
    var el = e.target, ch = el.getAttribute('data-change');
    if (!ch) return;
    switch (ch) {
      case 'agent':
        state.agentId = el.value;
        Desk.session.set('agent', el.value);
        render();
        break;
      case 'filter':
        state.filters[el.getAttribute('data-f')] = el.value;
        render();
        break;
      case 'ls-col':
        state.ls.col = el.value;
        render();
        break;
      case 'mstate':
        state.mstate = el.value;
        render();
        break;
      case 'cmode':
        state.composer.internal = el.value === 'internal';
        if (state.composer.internal) state.composer.waiting = false;
        render();
        break;
      case 'prop':
        propChange(el.getAttribute('data-id'), el.getAttribute('data-prop'), el.value);
        break;
      case 'ms-case':
        Desk.updateTicket(el.getAttribute('data-id'), { msCaseNumber: el.value.trim() }, agentActor());
        break;
      case 'waiting':
        state.composer.waiting = el.checked;
        break;
      case 'nc':
        ncChanged(el);
        break;
      case 'cm-auth':
        if (state.cm) { state.cm.authorized = el.checked; renderContactModal(); }
        break;
      case 'mdl':
        if (state.mdl) state.mdl.d[el.getAttribute('data-mf')] = el.value;
        break;
      case 'sample':
        applySample(el.value);
        break;
      default:
        break;
    }
  }
  function onInput(e) {
    var el = e.target;
    if (el.getAttribute('data-input') === 'composer') {
      state.composer.text = el.value;
      var b = view.querySelector('[data-action="send-reply"]');
      if (b) b.disabled = !el.value.trim();
      return;
    }
    if (el.getAttribute('data-input') === 'navfilter') {
      state.navFilter = el.value;
      renderNav();
      return;
    }
    if (el.hasAttribute('data-lsearch')) {
      state.ls.q = el.value;
      render();
      return;
    }
    if (el.hasAttribute('data-mf') && state.mdl) { state.mdl.d[el.getAttribute('data-mf')] = el.value; return; }
    if (el.tagName === 'SELECT') return;
    if (el.hasAttribute('data-nc') && state.nc) { state.nc[el.getAttribute('data-nc')] = el.value; return; }
    if (el.hasAttribute('data-cm') && state.cm) { state.cm[el.getAttribute('data-cm')] = el.value; }
  }
  function onKey(e) {
    if (e.key === 'Escape' && state.modalOpen) closeModal();
  }

  /* ---------- init ---------- */
  function init() {
    state.agentId = Desk.session.get('agent');
    if (!state.agentId || !Desk.agent(state.agentId)) {
      state.agentId = 'ag1';
      Desk.session.set('agent', 'ag1');
    }
    agentSwitch.innerHTML = Desk.db().agents.map(function (a) {
      return '<option value="' + E(a.id) + '"' + (a.id === state.agentId ? ' selected' : '') + '>' + E(a.name) + '</option>';
    }).join('');
    state.prev = snapshot();

    Desk.subscribe(onDataChanged);
    window.addEventListener('hashchange', render);
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKey);

    navFilterEl.setAttribute('data-input', 'navfilter');

    gs.addEventListener('input', showSearch);
    gs.addEventListener('focus', showSearch);
    gs.addEventListener('blur', function () { setTimeout(hideSearch, 150); });
    gs.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var first = gres.querySelector('a.search-item');
        if (first) { location.hash = first.getAttribute('href'); gs.value = ''; hideSearch(); }
      } else if (e.key === 'Escape') {
        gs.value = ''; hideSearch();
      }
    });
    gres.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep focus so the click lands
    gres.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('a.search-item')) { gs.value = ''; hideSearch(); }
    });

    setInterval(render, 30000); // keeps SLA timers moving
    render();
  }

  init();
})();
