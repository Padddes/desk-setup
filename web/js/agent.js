/* Northwind Service Desk – worker (agent) GUI.
 * Plain browser JS. Uses the global Desk (store.js), Desk.catalog (catalog.js) and Desk.importer / Desk.csv (import.js).
 * Every piece of user-provided text goes through E() (Desk.escape) before it reaches innerHTML.
 * Interaction uses event delegation on data-action / data-change / data-input attributes.
 * Routes (hash):  #/dashboard · #/tickets/<queue> · #/team/<team> · #/mail/queue/<queue> · #/mail/mine|open|processed
 *                 #/ticket/<id> · #/email/<id> · #/customers · #/customer/<id> · #/contacts · #/tenants · #/subscriptions
 *                 #/import · #/sla · #/reports
 * Colours: content colours come from tokens only (dark content mode, accent and density are user settings).
 */
(function () {
  'use strict';

  var Desk = window.Desk;
  var SEV = ['A', 'B', 'C', 'D'];
  var DAY_MS = 86400000;
  var RANK = { breached: 0, warning: 1, ok: 2, paused: 3, met: 4 };
  var STATE_LABEL = { breached: 'Breached', warning: 'At risk', ok: 'On track', paused: 'Paused', met: 'Met' };
  var STATUS_CLS = { 'New': 'brand', 'Open': 'info', 'Waiting on customer': 'warn', 'Waiting on Microsoft': '', 'Resolved': 'ok', 'Closed': '' };
  var EMAIL_CLS = { 'New': 'brand', 'In progress': 'info', 'Converted': 'ok', 'Linked': 'ok', 'Closed': '' };
  var SUB_CLS = { 'Active': 'ok', 'Suspended': 'warn', 'Expired': 'bad', 'Deleted': 'bad', 'Pending': '' };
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
  var CUST_COLS = [
    ['number', 'Number'], ['name', 'Company'], ['plan', 'Plan'], ['country', 'Country'], ['am', 'Account manager'],
    ['tenants', 'Tenants'], ['contacts', 'Contacts'], ['subs', 'Subscriptions'], ['open', 'Open tickets'], ['active', 'Active']
  ];
  var CONTACT_COLS = [['name', 'Name'], ['customer', 'Customer'], ['email', 'Email'], ['phone', 'Phone'], ['role', 'Role'], ['auth', 'Authorized'], ['active', 'Active']];
  var TENANT_COLS = [['name', 'Tenant name'], ['customer', 'Customer'], ['tenantId', 'Tenant ID'], ['primaryDomain', 'Primary domain'], ['relationship', 'Relationship'], ['subs', 'Subscriptions']];
  var SUB_COLS = [['customer', 'Customer'], ['tenant', 'Tenant'], ['offer', 'Product / offer'], ['sku', 'SKU'], ['quantity', 'Quantity'], ['status', 'Status'],
    ['billing', 'Billing cycle'], ['renewal', 'Renewal'], ['auto', 'Auto-renew']];
  var TICKET_SEARCH = [['any', 'Any field'], ['id', 'Number'], ['title', 'Short description'], ['customer', 'Customer'], ['product', 'Product'], ['assignee', 'Assigned to']];
  var MAIL_SEARCH = [['any', 'Any field'], ['id', 'Number'], ['from', 'From'], ['subject', 'Subject'], ['customer', 'Customer']];
  var CUST_SEARCH = [['any', 'Any field'], ['number', 'Number'], ['name', 'Company'], ['country', 'Country']];
  var CONTACT_SEARCH = [['any', 'Any field'], ['name', 'Name'], ['email', 'Email'], ['customer', 'Customer']];
  var TENANT_SEARCH = [['any', 'Any field'], ['name', 'Tenant name'], ['tenantId', 'Tenant ID'], ['domain', 'Domain'], ['customer', 'Customer']];
  var SUB_SEARCH = [['any', 'Any field'], ['offer', 'Product / offer'], ['sku', 'SKU'], ['tenant', 'Tenant'], ['customer', 'Customer']];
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
  /* Partner Center customer export, for demoing the import without a file */
  var PARTNER_SAMPLE = [
    'Microsoft ID,Company name,Primary domain name,Relationship,Tags',
    '7f3c2a10-5b6d-4e8f-9a01-2b3c4d5e6f70,Tailspin Toys Ltd,tailspintoys.example,Cloud Reseller,',
    '8a4d3b21-6c7e-4f90-8b12-3c4d5e6f7a81,"Wingtip Travel, Inc.",wingtiptravel.example,Cloud Reseller,priority',
    '00001a1b-7c2d-4e3f-9a10-5b6c7d8e9f01,Alpenblick Logistik GmbH,alpenblick.example,Cloud Reseller,'
  ].join('\n');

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
    routeKey: '',        // changes when the user moves to another list / record: resets search, filters, drafts
    lastList: '',        // canonical href of the last list or module page (highlighted in the navigator)
    navFilter: '',
    collapsed: {},       // navigator groups the user collapsed
    filters: { sev: '', customer: '', team: '', category: '' },
    sort: { key: 'sla', dir: 1 },
    msort: { key: 'received', dir: -1 },   // newest first
    gsort: { customers: { key: 'number', dir: 1 }, contacts: { key: 'name', dir: 1 }, tenants: { key: 'name', dir: 1 }, subs: { key: 'offer', dir: 1 } },
    gfilter: { customer: '', auth: '', status: '' },
    ls: { col: 'any', q: '' },              // "search this list"
    mstate: 'open',                         // State filter on queue / mine email lists
    relTab: 'emails',
    custTab: 'contacts',
    cdraft: null,         // customer record form (edited in place, saved with Update)
    sd: freshSd(),        // service-level settings drafts (kept across live re-renders)
    composer: { tid: null, text: '', internal: false, waiting: false },
    imp: null,            // import wizard
    nc: null,             // new-ticket modal form
    cm: null,             // contact modal form
    mdl: null,            // generic modals { kind, id, d, error }
    modalOpen: false,
    pendingRender: false,
    suppressToasts: false,
    prev: null            // snapshot used to detect changes made in other tabs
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
  function custPlan(id) { var c = Desk.customer(id); return c ? c.plan : Desk.settings().defaultPlan; }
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
  function yesNo(v) { return v ? 'Yes' : 'No'; }
  function subBadge(s) { return '<span class="badge ' + (SUB_CLS[s] || '') + '">' + E(s) + '</span>'; }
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
  function dayDiff(iso) {
    var d = new Date(iso + 'T00:00:00'), t = new Date(); t.setHours(0, 0, 0, 0);
    return Math.round((d - t) / DAY_MS);
  }
  /** Renewal date, with the expired / renews-soon highlight for active subscriptions. */
  function renewalCell(x) {
    if (!x.renewalDate) return '<span class="muted">–</span>';
    var days = dayDiff(x.renewalDate), badge = '';
    if (x.status === 'Active' && days < 0) badge = ' <span class="badge bad">expired</span>';
    else if (x.status === 'Active' && days <= 60) badge = ' <span class="badge warn">renews in ' + days + ' days</span>';
    return '<span class="nowrap">' + E(x.renewalDate) + '</span>' + badge;
  }
  /** Small info line under a customer reference: active subscriptions and tenants. */
  function custInfo(c) {
    var subs = Desk.subscriptionsOf(c.id).filter(function (x) { return x.status === 'Active'; }).length;
    var tn = Desk.tenantsOf(c.id).length;
    return '<div class="small muted">' + subs + ' active subscription' + (subs === 1 ? '' : 's') + ' · ' + tn + ' tenant' + (tn === 1 ? '' : 's') +
      ' · <a href="#/customer/' + E(c.id) + '">Customer record</a></div>';
  }
  function nextNumber() {
    var max = 1000;
    Desk.db().customers.forEach(function (c) { var m = /(\d+)$/.exec(c.number || ''); if (m) max = Math.max(max, +m[1]); });
    return 'K-' + (max + 1);
  }
  /** Copy text: clipboard API inside the click handler; falls back to selecting the text when the browser blocks it. */
  function copyText(text, ta) {
    var fallback = function () {
      try { if (ta) { ta.focus(); ta.select(); } } catch (e) { /* not selectable */ }
      toast('Copy is blocked here – the text is selected, press Ctrl+C / ⌘C');
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('Copied to clipboard'); }, fallback);
      } else fallback();
    } catch (e) { fallback(); }
  }
  /** Download a text file; falls back to a message when the embedded viewer blocks downloads. */
  function downloadText(name, text) {
    try {
      var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast('Downloading ' + name);
    } catch (e) {
      toast('Download is blocked in this view – use Copy instead');
    }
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
      case 'customers': case 'contacts': case 'tenants': case 'subscriptions': case 'import':
      case 'sla': case 'reports': case 'dashboard': return { name: name };
      case 'settings': return { name: 'settings', sub: parts[1] === 'log' ? 'log' : 'sla' };
      default: return { name: 'dashboard' };
    }
  }
  /** Canonical navigator href of a route; record pages return '' (the last list stays highlighted). */
  function canonHref(r) {
    switch (r.name) {
      case 'tickets': return '#/tickets/' + r.sub;
      case 'team': return teamHref(r.id);
      case 'mail': return mailHref(r.sub, r.id);
      case 'customers': case 'customer': return '#/customers';
      case 'contacts': return '#/contacts';
      case 'tenants': return '#/tenants';
      case 'subscriptions': return '#/subscriptions';
      case 'import': return '#/import';
      case 'sla': return '#/sla';
      case 'settings': return '#/settings/' + r.sub;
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
      case 'contacts': return renderContacts();
      case 'tenants': return renderTenants();
      case 'subscriptions': return renderSubs();
      case 'import': return renderImport();
      case 'sla': return renderSla();
      case 'settings': return r.sub === 'log' ? renderChangeLog() : renderSettings();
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
    var all = view.querySelectorAll('[data-keep]'), el = null;
    for (var i = 0; i < all.length; i++) { if (all[i].getAttribute('data-keep') === k.key) { el = all[i]; break; } }
    if (!el) return;
    el.focus();
    try { if (k.start != null) el.setSelectionRange(k.start, k.end); } catch (e) { /* select, radio and file elements */ }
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
      state.gfilter = { customer: '', auth: '', status: '' };
      state.mstate = 'open';
      state.cdraft = null;
      state.custTab = 'contacts';
      if (r.name !== 'settings') state.sd = freshSd();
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
      { id: 'cust', title: 'Customer Administration', items: [
        { label: 'Customers', href: '#/customers', count: db.customers.length },
        { label: 'Contacts', href: '#/contacts', count: db.contacts.length },
        { label: 'Tenants', href: '#/tenants', count: db.tenants.length },
        { label: 'Subscriptions', href: '#/subscriptions', count: db.subscriptions.length },
        { label: 'Import data', href: '#/import' }
      ] },
      { id: 'sla', title: 'Service Levels', items: [{ label: 'SLA overview', href: '#/sla' }] },
      { id: 'rep', title: 'Reports', items: [{ label: 'Overview', href: '#/reports' }] },
      { id: 'settings', title: 'System Settings', items: [
        { label: 'Service levels', href: '#/settings/sla' },
        { label: 'Change log', href: '#/settings/log', count: db.settingsLog ? db.settingsLog.length : null }
      ] }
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
  function thead(cols, st, action, kind) {
    return '<tr><th class="cb"></th>' + cols.map(function (c) {
      if (!c[0]) return '<th>' + E(c[1]) + '</th>';
      var on = st.key === c[0], arrow = on ? (st.dir > 0 ? ' ▲' : ' ▼') : '';
      return '<th class="sortable' + (on ? ' sorted' : '') + '" data-action="' + action + '" data-key="' + E(c[0]) + '"' +
        (kind ? ' data-kind="' + E(kind) + '"' : '') + ' aria-sort="' + (on ? (st.dir > 0 ? 'ascending' : 'descending') : 'none') + '">' + E(c[1]) + arrow + '</th>';
    }).join('') + '</tr>';
  }
  function sortLabel(cols, st) {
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
  function sortItems(list, valOf, dir, idOf) {
    return list.map(function (x) { return { x: x, v: valOf(x) }; })
      .sort(function (a, b) {
        if (a.v < b.v) return -dir;
        if (a.v > b.v) return dir;
        return idOf(a.x) < idOf(b.x) ? -1 : 1;
      })
      .map(function (o) { return o.x; });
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
      ['My open tickets', k.mine, 'info', '#/tickets/mine'],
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
        return '<li class="mini-row" data-action="go" data-href="#/email/' + E(e.id) + '" tabindex="0">' +
          '<div class="row"><span class="strong ell">' + E(e.from.name) + '</span><span class="spacer"></span>' +
          '<span class="small muted nowrap">' + E(Desk.fmtAgo(e.receivedAt)) + '</span></div>' +
          '<div class="ell">' + E(e.subject) + '</div>' +
          '<div class="small muted">' + E(e.queue) + (e.unread ? ' · <span class="badge info">Unread</span>' : '') + '</div></li>';
      }).join('') + '</ul>' : '<div class="empty">No open emails.</div>') + '</div>';

    return pageHead('Dashboard', '<span class="spacer"></span><span class="small muted">Signed in as ' + E(agentName(state.agentId)) + ' · refreshes every 30 s</span>') +
      '<div class="tiles">' + tileHtml + '</div>' +
      '<div class="dash-grid">' + attentionCard + '<div class="stack">' + sevCard + newestCard + '</div></div>';
  }

  /* ---------- tickets: queues and lists ---------- */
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
      '<td><div class="ell">' + E(t.title) + '</div><div class="small muted ell">' + E(custName(t.customerId)) + '</div></td>' +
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
  function clearFiltersBtn() {
    return anyFilter() ? '<button class="btn sm ghost" data-action="clear-filters">Clear filters</button>' : '';
  }
  function renderTickets(sub) {
    var q = QUEUES.filter(function (x) { return x[0] === sub; })[0] ? sub : 'mine';
    var label = QUEUES.filter(function (x) { return x[0] === q; })[0][1];
    var db = Desk.db(), base = db.tickets.filter(function (t) { return queuePred(q, t); });
    var list = sortTickets(base.filter(function (t) { return passFilters(t) && lsMatch(ticketText(t)); }), now());
    var n = now();
    return listShell({
      title: 'Tickets – ' + label, shown: list.length, total: base.length, search: TICKET_SEARCH,
      filters: ticketFilterBar(null), actions: clearFiltersBtn(),
      crumb: ticketCrumb(['All'].concat(queueCrumb(q))),
      head: thead(TCOLS, state.sort, 'sort'), body: list.map(function (t) { return ticketRow(t, n); }).join(''), colspan: TCOLS.length + 1
    });
  }

  /* ---------- team queues: open tickets and open emails of one team ---------- */
  function renderTeam(team) {
    var db = Desk.db(), n = now();
    var tickets = db.tickets.filter(function (t) { return t.team === team && isOpen(t); });
    var list = sortTickets(tickets.filter(function (t) { return passFilters(t, true) && lsMatch(ticketText(t)); }), n);
    var emails = sortEmails(db.emails.filter(function (e) { return e.queue === team && isEOpen(e); }));
    return '<div class="stack">' +
      listShell({
        title: 'Team queue – ' + team, shown: list.length, total: tickets.length, search: TICKET_SEARCH,
        filters: ticketFilterBar(team), actions: clearFiltersBtn(),
        crumb: ticketCrumb(['All', 'Team = ' + team, 'State is open']),
        head: thead(TCOLS, state.sort, 'sort'), body: list.map(function (t) { return ticketRow(t, n); }).join(''), colspan: TCOLS.length + 1
      }) +
      listShell({
        title: 'Open emails – ' + team + ' queue', shown: emails.length, total: emails.length, search: null, filters: '', actions: '',
        crumb: ['Queue = ' + team, 'State is New or In progress', 'Sorted by ' + sortLabel(MCOLS, state.msort)],
        head: thead(MCOLS, state.msort, 'msort'), body: emails.map(emailRow).join(''), colspan: MCOLS.length + 1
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

  /* ---------- ticket record (form layout) ---------- */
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

    var header = '<div class="form-h"><a class="chev" href="' + E(back) + '" title="Back to list" aria-label="Back to list">‹</a>' +
      '<h1>Ticket ' + E(t.id) + '</h1>' + statusBadge(t.status) + sevChip(t.severity) +
      '<span class="spacer"></span><div class="form-acts">' +
      (mine ? '' : btn('Assign to me', 'assign-me', t.id)) +
      (isOpen(t) ? btn('Resolve', 'ticket-resolve', t.id) : btn('Reopen', 'ticket-reopen', t.id)) +
      btn('Update', 'ticket-update', t.id, 'primary') + '</div></div>';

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
      fRow('Customer', cust ? '<div>' + ref('#/customer/' + cust.id, cust.name) + ' ' + planBadge(cust.plan) + '</div>' + custInfo(cust) : ro('–')) +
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

    var covTxt = tg.cov === '24x7' ? '24x7, around the clock'
      : 'Business hours, Mon–Fri ' + pad(Desk.BUSINESS.startHour) + ':00–' + pad(Desk.BUSINESS.endHour) + ':00';
    var sla = '<section class="form-sec"><div class="form-sec-h"><h3>Service levels</h3><span class="spacer"></span>' +
      planBadge(custPlan(t.customerId)) + '<span class="small muted">Coverage: ' + E(covTxt) + '</span></div>' +
      '<div class="sla-strip">' + clockBlock('First response', s.response, tg.response) + clockBlock('Resolution', s.resolution, tg.resolution) + '</div>' +
      (paused ? '<div class="card-b"><div class="notice">Resolution clock paused while waiting on the customer.</div></div>' : '') + '</section>';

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
      '<span class="small muted">' + t.messages.length + ' messages · ' + t.history.length + ' events, newest first</span></div>' +
      '<div class="card-b stack-sm">' + composer + '</div>' +
      '<div class="thread-scroll"><div class="thread">' + thread + '</div></div></section>';

    var relEmails = Desk.db().emails.filter(function (e) { return e.ticketId === t.id; });
    var relOthers = Desk.ticketsOf(t.customerId).filter(function (x) { return x.id !== t.id; }).sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    var tab = state.relTab === 'others' ? 'others' : 'emails';
    var relBody = tab === 'emails'
      ? (relEmails.length ? '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Number</th><th>Received</th><th>From</th><th>Subject</th><th>State</th></tr></thead><tbody>' +
          relEmails.map(function (e) {
            return '<tr class="click' + (e.unread ? ' unread' : '') + '" data-action="go" data-href="#/email/' + E(e.id) + '"><td class="rec"><a href="#/email/' + E(e.id) + '">' + E(e.id) + '</a></td>' +
              '<td class="nowrap">' + E(Desk.fmtDate(e.receivedAt)) + '</td><td>' + E(e.from.name) + '</td><td>' + E(e.subject) + '</td><td>' + E(e.status) + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '<div class="empty">No emails are linked to this ticket.</div>')
      : (relOthers.length ? '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Number</th><th>Priority</th><th>Short description</th><th>State</th><th>Assigned to</th><th>Updated</th></tr></thead><tbody>' +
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

    var contactCell = contact
      ? ro(contact.name) + ' ' + authBadge(!!contact.authorized)
      : (e.customerId ? '<span class="muted">Not a registered contact</span> ' + authBadge(null) : authBadge(null));
    var left = fRow('Number', ro(e.id, 'mono')) +
      fRow('Received', ro(Desk.fmtDate(e.receivedAt) + ' (' + Desk.fmtAgo(e.receivedAt) + ')')) +
      fRow('Mailbox', ro(e.mailbox)) +
      fRow('From', '<span class="ro">' + E(e.from.name) + ' <span class="muted">&lt;' + E(e.from.address) + '&gt;</span></span>') +
      fRow('Customer', cust ? ref('#/customer/' + cust.id, cust.name) + custInfo(cust) : '<span class="muted">Unknown sender</span>') +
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

    return '<div class="record">' + header + '<div class="notices">' + notices + '</div>' + form + replies + activity + '</div>';
  }

  /* ---------- customers: list ---------- */
  function custSortVal(c, k) {
    switch (k) {
      case 'number': return parseInt(String(c.number).replace(/\D/g, ''), 10) || 0;
      case 'name': return String(c.name).toLowerCase();
      case 'plan': return Desk.PLANS.indexOf(c.plan);
      case 'country': return String(c.country || '').toLowerCase();
      case 'am': return agentName(c.accountManagerId).toLowerCase();
      case 'tenants': return Desk.tenantsOf(c.id).length;
      case 'contacts': return Desk.contactsOf(c.id).length;
      case 'subs': return Desk.subscriptionsOf(c.id).length;
      case 'open': return Desk.ticketsOf(c.id).filter(isOpen).length;
      case 'active': return c.active === false ? 0 : 1;
      default: return 0;
    }
  }
  function renderCustomers() {
    var db = Desk.db(), st = state.gsort.customers;
    var base = db.customers, list = sortItems(base.filter(function (c) {
      return lsMatch({ any: [c.number, c.name, c.country, custPlan(c.id)].join(' '), number: c.number, name: c.name, country: c.country });
    }), function (c) { return custSortVal(c, st.key); }, st.dir, function (c) { return c.number; });
    var rows = list.map(function (c) {
      var contacts = Desk.contactsOf(c.id), auth = contacts.filter(function (x) { return x.authorized; }).length;
      var open = Desk.ticketsOf(c.id).filter(isOpen).length;
      return '<tr class="click' + (c.active === false ? ' inactive' : '') + '" data-action="go" data-href="#/customer/' + E(c.id) + '">' + cbCell() +
        '<td class="rec"><a href="#/customer/' + E(c.id) + '">' + E(c.number) + '</a></td>' +
        '<td><strong>' + E(c.name) + '</strong></td><td>' + planBadge(c.plan) + '</td><td>' + E(c.country || '–') + '</td>' +
        '<td>' + E(agentName(c.accountManagerId)) + '</td><td>' + Desk.tenantsOf(c.id).length + '</td>' +
        '<td>' + contacts.length + ' / ' + auth + '</td><td>' + Desk.subscriptionsOf(c.id).length + '</td><td>' + open + '</td>' +
        '<td>' + yesNo(c.active !== false) + '</td></tr>';
    }).join('');
    return listShell({
      title: 'Customers', shown: list.length, total: base.length, search: CUST_SEARCH, filters: '',
      actions: btn('New customer', 'cust-new', null, 'primary') + '<button class="btn" data-action="exp-open" data-kind="customers">Export CSV</button>',
      crumb: ['All', 'Sorted by ' + sortLabel(CUST_COLS, st)],
      head: thead(CUST_COLS, st, 'gsort', 'customers'), body: rows, colspan: CUST_COLS.length + 1
    });
  }

  /* ---------- customer record: editable form + related lists ---------- */
  function custDraft(c) {
    c = c || {};
    return { id: c.id || '', number: c.number || nextNumber(), name: c.name || '', plan: c.plan || Desk.settings().defaultPlan,
      accountManagerId: c.accountManagerId || '', country: c.country || '', notes: c.notes || '', active: c.active !== false, error: '' };
  }
  /** Customer form controls. attr = 'data-mf' (modal) or 'data-cf' (record); returns { left, right, full } HTML rows. */
  function custFields(d, attr) {
    var rec = attr === 'data-cf', ch = rec ? 'cf' : 'mdl';
    function txt(k, extra) { return '<input type="text" ' + attr + '="' + k + '" data-keep="' + (rec ? 'cf-' : 'mf-') + k + '" value="' + E(d[k]) + '"' + (extra || '') + '>'; }
    function sel(k, pairs) { return '<select data-change="' + ch + '" ' + attr + '="' + k + '" data-keep="' + (rec ? 'cf-' : 'mf-') + k + '">' + options(pairs, d[k]) + '</select>'; }
    var amPairs = [['', 'Unassigned']].concat(Desk.db().agents.map(function (a) { return [a.id, a.name]; }));
    return {
      left: fRow('Number', txt('number', ' aria-label="Customer number"')) +
        fRow('Company name *', txt('name', ' required aria-label="Company name"')) +
        fRow('Support plan', sel('plan', Desk.PLANS.map(function (p) { return [p, p]; }))),
      right: fRow('Account manager', sel('accountManagerId', amPairs)) +
        fRow('Country', txt('country')) +
        fRow('Active', '<label class="check"><input type="checkbox" data-change="' + ch + '" ' + attr + '="active" data-keep="' + (rec ? 'cf-' : 'mf-') + 'active"' + (d.active ? ' checked' : '') + '> Customer is active</label>'),
      full: fRow('Notes', '<textarea ' + attr + '="notes" data-keep="' + (rec ? 'cf-' : 'mf-') + 'notes">' + E(d.notes) + '</textarea>', 'full')
    };
  }
  function custFromDraft(d) {
    return { id: d.id || undefined, number: String(d.number || '').trim(), name: String(d.name || '').trim(), plan: d.plan,
      accountManagerId: d.accountManagerId || null, country: String(d.country || '').trim(), notes: String(d.notes || '').trim(), active: !!d.active };
  }
  function tenantDraft(cid, t) {
    t = t || {};
    return { id: t.id || '', customerId: cid, name: t.name || '', tenantId: t.tenantId || '', primaryDomain: t.primaryDomain || '',
      domains: (t.domains || []).join('; '), relationship: t.relationship || 'CSP', notes: t.notes || '' };
  }
  function subDraft(cid, x) {
    x = x || {};
    return { id: x.id || '', customerId: cid, tenantId: x.tenantId || '', subscriptionId: x.subscriptionId || '', offerName: x.offerName || '',
      sku: x.sku || '', quantity: x.quantity != null ? x.quantity : 1, status: x.status || 'Active', billingCycle: x.billingCycle || 'Annual',
      term: x.term || '', startDate: x.startDate || '', renewalDate: x.renewalDate || '', autoRenew: x.id ? !!x.autoRenew : true };
  }
  function tenantRowActions(t) {
    return '<td class="right nowrap"><button class="btn sm ghost" data-action="tenant-edit" data-id="' + E(t.id) + '">Edit</button> ' +
      '<button class="btn sm ghost danger" data-action="tenant-remove" data-id="' + E(t.id) + '">Remove</button></td>';
  }
  function subRowActions(x) {
    return '<td class="right nowrap"><button class="btn sm ghost" data-action="sub-edit" data-id="' + E(x.id) + '">Edit</button> ' +
      '<button class="btn sm ghost danger" data-action="sub-remove" data-id="' + E(x.id) + '">Remove</button></td>';
  }
  function subCells(x, withCustomer) {
    var t = x.tenantId ? Desk.tenant(x.tenantId) : null;
    return (withCustomer ? '<td>' + ref('#/customer/' + x.customerId, custName(x.customerId)) + '</td>' : '') +
      '<td>' + E(t ? t.name : '–') + '</td><td>' + E(x.offerName) + '</td><td class="mono">' + E(x.sku || '–') + '</td>' +
      '<td class="right">' + E(x.quantity) + '</td><td>' + subBadge(x.status) + '</td><td>' + E(x.billingCycle || '–') + '</td>' +
      '<td>' + renewalCell(x) + '</td><td>' + yesNo(x.autoRenew) + '</td>';
  }
  function renderCustomer(id) {
    var c = Desk.customer(id);
    if (!c) return notFound('Customer', id, '#/customers');
    if (!state.cdraft || state.cdraft.id !== c.id) state.cdraft = custDraft(c);
    var d = state.cdraft;
    var plan = Desk.SLA_PLANS[c.plan] || Desk.SLA_PLANS[Desk.settings().defaultPlan] || {};
    var contacts = Desk.contactsOf(c.id), tenants = Desk.tenantsOf(c.id), subs = Desk.subscriptionsOf(c.id);
    var tickets = Desk.ticketsOf(c.id).slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    var emails = Desk.db().emails.filter(function (e) { return e.customerId === c.id; });
    var f = custFields(d, 'data-cf');

    var header = '<div class="form-h"><a class="chev" href="#/customers" title="Back to customers" aria-label="Back to customers">‹</a>' +
      '<h1>' + E(c.name) + '</h1>' + planBadge(c.plan) + (c.active === false ? '<span class="badge">Inactive</span>' : '') +
      '<span class="spacer"></span><div class="form-acts">' +
      btn('Delete', 'cust-delete', c.id, 'danger') +
      '<button class="btn" data-action="new-ticket" data-customer="' + E(c.id) + '">New ticket for this customer</button>' +
      btn('Update', 'cust-save', c.id, 'primary') + '</div></div>';
    var info = (d.error ? '<div class="notice bad">' + E(d.error) + '</div>' : '') +
      '<section class="form-sec"><div class="form-sec-h"><h3>Customer information</h3><span class="spacer"></span><span class="small muted">' + tenants.length + ' tenants · ' + subs.length + ' subscriptions</span></div>' +
      '<div class="form-cols"><div class="fcol">' + f.left + '</div><div class="fcol">' + f.right + '</div></div>' +
      '<div class="form-full">' + f.full + '</div></section>';

    var tabs = [
      ['contacts', 'Contacts', contacts.length], ['tenants', 'Tenants', tenants.length], ['subs', 'Subscriptions', subs.length],
      ['tickets', 'Tickets', tickets.length], ['emails', 'Emails', emails.length], ['sla', 'SLA plan', '']
    ];
    var tab = state.custTab;
    var tabHtml = '<div class="form-sec-h rel-tabs" role="tablist">' + tabs.map(function (t) {
      return '<button type="button" role="tab" class="rtab' + (tab === t[0] ? ' on' : '') + '" data-action="cust-tab" data-tab="' + t[0] + '" aria-selected="' + (tab === t[0]) + '">' +
        E(t[1]) + (t[2] !== '' ? ' (' + t[2] + ')' : '') + '</button>';
    }).join('') + '</div>';
    var body;
    if (tab === 'contacts') {
      body = '<div class="card-b row"><span class="small muted">Only authorized contacts can open tickets</span><span class="spacer"></span>' +
        '<button class="btn sm primary" data-action="add-contact" data-customer="' + E(c.id) + '">Add contact</button></div>' +
        '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Phone</th><th>Authorization</th><th></th></tr></thead><tbody>' +
        (contacts.map(function (k) {
          return '<tr><td><strong>' + E(k.name) + '</strong></td><td>' + E(k.role) + '</td><td>' + E(k.email) + '</td><td>' + E(k.phone) + '</td>' +
            '<td><button class="btn sm ghost" data-action="toggle-auth" data-id="' + E(k.id) + '" title="Click to change">' +
            (k.authorized ? '<span class="badge ok">Authorized</span>' : '<span class="badge warn">Not authorized</span>') + '</button></td>' +
            '<td class="right nowrap"><button class="btn sm ghost" data-action="edit-contact" data-id="' + E(k.id) + '" data-customer="' + E(c.id) + '">Edit</button> ' +
            '<button class="btn sm ghost danger" data-action="remove-contact" data-id="' + E(k.id) + '">Remove</button></td></tr>';
        }).join('') || '<tr><td colspan="6" class="muted">No contacts yet.</td></tr>') + '</tbody></table></div>';
    } else if (tab === 'tenants') {
      body = '<div class="card-b row"><span class="small muted">Microsoft Entra tenants of this customer</span><span class="spacer"></span>' +
        '<button class="btn sm primary" data-action="tenant-new" data-customer="' + E(c.id) + '">Add tenant</button></div>' +
        '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Tenant name</th><th>Tenant ID</th><th>Primary domain</th><th>Additional domains</th><th>Relationship</th><th>Subscriptions</th><th></th></tr></thead><tbody>' +
        (tenants.map(function (t) {
          return '<tr><td><strong>' + E(t.name) + '</strong></td><td class="mono">' + E(t.tenantId || '–') + '</td><td>' + E(t.primaryDomain || '–') + '</td>' +
            '<td class="small">' + E((t.domains || []).join(', ') || '–') + '</td><td>' + E(t.relationship) + '</td>' +
            '<td>' + subs.filter(function (x) { return x.tenantId === t.id; }).length + '</td>' + tenantRowActions(t) + '</tr>';
        }).join('') || '<tr><td colspan="7" class="muted">No tenants yet.</td></tr>') + '</tbody></table></div>';
    } else if (tab === 'subs') {
      body = '<div class="card-b row"><span class="small muted">Subscriptions (offers and licences) per tenant</span><span class="spacer"></span>' +
        '<button class="btn sm primary" data-action="sub-new" data-customer="' + E(c.id) + '">Add subscription</button></div>' +
        '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Tenant</th><th>Product / offer</th><th>SKU</th><th class="right">Quantity</th><th>Status</th><th>Billing cycle</th><th>Renewal</th><th>Auto-renew</th><th></th></tr></thead><tbody>' +
        (subs.map(function (x) { return '<tr>' + subCells(x, false) + subRowActions(x) + '</tr>'; }).join('') ||
          '<tr><td colspan="9" class="muted">No subscriptions yet.</td></tr>') + '</tbody></table></div>';
    } else if (tab === 'tickets') {
      body = '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Number</th><th>Priority</th><th>Short description</th><th>State</th><th>Assigned to</th><th>Updated</th></tr></thead><tbody>' +
        (tickets.map(function (t) {
          return '<tr class="click' + (t.unreadAgent > 0 ? ' unread' : '') + '" data-action="go" data-href="#/ticket/' + E(t.id) + '"><td class="rec"><a href="#/ticket/' + E(t.id) + '">' + E(t.id) + '</a></td>' +
            '<td>' + prioCell(t.severity) + '</td><td>' + E(t.title) + '</td><td class="nowrap">' + E(t.status) + '</td><td>' + assigneeCell(t.assigneeId) + '</td>' +
            '<td class="small muted nowrap">' + E(Desk.fmtAgo(t.updatedAt)) + '</td></tr>';
        }).join('') || '<tr><td colspan="6" class="muted">No tickets for this customer.</td></tr>') + '</tbody></table></div>';
    } else if (tab === 'emails') {
      body = '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Number</th><th>Received</th><th>From</th><th>Subject</th><th>State</th></tr></thead><tbody>' +
        (emails.map(function (e) {
          return '<tr class="click' + (e.unread ? ' unread' : '') + '" data-action="go" data-href="#/email/' + E(e.id) + '"><td class="rec"><a href="#/email/' + E(e.id) + '">' + E(e.id) + '</a></td>' +
            '<td class="nowrap">' + E(Desk.fmtDate(e.receivedAt)) + '</td><td>' + E(e.from.name) + '</td><td>' + E(e.subject) + '</td><td>' + E(e.status) + '</td></tr>';
        }).join('') || '<tr><td colspan="5" class="muted">No emails from this customer.</td></tr>') + '</tbody></table></div>';
    } else {
      body = '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Priority</th><th>First response</th><th>Resolution</th><th>Coverage</th></tr></thead><tbody>' +
        SEV.map(function (s) {
          var p = plan[s] || { response: 0, resolution: 0, cov: 'business' };
          return '<tr><td>' + sevChip(s) + ' ' + E(Desk.SEVERITIES[s].label) + '</td><td>' + E(Desk.fmtMinutes(p.response)) + '</td>' +
            '<td>' + E(Desk.fmtMinutes(p.resolution)) + '</td><td>' + E(coverageLabel(p.cov)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    var related = '<section class="form-sec related">' + tabHtml + body + '</section>';
    return '<div class="record">' + header + info + related + '</div>';
  }

  /* ---------- global lists: contacts, tenants, subscriptions ---------- */
  function listSorted(kind, list, valOf, idOf) {
    var st = state.gsort[kind];
    return sortItems(list, function (x) { return valOf(x, st.key); }, st.dir, idOf);
  }
  function renderContacts() {
    var db = Desk.db(), gf = state.gfilter;
    var base = db.contacts;
    var list = base.filter(function (k) {
      var cn = custName(k.customerId);
      if (gf.customer && k.customerId !== gf.customer) return false;
      if (gf.auth === 'yes' && !k.authorized) return false;
      if (gf.auth === 'no' && k.authorized) return false;
      return lsMatch({ any: [k.name, k.email, k.phone, k.role, cn].join(' '), name: k.name, email: k.email, customer: cn });
    });
    list = listSorted('contacts', list, function (k, key) {
      switch (key) {
        case 'name': return k.name.toLowerCase();
        case 'customer': return custName(k.customerId).toLowerCase();
        case 'email': return String(k.email).toLowerCase();
        case 'phone': return String(k.phone || '');
        case 'role': return String(k.role || '').toLowerCase();
        case 'auth': return k.authorized ? 1 : 0;
        case 'active': return k.active === false ? 0 : 1;
        default: return 0;
      }
    }, function (k) { return k.id; });
    var rows = list.map(function (k) {
      return '<tr class="click' + (k.active === false ? ' inactive' : '') + '" data-action="go" data-href="#/customer/' + E(k.customerId) + '">' + cbCell() +
        '<td><strong>' + E(k.name) + '</strong></td><td>' + ref('#/customer/' + k.customerId, custName(k.customerId)) + '</td>' +
        '<td>' + E(k.email) + '</td><td>' + E(k.phone || '–') + '</td><td>' + E(k.role || '–') + '</td><td>' + authBadge(!!k.authorized) + '</td>' +
        '<td>' + yesNo(k.active !== false) + '</td></tr>';
    }).join('');
    return listShell({
      title: 'Contacts', shown: list.length, total: base.length, search: CONTACT_SEARCH,
      filters: select('data-change="gfilter" data-f="customer" data-keep="gf-customer" aria-label="Customer"', [['', 'All customers']].concat(db.customers.map(function (c) { return [c.id, c.name]; })), gf.customer) +
        select('data-change="gfilter" data-f="auth" data-keep="gf-auth" aria-label="Authorized"', [['', 'All contacts'], ['yes', 'Authorized'], ['no', 'Not authorized']], gf.auth),
      actions: '<button class="btn" data-action="exp-open" data-kind="contacts">Export CSV</button>',
      crumb: ['All', gf.auth ? 'Authorized = ' + (gf.auth === 'yes' ? 'yes' : 'no') : 'Authorized = any', 'Sorted by ' + sortLabel(CONTACT_COLS, state.gsort.contacts)],
      head: thead(CONTACT_COLS, state.gsort.contacts, 'gsort', 'contacts'), body: rows, colspan: CONTACT_COLS.length + 1
    });
  }
  function renderTenants() {
    var db = Desk.db(), gf = state.gfilter;
    var base = db.tenants;
    var list = base.filter(function (t) {
      var cn = custName(t.customerId);
      if (gf.customer && t.customerId !== gf.customer) return false;
      return lsMatch({ any: [t.name, t.tenantId, t.primaryDomain, cn].join(' '), name: t.name, tenantId: t.tenantId, domain: t.primaryDomain, customer: cn });
    });
    list = listSorted('tenants', list, function (t, key) {
      switch (key) {
        case 'name': return t.name.toLowerCase();
        case 'customer': return custName(t.customerId).toLowerCase();
        case 'tenantId': return String(t.tenantId || '');
        case 'primaryDomain': return String(t.primaryDomain || '').toLowerCase();
        case 'relationship': return String(t.relationship || '');
        case 'subs': return db.subscriptions.filter(function (x) { return x.tenantId === t.id; }).length;
        default: return 0;
      }
    }, function (t) { return t.id; });
    var rows = list.map(function (t) {
      return '<tr class="click" data-action="go" data-href="#/customer/' + E(t.customerId) + '">' + cbCell() + '<td><strong>' + E(t.name) + '</strong></td>' +
        '<td>' + ref('#/customer/' + t.customerId, custName(t.customerId)) + '</td><td class="mono">' + E(t.tenantId || '–') + '</td>' +
        '<td>' + E(t.primaryDomain || '–') + '</td><td>' + E(t.relationship) + '</td>' +
        '<td>' + db.subscriptions.filter(function (x) { return x.tenantId === t.id; }).length + '</td></tr>';
    }).join('');
    return listShell({
      title: 'Tenants', shown: list.length, total: base.length, search: TENANT_SEARCH,
      filters: select('data-change="gfilter" data-f="customer" data-keep="gf-customer" aria-label="Customer"', [['', 'All customers']].concat(db.customers.map(function (c) { return [c.id, c.name]; })), gf.customer),
      actions: '<button class="btn" data-action="exp-open" data-kind="tenants">Export CSV</button>',
      crumb: ['All', 'Sorted by ' + sortLabel(TENANT_COLS, state.gsort.tenants)],
      head: thead(TENANT_COLS, state.gsort.tenants, 'gsort', 'tenants'), body: rows, colspan: TENANT_COLS.length + 1
    });
  }
  function renderSubs() {
    var db = Desk.db(), gf = state.gfilter;
    var base = db.subscriptions;
    var list = base.filter(function (x) {
      var cn = custName(x.customerId), t = x.tenantId ? Desk.tenant(x.tenantId) : null, tn = t ? t.name : '';
      if (gf.customer && x.customerId !== gf.customer) return false;
      if (gf.status && x.status !== gf.status) return false;
      return lsMatch({ any: [x.offerName, x.sku, tn, cn].join(' '), offer: x.offerName, sku: x.sku, tenant: tn, customer: cn });
    });
    list = listSorted('subs', list, function (x, key) {
      var t = x.tenantId ? Desk.tenant(x.tenantId) : null;
      switch (key) {
        case 'customer': return custName(x.customerId).toLowerCase();
        case 'tenant': return t ? t.name.toLowerCase() : '';
        case 'offer': return String(x.offerName).toLowerCase();
        case 'sku': return String(x.sku || '');
        case 'quantity': return Number(x.quantity) || 0;
        case 'status': return Desk.SUB_STATUSES.indexOf(x.status);
        case 'billing': return String(x.billingCycle || '');
        case 'renewal': return String(x.renewalDate || '');
        case 'auto': return x.autoRenew ? 1 : 0;
        default: return 0;
      }
    }, function (x) { return x.id; });
    var rows = list.map(function (x) {
      return '<tr class="click" data-action="go" data-href="#/customer/' + E(x.customerId) + '">' + cbCell() + subCells(x, true) + '</tr>';
    }).join('');
    return listShell({
      title: 'Subscriptions', shown: list.length, total: base.length, search: SUB_SEARCH,
      filters: select('data-change="gfilter" data-f="customer" data-keep="gf-customer" aria-label="Customer"', [['', 'All customers']].concat(db.customers.map(function (c) { return [c.id, c.name]; })), gf.customer) +
        select('data-change="gfilter" data-f="status" data-keep="gf-status" aria-label="Status"', [['', 'All statuses']].concat(Desk.SUB_STATUSES.map(function (s) { return [s, s]; })), gf.status),
      actions: '<button class="btn" data-action="exp-open" data-kind="subscriptions">Export CSV</button>',
      crumb: ['All', gf.status ? 'Status = ' + gf.status : 'Status = any', 'Sorted by ' + sortLabel(SUB_COLS, state.gsort.subs)],
      head: thead(SUB_COLS, state.gsort.subs, 'gsort', 'subs'), body: rows, colspan: SUB_COLS.length + 1
    });
  }

  /* ---------- import data: four-step wizard on one page ---------- */
  function impFresh() {
    return { step: 1, kind: 'customers', text: '', fileName: '', parsed: null, map: {}, createCustomers: false, result: null, error: '' };
  }
  function impMissing(imp) { return Desk.importer.missing(imp.kind, imp.map); }
  function delimName(d) { return d === ';' ? 'semicolon (;)' : d === '\t' ? 'tab' : 'comma (,)'; }
  function renderImport() {
    var imp = state.imp || (state.imp = impFresh());
    var schema = Desk.IMPORT_SCHEMAS[imp.kind];
    var steps = ['What do you want to import?', 'Template', 'Your file', 'Preview and import'];
    var bar = '<div class="wiz-steps" role="tablist">' + steps.map(function (s, i) {
      var n = i + 1;
      return '<button type="button" class="wiz-step' + (imp.step === n ? ' on' : '') + (imp.result && n < 4 ? ' done' : '') + '" data-action="imp-step" data-step="' + n + '">' +
        '<span class="n">' + n + '</span>' + E(s) + '</button>';
    }).join('') + '</div>';
    var body = '', nav = '';
    var next = function (n, label, disabled) {
      return '<button class="btn primary" data-action="imp-step" data-step="' + n + '"' + (disabled ? ' disabled' : '') + '>' + E(label) + '</button>';
    };
    var back = function (n) { return '<button class="btn" data-action="imp-step" data-step="' + n + '">Back</button>'; };

    if (imp.step === 1) {
      var cards = [
        ['customers', 'Customers', 'Also creates the tenant when Tenant ID or Primary domain is filled – works with the Partner Center customer list export.'],
        ['contacts', 'Contacts', 'People of a customer. Matched by email; the customer is found by number, name or the email domain.'],
        ['tenants', 'Tenants', 'Microsoft Entra tenants of existing customers, identified by Tenant ID or primary domain.'],
        ['subscriptions', 'Subscriptions', 'Works with Partner Center subscription exports and reconciliation files.']
      ];
      body = '<div class="kind-cards" role="group" aria-label="Data type">' + cards.map(function (c) {
        return '<button type="button" class="kind-card" data-action="imp-kind" data-kind="' + c[0] + '" aria-pressed="' + (imp.kind === c[0]) + '">' +
          '<strong>' + E(c[1]) + '</strong><span class="small">' + E(c[2]) + '</span></button>';
      }).join('') + '</div>' +
      '<div class="hint">Recommended order: customers → tenants → contacts → subscriptions. Later steps find the records created by earlier ones.</div>';
      nav = '<div class="wiz-nav"><span class="small muted">Selected: ' + E(schema.label) + '</span>' + next(2, 'Next: template') + '</div>';
    } else if (imp.step === 2) {
      body = '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Column</th><th>Required</th><th>Example</th><th>Notes</th></tr></thead><tbody>' +
        schema.fields.map(function (f) {
          return '<tr><td><strong>' + E(f.label) + '</strong></td><td>' + (f.required ? '<span class="badge warn">Required</span>' : '<span class="muted">–</span>') +
            '</td><td class="mono small">' + E(f.example) + '</td><td class="small">' + E(fieldHelp(f)) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="stack-xs"><div class="fl-l">Template CSV</div>' +
        '<textarea readonly class="code-area" data-template="1" aria-label="Template CSV">' + E(Desk.importer.template(imp.kind)) + '</textarea>' +
        '<div class="row wrap"><button class="btn" data-action="imp-copy-template">Copy template</button>' +
        '<button class="btn" data-action="imp-download-template">Download template</button>' +
        '<span class="small muted">Template files are also in the repository under web/templates/ (' + E(schema.file) + ').</span></div></div>';
      nav = '<div class="wiz-nav">' + back(1) + next(3, 'Next: your file') + '</div>';
    } else if (imp.step === 3) {
      var missing = impMissing(imp), p = imp.parsed;
      var used = {};
      Object.keys(imp.map).forEach(function (k) { if (imp.map[k] != null) used[imp.map[k]] = true; });
      var ignored = p ? p.headers.filter(function (h, i) { return !used[i] && h !== ''; }) : [];
      var hdrPairs = p ? [['', '— not in file —']].concat(p.headers.map(function (h, i) { return [String(i), h || '(empty header ' + (i + 1) + ')']; })) : [];
      body = '<div class="file-row"><input type="file" accept=".csv,.txt,.tsv" data-change="imp-file" aria-label="CSV file">' +
        (imp.fileName ? '<span class="small muted">Loaded ' + E(imp.fileName) + '</span>' : '') + '</div>' +
        '<div class="stack-xs"><label class="field"><span>…or paste the CSV content here</span>' +
        '<textarea class="code-area" data-imp="text" data-keep="imp-text" aria-label="CSV content">' + E(imp.text) + '</textarea></label>' +
        '<div class="row wrap"><button class="btn" data-action="imp-read">Read file</button>' +
        '<button class="link-btn" data-action="imp-sample">Load sample: Partner Center customer export</button></div></div>' +
        (imp.error ? '<div class="notice bad">' + E(imp.error) + '</div>' : '');
      if (p) {
        body += '<div class="kv"><span>Delimiter: <strong>' + E(delimName(p.delimiter)) + '</strong></span><span>Data rows: <strong>' + p.rows.length + '</strong></span>' +
          '<span>Columns in file: <strong>' + p.headers.length + '</strong></span></div>' +
          '<div class="tbl-wrap"><table class="tbl list-tbl map-tbl"><thead><tr><th>Field</th><th>Column in your file</th></tr></thead><tbody>' +
          schema.fields.map(function (f) {
            var cur = imp.map[f.key] != null ? String(imp.map[f.key]) : '';
            return '<tr><td>' + E(f.label) + (f.required ? ' <span class="badge warn">required</span>' : '') + '</td><td>' +
              select('data-change="imp-map" data-field="' + f.key + '" aria-label="Column for ' + E(f.label) + '"', hdrPairs, cur) + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<div class="small">Ignored columns: ' + (ignored.length ? '<strong>' + E(ignored.join(', ')) + '</strong>' : 'none') + '</div>' +
          (missing.length ? '<div class="notice bad">Map the required field' + (missing.length > 1 ? 's' : '') + ' first: ' + E(missing.join(', ')) + '</div>' : '<div class="notice">All required fields are mapped.</div>');
        if (imp.kind === 'tenants' || imp.kind === 'subscriptions') {
          body += '<label class="check"><input type="checkbox" data-change="imp-create"' + (imp.createCustomers ? ' checked' : '') +
            '> Create customers that do not exist yet (uses the customer name column)</label>';
        }
      }
      nav = '<div class="wiz-nav">' + back(2) + next(4, 'Next: preview', !p || missing.length > 0) + '</div>';
    } else {
      var pp = imp.parsed;
      if (!pp) {
        body = '<div class="notice warn">Read a file in step 3 first.</div>';
      } else {
        var mapped = schema.fields.filter(function (f) { return imp.map[f.key] != null; });
        var sample = Desk.importer.records(imp.kind, pp.rows.slice(0, 10), imp.map);
        var miss = impMissing(imp);
        body = '<div class="small muted">First ' + Math.min(10, pp.rows.length) + ' of ' + pp.rows.length + ' rows, mapped fields only.</div>' +
          '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Row</th>' + mapped.map(function (f) { return '<th>' + E(f.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          sample.map(function (r, i) {
            return '<tr><td>' + (i + 1) + '</td>' + mapped.map(function (f) { return '<td class="small">' + E(r[f.key] || '') + '</td>'; }).join('') + '</tr>';
          }).join('') + '</tbody></table></div>';
        if (imp.result) {
          var res = imp.result;
          body += '<div class="summary"><div><b>' + res.created + '</b><span>created</span></div><div><b>' + res.updated + '</b><span>updated</span></div>' +
            '<div><b>' + res.skipped.length + '</b><span>skipped</span></div></div>' +
            '<div class="notice">' + res.created + ' created, ' + res.updated + ' updated, ' + res.skipped.length + ' skipped.</div>';
          if (res.skipped.length) {
            body += '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Row</th><th>Reason</th></tr></thead><tbody>' +
              res.skipped.map(function (s) { return '<tr><td>' + s.row + '</td><td>' + E(s.reason) + '</td></tr>'; }).join('') + '</tbody></table></div>';
          }
          body += '<div class="row"><span class="spacer"></span><button class="btn primary" data-action="imp-again">Import another file</button></div>';
        } else {
          body += '<div class="row wrap"><span class="small muted">' + E(schema.label) + ' · ' + pp.rows.length + ' rows</span><span class="spacer"></span>' +
            '<button class="btn primary" data-action="imp-run"' + (miss.length ? ' disabled' : '') + '>Import ' + pp.rows.length + ' rows</button></div>';
          if (miss.length) body += '<div class="notice bad">Map the required field' + (miss.length > 1 ? 's' : '') + ' in step 3: ' + E(miss.join(', ')) + '</div>';
        }
      }
      nav = imp.result ? '' : '<div class="wiz-nav">' + back(3) + '</div>';
    }
    return pageHead('Import data', '<span class="spacer"></span><span class="small muted">Customers, contacts, tenants and subscriptions from CSV</span>') +
      '<div class="wiz-card">' + bar + '<div class="stack-sm">' + body + '</div>' + nav + '</div>';
  }
  function impChangeKind(kind) {
    var imp = state.imp;
    imp.kind = kind; imp.parsed = null; imp.map = {}; imp.result = null; imp.error = ''; imp.createCustomers = false;
  }
  function impRead() {
    var imp = state.imp;
    if (!String(imp.text || '').trim()) { imp.error = 'Choose a file or paste the CSV content first.'; return; }
    var p = Desk.csv.parse(imp.text);
    if (!p.headers.some(function (h) { return h !== ''; })) { imp.error = 'The file has no header row.'; imp.parsed = null; return; }
    if (!p.rows.length) { imp.error = 'The file has a header row but no data rows.'; imp.parsed = null; return; }
    imp.parsed = p; imp.map = Desk.importer.autoMap(imp.kind, p.headers); imp.result = null; imp.error = '';
  }
  function impRun() {
    var imp = state.imp;
    if (!imp.parsed || impMissing(imp).length) return;
    var recs = Desk.importer.records(imp.kind, imp.parsed.rows, imp.map);
    var res = Desk.importRecords(imp.kind, recs, { createCustomers: !!imp.createCustomers });
    imp.result = res;
    render();
  }

  /* ---------- customer / contact / tenant / subscription administration (agent GUI) ---------- */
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
    var custInfoNote = Desk.customer(f.customerId) ? '<div class="full small muted">' + custInfo(Desk.customer(f.customerId)) + '</div>' : '';
    var inner = '<div class="modal-h"><h2>New ticket</h2><span class="spacer"></span><span class="small muted">' +
        (em ? 'From email ' + E(em.id) : 'Logged on behalf of a customer') + '</span></div>' +
      '<div class="modal-b stack"><div class="form-grid">' + emailNote +
        field('Customer', ncSel('customerId', custPairs, f.customerId)) +
        field('Contact', ncSel('contactId', contactPairs, f.contactId, !contacts.length)) +
        custInfoNote +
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
  function firstContactId(cid) {
    var list = Desk.contactsOf(cid), auth = list.filter(function (c) { return c.authorized; })[0];
    return auth ? auth.id : (list[0] ? list[0].id : '');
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
    var t;
    if (f.emailId) { data.team = f.team; t = Desk.emailToTicket(f.emailId, data, agentActor()); }
    else t = Desk.createTicket(data, agentActor());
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

  /* ---------- mailbox and administration modals ---------- */
  var MDL = {
    sim: function (m) {
      var d = m.d;
      var sampleOpts = [['', '– Choose a ready-made sample –']].concat(SAMPLES.map(function (s) { return [s.id, s.label]; }));
      return '<div class="modal-h"><h2>Simulate incoming email</h2><span class="spacer"></span><span class="small">' + E(Desk.MAILBOX) + '</span></div>' +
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
      return '<div class="modal-h"><h2>Add to existing ticket</h2><span class="spacer"></span><span class="small">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack">' +
          field('Open ticket', select('data-change="mdl" data-mf="ticketId" aria-label="Open ticket"', pairs, m.d.ticketId)) +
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
      return '<div class="modal-h"><h2>Route to ' + E(q) + '</h2><span class="spacer"></span><span class="small">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack">' +
          '<div class="hint">' + E(hint) + '</div>' +
          field('Note for the team (optional)', '<textarea data-mf="note" placeholder="Why this is routed here">' + E(m.d.note) + '</textarea>') +
        '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Route to ' + E(q) + '</button></div>';
    },
    forward: function (m) {
      var e = Desk.email(m.id);
      var teams = techTeams().filter(function (x) { return !e || x !== e.queue; });
      return '<div class="modal-h"><h2>Forward to team</h2><span class="spacer"></span><span class="small">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack"><div class="form-grid">' +
          field('Team', select('data-change="mdl" data-mf="team" aria-label="Team"', teams.map(function (x) { return [x, x]; }), m.d.team), 'full') +
          field('Note for the team (optional)', '<textarea data-mf="note" placeholder="What the team should look at">' + E(m.d.note) + '</textarea>', 'full') +
        '</div></div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Forward</button></div>';
    },
    reply: function (m) {
      return '<div class="modal-h"><h2>Reply by email</h2><span class="spacer"></span><span class="small">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack">' +
          field('Reply', '<textarea data-mf="body" style="min-height:170px">' + E(m.d.body) + '</textarea>') +
          '<div class="hint">Mock – the reply is recorded on the email. Nothing is sent.</div>' +
          (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') +
        '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Record reply</button></div>';
    },
    close: function (m) {
      var reasons = ['Answered by email', 'Spam / newsletter', 'Duplicate', 'No action needed'];
      return '<div class="modal-h"><h2>Close without ticket</h2><span class="spacer"></span><span class="small">' + E(m.id) + '</span></div>' +
        '<div class="modal-b stack">' +
          field('Reason', select('data-change="mdl" data-mf="reason" aria-label="Reason"', reasons.map(function (x) { return [x, x]; }), m.d.reason)) +
          '<div class="hint">The email stays in the processed list and can be reopened later.</div>' +
        '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Close email</button></div>';
    },
    customer: function (m) {
      var f = custFields(m.d, 'data-mf');
      return '<div class="modal-h"><h2>New customer</h2><span class="spacer"></span><span class="small">Company name is required</span></div>' +
        '<div class="modal-b stack"><div class="stack-sm">' + f.left + f.right + f.full + '</div>' +
        (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') + '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Create customer</button></div>';
    },
    tenant: function (m) {
      var d = m.d;
      var rels = Desk.RELATIONSHIPS.map(function (x) { return [x, x]; });
      return '<div class="modal-h"><h2>' + (d.id ? 'Edit tenant' : 'Add tenant') + '</h2><span class="spacer"></span><span class="small">' + E(custName(d.customerId)) + '</span></div>' +
        '<div class="modal-b stack"><div class="form-grid">' +
          field('Tenant name *', '<input type="text" data-mf="name" value="' + E(d.name) + '">') +
          field('Relationship', select('data-change="mdl" data-mf="relationship" aria-label="Relationship"', rels, d.relationship)) +
          field('Tenant ID (Entra GUID)', '<input type="text" data-mf="tenantId" class="mono" value="' + E(d.tenantId) + '" placeholder="11111111-2222-3333-4444-555555555555">') +
          field('Primary domain', '<input type="text" data-mf="primaryDomain" value="' + E(d.primaryDomain) + '" placeholder="contoso.example">') +
          field('Additional domains', '<input type="text" data-mf="domains" value="' + E(d.domains) + '" placeholder="separated by ; or ,">', 'full') +
          field('Notes', '<textarea data-mf="notes">' + E(d.notes) + '</textarea>', 'full') +
        '</div>' + (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') + '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Save tenant</button></div>';
    },
    sub: function (m) {
      var d = m.d, tenants = Desk.tenantsOf(d.customerId);
      var sel = function (k, pairs) { return select('data-change="mdl" data-mf="' + k + '" aria-label="' + E(k) + '"', pairs, d[k]); };
      return '<div class="modal-h"><h2>' + (d.id ? 'Edit subscription' : 'Add subscription') + '</h2><span class="spacer"></span><span class="small">' + E(custName(d.customerId)) + '</span></div>' +
        '<div class="modal-b stack"><div class="form-grid">' +
          field('Tenant', sel('tenantId', [['', '– none –']].concat(tenants.map(function (t) { return [t.id, t.name]; })))) +
          field('Status', sel('status', Desk.SUB_STATUSES.map(function (s) { return [s, s]; }))) +
          field('Product / offer *', '<input type="text" data-mf="offerName" value="' + E(d.offerName) + '" placeholder="Microsoft 365 Business Premium">', 'full') +
          field('SKU / product ID', '<input type="text" data-mf="sku" class="mono" value="' + E(d.sku) + '">') +
          field('Quantity', '<input type="number" min="0" data-mf="quantity" value="' + E(d.quantity) + '">') +
          field('Billing cycle', sel('billingCycle', Desk.BILLING_CYCLES.map(function (b) { return [b, b]; }))) +
          field('Term', '<input type="text" data-mf="term" value="' + E(d.term) + '" placeholder="P1Y">') +
          field('Subscription ID (Microsoft GUID)', '<input type="text" data-mf="subscriptionId" class="mono" value="' + E(d.subscriptionId) + '">', 'full') +
          field('Start date', '<input type="date" data-mf="startDate" value="' + E(d.startDate) + '">') +
          field('Renewal / end date', '<input type="date" data-mf="renewalDate" value="' + E(d.renewalDate) + '">') +
          '<label class="check full"><input type="checkbox" data-change="mdl" data-mf="autoRenew"' + (d.autoRenew ? ' checked' : '') + '> Auto-renew</label>' +
        '</div>' + (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') + '</div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Save subscription</button></div>';
    },
    export: function (m) {
      var kind = m.d.kind, csv = Desk.importer.exportCsv(kind), rows = csv.split(/\r?\n/).filter(Boolean).length - 1;
      return '<div class="modal-h"><h2>Export ' + E(Desk.IMPORT_SCHEMAS[kind].label) + ' as CSV</h2><span class="spacer"></span><span class="small">' + rows + ' rows</span></div>' +
        '<div class="modal-b stack"><textarea readonly class="code-area" data-export="1" aria-label="CSV export">' + E(csv) + '</textarea>' +
        '<div class="hint">Downloads are blocked in the embedded viewer, so the file is shown here. Copy it, or download it where the browser allows downloads. The format matches the import templates.</div></div>' +
        '<div class="modal-f"><button class="btn" data-action="modal-close">Close</button><button class="btn" data-action="exp-copy">Copy to clipboard</button>' +
        '<button class="btn primary" data-action="exp-download" data-kind="' + E(kind) + '">Download .csv</button></div>';
    }
  };
  function tenantDraftFor(cid, id) { return tenantDraft(cid, id ? Desk.tenant(id) : null); }
  function openMdl(kind, id, extra) {
    var e = id ? Desk.email(id) : null, d = {};
    extra = extra || {};
    if (kind === 'sim') d = { fname: '', faddr: '', subject: '', body: '', sample: '' };
    if (kind === 'link') d = { ticketId: e && e.mentionsTicketId ? e.mentionsTicketId : '' };
    if (kind === 'route') d = { queue: extra.queue, note: '' };
    if (kind === 'forward') {
      var teams = techTeams().filter(function (x) { return !e || x !== e.queue; });
      d = { team: e && teams.indexOf(e.suggestedQueue) !== -1 ? e.suggestedQueue : (teams[0] || ''), note: '' };
    }
    if (kind === 'reply') d = { body: 'Hello ' + (e && e.from.name.indexOf('@') === -1 ? e.from.name.split(' ')[0] : '') + ',\n\n' };
    if (kind === 'close') d = { reason: 'Answered by email' };
    if (kind === 'customer') d = custDraft(null);
    if (kind === 'tenant') d = tenantDraftFor(extra.customerId, extra.tenantId);
    if (kind === 'sub') d = subDraft(extra.customerId, extra.subId ? Desk.subscription(extra.subId) : null);
    if (kind === 'export') d = { kind: extra.kind };
    if (kind === 'addplan') d = { name: '', copyFrom: Desk.PLANS[0] || '' };
    if (kind === 'delplan') d = { name: extra.name, moveTo: Desk.PLANS.filter(function (p) { return p !== extra.name; })[0] || '' };
    state.mdl = { kind: kind, id: id, d: d, error: '' };
    state.modalOpen = true;
    showModal(MDL[kind](state.mdl));
    var first = modalRoot.querySelector('[data-mf]');
    if (first && kind !== 'reply' && kind !== 'export') first.focus();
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
  function submitCustomer(d, id) {
    var data = custFromDraft(d);
    if (id) data.id = id;
    if (!data.name) return { error: 'Please enter the company name.' };
    if (!data.number) data.number = nextNumber();
    return { data: data };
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
        if (!body || /^Hello\s*,$/.test(body)) return mdlError('Write the reply first.');
        closeModal();
        Desk.replyEmail(m.id, body, agentActor());
        toast('Reply recorded (mock – no email is sent)');
        return;
      }
      case 'close':
        closeModal();
        Desk.closeEmail(m.id, d.reason, agentActor());
        return;
      case 'customer': {
        var cu = submitCustomer(d, null);
        if (cu.error) return mdlError(cu.error);
        closeModal();
        var created = Desk.saveCustomer(cu.data);
        toast('Customer ' + created.name + ' created');
        location.hash = '#/customer/' + created.id;
        return;
      }
      case 'tenant': {
        var tn = String(d.name || '').trim();
        if (!tn) return mdlError('Enter the tenant name.');
        if (!String(d.tenantId || '').trim() && !String(d.primaryDomain || '').trim()) return mdlError('Enter the tenant ID or the primary domain.');
        var doms = String(d.domains || '').split(/[;,]/).map(function (x) { return x.trim(); }).filter(Boolean);
        var rec = { customerId: d.customerId, name: tn, tenantId: String(d.tenantId || '').trim(), primaryDomain: String(d.primaryDomain || '').trim(),
          domains: doms, relationship: d.relationship, notes: String(d.notes || '').trim() };
        if (d.id) rec.id = d.id;
        closeModal();
        Desk.saveTenant(rec);
        toast('Tenant saved');
        return;
      }
      case 'sub': {
        if (!String(d.offerName || '').trim()) return mdlError('Enter the product or offer name.');
        if (!(Number(d.quantity) >= 0) || d.quantity === '') return mdlError('Enter a quantity (0 or more).');
        var sub = { customerId: d.customerId, tenantId: d.tenantId || null, subscriptionId: String(d.subscriptionId || '').trim(), offerName: String(d.offerName).trim(),
          sku: String(d.sku || '').trim(), quantity: Number(d.quantity), status: d.status, billingCycle: d.billingCycle, term: String(d.term || '').trim(),
          startDate: d.startDate || '', renewalDate: d.renewalDate || '', autoRenew: !!d.autoRenew };
        if (d.id) sub.id = d.id;
        closeModal();
        Desk.saveSubscription(sub);
        toast('Subscription saved');
        return;
      }
      case 'addplan': {
        var pn = String(d.name || '').trim();
        if (!pn) return mdlError('Enter a name for the plan.');
        var src = Desk.settings().plans[d.copyFrom];
        if (!src) return mdlError('Choose the plan to copy the targets from.');
        try { Desk.savePlan(null, pn, JSON.parse(JSON.stringify(src)), agentActor()); }
        catch (err) { return mdlError(err.message); }
        closeModal();
        toast('Plan saved');
        return;
      }
      case 'delplan': {
        try { Desk.removePlan(d.name, d.moveTo, agentActor()); }
        catch (err) { return mdlError(err.message); }
        closeModal();
        toast('Plan deleted');
        return;
      }
      default:
        closeModal();
    }
  }

  /* ---------- customer record actions ---------- */
  function saveCustomerDraft(id) {
    var d = state.cdraft;
    if (!d) return;
    var cu = submitCustomer(d, id);
    if (cu.error) { d.error = cu.error; return render(); }
    d.error = '';
    Desk.saveCustomer(cu.data);
    toast('Saved');
  }
  function deleteCustomer(id) {
    var c = Desk.customer(id);
    if (!c) return;
    Desk.confirm('Delete customer ' + c.name + '? Its contacts, tenants and subscriptions are removed. Customers with tickets or emails are deactivated instead, so the history stays intact.', 'Delete',
      function () {
        state.cdraft = null;
        var res = Desk.removeCustomer(id);
        if (res === 'removed') { toast('Customer removed'); location.hash = '#/customers'; }
        else if (res === 'deactivated') toast('Customer has tickets or emails and was deactivated instead');
        render();
      });
  }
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

  /* ---------- export and copy helpers ---------- */
  function showExport(kind) { openMdl('export', null, { kind: kind }); }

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
    while (toastRoot.children.length >= 4) toastRoot.removeChild(toastRoot.firstChild);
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
      state.imp = null;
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
      case 'gsort': {
        var gk = el.getAttribute('data-kind'), gkey = el.getAttribute('data-key');
        var cur = state.gsort[gk];
        state.gsort[gk] = cur.key === gkey ? { key: gkey, dir: -cur.dir } : { key: gkey, dir: 1 };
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
      case 'cust-tab':
        state.custTab = el.getAttribute('data-tab');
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
      case 'cust-new':
        openMdl('customer', null);
        break;
      case 'cust-save':
        saveCustomerDraft(id);
        break;
      case 'cust-delete':
        deleteCustomer(id);
        break;
      case 'tenant-new':
        openMdl('tenant', null, { customerId: el.getAttribute('data-customer') });
        break;
      case 'tenant-edit':
        openMdl('tenant', null, { tenantId: id, customerId: Desk.tenant(id) ? Desk.tenant(id).customerId : '' });
        break;
      case 'tenant-remove': {
        var tr = Desk.tenant(id);
        if (tr) Desk.confirm('Remove tenant ' + tr.name + '? Its subscriptions stay on the customer without a tenant.', 'Remove tenant', function () { Desk.removeTenant(id); });
        break;
      }
      case 'sub-new':
        openMdl('sub', null, { customerId: el.getAttribute('data-customer') });
        break;
      case 'sub-edit': {
        var se = Desk.subscription(id);
        if (se) openMdl('sub', null, { customerId: se.customerId, subId: id });
        break;
      }
      case 'sub-remove': {
        var sr = Desk.subscription(id);
        if (sr) Desk.confirm('Remove subscription ' + sr.offerName + '?', 'Remove subscription', function () { Desk.removeSubscription(id); });
        break;
      }
      case 'exp-open':
        showExport(el.getAttribute('data-kind'));
        break;
      case 'exp-copy': {
        var ta = modalRoot.querySelector('[data-export]');
        copyText(ta ? ta.value : '', ta);
        break;
      }
      case 'exp-download':
        downloadText(el.getAttribute('data-kind') + '.csv', Desk.importer.exportCsv(el.getAttribute('data-kind')));
        break;
      case 'imp-step': {
        var n = parseInt(el.getAttribute('data-step'), 10);
        if (state.imp) state.imp.step = n;
        render();
        break;
      }
      case 'imp-kind':
        impChangeKind(el.getAttribute('data-kind'));
        render();
        break;
      case 'imp-copy-template': {
        var tt = view.querySelector('[data-template]');
        copyText(tt ? tt.value : Desk.importer.template(state.imp.kind), tt);
        break;
      }
      case 'imp-download-template':
        downloadText(Desk.IMPORT_SCHEMAS[state.imp.kind].file, Desk.importer.template(state.imp.kind));
        break;
      case 'imp-sample':
        state.imp.text = PARTNER_SAMPLE;
        state.imp.error = '';
        render();
        break;
      case 'imp-read':
        impRead();
        render();
        break;
      case 'imp-run':
        impRun();
        break;
      case 'imp-again':
        state.imp = impFresh();
        render();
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
      case 'sd-plan-save':
        sdPlanSave(el.getAttribute('data-plan'));
        break;
      case 'sd-plan-delete':
        sdPlanDelete(el.getAttribute('data-plan'));
        break;
      case 'sd-plan-add':
        openMdl('addplan', null);
        break;
      case 'sd-def-save':
        sdSaveSettings(defDraft(), { defaultPlan: defDraft().plan }, 'Default plan saved', function () { state.sd.def = null; });
        break;
      case 'sd-sev-save': {
        var sevRows = sevDraft().rows, sevPatch = {};
        SEVS.forEach(function (s) { sevPatch[s] = { label: sevRows[s].label, desc: sevRows[s].desc }; });
        sdSaveSettings(sevDraft(), { severities: sevPatch }, 'Severity names saved', function () { state.sd.sev = null; });
        break;
      }
      case 'sd-bus-save': {
        var bz = busDraft();
        sdSaveSettings(bz, { business: { startHour: Number(bz.start), endHour: Number(bz.end), days: bz.days.slice() } },
          'Business hours saved', function () { state.sd.bus = null; });
        break;
      }
      case 'sd-clock-save': {
        var ck = clockDraft();
        sdSaveSettings(ck, { warnAt: Number(ck.warn) / 100, pauseStatuses: ck.pause.slice() }, 'Clock settings saved', function () { state.sd.clock = null; });
        break;
      }
      case 'sd-reset':
        Desk.confirm('Reset all service-level settings to the delivered values? Plans, severity names, business hours and clock settings go back to the original values.', 'Reset',
          function () {
            try {
              Desk.resetSlaSettings(agentActor());
              state.sd = freshSd();
              toast('Service-level settings reset to the delivered values');
            } catch (err) { state.sd.resetErr = err.message; }
            render();
          });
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
  function fieldValue(el) { return el.type === 'checkbox' ? el.checked : el.value; }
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
      case 'gfilter':
        state.gfilter[el.getAttribute('data-f')] = el.value;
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
        if (state.mdl) state.mdl.d[el.getAttribute('data-mf')] = fieldValue(el);
        break;
      case 'cf':
        if (state.cdraft) state.cdraft[el.getAttribute('data-cf')] = fieldValue(el);
        break;
      case 'sample':
        applySample(el.value);
        break;
      case 'imp-file': {
        var f = el.files && el.files[0];
        if (!f) break;
        var reader = new FileReader();
        reader.onload = function () {
          if (!state.imp) state.imp = impFresh();
          state.imp.text = String(reader.result || '');
          state.imp.fileName = f.name;
          state.imp.error = '';
          render();
        };
        reader.onerror = function () { if (state.imp) state.imp.error = 'The file could not be read.'; render(); };
        reader.readAsText(f);
        break;
      }
      case 'imp-map': {
        var fk = el.getAttribute('data-field');
        if (el.value === '') delete state.imp.map[fk]; else state.imp.map[fk] = parseInt(el.value, 10);
        state.imp.result = null;
        render();
        break;
      }
      case 'sd-unit':
        sdUnitChange(el);
        break;
      case 'sd-cov':
        sdCovChange(el);
        break;
      case 'sd-def':
        defDraft().plan = el.value;
        break;
      case 'sd-bus-start':
        busDraft().start = el.value;
        break;
      case 'sd-bus-end':
        busDraft().end = el.value;
        break;
      case 'sd-bus-day': {
        var dayNo = parseInt(el.getAttribute('data-day'), 10), bd = busDraft();
        if (el.checked) { if (bd.days.indexOf(dayNo) === -1) bd.days.push(dayNo); }
        else bd.days = bd.days.filter(function (x) { return x !== dayNo; });
        break;
      }
      case 'sd-pause': {
        var pst = el.getAttribute('data-val'), cd = clockDraft();
        if (el.checked) { if (cd.pause.indexOf(pst) === -1) cd.pause.push(pst); }
        else cd.pause = cd.pause.filter(function (x) { return x !== pst; });
        break;
      }
      case 'imp-create':
        state.imp.createCustomers = el.checked;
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
    if (el.hasAttribute('data-sd')) { sdInput(el); return; }
    if (el.getAttribute('data-imp') === 'text') { if (state.imp) state.imp.text = el.value; return; }
    if (el.hasAttribute('data-lsearch')) {
      state.ls.q = el.value;
      render();
      return;
    }
    if (el.tagName === 'SELECT' || el.type === 'checkbox') return; // selects and checkboxes use change
    if (el.hasAttribute('data-mf') && state.mdl) { state.mdl.d[el.getAttribute('data-mf')] = el.value; return; }
    if (el.hasAttribute('data-cf') && state.cdraft) { state.cdraft[el.getAttribute('data-cf')] = el.value; return; }
    if (el.hasAttribute('data-nc') && state.nc) { state.nc[el.getAttribute('data-nc')] = el.value; return; }
    if (el.hasAttribute('data-cm') && state.cm) { state.cm[el.getAttribute('data-cm')] = el.value; }
  }
  function onKey(e) {
    if (e.key === 'Escape' && state.modalOpen) closeModal();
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
  function showModal(inner) {
    modalRoot.innerHTML = '<div class="modal-back"><div class="modal' + (/modal-wide/.test(inner) ? ' modal-wide' : '') + '" role="dialog" aria-modal="true">' + inner + '</div></div>';
  }

  /* ---------- service levels (Settings, worker side only) ----------
   * Edits live in state.sd so a live re-render (other tab, 30 s timer) does not wipe them.
   * A section draft is dropped after its save succeeds; a failed save keeps the input and shows the store's message.
   */
  var SEVS = ['A', 'B', 'C', 'D'];
  var DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];          // Monday first
  var PAUSE_OPTIONS = ['Open', 'Waiting on customer', 'Waiting on Microsoft'];
  function freshSd() { return { plans: {}, def: null, sev: null, bus: null, clock: null, resetErr: '' }; }
  function fieldHelp(f) {
    if (f.key === 'plan') return 'Plan name, one of: ' + Desk.PLANS.join(', ') + '. Default: ' + Desk.settings().defaultPlan + '.';
    return f.help || '';
  }
  function bdMinutes() { return (Desk.BUSINESS.endHour - Desk.BUSINESS.startHour) * 60; }
  function unitFactor(u) { return u === 'bd' ? bdMinutes() : u === 'h' ? 60 : 1; }
  /** Largest unit that divides the minutes evenly; business days only for business-hours coverage. */
  function pickUnit(mins, cov) {
    var bd = bdMinutes();
    if (cov !== '24x7' && bd > 0 && mins > 0 && mins % bd === 0) return { v: mins / bd, u: 'bd' };
    if (mins > 0 && mins % 60 === 0) return { v: mins / 60, u: 'h' };
    return { v: mins, u: 'min' };
  }
  function toMinutes(v, u, cov) {
    var n = parseFloat(v);
    if (isNaN(n) || (u === 'bd' && cov === '24x7')) return NaN;
    return Math.round(n * unitFactor(u));
  }
  function numText(x) { return String(Math.round(x * 100) / 100); }
  function unitPairs(cov) {
    var p = [['min', 'minutes'], ['h', 'hours']];
    if (cov !== '24x7') p.push(['bd', 'business days']);
    return p;
  }
  function keyFor(plan, f, s) { return 'sp|' + plan + '|' + f + '|' + (s || ''); }
  function sdErr(msg) { return msg ? '<div class="notice bad">' + E(msg) + '</div>' : ''; }
  function section(title, body, head) {
    return '<section class="card set-sec"><div class="card-h"><h3>' + E(title) + '</h3><span class="spacer"></span>' + (head || '') +
      '</div><div class="card-b stack">' + body + '</div></section>';
  }
  function saveRow(action, label) {
    return '<div class="row"><span class="spacer"></span><button class="btn primary" data-action="' + action + '">' + E(label) + '</button></div>';
  }
  function cardBox(title, body) {
    return '<div class="card"><div class="card-h"><h3>' + E(title) + '</h3></div><div class="card-b">' + body + '</div></div>';
  }

  function planDraft(name) {
    var sd = state.sd;
    if (!sd.plans[name]) {
      var p = Desk.settings().plans[name];
      if (!p) return null;
      var rows = {};
      SEVS.forEach(function (s) {
        var t = p[s], cov = t.cov === '24x7' ? '24x7' : 'business', r = pickUnit(t.response, cov), q = pickUnit(t.resolution, cov);
        rows[s] = { rv: numText(r.v), ru: r.u, sv: numText(q.v), su: q.u, cov: cov };
      });
      sd.plans[name] = { name: name, rows: rows, err: '' };
    }
    return sd.plans[name];
  }
  function sevDraft() {
    if (!state.sd.sev) {
      var rows = {};
      SEVS.forEach(function (s) { rows[s] = { label: Desk.SEVERITIES[s].label, desc: Desk.SEVERITIES[s].desc || '' }; });
      state.sd.sev = { rows: rows, err: '' };
    }
    return state.sd.sev;
  }
  function busDraft() {
    if (!state.sd.bus) state.sd.bus = { start: String(Desk.BUSINESS.startHour), end: String(Desk.BUSINESS.endHour), days: Desk.BUSINESS.days.slice(), err: '' };
    return state.sd.bus;
  }
  function clockDraft() {
    if (!state.sd.clock) state.sd.clock = { warn: String(Math.round(Desk.WARN_AT * 100)), pause: Desk.PAUSE_STATUSES.slice(), err: '' };
    return state.sd.clock;
  }
  function defDraft() {
    if (!state.sd.def) state.sd.def = { plan: Desk.settings().defaultPlan, err: '' };
    return state.sd.def;
  }

  function sdInput(el) {
    var f = el.getAttribute('data-sd'), sev = el.getAttribute('data-sev');
    if (f === 'name') {
      var nd = planDraft(el.getAttribute('data-plan'));
      if (nd) nd.name = el.value;
    } else if (f === 'resp' || f === 'res') {
      var pd = planDraft(el.getAttribute('data-plan'));
      if (pd && pd.rows[sev]) { if (f === 'resp') pd.rows[sev].rv = el.value; else pd.rows[sev].sv = el.value; }
    } else if (f === 'sevlabel') sevDraft().rows[sev].label = el.value;
    else if (f === 'sevdesc') sevDraft().rows[sev].desc = el.value;
    else if (f === 'warn') clockDraft().warn = el.value;
  }
  /** Changing the unit keeps the duration: the number is converted into the new unit. */
  function sdUnitChange(el) {
    var d = planDraft(el.getAttribute('data-plan')), r = d && d.rows[el.getAttribute('data-sev')];
    if (!r) return;
    var res = el.getAttribute('data-sd') === 'res', vk = res ? 'sv' : 'rv', uk = res ? 'su' : 'ru';
    var mins = toMinutes(r[vk], r[uk], r.cov);
    if (!isNaN(mins)) r[vk] = numText(mins / unitFactor(el.value));
    r[uk] = el.value;
    d.err = '';
    render();
  }
  function sdCovChange(el) {
    var d = planDraft(el.getAttribute('data-plan')), r = d && d.rows[el.getAttribute('data-sev')];
    if (!r) return;
    var cov = el.value === '24x7' ? '24x7' : 'business';
    var rm = toMinutes(r.rv, r.ru, r.cov), sm = toMinutes(r.sv, r.su, r.cov);
    r.cov = cov;
    if (!isNaN(rm)) { var a = pickUnit(rm, cov); r.rv = numText(a.v); r.ru = a.u; }
    if (!isNaN(sm)) { var b = pickUnit(sm, cov); r.sv = numText(b.v); r.su = b.u; }
    if (cov === '24x7') { if (r.ru === 'bd') r.ru = 'h'; if (r.su === 'bd') r.su = 'h'; }
    d.err = '';
    render();
  }
  function sdSaveSettings(draft, patch, okMsg, onOk) {
    try {
      Desk.saveSlaSettings(patch, agentActor());
      draft.err = '';
      onOk();
      toast(okMsg);
    } catch (err) { draft.err = err.message; }
    render();
  }
  function sdPlanSave(oldName) {
    var d = planDraft(oldName);
    if (!d) return;
    var targets = {};
    SEVS.forEach(function (s) {
      var r = d.rows[s];
      targets[s] = { response: toMinutes(r.rv, r.ru, r.cov), resolution: toMinutes(r.sv, r.su, r.cov), cov: r.cov };
    });
    try {
      Desk.savePlan(oldName, d.name, targets, agentActor());
      delete state.sd.plans[oldName];
      toast('Plan saved');
    } catch (err) { d.err = err.message; }
    render();
  }
  function sdPlanDelete(name) {
    if (Desk.customersOnPlan(name).length) { openMdl('delplan', null, { name: name }); return; }
    Desk.confirm('Delete the plan "' + name + '"? No customer uses it.', 'Delete plan', function () {
      try { Desk.removePlan(name, null, agentActor()); toast('Plan deleted'); }
      catch (err) { if (state.sd.plans[name]) state.sd.plans[name].err = err.message; }
      render();
    });
  }

  function timeCell(plan, s, f, label, val, unit, cov) {
    var P = E(plan);
    return '<span class="pair"><input type="number" min="0" step="any" data-sd="' + f + '" data-plan="' + P + '" data-sev="' + s +
      '" data-keep="' + E(keyFor(plan, f, s)) + '" value="' + E(val) + '" aria-label="' + E(label) + ' for severity ' + s + '">' +
      select('data-change="sd-unit" data-sd="' + f + '" data-plan="' + P + '" data-sev="' + s + '" aria-label="' + E(label) + ' unit for severity ' + s + '"',
        unitPairs(cov), unit) + '</span>';
  }
  function planCard(name) {
    var d = planDraft(name), used = Desk.customersOnPlan(name), P = E(name);
    var rows = SEVS.map(function (s) {
      var r = d.rows[s], sev = Desk.SEVERITIES[s];
      return '<tr><td><span class="row"><span class="sev ' + s + '">' + s + '</span><span>' + E(sev.label) + '</span></span></td>' +
        '<td>' + timeCell(name, s, 'resp', 'First response', r.rv, r.ru, r.cov) + '</td>' +
        '<td>' + timeCell(name, s, 'res', 'Resolution', r.sv, r.su, r.cov) + '</td>' +
        '<td>' + select('data-change="sd-cov" data-plan="' + P + '" data-sev="' + s + '" data-keep="' + E(keyFor(name, 'cov', s)) +
          '" aria-label="Coverage for severity ' + s + '"', [['business', 'Business hours'], ['24x7', '24x7']], r.cov) + '</td></tr>';
    }).join('');
    var usedTxt = used.length ? used.map(function (c) { return ref('#/customer/' + c.id, c.name); }).join(', ') : 'no customer';
    return '<div class="plan-box">' +
      '<div class="plan-h"><strong>' + E(name) + '</strong></div>' +
      '<label class="field"><span>Plan name</span><input type="text" data-sd="name" data-plan="' + P + '" data-keep="' + E(keyFor(name, 'name', '')) +
        '" value="' + E(d.name) + '" aria-label="Plan name"></label>' +
      '<div class="tbl-wrap"><table class="tbl list-tbl sla-edit"><thead><tr><th>Severity</th><th>First response</th><th>Resolution</th><th>Coverage</th></tr></thead><tbody>' +
        rows + '</tbody></table></div>' +
      sdErr(d.err) +
      '<div class="small muted">Used by ' + used.length + (used.length === 1 ? ' customer' : ' customers') + ': ' + usedTxt + '</div>' +
      '<div class="row wrap"><button class="btn primary" data-action="sd-plan-save" data-plan="' + P + '">Save plan</button><span class="spacer"></span>' +
        '<button class="btn danger" data-action="sd-plan-delete" data-plan="' + P + '">Delete plan</button></div>' +
    '</div>';
  }
  function plansCard() {
    var dd = defDraft();
    var top = '<div class="row wrap"><label class="field"><span>Default plan for new customers</span>' +
      select('data-change="sd-def" data-keep="sd|def" aria-label="Default plan for new customers"', Desk.PLANS.map(function (p) { return [p, p]; }), dd.plan) +
      '</label><button class="btn" data-action="sd-def-save">Save default</button></div>' + sdErr(dd.err);
    return section('Service plans', top + Desk.PLANS.map(planCard).join(''), '<button class="btn sm primary" data-action="sd-plan-add">Add plan</button>');
  }
  function severityCard() {
    var sv = sevDraft();
    var rows = SEVS.map(function (s) {
      var r = sv.rows[s];
      return '<tr><td><span class="sev ' + s + '">' + s + '</span></td>' +
        '<td><input type="text" data-sd="sevlabel" data-sev="' + s + '" data-keep="sv|label|' + s + '" value="' + E(r.label) + '" aria-label="Name for severity ' + s + '"></td>' +
        '<td><textarea data-sd="sevdesc" data-sev="' + s + '" data-keep="sv|desc|' + s + '" rows="2" aria-label="Description for severity ' + s + '">' + E(r.desc) + '</textarea></td></tr>';
    }).join('');
    return section('Severity names', '<div class="tbl-wrap"><table class="tbl list-tbl"><thead><tr><th>Severity</th><th>Name</th><th>Description</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' + sdErr(sv.err) + saveRow('sd-sev-save', 'Save names'));
  }
  function businessCard() {
    var b = busDraft(), startPairs = [], endPairs = [];
    for (var h = 0; h <= 24; h++) {
      if (h <= 23) startPairs.push([String(h), pad(h) + ':00']);
      if (h >= 1) endPairs.push([String(h), pad(h) + ':00']);
    }
    var days = DAY_ORDER.map(function (d) {
      return '<label class="check"><input type="checkbox" data-change="sd-bus-day" data-day="' + d + '" data-keep="bz|day|' + d + '"' +
        (b.days.indexOf(d) !== -1 ? ' checked' : '') + '> ' + E(DAYN[d]) + '</label>';
    }).join('');
    return section('Business hours', '<div class="row wrap">' +
      '<label class="field"><span>Start of business day</span>' + select('data-change="sd-bus-start" data-keep="bz|start" aria-label="Start of business day"', startPairs, b.start) + '</label>' +
      '<label class="field"><span>End of business day</span>' + select('data-change="sd-bus-end" data-keep="bz|end" aria-label="End of business day"', endPairs, b.end) + '</label></div>' +
      '<div class="stack-xs"><span class="small muted">Business days</span><div class="row wrap">' + days + '</div></div>' +
      '<div class="hint">Changing business hours recalculates all open business-hours clocks immediately.</div>' +
      sdErr(b.err) + saveRow('sd-bus-save', 'Save business hours'));
  }
  function clockCard() {
    var c = clockDraft();
    var pauses = PAUSE_OPTIONS.map(function (st) {
      return '<label class="check"><input type="checkbox" data-change="sd-pause" data-val="' + E(st) + '" data-keep="ck|pause|' + E(st) + '"' +
        (c.pause.indexOf(st) !== -1 ? ' checked' : '') + '> ' + E(st) + '</label>';
    }).join('');
    return section('Clock behaviour', '<label class="field"><span>Warning threshold (%)</span>' +
      '<input type="number" min="50" max="95" step="1" data-sd="warn" data-keep="ck|warn" value="' + E(c.warn) + '" aria-label="Warning threshold in percent"></label>' +
      '<div class="hint">The SLA turns to \'at risk\' when this share of the time is used</div>' +
      '<div class="stack-xs"><span class="small muted">Statuses that pause the resolution clock</span><div class="row wrap">' + pauses + '</div></div>' +
      sdErr(c.err) + saveRow('sd-clock-save', 'Save clock settings'));
  }
  function resetCard() {
    return section('Reset', '<div class="hint">Restores the delivered plans, severity names, business hours and clock settings. Customers on a plan that no longer exists move to the default plan. Unsaved edits on this page are discarded.</div>' +
      sdErr(state.sd.resetErr) + '<div class="row"><button class="btn danger" data-action="sd-reset">Reset to delivered values</button></div>');
  }
  function settingsTabs(on) {
    return '<nav class="settings-tabs" aria-label="Settings">' +
      '<a class="rtab' + (on === 'sla' ? ' on' : '') + '" href="#/settings/sla"' + (on === 'sla' ? ' aria-current="page"' : '') + '>Service levels</a>' +
      '<a class="rtab' + (on === 'log' ? ' on' : '') + '" href="#/settings/log"' + (on === 'log' ? ' aria-current="page"' : '') + '>Change log</a></nav>';
  }
  function renderSettings() {
    return '<div class="stack">' +
      pageHead('Service levels', '<span class="spacer"></span><span class="small muted">System Settings &gt; Service levels</span>') +
      settingsTabs('sla') +
      '<div class="notice">These settings apply to all customers and are visible to customers in read-only form in the portal. Only service desk staff can change them.</div>' +
      plansCard() + severityCard() + businessCard() + clockCard() + resetCard() +
    '</div>';
  }
  function renderChangeLog() {
    var log = Desk.settingsLog();
    var rows = log.map(function (x) {
      return '<tr><td class="nowrap">' + E(Desk.fmtDate(x.at)) + '</td><td>' + E(agentName(x.actorId)) + '</td><td>' + E(x.text) + '</td></tr>';
    }).join('');
    return '<div class="stack">' +
      pageHead('Service levels', '<span class="spacer"></span><span class="small muted">System Settings &gt; Change log</span>') +
      settingsTabs('log') +
      listShell({ title: 'Change log – service levels', shown: log.length, total: log.length, search: null, filters: '', actions: '',
        crumb: ['System Settings', 'Service levels', 'Newest first'], head: '<tr><th>When</th><th>Who</th><th>Change</th></tr>', body: rows, colspan: 3 }) +
    '</div>';
  }
  function bizText() {
    var b = Desk.BUSINESS, days = b.days.slice().sort(function (x, y) { return DAY_ORDER.indexOf(x) - DAY_ORDER.indexOf(y); });
    return days.map(function (d) { return DAYN[d]; }).join(', ') + ' ' + pad(b.startHour) + ':00–' + pad(b.endHour) + ':00';
  }
  /** Read-only SLA matrix; the editable version lives in Settings. */
  function renderSla() {
    var st = Desk.settings(), plans = Desk.PLANS;
    var rows = SEVS.map(function (s) {
      return '<tr><td><span class="row"><span class="sev ' + s + '">' + s + '</span><span>' + E(Desk.SEVERITIES[s].label) + '</span></span></td>' +
        plans.map(function (p) {
          var t = st.plans[p][s];
          return '<td><div>Response <strong>' + E(Desk.fmtMinutes(t.response)) + '</strong></div>' +
            '<div>Resolution <strong>' + E(Desk.fmtMinutes(t.resolution)) + '</strong></div>' +
            '<div class="small muted">' + E(coverageLabel(t.cov)) + '</div></td>';
        }).join('') + '</tr>';
    }).join('');
    var head = '<tr><th>Priority</th>' + plans.map(function (p) {
      return '<th>' + E(p) + ' · ' + Desk.customersOnPlan(p).length + ' customers</th>';
    }).join('') + '</tr>';
    return '<div class="stack">' +
      pageHead('SLA overview', '<span class="spacer"></span><a class="btn primary" href="#/settings/sla">Edit in Settings</a>') +
      '<div class="notice">Read-only overview of the service level plans. Business hours: ' + E(bizText()) +
        '. The clock turns at risk at ' + Math.round(Desk.WARN_AT * 100) + '% of the time used.</div>' +
      '<section class="list"><div class="tbl-wrap"><table class="tbl list-tbl"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div></section>' +
    '</div>';
  }
  function renderReports() {
    var db = Desk.db();
    var queues = db.teams.concat(Desk.BUSINESS_QUEUES.filter(function (q) { return db.teams.indexOf(q) === -1; }));
    var qRows = queues.map(function (q) { return { label: q, value: db.emails.filter(function (e) { return e.queue === q; }).length }; });
    var sRows = Desk.EMAIL_STATUSES.map(function (s) { return { label: s, value: db.emails.filter(function (e) { return e.status === s; }).length }; });
    var tRows = Desk.STATUSES.map(function (s) { return { label: s, value: db.tickets.filter(function (t) { return t.status === s; }).length }; });
    return '<div class="stack">' +
      pageHead('Reports – Overview', '<span class="spacer"></span><span class="small muted">Counts of all records</span>') +
      '<div class="grid-2">' + cardBox('Emails by queue', hbars(qRows)) + cardBox('Emails by status', hbars(sRows)) + '</div>' +
      cardBox('Tickets by state', hbars(tRows)) +
    '</div>';
  }

  MDL.addplan = function (m) {
    var d = m.d;
    return '<div class="modal-h"><h2>Add plan</h2><span class="spacer"></span><span class="small">Service level plan</span></div>' +
      '<div class="modal-b stack"><div class="form-grid">' +
        field('Plan name *', '<input type="text" data-mf="name" value="' + E(d.name) + '" placeholder="e.g. Gold">', 'full') +
        field('Copy targets from', select('data-change="mdl" data-mf="copyFrom" aria-label="Copy targets from"', Desk.PLANS.map(function (p) { return [p, p]; }), d.copyFrom), 'full') +
      '</div><div class="hint">The new plan starts with the response and resolution targets of the selected plan. Adjust them and save the plan afterwards.</div>' +
      (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') + '</div>' +
      '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn primary" data-action="mdl-submit">Add plan</button></div>';
  };
  MDL.delplan = function (m) {
    var d = m.d, users = Desk.customersOnPlan(d.name);
    var others = Desk.PLANS.filter(function (p) { return p !== d.name; }).map(function (p) { return [p, p]; });
    return '<div class="modal-h"><h2>Delete plan ' + E(d.name) + '</h2></div>' +
      '<div class="modal-b stack"><div class="notice warn">' + users.length + (users.length === 1 ? ' customer uses' : ' customers use') +
        ' this plan: ' + E(users.map(function (c) { return c.name; }).join(', ')) + '. Choose the plan they should move to.</div>' +
      field('Move customers to', select('data-change="mdl" data-mf="moveTo" aria-label="Move customers to"', others, d.moveTo)) +
      (m.error ? '<div class="notice bad">' + E(m.error) + '</div>' : '') + '</div>' +
      '<div class="modal-f"><button class="btn" data-action="modal-close">Cancel</button><button class="btn danger" data-action="mdl-submit">Delete plan</button></div>';
  };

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
