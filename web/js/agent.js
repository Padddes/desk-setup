/* Northwind Service Desk – worker (agent) GUI.
 * Plain browser JS. Uses the global Desk (store.js) and Desk.catalog (catalog.js).
 * Every piece of user-provided text goes through E() (Desk.escape) before it reaches innerHTML.
 * Interaction uses event delegation on data-action / data-change / data-input attributes.
 */
(function () {
  'use strict';

  var Desk = window.Desk;
  var SEV = ['A', 'B', 'C', 'D'];
  var RANK = { breached: 0, warning: 1, ok: 2, paused: 3, met: 4 };
  var STATE_LABEL = { breached: 'Breached', warning: 'At risk', ok: 'On track', paused: 'Paused', met: 'Met' };
  var STATUS_CLS = { 'New': 'brand', 'Open': 'info', 'Waiting on customer': 'warn', 'Waiting on Microsoft': '', 'Resolved': 'ok', 'Closed': '' };
  var NAV_OF = { dashboard: 'dashboard', tickets: 'tickets', ticket: 'tickets', customers: 'customers', customer: 'customers', sla: 'sla', reports: 'reports' };
  var DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var QUEUES = [
    ['mine', 'My tickets'], ['unassigned', 'Unassigned'], ['open', 'All open'],
    ['waiting-customer', 'Waiting on customer'], ['waiting-ms', 'Waiting on Microsoft'],
    ['resolved', 'Resolved / Closed'], ['all', 'All']
  ];
  var COLS = [
    ['unread', 'Unread'], ['id', 'ID'], ['sev', 'Sev'], ['title', 'Title / customer'], ['product', 'Product'],
    ['status', 'Status'], ['assignee', 'Assignee'], ['resp', 'Response SLA'], ['resol', 'Resolution SLA'], ['updated', 'Updated']
  ];
  var CANNED = [
    ['Investigating', 'Thanks for your patience. We are investigating this and will update you shortly.'],
    ['Need logs', 'Could you please send us the logs, screenshots or the exact error message? This will help us narrow down the cause.'],
    ['Escalated to MS', 'We have escalated this case to Microsoft Support. We will share the Microsoft case number as soon as it is confirmed.'],
    ['Confirm resolved', 'Could you please confirm whether the issue is resolved on your side? We will close the ticket once we hear from you.']
  ];

  var view = document.getElementById('view');
  var modalRoot = document.getElementById('modal-root');
  var toastRoot = document.getElementById('toasts');
  var gs = document.getElementById('gsearch');
  var gres = document.getElementById('gsearch-res');
  var agentSwitch = document.getElementById('agent-switch');

  var state = {
    agentId: null,
    queue: 'mine',
    filters: { sev: '', customer: '', team: '', category: '' },
    sort: { key: 'sla', dir: 1 },
    composer: { tid: null, text: '', internal: false, waiting: false },
    nc: null,            // new-ticket modal form
    cm: null,            // contact modal form
    modalOpen: false,
    pendingRender: false,
    suppressToasts: false,
    prev: null           // snapshot used to detect changes made in other tabs
  };

  /* ---------- small helpers ---------- */
  function E(s) { return Desk.escape(s); }
  function now() { return Date.now(); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function isOpen(t) { return t.status !== 'Resolved' && t.status !== 'Closed'; }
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
  function pfield(label, control, after) {
    return '<div class="pfield"><label class="field"><span>' + E(label) + '</span>' + control + '</label>' + (after || '') + '</div>';
  }
  function notFound(what, id, back) {
    return '<div class="empty">' + E(what) + ' "' + E(id) + '" was not found.<br><a href="' + E(back) + '">Go back</a></div>';
  }
  function pageHead(title, extra) {
    return '<div class="page-h"><h1>' + E(title) + '</h1>' + (extra || '') + '</div>';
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
    return '<div class="stack-xs"><div class="row"><strong>' + E(title) + '</strong><span class="spacer"></span>' +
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
  function parseRoute() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/');
    var name = parts[0] || 'dashboard';
    var id = null;
    if (parts[1]) { try { id = decodeURIComponent(parts.slice(1).join('/')); } catch (e) { id = parts[1]; } }
    if (name === 'ticket' || name === 'customer') return { name: name, id: id };
    if (!NAV_OF[name] || name === 'ticket' || name === 'customer') name = 'dashboard';
    return { name: name };
  }
  function setNav(name) {
    var key = NAV_OF[name];
    Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (a) {
      if (a.getAttribute('data-nav') === key) a.classList.add('active'); else a.classList.remove('active');
    });
    var a = Desk.agent(state.agentId);
    document.getElementById('side-agent').textContent = a ? a.name : '–';
  }
  function routeHtml(r) {
    switch (r.name) {
      case 'tickets': return renderTickets();
      case 'ticket': return renderTicket(r.id);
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
    try { if (k.start != null) el.setSelectionRange(k.start, k.end); } catch (e) { /* select elements */ }
  }
  function render() {
    if (state.modalOpen) { state.pendingRender = true; return; }
    var r = parseRoute();
    if (r.name === 'ticket') {
      var tk = Desk.ticket(r.id);
      if (tk && tk.unreadAgent > 0) { Desk.markRead(tk.id, 'agent'); return; } // store notifies, which re-renders
    }
    setNav(r.name);
    var focus = saveFocus(), y = window.pageYOffset || 0, html;
    try { html = routeHtml(r); } catch (e) { console.error(e); html = '<div class="notice bad">This view could not be displayed.</div>'; }
    view.innerHTML = html;
    restoreFocus(focus);
    window.scrollTo(0, y);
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
    var n = now(), open = Desk.db().tickets.filter(isOpen);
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

    var tiles = [
      ['Open tickets', k.open, '', 'open'],
      ['Unassigned', k.unassigned, k.unassigned ? 'warn' : '', 'unassigned'],
      ['SLA breached', k.breached, k.breached ? 'bad' : '', 'open'],
      ['SLA at risk', k.risk, k.risk ? 'warn' : '', 'open'],
      ['Waiting on customer', k.waiting, '', 'waiting-customer'],
      ['My open tickets', k.mine, 'info', 'mine']
    ];
    var kpis = tiles.map(function (x) {
      return '<div class="card kpi ' + x[2] + '" data-action="go-queue" data-q="' + x[3] + '"><div class="kpi-v">' + x[1] +
        '</div><div class="kpi-l">' + E(x[0]) + '</div></div>';
    }).join('');

    var rows = attention.map(function (x) {
      var t = x.t, c = focusClock(Desk.sla(t, n));
      return '<tr class="click' + (t.unreadAgent > 0 ? ' unread' : '') + '" data-action="go" data-href="#/ticket/' + E(t.id) + '">' +
        '<td>' + sevChip(t.severity) + '</td>' +
        '<td class="mono">' + E(t.id) + '</td>' +
        '<td><div>' + E(t.title) + '</div><div class="small muted">' + E(custName(t.customerId)) + '</div></td>' +
        '<td>' + x.reasons.join(' ') + '</td>' +
        '<td>' + assigneeCell(t.assigneeId) + '</td>' +
        '<td class="sla-cell">' + clockHtml(c) + '</td></tr>';
    }).join('');
    var attentionCard = '<div class="card"><div class="card-h"><h3>Needs attention</h3><span class="small muted">Most urgent first: breached, then at risk, then new customer replies</span></div>' +
      (rows ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Sev</th><th>ID</th><th>Ticket</th><th>Reason</th><th>Assignee</th><th>Clock</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty">Nothing needs attention right now.</div>') + '</div>';

    var sevCard = '<div class="card"><div class="card-h"><h3>Open tickets by severity</h3></div><div class="card-b">' +
      hbars(SEV.map(function (s) { return { label: s + ' – ' + Desk.SEVERITIES[s].label, value: sevCount[s], cls: 'sev-' + s }; })) + '</div></div>';

    return pageHead('Dashboard', '<span class="spacer"></span><span class="small muted">Signed in as ' + E(agentName(state.agentId)) + ' · refreshes every 30 s</span>') +
      '<div class="kpi-row">' + kpis + '</div>' +
      '<div class="dash-grid">' + attentionCard + '<div class="stack">' + sevCard + '</div></div>';
  }

  /* ---------- ticket queues ---------- */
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
  function passFilters(t) {
    var f = state.filters;
    if (f.sev && t.severity !== f.sev) return false;
    if (f.customer && t.customerId !== f.customer) return false;
    if (f.team && t.team !== f.team) return false;
    if (f.category && t.categoryId !== f.category) return false;
    return true;
  }
  function anyFilter() {
    var f = state.filters;
    return !!(f.sev || f.customer || f.team || f.category);
  }
  function sortVal(t, k, n) {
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
    var d = state.sort.dir, k = state.sort.key;
    return list.map(function (t) { return { t: t, v: sortVal(t, k, n) }; })
      .sort(function (a, b) {
        if (a.v < b.v) return -d;
        if (a.v > b.v) return d;
        return a.t.id < b.t.id ? -1 : 1;
      })
      .map(function (o) { return o.t; });
  }
  function ticketRow(t, n) {
    var s = Desk.sla(t, n);
    return '<tr class="click' + (t.unreadAgent > 0 ? ' unread' : '') + '" data-action="go" data-href="#/ticket/' + E(t.id) + '">' +
      '<td>' + (t.unreadAgent > 0 ? '<span class="count">' + t.unreadAgent + '</span>' : '') + '</td>' +
      '<td class="mono">' + E(t.id) + '</td>' +
      '<td>' + sevChip(t.severity) + '</td>' +
      '<td><div>' + E(t.title) + '</div><div class="small muted">' + E(custName(t.customerId)) + '</div></td>' +
      '<td class="small">' + E(t.product || '–') + '</td>' +
      '<td>' + statusBadge(t.status) + '</td>' +
      '<td>' + assigneeCell(t.assigneeId) + '</td>' +
      '<td class="sla-cell">' + clockHtml(s.response) + '</td>' +
      '<td class="sla-cell">' + clockHtml(s.resolution) + '</td>' +
      '<td class="small muted">' + E(Desk.fmtAgo(t.updatedAt)) + '</td></tr>';
  }
  function renderTickets() {
    var db = Desk.db(), all = db.tickets, n = now(), f = state.filters;
    var list = sortTickets(all.filter(function (t) { return queuePred(state.queue, t) && passFilters(t); }), n);
    var tabs = QUEUES.map(function (q) {
      var c = all.filter(function (t) { return queuePred(q[0], t); }).length;
      return '<button class="tab' + (q[0] === state.queue ? ' active' : '') + '" data-action="queue" data-q="' + q[0] + '">' +
        E(q[1]) + ' <span class="cnt">' + c + '</span></button>';
    }).join('');
    var filterBar = '<div class="filters">' +
      select('data-change="filter" data-f="sev" data-keep="f-sev"', [['', 'All severities']].concat(SEV.map(function (s) { return [s, s + ' – ' + Desk.SEVERITIES[s].label]; })), f.sev) +
      select('data-change="filter" data-f="customer" data-keep="f-customer"', [['', 'All customers']].concat(db.customers.map(function (c) { return [c.id, c.name]; })), f.customer) +
      select('data-change="filter" data-f="team" data-keep="f-team"', [['', 'All teams']].concat(db.teams.map(function (x) { return [x, x]; })), f.team) +
      select('data-change="filter" data-f="category" data-keep="f-category"', [['', 'All categories']].concat(catList().map(function (c) { return [c.id, c.name]; })), f.category) +
      '<span class="spacer"></span>' + (anyFilter() ? '<button class="btn sm ghost" data-action="clear-filters">Clear filters</button>' : '') +
      '</div>';
    var head = '<tr>' + COLS.map(function (c) {
      var on = state.sort.key === c[0];
      var arrow = on ? (state.sort.dir > 0 ? ' ▲' : ' ▼') : '';
      return '<th class="sortable' + (on ? ' sorted' : '') + '" data-action="sort" data-key="' + c[0] + '">' + E(c[1]) + arrow + '</th>';
    }).join('') + '</tr>';
    var body = list.length ? list.map(function (t) { return ticketRow(t, n); }).join('')
      : '<tr><td colspan="10"><div class="empty">No tickets match this view.</div></td></tr>';
    var sortNote = state.sort.key === 'sla'
      ? 'Sorted by SLA urgency: breached first, then least time left'
      : 'Sorted by ' + COLS.filter(function (c) { return c[0] === state.sort.key; }).map(function (c) { return c[1]; })[0] + ' · ' +
        '<a href="#/tickets" data-action="sort" data-key="sla">reset to SLA urgency</a>';
    return pageHead('Tickets', '<span class="spacer"></span><span class="small muted">' + list.length + ' shown</span>') +
      '<div class="tabs">' + tabs + '</div>' +
      '<div class="card">' + filterBar +
      '<div class="card-h"><span class="small muted">' + sortNote + '</span></div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div></div>';
  }

  /* ---------- ticket detail ---------- */
  function eventHtml(h) {
    return '<div class="event">' + E(Desk.fmtDate(h.at)) + ' · ' + E(h.text) + '</div>';
  }
  function msgHtml(m) {
    var name = Desk.authorName(m.authorType, m.authorId);
    var mine = m.authorType === 'agent';
    var cls = 'msg' + (mine ? ' mine' : '') + (m.internal ? ' internal' : '');
    var note = m.internal ? '<div class="note-label">Internal note – not visible to customer</div>' : '';
    return '<div class="' + cls + '"><span class="avatar sm">' + E(Desk.initials(name)) + '</span><div class="msg-body">' + note +
      '<div class="meta">' + E(name) + ' · ' + E(Desk.fmtDate(m.at)) + '</div><div class="bubble">' + E(m.body) + '</div></div></div>';
  }
  function propSelect(key, pairs, cur, t, disabled) {
    return select('data-change="prop" data-prop="' + key + '" data-id="' + E(t.id) + '" data-keep="p-' + key + '"', pairs, cur, disabled);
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
    if (!t) return notFound('Ticket', id, '#/tickets');
    if (state.composer.tid !== t.id) state.composer = { tid: t.id, text: '', internal: false, waiting: false };
    var c = state.composer, n = now(), s = Desk.sla(t, n), tg = s.targets;
    var cust = Desk.customer(t.customerId), contact = Desk.contact(t.contactId);
    var sevInfo = Desk.SEVERITIES[t.severity] || { label: '', desc: '' };
    var paused = (t.pauses || []).some(function (p) { return !p.to; });

    var items = t.messages.map(function (m) { return { at: m.at, m: m }; })
      .concat(t.history.map(function (h) { return { at: h.at, h: h }; }))
      .sort(function (a, b) { return a.at - b.at; });
    var thread = items.map(function (it) { return it.h ? eventHtml(it.h) : msgHtml(it.m); }).join('') ||
      '<div class="muted small">No messages yet.</div>';

    var header = '<div class="card"><div class="card-b">' +
      '<div class="row wrap">' + sevChip(t.severity) + '<span class="mono muted">' + E(t.id) + '</span>' + statusBadge(t.status) +
      '<span class="badge">' + E(t.caseType) + '</span><span class="spacer"></span>' +
      '<span class="small muted">Opened ' + E(Desk.fmtDate(t.createdAt)) + ' via ' + E(t.source) + '</span></div>' +
      '<h1 class="t-title">' + E(t.title) + '</h1>' +
      '<div class="small muted">' + E(sevInfo.label) + ' severity · Customer: ' +
      (cust ? '<a href="#/customer/' + E(cust.id) + '">' + E(cust.name) + '</a>' : '–') +
      ' · Team: ' + E(t.team) + ' · Assignee: ' + E(agentName(t.assigneeId)) + '</div></div></div>';

    var desc = '<div class="card"><div class="card-h"><h3>Original request</h3></div><div class="card-b stack-sm">' +
      '<div class="pre">' + E(t.description || 'No description provided.') + '</div>' +
      '<dl class="dl"><dt>Impact</dt><dd>' + E(t.impact || '–') + '</dd>' +
      '<dt>Environment</dt><dd>' + E(t.environment || '–') + '</dd>' +
      '<dt>Reported by</dt><dd>' + E(contact ? contact.name + (contact.role ? ' (' + contact.role + ')' : '') : '–') + '</dd></dl></div></div>';

    var conv = '<div class="card"><div class="card-h"><h3>Conversation</h3><span class="spacer"></span>' +
      '<span class="small muted">' + t.messages.length + ' messages · ' + t.history.length + ' events</span></div>' +
      '<div class="card-b thread-scroll"><div class="thread">' + thread + '</div></div></div>';

    var internal = c.internal;
    var composer = '<div class="card composer' + (internal ? ' is-internal' : '') + '">' +
      '<div class="card-h"><div class="seg">' +
        '<button class="seg-btn' + (internal ? '' : ' on') + '" data-action="composer-mode" data-mode="public">Public reply</button>' +
        '<button class="seg-btn' + (internal ? ' on internal' : '') + '" data-action="composer-mode" data-mode="internal">Internal note</button>' +
      '</div><span class="spacer"></span><span class="small muted">' +
        (internal ? 'Visible to Northwind staff only' : 'Visible to ' + E(custName(t.customerId)) + ' in the customer portal') + '</span></div>' +
      '<div class="card-b stack-sm">' +
        '<div class="row wrap canned"><span class="small muted">Canned:</span>' +
          CANNED.map(function (cn, i) { return '<button class="btn sm" data-action="canned" data-idx="' + i + '">' + E(cn[0]) + '</button>'; }).join('') +
        '</div>' +
        '<textarea data-keep="composer" data-input="composer" class="' + (internal ? 'internal' : '') + '" placeholder="' +
          (internal ? 'Write an internal note for the team…' : 'Write a reply to the customer…') + '">' + E(c.text) + '</textarea>' +
        '<div class="row">' +
          '<label class="check"><input type="checkbox" data-keep="waiting" data-change="waiting"' + (c.waiting && !internal ? ' checked' : '') +
          (internal ? ' disabled' : '') + '> Set status to Waiting on customer after sending</label>' +
          '<span class="spacer"></span>' +
          '<button class="btn primary" data-action="send-reply"' + (c.text.trim() ? '' : ' disabled') + '>' +
          (internal ? 'Add internal note' : 'Send reply') + '</button>' +
        '</div></div></div>';

    var pairsSev = SEV.map(function (x) { return [x, x + ' – ' + Desk.SEVERITIES[x].label]; });
    var pairsAssignee = [['', 'Unassigned']].concat(Desk.db().agents.map(function (a) { return [a.id, a.name]; }));
    var pairsCat = [['', '– Select –']].concat(catList().map(function (x) { return [x.id, x.name]; }));
    var pairsProd = [['', '– Select –']].concat(prodList(t.categoryId).map(function (p) { return [p, p]; }));
    var pairsReason = [['', '– Select –']].concat(reasonList(t.categoryId, t.product).map(function (r) { return [r, r]; }));
    var props = '<div class="card"><div class="card-h"><h3>Properties</h3></div><div class="card-b stack-sm">' +
      pfield('Status', propSelect('status', Desk.STATUSES.map(function (x) { return [x, x]; }), t.status, t)) +
      pfield('Severity', propSelect('severity', pairsSev, t.severity, t), '<div class="hint">' + E(sevInfo.desc) + '</div>') +
      pfield('Assignee', propSelect('assigneeId', pairsAssignee, t.assigneeId || '', t),
        t.assigneeId === state.agentId ? '' : '<button class="btn sm" data-action="assign-me" data-id="' + E(t.id) + '">Assign to me</button>') +
      pfield('Team', propSelect('team', Desk.db().teams.map(function (x) { return [x, x]; }), t.team, t)) +
      pfield('Case type', propSelect('caseType', Desk.CASE_TYPES.map(function (x) { return [x, x]; }), t.caseType, t)) +
      pfield('Category', propSelect('categoryId', pairsCat, t.categoryId, t)) +
      pfield('Product', propSelect('product', pairsProd, t.product, t, !t.categoryId)) +
      pfield('Reason', propSelect('reason', pairsReason, t.reason, t, !t.product)) +
      pfield('Microsoft case number', '<input type="text" data-change="ms-case" data-id="' + E(t.id) + '" data-keep="p-ms" value="' +
        E(t.msCaseNumber) + '" placeholder="e.g. 2612030040001234">') +
    '</div></div>';

    var covTxt = tg.cov === '24x7' ? '24x7, around the clock'
      : 'Business hours, Mon–Fri ' + pad(Desk.BUSINESS.startHour) + ':00–' + pad(Desk.BUSINESS.endHour) + ':00';
    var slaCard = '<div class="card"><div class="card-h"><h3>Service levels</h3><span class="spacer"></span>' +
      planBadge(custPlan(t.customerId)) + '</div><div class="card-b stack">' +
      clockBlock('First response', s.response, tg.response) +
      clockBlock('Resolution', s.resolution, tg.resolution) +
      '<div class="small muted">Coverage: ' + E(covTxt) + '</div>' +
      (paused ? '<div class="notice">Resolution clock paused while waiting on the customer.</div>' : '') +
      '</div></div>';

    var custCard = '<div class="card"><div class="card-h"><h3>Customer</h3></div><div class="card-b stack-sm">' +
      '<div class="row wrap"><a class="strong" href="#/customer/' + E(t.customerId) + '">' + E(custName(t.customerId)) + '</a>' + planBadge(custPlan(t.customerId)) + '</div>' +
      (cust ? '<div class="small muted">' + E(cust.number) + ' · ' + E(cust.tenant) + '</div>' : '') +
      '<div class="hr"></div>' +
      '<div class="small muted">Requesting contact</div>' +
      (contact
        ? '<div><div class="strong">' + E(contact.name) + '</div><div class="small muted">' + E(contact.role) + '</div></div>' +
          '<div class="small">' + E(contact.email) + '<br>' + E(contact.phone) + '</div>' +
          '<div>' + (contact.authorized ? '<span class="badge ok">Authorized</span>' : '<span class="badge bad">Not authorized</span>') + '</div>'
        : '<div class="muted">No requesting contact recorded.</div>') +
      '</div></div>';

    return '<div class="crumbs"><a href="#/tickets">Tickets</a> / ' + E(t.id) + '</div>' +
      '<div class="ticket-grid"><div class="stack">' + header + desc + conv + composer + '</div>' +
      '<div class="stack">' + props + slaCard + custCard + '</div></div>';
  }

  /* ---------- customers ---------- */
  function renderCustomers() {
    var db = Desk.db();
    var rows = db.customers.map(function (c) {
      var contacts = Desk.contactsOf(c.id);
      var auth = contacts.filter(function (x) { return x.authorized; }).length;
      var open = Desk.ticketsOf(c.id).filter(isOpen).length;
      return '<tr class="click" data-action="go" data-href="#/customer/' + E(c.id) + '"><td class="mono">' + E(c.number) + '</td>' +
        '<td><strong>' + E(c.name) + '</strong><div class="small muted">' + E(c.tenant) + '</div></td>' +
        '<td>' + planBadge(c.plan) + '</td><td>' + contacts.length + '</td><td>' + auth + '</td><td>' + open + '</td></tr>';
    }).join('');
    return pageHead('Customers', '<span class="spacer"></span><span class="small muted">' + db.customers.length + ' customers</span>') +
      '<div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Number</th><th>Customer</th><th>SLA plan</th>' +
      '<th>Contacts</th><th>Authorized</th><th>Open tickets</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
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
        (k.authorized ? '<span class="badge ok">Authorized</span>' : '<span class="badge bad">Not authorized</span>') + '</button></td>' +
        '<td class="right"><button class="btn sm ghost" data-action="edit-contact" data-id="' + E(k.id) + '" data-customer="' + E(c.id) + '">Edit</button> ' +
        '<button class="btn sm ghost danger" data-action="remove-contact" data-id="' + E(k.id) + '">Remove</button></td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">No contacts yet.</td></tr>';
    var ticketRows = tickets.map(function (t) {
      return '<tr class="click' + (t.unreadAgent > 0 ? ' unread' : '') + '" data-action="go" data-href="#/ticket/' + E(t.id) + '">' +
        '<td class="mono">' + E(t.id) + '</td><td>' + sevChip(t.severity) + '</td><td>' + E(t.title) + '</td>' +
        '<td>' + statusBadge(t.status) + '</td><td>' + assigneeCell(t.assigneeId) + '</td><td class="small muted">' + E(Desk.fmtAgo(t.updatedAt)) + '</td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">No tickets for this customer.</td></tr>';

    var info = '<div class="card"><div class="card-h"><h3>Customer details</h3></div><div class="card-b"><dl class="dl">' +
      '<dt>Customer number</dt><dd class="mono">' + E(c.number) + '</dd>' +
      '<dt>Tenant domain</dt><dd>' + E(c.tenant) + '</dd>' +
      '<dt>SLA plan</dt><dd>' + planBadge(c.plan) + '</dd>' +
      '<dt>Account manager</dt><dd>' + E(am ? am.name : '–') + '</dd>' +
      '<dt>Notes</dt><dd>' + E(c.notes || '–') + '</dd></dl></div></div>';
    var slaCard = '<div class="card"><div class="card-h"><h3>SLA plan: ' + E(c.plan) + '</h3></div><div class="tbl-wrap"><table class="tbl">' +
      '<thead><tr><th>Severity</th><th>First response</th><th>Resolution</th><th>Coverage</th></tr></thead><tbody>' + slaRows + '</tbody></table></div></div>';
    var contactsCard = '<div class="card"><div class="card-h"><h3>Contacts</h3><span class="small muted">Only authorized contacts can open tickets</span><span class="spacer"></span>' +
      '<button class="btn sm primary" data-action="add-contact" data-customer="' + E(c.id) + '">Add contact</button></div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Phone</th><th>Authorization</th><th></th></tr></thead>' +
      '<tbody>' + contactRows + '</tbody></table></div></div>';
    var ticketsCard = '<div class="card"><div class="card-h"><h3>Tickets</h3><span class="spacer"></span><span class="small muted">' + tickets.length + ' total</span></div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>Sev</th><th>Title</th><th>Status</th><th>Assignee</th><th>Updated</th></tr></thead>' +
      '<tbody>' + ticketRows + '</tbody></table></div></div>';

    return '<div class="crumbs"><a href="#/customers">Customers</a> / ' + E(c.number) + '</div>' +
      pageHead(c.name, planBadge(c.plan) + '<span class="spacer"></span>' +
        '<button class="btn" data-action="new-ticket" data-customer="' + E(c.id) + '">New ticket for this customer</button>') +
      '<div class="stack">' +
        '<div class="grid-2">' + info + slaCard + '</div>' +
        contactsCard + ticketsCard +
      '</div>';
  }

  /* ---------- SLA policies (read-only) ---------- */
  function renderSla() {
    var plans = Object.keys(Desk.SLA_PLANS);
    var head1 = '<tr><th rowspan="2">Severity</th>' + plans.map(function (p) { return '<th colspan="3" class="center">' + E(p) + '</th>'; }).join('') + '</tr>';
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

    function card(title, inner) { return '<div class="card"><div class="card-h"><h3>' + E(title) + '</h3></div><div class="card-b">' + inner + '</div></div>'; }
    return pageHead('Reports', '<span class="spacer"></span><span class="small muted">' + all.length + ' tickets in the store</span>') +
      '<div class="grid-2">' +
        card('SLA compliance (all tickets)', '<div class="stack">' + compliance('First response', slaStats('response')) +
          compliance('Resolution', slaStats('resolution')) +
          '<div class="small muted">Percentage = met / (met + breached). Bars show all tickets.</div></div>') +
        card('Tickets by severity', hbars(sevRows)) +
        card('Tickets by status', hbars(statusRows)) +
        card('Tickets by category', hbars(catRows)) +
        card('Tickets per customer', hbars(custRows)) +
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
      environment: 'Production', impact: '', error: ''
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
    var warn = '';
    if (!contact) warn = '<div class="notice warn full">Select the contact who reported the issue.</div>';
    else if (!contact.authorized) warn = '<div class="notice warn full">This contact is not authorized to open tickets – verify with an authorized contact before proceeding.</div>';
    var ncSel = function (name, pairs, cur, disabled) { return select('data-change="nc" data-nc="' + name + '"', pairs, cur, disabled); };
    var inner = '<div class="modal-h"><h2>New ticket</h2><span class="spacer"></span><span class="small muted">Logged on behalf of a customer</span></div>' +
      '<div class="modal-b stack"><div class="form-grid">' +
        field('Customer', ncSel('customerId', custs.map(function (c) { return [c.id, c.name]; }), f.customerId)) +
        field('Contact', ncSel('contactId', contacts.map(function (c) {
          return [c.id, c.name + (c.role ? ' – ' + c.role : '') + (c.authorized ? ' (authorized)' : ' (not authorized)')];
        }), f.contactId, !contacts.length)) +
        warn +
        field('Source', ncSel('source', [['Phone', 'Phone'], ['Email', 'Email'], ['Monitoring', 'Monitoring']], f.source)) +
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
    var t = Desk.createTicket({
      customerId: f.customerId, contactId: f.contactId, title: f.title.trim(), description: f.description.trim(),
      severity: f.severity, caseType: f.caseType, categoryId: f.categoryId, product: f.product, reason: f.reason,
      environment: f.environment.trim(), impact: f.impact.trim(), source: f.source
    }, agentActor());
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
      if (html.length >= 8) return;
      if (t.id.toLowerCase().indexOf(q) !== -1 || t.title.toLowerCase().indexOf(q) !== -1 || custName(t.customerId).toLowerCase().indexOf(q) !== -1) {
        html.push(searchItem('#/ticket/' + t.id, t.id + ' · ' + t.title, custName(t.customerId)));
      }
    });
    db.customers.forEach(function (c) {
      if (html.length >= 10) return;
      if (c.name.toLowerCase().indexOf(q) !== -1) html.push(searchItem('#/customer/' + c.id, c.name, 'Customer · ' + c.number));
    });
    gres.innerHTML = html.length ? html.join('') : '<div class="search-empty">No matches</div>';
    gres.classList.remove('hidden');
  }
  function hideSearch() { gres.classList.add('hidden'); }

  /* ---------- live sync ---------- */
  function snapshot() {
    var snap = { ids: {}, unread: {} };
    Desk.db().tickets.forEach(function (t) { snap.ids[t.id] = true; snap.unread[t.id] = t.unreadAgent || 0; });
    return snap;
  }
  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'toast';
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
    var prev = state.prev, cur = snapshot(), newOnes = [];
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
    }
    state.suppressToasts = false;
    state.prev = cur;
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
      case 'go-queue':
        state.queue = el.getAttribute('data-q');
        if (location.hash === '#/tickets') render(); else location.hash = '#/tickets';
        break;
      case 'queue':
        state.queue = el.getAttribute('data-q');
        render();
        break;
      case 'sort':
        var key = el.getAttribute('data-key');
        if (state.sort.key === key) state.sort = { key: key, dir: -state.sort.dir };
        else state.sort = { key: key, dir: 1 };
        render();
        break;
      case 'clear-filters':
        state.filters = { sev: '', customer: '', team: '', category: '' };
        render();
        break;
      case 'assign-me':
        Desk.updateTicket(id, { assigneeId: state.agentId }, agentActor());
        break;
      case 'composer-mode':
        state.composer.internal = el.getAttribute('data-mode') === 'internal';
        if (state.composer.internal) state.composer.waiting = false;
        render();
        break;
      case 'canned':
        var cn = CANNED[parseInt(el.getAttribute('data-idx'), 10)];
        if (cn) {
          var prevText = state.composer.text.replace(/\s+$/, '');
          state.composer.text = (prevText ? prevText + '\n\n' : '') + cn[1];
        }
        render();
        break;
      case 'send-reply':
        sendReply();
        break;
      case 'new-ticket':
        var r = parseRoute();
        openNewTicket(el.getAttribute('data-customer') || (r.name === 'customer' ? r.id : null));
        break;
      case 'modal-close':
        closeModal();
        break;
      case 'nc-create':
        createFromModal();
        break;
      case 'cm-save':
        saveContactFromModal();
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
      case 'toggle-auth':
        var k = Desk.contact(id);
        if (k) Desk.setAuthorized(id, !k.authorized);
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
