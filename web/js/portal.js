/* Customer portal (mock) – Northwind Service Desk.
 * Plain browser JS (ES5 style, no modules). Uses the global Desk API from store.js and catalog.js.
 * Every piece of user-provided text goes through Desk.escape before it reaches innerHTML.
 * Internal notes (message.internal === true) and internal history are never rendered.
 */
(function () {
  'use strict';

  var E = Desk.escape;
  var DAY = 24 * 60 * 60 * 1000;
  var STATUS_LABEL = {
    'New': 'Received', 'Open': 'In progress', 'Waiting on customer': 'Awaiting your reply',
    'Waiting on Microsoft': 'Escalated to Microsoft', 'Resolved': 'Resolved', 'Closed': 'Closed'
  };
  var STATUS_TONE = { 'New': '', 'Open': 'brand', 'Waiting on customer': 'warn', 'Waiting on Microsoft': 'info', 'Resolved': 'ok', 'Closed': '' };
  var GROUP_STATUSES = { open: ['New', 'Open', 'Waiting on Microsoft'], awaiting: ['Waiting on customer'], closed: ['Resolved', 'Closed'] };
  var GROUPS = [['all', 'All'], ['open', 'Open'], ['awaiting', 'Awaiting your reply'], ['closed', 'Resolved & closed']];
  var STEP_INDEX = { 'New': 0, 'Open': 1, 'Waiting on customer': 2, 'Waiting on Microsoft': 2, 'Resolved': 3, 'Closed': 4 };
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var FORM_KEYS = ['caseType', 'reason', 'environment', 'title', 'description', 'impact', 'phone', 'confirmA'];
  var ENVIRONMENTS = ['Production', 'Test', 'Development'];
  var SEV_CODES = ['A', 'B', 'C', 'D'];

  var app, modalRoot, toastRoot;
  var ui, form, formErrors, drafts, replyErrors;   // view state kept in JS, not in the DOM
  var modal = null;          // open modal state or null
  var renderPending = false; // data changed while a modal was open
  var lastSnap = null;       // per-ticket unread + reply counters, used to decide which toasts to show
  var lastRouteKey = null;

  function resetState() {
    ui = { scope: 'mine', group: 'all', q: '' };
    form = blankForm();
    formErrors = {};
    drafts = {};
    replyErrors = {};
  }
  function blankForm() {
    return { caseType: Desk.CASE_TYPES[0], categoryId: '', product: '', reason: '', severity: '', confirmA: false,
      title: '', description: '', impact: '', environment: '', phone: '' };
  }

  /* ---------- session + lookups ---------- */
  function me() {
    var id = Desk.session.get('portal');
    return id ? Desk.contact(id) : null;
  }
  function myCustomer(c) { return Desk.customer(c.customerId); }
  function canWrite(c) { return Desk.canCreateTicket(c.id); }
  function planOf(cu) { return Desk.SLA_PLANS[cu.plan] ? cu.plan : 'Standard'; }
  function covText(cov) { return cov === '24x7' ? '24x7' : 'business hours'; }
  function authorizedOf(customerId) {
    return Desk.contactsOf(customerId).filter(function (x) { return x.authorized && x.active !== false; });
  }
  function visibleTicket(c, id) {
    var t = c && id ? Desk.ticket(id) : null;
    return t && t.customerId === c.customerId ? t : null;
  }
  function byUpdated(a, b) { return b.updatedAt - a.updatedAt; }
  function areas() { return (Desk.catalog && Desk.catalog.categories()) || []; }
  function areaName(id) {
    var a = areas().filter(function (x) { return x.id === id; })[0];
    return a ? a.name : '–';
  }
  function productsOf(catId) { return catId && Desk.catalog ? (Desk.catalog.products(catId) || []) : []; }
  function reasonsOf(catId, product) { return catId && product && Desk.catalog ? (Desk.catalog.reasons(catId, product) || []) : []; }
  function friendly(s) { return STATUS_LABEL[s] || s; }
  function statusBadge(s) { return '<span class="badge ' + (STATUS_TONE[s] || '') + '">' + E(friendly(s)) + '</span>'; }
  function sevChip(code) {
    var s = Desk.SEVERITIES[code] || { label: code };
    return '<span class="sev ' + E(code) + '" title="' + E(s.label) + '">' + E(code) + '</span>';
  }
  function authBadge(c) {
    return canWrite(c) ? '<span class="badge ok">Authorized contact</span>' : '<span class="badge">Contact (read-only)</span>';
  }
  function agentReplies(t) {
    return t.messages.filter(function (m) { return m.authorType === 'agent' && !m.internal; });
  }
  function greeting() {
    var h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function seg(opts, current, action) {
    return '<div class="seg" role="group">' + opts.map(function (o) {
      var on = o[0] === current;
      return '<button type="button" data-action="' + action + '" data-value="' + E(o[0]) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + E(o[1]) + '</button>';
    }).join('') + '</div>';
  }
  function actionBtn(action, id, label, tone) {
    return '<button type="button" class="btn ' + (tone || '') + '" data-action="' + action + '" data-id="' + E(id) + '">' + E(label) + '</button>';
  }

  /* ---------- routing ---------- */
  function parseRoute() {
    var h = location.hash.replace(/^#\/?/, '');
    var m = /^ticket\/([^\/?#]+)$/.exec(h);
    if (m) return { name: 'ticket', id: m[1] };
    var names = ['home', 'tickets', 'new', 'contacts', 'sla'];
    return { name: names.indexOf(h) !== -1 ? h : 'home' };
  }
  function goTo(path) {
    var h = '#/' + path;
    if (location.hash === h) render(); else location.hash = h;
  }

  /* ---------- rendering (keeps focus, caret and scroll across re-renders) ---------- */
  function captureFocus() {
    var el = document.activeElement;
    if (!el || !el.id || !app.contains(el)) return null;
    var info = { id: el.id, start: null, end: null };
    try { info.start = el.selectionStart; info.end = el.selectionEnd; } catch (e) { /* not a text field */ }
    return info;
  }
  function restoreFocus(info) {
    if (!info) return;
    var el = document.getElementById(info.id);
    if (!el) return;
    el.focus();
    if (info.start != null && el.setSelectionRange) {
      try { el.setSelectionRange(info.start, info.end); } catch (e) { /* ignore */ }
    }
  }
  function render() {
    if (modal) { renderPending = true; return; }
    renderPending = false;
    var c = me(), y = window.pageYOffset, focus = captureFocus();
    var key = location.hash;
    app.innerHTML = c && myCustomer(c) ? shell(c) : signInView();
    restoreFocus(focus);
    if (key !== lastRouteKey) { window.scrollTo(0, 0); lastRouteKey = key; } else { window.scrollTo(0, y); }
  }
  function shell(c) {
    var cu = myCustomer(c), r = parseRoute(), body;
    if (r.name === 'tickets') body = ticketsView(c, cu);
    else if (r.name === 'ticket') body = ticketView(c, cu, r.id);
    else if (r.name === 'new') body = newView(c, cu);
    else if (r.name === 'contacts') body = contactsView(c, cu);
    else if (r.name === 'sla') body = slaView(cu);
    else body = homeView(c, cu);
    return topbar(c, cu, r) + '<main class="container page">' + body + '</main>' +
      '<footer class="container foot">Northwind Service Desk · customer portal (demo) · Times are shown in your local time zone.</footer>';
  }
  function topbar(c, cu, r) {
    var links = [['home', 'Home'], ['tickets', 'My tickets'], ['new', 'New ticket'], ['contacts', 'Contacts'], ['sla', 'Service levels']];
    var nav = links.map(function (l) {
      var active = r.name === l[0] || (r.name === 'ticket' && l[0] === 'tickets');
      return '<a class="navlink' + (active ? ' active' : '') + '" href="#/' + l[0] + '">' + E(l[1]) + '</a>';
    }).join('');
    return '<header class="topbar"><div class="topbar-in container">' +
      '<div class="brand"><span class="brand-mark">N</span><div><div class="brand-name">Northwind Service Desk</div>' +
      '<div class="brand-sub">' + E(cu.name) + '</div></div></div>' +
      '<nav class="nav" aria-label="Main">' + nav + '</nav>' +
      '<div class="userbox"><span class="user-name">' + E(c.name) + '</span>' + authBadge(c) +
      '<button type="button" class="btn sm ghost" data-action="signout">Sign out</button></div>' +
      '</div></header>';
  }
  function unauthNotice(cu) {
    var names = authorizedOf(cu.id).map(function (x) { return E(x.name) + ' (' + E(x.email) + ')'; }).join(', ');
    return '<div class="notice warn">Only authorized contacts of ' + E(cu.name) + ' can open tickets. ' +
      'Your authorized contacts are: ' + (names || 'none registered yet') + '. You can still view all company tickets and read their conversations.</div>';
  }

  /* ---------- sign-in ---------- */
  function signInView() {
    var groups = Desk.db().customers.map(function (cu) {
      var picks = Desk.contactsOf(cu.id).map(function (x) {
        return '<button type="button" class="pick" data-action="signin" data-id="' + E(x.id) + '">' +
          '<span class="avatar">' + E(Desk.initials(x.name)) + '</span>' +
          '<span class="pick-main"><strong>' + E(x.name) + '</strong>' +
          '<span class="small muted">' + E(x.role) + ' · ' + E(x.email) + '</span></span>' +
          (x.authorized ? '<span class="badge ok">Authorized contact</span>' : '<span class="badge">Contact (read-only)</span>') +
          '</button>';
      }).join('');
      return '<section class="signin-group"><div class="row wrap"><h2>' + E(cu.name) + '</h2>' +
        '<span class="badge brand">' + E(planOf(cu)) + ' plan</span></div><div class="pick-grid">' + picks + '</div></section>';
    }).join('');
    return '<div class="signin">' +
      '<header class="topbar"><div class="topbar-in container"><div class="brand"><span class="brand-mark">N</span><div>' +
      '<div class="brand-name">Northwind Service Desk</div><div class="brand-sub">Customer portal</div></div></div></div></header>' +
      '<main class="container page"><div class="page-head"><div><h1>Demo sign-in – choose a contact</h1>' +
      '<p class="muted">Pick the person you want to act as. Only authorized contacts can open new tickets.</p></div></div>' +
      '<div class="notice">This is a demo sign-in. In production, customers sign in with <strong>Microsoft Entra ID</strong> ' +
      'single sign-on (B2B guest sign-in), and authorization comes from the contact list that Northwind maintains for each customer.</div>' +
      groups + '</main></div>';
  }

  /* ---------- home ---------- */
  function tile(n, label, tone, group) {
    return '<button type="button" class="tile ' + tone + '" data-action="go" data-route="tickets" data-group="' + group + '">' +
      '<span class="tile-num">' + n + '</span><span class="tile-label">' + E(label) + '</span></button>';
  }
  function updateRow(t) {
    return '<a class="update-row" href="#/ticket/' + E(t.id) + '"><span class="count" title="New updates">' + t.unreadCustomer + '</span>' +
      '<span class="update-main"><strong>' + E(t.title) + '</strong><span class="small muted">' + E(t.id) + ' · ' +
      E(t.product || 'Microsoft') + ' · ' + E(Desk.fmtAgo(t.updatedAt)) + '</span></span>' + statusBadge(t.status) + '</a>';
  }
  function planCard(cu) {
    var plan = Desk.SLA_PLANS[planOf(cu)], am = cu.accountManagerId ? Desk.agent(cu.accountManagerId) : null;
    var rows = SEV_CODES.map(function (code) {
      var tg = plan[code];
      return '<li class="plan-row">' + sevChip(code) + '<span class="plan-txt"><strong>' + E(Desk.SEVERITIES[code].label) + '</strong>' +
        '<span class="small muted">First response ' + E(Desk.fmtMinutes(tg.response)) + ' · Resolution ' + E(Desk.fmtMinutes(tg.resolution)) +
        ' · ' + E(covText(tg.cov)) + '</span></span></li>';
    }).join('');
    return '<section class="card"><div class="card-h"><h2>Your support plan</h2><span class="spacer"></span>' +
      '<span class="badge brand">' + E(planOf(cu)) + '</span></div><div class="card-b stack">' +
      '<ul class="plan-list">' + rows + '</ul>' +
      '<p class="small muted">Account manager: ' + (am ? '<strong>' + E(am.name) + '</strong> · <a href="mailto:' + E(am.email) + '">' + E(am.email) + '</a>' : '–') + '</p>' +
      '<a href="#/sla">Full service level details</a></div></section>';
  }
  function homeView(c, cu) {
    var list = Desk.ticketsOf(cu.id);
    var openN = list.filter(function (t) { return t.status !== 'Resolved' && t.status !== 'Closed'; }).length;
    var awaitingN = list.filter(function (t) { return t.status === 'Waiting on customer'; }).length;
    var since = Date.now() - 30 * DAY;
    var resolvedN = list.filter(function (t) {
      return (t.status === 'Resolved' || t.status === 'Closed') && (t.resolvedAt || 0) >= since;
    }).length;
    var updates = list.filter(function (t) { return t.unreadCustomer > 0; }).sort(byUpdated);
    var canNew = canWrite(c);
    return '<section class="card hero"><div class="hero-text">' +
      '<h1>' + greeting() + ', ' + E(c.name) + '</h1>' +
      '<p class="muted">Here is what is happening with your Microsoft support at ' + E(cu.name) + '.</p></div>' +
      '<div class="hero-cta"><button type="button" class="btn primary lg" data-action="go" data-route="new"' +
      (canNew ? '' : ' disabled title="Only authorized contacts can open tickets"') + '>Report a problem or ask a question</button>' +
      '<span class="small muted">' + (canNew ? 'Tell us what happened. We reply within your plan’s first-response target.' :
        'Read-only access: an authorized contact of your company can open tickets for you.') + '</span></div></section>' +
      (canNew ? '' : unauthNotice(cu)) +
      '<section class="tiles">' + tile(openN, 'Open tickets', '', 'open') +
      tile(awaitingN, 'Awaiting your reply', 'warn', 'awaiting') +
      tile(resolvedN, 'Resolved in the last 30 days', 'ok', 'closed') + '</section>' +
      '<div class="two-col"><section class="card"><div class="card-h"><h2>Updates for you</h2><span class="spacer"></span>' +
      '<span class="muted small">' + updates.length + ' with new activity</span></div>' +
      (updates.length ? '<div class="update-list">' + updates.map(updateRow).join('') + '</div>' :
        '<div class="empty">No new updates. You are all caught up.</div>') + '</section>' +
      planCard(cu) + '</div>';
  }

  /* ---------- tickets list ---------- */
  function ticketRow(t) {
    var unread = t.unreadCustomer > 0;
    return '<tr class="click' + (unread ? ' unread' : '') + '" data-action="open" data-id="' + E(t.id) + '">' +
      '<td>' + (unread ? '<span class="count" title="New updates">' + t.unreadCustomer + '</span>' : '') + '</td>' +
      '<td class="mono nowrap"><a href="#/ticket/' + E(t.id) + '">' + E(t.id) + '</a></td>' +
      '<td>' + sevChip(t.severity) + '</td>' +
      '<td class="title-cell">' + E(t.title) + '</td>' +
      '<td class="hide-sm">' + E(t.product || '–') + '</td>' +
      '<td>' + statusBadge(t.status) + '</td>' +
      '<td class="hide-sm nowrap">' + E(Desk.authorName('contact', t.contactId)) + '</td>' +
      '<td class="nowrap muted" title="' + E(Desk.fmtDate(t.updatedAt)) + '">' + E(Desk.fmtAgo(t.updatedAt)) + '</td></tr>';
  }
  function ticketsView(c, cu) {
    var q = ui.q.trim().toLowerCase();
    var list = Desk.ticketsOf(cu.id).filter(function (t) {
      return ui.scope === 'all' || t.contactId === c.id;
    }).filter(function (t) {
      return ui.group === 'all' || GROUP_STATUSES[ui.group].indexOf(t.status) !== -1;
    }).filter(function (t) {
      if (!q) return true;
      var hay = [t.id, t.title, t.product, Desk.authorName('contact', t.contactId)].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    }).sort(byUpdated);
    var rows = list.map(ticketRow).join('');
    return '<div class="page-head"><div><h1>' + (ui.scope === 'all' ? 'All company tickets' : 'My tickets') + '</h1>' +
      '<p class="muted">Requests for ' + E(cu.name) + '. Select a row to read the conversation.</p></div>' +
      '<button type="button" class="btn primary" data-action="go" data-route="new"' +
      (canWrite(c) ? '' : ' disabled title="Only authorized contacts can open tickets"') + '>New ticket</button></div>' +
      (canWrite(c) ? '' : unauthNotice(cu)) +
      '<section class="card"><div class="card-b stack"><div class="toolbar">' +
      seg([['mine', 'My tickets'], ['all', 'All company tickets']], ui.scope, 'scope') +
      '<input type="search" id="q" data-field="q" value="' + E(ui.q) + '" placeholder="Search by ID, title or product" aria-label="Search tickets">' +
      '</div><div class="toolbar">' + seg(GROUPS, ui.group, 'group') + '</div></div>' +
      '<div class="table-wrap">' + (list.length ?
        '<table class="tbl"><thead><tr><th></th><th>ID</th><th>Sev.</th><th>Title</th><th class="hide-sm">Product</th>' +
        '<th>Status</th><th class="hide-sm">Requested by</th><th>Last update</th></tr></thead><tbody>' + rows + '</tbody></table>' :
        '<div class="empty">No tickets match these filters.</div>') +
      '</div></section>';
  }

  /* ---------- ticket detail ---------- */
  function eventText(h) {
    var s;
    if (/^Ticket created/.test(h.text)) return 'Request received';
    if ((s = /^Status changed: (.+) → (.+)$/.exec(h.text))) return 'Status: ' + friendly(s[1]) + ' → ' + friendly(s[2]);
    if ((s = /^Severity changed: ([A-D]) → ([A-D])$/.exec(h.text))) return 'Severity changed from ' + s[1] + ' to ' + s[2];
    return null; // every other history entry stays internal
  }
  function messageHtml(c, m) {
    var mine = m.authorType === 'contact' && m.authorId === c.id;
    var name = m.authorType === 'agent' ? Desk.authorName('agent', m.authorId) : Desk.authorName('contact', m.authorId);
    var who = m.authorType === 'agent' ? name + ' · Northwind Support' : (mine ? 'You' : name);
    return '<div class="msg' + (mine ? ' mine' : '') + '"><span class="avatar">' + E(Desk.initials(name)) + '</span>' +
      '<div class="msg-body"><div class="meta">' + E(who) + ' · ' + E(Desk.fmtDate(m.at)) + '</div>' +
      '<div class="bubble">' + E(m.body) + '</div></div></div>';
  }
  function conversationCard(c, cu, t, writer, requester) {
    var items = [];
    t.messages.forEach(function (m) { if (!m.internal) items.push({ at: m.at, msg: m }); });
    t.history.forEach(function (h) {
      var txt = eventText(h);
      if (txt) items.push({ at: h.at, text: txt });
    });
    items.sort(function (a, b) { return a.at - b.at; });
    var thread = items.map(function (it) {
      return it.msg ? messageHtml(c, it.msg) : '<div class="event">' + E(it.text) + ' · ' + E(Desk.fmtDate(it.at)) + '</div>';
    }).join('') || '<div class="empty">No messages yet.</div>';
    var composer;
    if (!writer && !requester) {
      composer = '<div class="notice warn">Only authorized contacts of ' + E(cu.name) + ' and the requester can reply to this ticket. ' +
        'You can read the full conversation at any time.</div>';
    } else if (t.status === 'Closed') {
      composer = '<div class="notice">This ticket is closed. Please open a new ticket if you need further help.</div>';
    } else {
      composer = '<div class="composer field-wrap' + (replyErrors.reply ? ' has-error' : '') + '">' +
        '<label class="field" for="reply">Your reply</label>' +
        '<textarea id="reply" data-field="reply" data-id="' + E(t.id) + '" placeholder="Write a reply to our engineers">' +
        E(drafts[t.id] || '') + '</textarea>' +
        '<div class="field-err" data-err="reply">' + E(replyErrors.reply || '') + '</div>' +
        '<div class="row wrap"><span class="small muted">Press Ctrl+Enter to send</span><span class="spacer"></span>' +
        '<button type="button" class="btn primary" data-action="send-reply" data-id="' + E(t.id) + '">Send reply</button></div></div>';
    }
    return '<section class="card"><div class="card-h"><h2>Conversation</h2></div><div class="card-b stack">' +
      '<div class="thread">' + thread + '</div>' + composer + '</div></section>';
  }
  function stepper(t) {
    var idx = STEP_INDEX[t.status];
    var labels = ['Received', 'In progress',
      idx === 2 ? friendly(t.status) : 'Awaiting your reply / Escalated to Microsoft', 'Resolved', 'Closed'];
    return '<ol class="stepper" aria-label="Ticket progress">' + labels.map(function (l, i) {
      var cls = i < idx ? 'done' : i === idx ? 'current' : 'todo';
      return '<li class="step ' + cls + '"' + (i === idx ? ' aria-current="step"' : '') + '>' +
        '<span class="step-n">' + (i < idx ? '&#10003;' : i + 1) + '</span><span class="step-l">' + E(l) + '</span></li>';
    }).join('') + '</ol>';
  }
  function assigneeName(t) {
    var a = t.assigneeId ? Desk.agent(t.assigneeId) : null;
    return a ? a.name : 'Not yet assigned';
  }
  function detailsCard(t) {
    var rows = [
      ['Product', t.product || '–'],
      ['Area', areaName(t.categoryId)],
      ['Reason', t.reason || '–'],
      ['Case type', t.caseType || '–'],
      ['Environment', t.environment || '–'],
      ['Created', Desk.fmtDate(t.createdAt)],
      ['Requested by', Desk.authorName('contact', t.contactId)],
      ['Assigned engineer', assigneeName(t)]
    ];
    if (t.msCaseNumber) rows.push(['Microsoft case no.', t.msCaseNumber]);
    return '<section class="card"><div class="card-h"><h2>Details</h2></div><div class="card-b"><dl class="kv">' +
      rows.map(function (r) { return '<dt>' + E(r[0]) + '</dt><dd>' + E(r[1]) + '</dd>'; }).join('') +
      '</dl></div></section>';
  }
  function clockText(clk, kind) {
    if (clk.stoppedAt) {
      if (kind === 'response') return clk.state === 'met' ? 'Responded in time' : 'Responded after target';
      return clk.state === 'met' ? 'Resolved in time' : 'Resolved after target';
    }
    if (clk.state === 'breached') return 'Overdue';
    return 'Due by ' + Desk.fmtDate(clk.dueAt);
  }
  function clockBlock(label, clk, kind) {
    var pct = Math.min(100, Math.round(clk.pct * 100));
    return '<div class="sla ' + E(clk.state) + '"><div class="sla-top"><strong>' + E(label) + ':</strong>' +
      '<span class="sla-state">' + E(clockText(clk, kind)) + '</span></div>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="small muted">Target ' + E(Desk.fmtDuration(clk.targetMs)) + ' · ' + E(covText(clk.cov)) + '</div></div>';
  }
  function slaCard(t, sla) {
    var paused = (t.pauses || []).some(function (p) { return !p.to; });
    return '<section class="card"><div class="card-h"><h2>Service level</h2></div><div class="card-b stack">' +
      clockBlock('First response', sla.response, 'response') +
      clockBlock('Target resolution', sla.resolution, 'resolution') +
      (paused ? '<div class="notice small">Clock paused while we wait for your reply. It resumes as soon as you respond.</div>' : '') +
      '</div></section>';
  }
  function ticketView(c, cu, id) {
    var t = visibleTicket(c, id);
    if (!t) {
      return '<section class="card empty-page"><h1>Ticket not found</h1>' +
        '<p class="muted">We could not find this ticket for your company. Check the ticket ID or go back to your tickets.</p>' +
        '<p><button type="button" class="btn" data-action="go" data-route="tickets">Back to tickets</button></p></section>';
    }
    var writer = canWrite(c), requester = t.contactId === c.id;
    var closed = t.status === 'Closed', resolved = t.status === 'Resolved';
    var acts = '';
    if (writer && !closed) {
      acts = resolved ? actionBtn('reopen', t.id, 'Reopen') + actionBtn('close', t.id, 'Close ticket') :
        actionBtn('resolve', t.id, 'Mark as resolved', 'primary');
      acts += actionBtn('sev-modal', t.id, 'Request severity change');
    }
    var head = '<section class="card ticket-head"><div class="card-b stack">' +
      '<div class="row wrap">' + sevChip(t.severity) + '<span class="mono muted">' + E(t.id) + '</span>' + statusBadge(t.status) +
      '<span class="small muted">' + E((Desk.SEVERITIES[t.severity] || { label: t.severity }).label) + ' severity</span></div>' +
      '<h1 class="ticket-title">' + E(t.title) + '</h1>' +
      '<p class="small muted">Opened ' + E(Desk.fmtDate(t.createdAt)) + ' by ' + E(Desk.authorName('contact', t.contactId)) +
      ' · last update ' + E(Desk.fmtAgo(t.updatedAt)) + '</p>' +
      (acts ? '<div class="row wrap">' + acts + '</div>' : '') + '</div></section>';
    var main = '<div class="stack"><a class="back-link small" href="#/tickets">&larr; All tickets</a>' + head +
      '<section class="card"><div class="card-b">' + stepper(t) + '</div></section>' +
      conversationCard(c, cu, t, writer, requester) + '</div>';
    var side = '<aside>' + detailsCard(t) + slaCard(t, Desk.sla(t)) + '</aside>';
    return '<div class="detail-grid">' + main + side + '</div>';
  }

  /* ---------- new ticket ---------- */
  function sevCards(cu) {
    var plan = Desk.SLA_PLANS[planOf(cu)];
    return SEV_CODES.map(function (code) {
      var s = Desk.SEVERITIES[code], tg = plan[code], on = form.severity === code;
      return '<button type="button" class="sev-card' + (on ? ' selected' : '') + '" data-action="pick-sev" data-id="' + code +
        '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="sev-head"><span class="sev ' + code + '">' + code + '</span><strong>' + E(s.label) + '</strong></span>' +
        '<span class="small sev-desc">' + E(s.desc) + '</span>' +
        '<span class="sev-targets small"><span>First response <b>' + E(Desk.fmtMinutes(tg.response)) + '</b></span>' +
        '<span>Resolution <b>' + E(Desk.fmtMinutes(tg.resolution)) + '</b></span>' +
        '<span>Coverage <b>' + E(covText(tg.cov)) + '</b></span></span></button>';
    }).join('');
  }
  function fieldErr(key) { return '<div class="field-err" data-err="' + key + '">' + E(formErrors[key] || '') + '</div>'; }
  function wrapClass(key) { return 'field-wrap' + (formErrors[key] ? ' has-error' : ''); }
  function newView(c, cu) {
    var head = '<div class="page-head"><div><h1>Report a problem or ask a question</h1>' +
      '<p class="muted">Three short steps. Your request goes straight to the Northwind service desk.</p></div></div>';
    if (!canWrite(c)) {
      return head + unauthNotice(cu) +
        '<section class="card empty"><p>You can follow your company’s existing requests under <a href="#/tickets">My tickets</a>.</p></section>';
    }
    var f = form, cats = areas();
    var areaCards = cats.map(function (a) {
      var on = f.categoryId === a.id;
      return '<button type="button" class="choice' + (on ? ' selected' : '') + '" data-action="pick-area" data-id="' + E(a.id) +
        '" aria-pressed="' + (on ? 'true' : 'false') + '"><span class="choice-name">' + E(a.name) + '</span>' +
        '<span class="small muted">' + (a.products ? a.products.length : 0) + ' products</span></button>';
    }).join('');
    var products = productsOf(f.categoryId), reasons = reasonsOf(f.categoryId, f.product);
    var caseOpts = Desk.CASE_TYPES.map(function (t) {
      return '<option value="' + E(t) + '"' + (f.caseType === t ? ' selected' : '') + '>' + E(t) + '</option>';
    }).join('');
    var prodOpts = '<option value="">' + (f.categoryId ? 'Select a product…' : 'Choose an area first') + '</option>' +
      products.map(function (p) { return '<option value="' + E(p) + '"' + (f.product === p ? ' selected' : '') + '>' + E(p) + '</option>'; }).join('');
    var reasonOpts = '<option value="">' + (f.product ? 'Select a reason…' : 'Choose a product first') + '</option>' +
      reasons.map(function (r) { return '<option value="' + E(r) + '"' + (f.reason === r ? ' selected' : '') + '>' + E(r) + '</option>'; }).join('');
    var envOpts = '<option value="">Select…</option>' + ENVIRONMENTS.map(function (e) {
      return '<option value="' + E(e) + '"' + (f.environment === e ? ' selected' : '') + '>' + E(e) + '</option>';
    }).join('');
    return head + '<form class="stack" data-form="new" novalidate>' +
      '<section class="card form-section"><div class="section-title"><span class="step-badge">1</span><div>' +
      '<h2>What is it about?</h2><p class="small muted">Choose the type of request, the Microsoft area and the product.</p></div></div>' +
      '<div class="' + wrapClass('caseType') + '"><label class="field" for="f-caseType">Type of request</label>' +
      '<select id="f-caseType" data-field="caseType">' + caseOpts + '</select>' + fieldErr('caseType') + '</div>' +
      '<div class="' + wrapClass('categoryId') + '"><span class="field-label">Microsoft area</span>' +
      '<div class="choice-grid" role="group" aria-label="Microsoft area">' + areaCards + '</div>' + fieldErr('categoryId') + '</div>' +
      '<div class="form-two">' +
      '<div class="' + wrapClass('product') + '"><label class="field" for="f-product">Product</label>' +
      '<select id="f-product" data-field="product"' + (f.categoryId ? '' : ' disabled') + '>' + prodOpts + '</select>' + fieldErr('product') + '</div>' +
      '<div class="' + wrapClass('reason') + '"><label class="field" for="f-reason">Reason</label>' +
      '<select id="f-reason" data-field="reason"' + (f.product ? '' : ' disabled') + '>' + reasonOpts + '</select>' + fieldErr('reason') + '</div>' +
      '</div></section>' +
      '<section class="card form-section"><div class="section-title"><span class="step-badge">2</span><div>' +
      '<h2>How urgent is it?</h2><p class="small muted">Targets shown are for your ' + E(planOf(cu)) + ' plan. ' +
      'Choose the severity that matches the business impact.</p></div></div>' +
      '<div class="sev-grid">' + sevCards(cu) + '</div>' + fieldErr('severity') +
      (f.severity === 'A' ? '<div class="' + wrapClass('confirmA') + '"><label class="check">' +
        '<input type="checkbox" id="f-confirmA" data-field="confirmA"' + (f.confirmA ? ' checked' : '') + '>' +
        '<span>I confirm this is a production-down situation and a contact is available 24x7</span></label>' +
        fieldErr('confirmA') + '</div>' : '') +
      '</section>' +
      '<section class="card form-section"><div class="section-title"><span class="step-badge">3</span><div>' +
      '<h2>Tell us more</h2><p class="small muted">Describe what you see and who is affected.</p></div></div>' +
      '<div class="' + wrapClass('title') + '"><label class="field" for="f-title">Short title</label>' +
      '<input type="text" id="f-title" data-field="title" maxlength="140" value="' + E(f.title) + '" placeholder="e.g. Users cannot open shared mailboxes since 08:00">' +
      fieldErr('title') + '</div>' +
      '<div class="' + wrapClass('description') + '"><label class="field" for="f-description">What happened or what do you need?</label>' +
      '<textarea id="f-description" data-field="description" placeholder="Steps, error messages, what you already tried">' + E(f.description) + '</textarea>' +
      fieldErr('description') + '</div>' +
      '<div class="' + wrapClass('impact') + '"><label class="field" for="f-impact">Business impact</label>' +
      '<textarea id="f-impact" rows="2" data-field="impact" placeholder="Who is affected and what is blocked?">' + E(f.impact) + '</textarea>' +
      fieldErr('impact') + '</div>' +
      '<div class="form-two"><div class="' + wrapClass('environment') + '"><label class="field" for="f-environment">Environment</label>' +
      '<select id="f-environment" data-field="environment">' + envOpts + '</select>' + fieldErr('environment') + '</div>' +
      '<div class="' + wrapClass('phone') + '"><label class="field" for="f-phone">Callback phone <span class="hint">(optional)</span></label>' +
      '<input type="tel" id="f-phone" data-field="phone" value="' + E(f.phone) + '" placeholder="+44 20 0000 0000">' + fieldErr('phone') + '</div></div>' +
      '</section>' +
      '<div class="row wrap form-actions"><span class="small muted">Your name and email are taken from your contact profile.</span>' +
      '<span class="spacer"></span><a class="btn ghost" href="#/tickets">Cancel</a>' +
      '<button type="submit" class="btn primary">Submit request</button></div></form>';
  }
  function validateNew() {
    var f = form, e = {};
    if (!f.caseType) e.caseType = 'Choose a request type.';
    if (!f.categoryId) e.categoryId = 'Choose the Microsoft area.';
    if (!f.product) e.product = f.categoryId ? 'Choose a product.' : 'Choose an area first.';
    if (!f.reason) e.reason = f.product ? 'Choose the reason closest to your request.' : 'Choose a product first.';
    if (!f.severity) e.severity = 'Choose a severity.';
    if (f.severity === 'A' && !f.confirmA) e.confirmA = 'Please confirm to submit a Critical (A) request.';
    if (!f.title.trim()) e.title = 'Please give your request a short title.';
    if (!f.description.trim()) e.description = 'Please describe the problem or question.';
    else if (f.description.trim().length < 20) e.description = 'Please add a little more detail (at least 20 characters).';
    if (!f.impact.trim()) e.impact = 'Describe the business impact, for example who is affected and what is blocked.';
    if (!f.environment) e.environment = 'Select the environment.';
    if (f.phone.trim() && !/^\+?[0-9 ()\/.\-]{6,}$/.test(f.phone.trim())) e.phone = 'Enter a valid phone number or leave the field empty.';
    return e;
  }
  function focusFirstError(key) {
    var box = app.querySelector('[data-err="' + key + '"]');
    if (box && box.scrollIntoView) box.scrollIntoView({ block: 'center' });
    var input = document.getElementById('f-' + key);
    if (input) input.focus();
  }
  function submitNew() {
    var c = me(), cu = c && myCustomer(c);
    if (!c || !cu || !canWrite(c)) {
      toast('Only authorized contacts can open tickets.', 'error');
      render();
      return;
    }
    formErrors = validateNew();
    var keys = Object.keys(formErrors);
    if (keys.length) { render(); focusFirstError(keys[0]); return; }
    var f = form, description = f.description.trim();
    if (f.phone.trim()) description += '\n\nCallback phone: ' + f.phone.trim();
    try {
      var t = Desk.createTicket({
        customerId: cu.id, contactId: c.id, title: f.title.trim(), description: description,
        severity: f.severity, caseType: f.caseType, categoryId: f.categoryId, product: f.product,
        reason: f.reason, environment: f.environment, impact: f.impact.trim()
      }, { type: 'contact', id: c.id });
      var tg = Desk.SLA_PLANS[planOf(cu)][t.severity];
      form = blankForm();
      formErrors = {};
      toast('Ticket ' + t.id + ' created. First response target: ' + Desk.fmtMinutes(tg.response) + ' (' + covText(tg.cov) + ').');
      goTo('ticket/' + t.id);
    } catch (err) {
      toast(err.message || 'The ticket could not be created.', 'error');
    }
  }

  /* ---------- contacts ---------- */
  function contactTable(title, list, cur, authorized) {
    var rows = list.map(function (x) {
      return '<tr><td><strong>' + E(x.name) + '</strong>' + (x.id === cur.id ? ' <span class="badge">You</span>' : '') + '</td>' +
        '<td>' + E(x.role) + '</td>' +
        '<td><a href="mailto:' + E(x.email) + '">' + E(x.email) + '</a></td>' +
        '<td class="nowrap">' + E(x.phone || '–') + '</td>' +
        '<td>' + (authorized ? '<span class="badge ok">Authorized contact</span>' : '<span class="badge">Contact (read-only)</span>') + '</td></tr>';
    }).join('');
    return '<section class="card"><div class="card-h"><h2>' + E(title) + '</h2><span class="spacer"></span>' +
      '<span class="muted small">' + list.length + '</span></div><div class="table-wrap">' +
      (list.length ? '<table class="tbl"><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Phone</th><th>Access</th></tr></thead><tbody>' +
        rows + '</tbody></table>' : '<div class="empty">None</div>') + '</div></section>';
  }
  function contactsView(c, cu) {
    var list = Desk.contactsOf(cu.id);
    var auth = list.filter(function (x) { return x.authorized && x.active !== false; });
    var other = list.filter(function (x) { return !(x.authorized && x.active !== false); });
    var am = cu.accountManagerId ? Desk.agent(cu.accountManagerId) : null;
    return '<div class="page-head"><div><h1>Contacts at ' + E(cu.name) + '</h1>' +
      '<p class="muted">People at your company who are registered with Northwind Service Desk.</p></div></div>' +
      '<div class="notice">To change authorized contacts, please ask your account manager.' +
      (am ? ' Your account manager is <strong>' + E(am.name) + '</strong> (' + E(am.role) + ', ' + E(am.team) + '), ' +
        '<a href="mailto:' + E(am.email) + '">' + E(am.email) + '</a>.' : '') + '</div>' +
      contactTable('Authorized contacts', auth, c, true) +
      contactTable('Other contacts', other, c, false) +
      '<p class="small muted">This list is read-only. Authorized contacts can open tickets and approve severity changes; all contacts can read company tickets.</p>';
  }

  /* ---------- service levels ---------- */
  function slaView(cu) {
    var plan = planOf(cu), matrix = Desk.SLA_PLANS[plan];
    var rows = SEV_CODES.map(function (code) {
      var s = Desk.SEVERITIES[code], tg = matrix[code];
      return '<tr><td>' + sevChip(code) + '</td><td><strong>' + E(s.label) + '</strong><div class="small muted">' + E(s.desc) + '</div></td>' +
        '<td class="nowrap">' + E(Desk.fmtMinutes(tg.response)) + '</td><td class="nowrap">' + E(Desk.fmtMinutes(tg.resolution)) + '</td>' +
        '<td class="nowrap">' + E(covText(tg.cov)) + '</td></tr>';
    }).join('');
    var days = Desk.BUSINESS.days;
    var dayRange = DAY_NAMES[days[0]] + ' to ' + DAY_NAMES[days[days.length - 1]];
    var hours = pad(Desk.BUSINESS.startHour) + ':00 – ' + pad(Desk.BUSINESS.endHour) + ':00';
    return '<div class="page-head"><div><h1>Service levels</h1>' +
      '<p class="muted">Your plan is <strong>' + E(plan) + '</strong>. These targets apply to every ticket your company opens.</p></div></div>' +
      '<section class="card"><div class="card-h"><h2>Targets by severity</h2></div><div class="table-wrap">' +
      '<table class="tbl sla-table"><thead><tr><th>Sev.</th><th>Definition</th><th>First response</th><th>Resolution</th><th>Coverage</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></section>' +
      '<div class="two-col">' +
      '<section class="card"><div class="card-h"><h2>Business hours</h2></div><div class="card-b stack">' +
      '<p class="big-hours">' + E(hours) + '</p>' +
      '<p class="small muted">' + E(dayRange) + ', local time</p>' +
      '<p>Targets with <strong>business hours</strong> coverage only count time inside these hours. Targets marked <strong>24x7</strong> count every hour of every day.</p>' +
      '</div></section>' +
      '<section class="card"><div class="card-h"><h2>How the clocks work</h2></div><div class="card-b"><ul class="plain-list">' +
      '<li><strong>First response</strong> runs from the moment your request is received until our engineer first replies.</li>' +
      '<li><strong>Target resolution</strong> runs until the ticket is marked Resolved.</li>' +
      '<li>The resolution clock <strong>pauses while the ticket is ' + E(friendly('Waiting on customer')) +
      '</strong>, so time spent waiting for your answer is not counted. It resumes as soon as you reply.</li>' +
      '</ul></div></section></div>';
  }

  /* ---------- modal: request severity change ---------- */
  function openSeverity(id) {
    var c = me(), t = visibleTicket(c, id);
    if (!t || !canWrite(c) || t.status === 'Closed') return;
    modal = { ticketId: id, sev: '', just: '', error: '' };
    renderModal();
  }
  function renderModal() {
    if (!modal) { modalRoot.innerHTML = ''; return; }
    var c = me(), t = visibleTicket(c, modal.ticketId);
    if (!t) { closeModal(); return; }
    var opts = SEV_CODES.filter(function (s) { return s !== t.severity; }).map(function (s) {
      return '<option value="' + s + '"' + (modal.sev === s ? ' selected' : '') + '>' + s + ' – ' + E(Desk.SEVERITIES[s].label) + '</option>';
    }).join('');
    modalRoot.innerHTML = '<div class="modal-back" data-action="modal-backdrop">' +
      '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="modal-h"><h2 id="modal-title">Request a severity change</h2></div>' +
      '<div class="modal-b stack">' +
      '<p class="muted">Current severity of ' + E(t.id) + ': <strong>' + E(t.severity + ' – ' + (Desk.SEVERITIES[t.severity] || { label: '' }).label) +
      '</strong>. The change is recorded on the ticket together with your justification, and our engineers will review it.</p>' +
      '<label class="field" for="m-sev">New severity</label>' +
      '<select id="m-sev" data-mfield="sev"><option value="">Select…</option>' + opts + '</select>' +
      '<label class="field" for="m-just">Justification</label>' +
      '<textarea id="m-just" data-mfield="just" placeholder="Why does the impact or urgency change?">' + E(modal.just) + '</textarea>' +
      '<div class="field-err" data-merr>' + E(modal.error) + '</div>' +
      '</div>' +
      '<div class="modal-f"><button type="button" class="btn" data-action="modal-close">Cancel</button>' +
      '<button type="button" class="btn primary" data-action="modal-submit">Send request</button></div>' +
      '</div></div>';
    var sel = document.getElementById('m-sev');
    if (sel) sel.focus();
  }
  function setModalError(msg) {
    modal.error = msg;
    var box = modalRoot.querySelector('[data-merr]');
    if (box) box.textContent = msg;
  }
  function closeModal() {
    modal = null;
    renderModal();
    if (renderPending) render();
  }
  function submitModal() {
    var c = me(), t = modal && visibleTicket(c, modal.ticketId);
    if (!t) { closeModal(); return; }
    var just = (modal.just || '').trim();
    if (!modal.sev || modal.sev === t.severity) { setModalError('Choose a different severity.'); return; }
    if (!just) { setModalError('Please explain why the severity should change.'); return; }
    var id = t.id, from = t.severity, to = modal.sev;
    closeModal();
    Desk.updateTicket(id, { severity: to }, { type: 'contact', id: c.id });
    Desk.addMessage(id, {
      authorType: 'contact', authorId: c.id, internal: false,
      body: 'Severity change requested: ' + from + ' → ' + to + '\n\nJustification: ' + just
    });
    toast('Severity change requested for ' + id + '. Our engineers will review it.');
  }

  /* ---------- actions ---------- */
  function signIn(id) {
    var ct = Desk.contact(id);
    if (!ct) return;
    Desk.session.set('portal', id);
    resetState();
    lastSnap = snapshotOf(ct.customerId);
    if (!location.hash) goTo('home'); else render();
  }
  function signOut() {
    Desk.session.set('portal', null);
    modal = null;
    renderModal();
    resetState();
    lastSnap = null;
    render();
  }
  function setStatus(id, status, message) {
    var c = me(), t = visibleTicket(c, id);
    if (!t || !canWrite(c)) return;
    Desk.updateTicket(id, { status: status }, { type: 'contact', id: c.id });
    toast(message);
  }
  function sendReply(id) {
    var c = me(), t = visibleTicket(c, id);
    if (!t || !(canWrite(c) || t.contactId === c.id) || t.status === 'Closed') return;
    var body = (drafts[id] || '').trim();
    if (!body) {
      replyErrors.reply = 'Please write a message before sending.';
      render();
      return;
    }
    drafts[id] = '';            // clear before the mutation re-renders the view
    delete replyErrors.reply;
    Desk.addMessage(id, { authorType: 'contact', authorId: c.id, body: body, internal: false });
    toast('Reply sent on ' + id + '.');
    var ta = document.getElementById('reply');
    if (ta) ta.focus();
  }

  /* ---------- toasts ---------- */
  function toast(msg, kind) {
    var el = document.createElement('div');
    el.className = 'toast' + (kind === 'error' ? ' toast-error' : '');
    el.setAttribute('role', 'status');
    el.textContent = msg;                 // textContent: never parsed as HTML
    toastRoot.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 5000);
  }

  /* ---------- live sync from the other GUI / other tabs ---------- */
  function snapshotOf(customerId) {
    var snap = {};
    Desk.ticketsOf(customerId).forEach(function (t) {
      snap[t.id] = { unread: t.unreadCustomer || 0, replies: agentReplies(t).length };
    });
    return snap;
  }
  function diffNotes(c) {
    var now = snapshotOf(c.customerId), prev = lastSnap, notes = [];
    lastSnap = now;
    if (!prev) return notes;
    Object.keys(now).forEach(function (id) {
      var before = prev[id] || { unread: 0, replies: 0 }, after = now[id];
      if (after.unread <= before.unread) return;
      var t = Desk.ticket(id), replies = agentReplies(t), last = replies[replies.length - 1];
      if (after.replies > before.replies && last) {
        notes.push('New reply from ' + Desk.authorName('agent', last.authorId) + ' on ' + id);
      } else {
        notes.push('Status update on ' + id + ': ' + friendly(t.status));
      }
    });
    return notes;
  }
  function onData() {
    var c = me();
    if (!c || !myCustomer(c)) { lastSnap = null; render(); return; }
    diffNotes(c).forEach(function (n) { toast(n); });
    var r = parseRoute();
    if (r.name === 'ticket') {
      var t = visibleTicket(c, r.id);
      if (t && t.unreadCustomer > 0) {
        Desk.markRead(t.id, 'customer');   // notifies again, which renders
        return;
      }
    }
    render();
  }

  /* ---------- event delegation ---------- */
  var ACTIONS = {
    signin: function (el) { signIn(el.getAttribute('data-id')); },
    signout: signOut,
    go: function (el) {
      if (el.getAttribute('data-group')) ui.group = el.getAttribute('data-group');
      goTo(el.getAttribute('data-route'));
    },
    open: function (el) { goTo('ticket/' + el.getAttribute('data-id')); },
    scope: function (el) { ui.scope = el.getAttribute('data-value'); render(); },
    group: function (el) { ui.group = el.getAttribute('data-value'); render(); },
    'pick-area': function (el) {
      form.categoryId = el.getAttribute('data-id');
      form.product = '';
      form.reason = '';
      delete formErrors.categoryId;
      render();
    },
    'pick-sev': function (el) {
      form.severity = el.getAttribute('data-id');
      if (form.severity !== 'A') form.confirmA = false;
      delete formErrors.severity;
      render();
    },
    'send-reply': function (el) { sendReply(el.getAttribute('data-id')); },
    resolve: function (el) { setStatus(el.getAttribute('data-id'), 'Resolved', 'Marked as resolved. Thank you! You can reopen the ticket at any time.'); },
    reopen: function (el) { setStatus(el.getAttribute('data-id'), 'Open', 'Ticket reopened. An engineer has been notified.'); },
    close: function (el) { setStatus(el.getAttribute('data-id'), 'Closed', 'Ticket closed. Thank you for working with us.'); },
    'sev-modal': function (el) { openSeverity(el.getAttribute('data-id')); },
    'modal-close': closeModal,
    'modal-submit': submitModal,
    'modal-backdrop': function (el, e) { if (e.target === el) closeModal(); }
  };

  function onClick(e) {
    var el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    var fn = ACTIONS[el.getAttribute('data-action')];
    if (fn) fn(el, e);
  }
  function onField(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var mf = el.getAttribute('data-mfield');
    if (mf) {
      if (modal) { if (mf === 'sev') modal.sev = el.value; if (mf === 'just') modal.just = el.value; }
      return;
    }
    var f = el.getAttribute('data-field');
    if (!f) return;
    var isChange = e.type === 'change';
    if (f === 'reply') {
      drafts[el.getAttribute('data-id')] = el.value;
      delete replyErrors.reply;
      clearErr('reply');
      return;
    }
    if (f === 'q') {
      if (!isChange) { ui.q = el.value; render(); }
      return;
    }
    if (FORM_KEYS.indexOf(f) === -1 && f !== 'product') return;
    var val = el.type === 'checkbox' ? el.checked : el.value;
    if (f === 'product') {
      form.product = val;
      form.reason = '';
      delete formErrors.product;
      if (isChange) render();
      return;
    }
    form[f] = val;
    if (formErrors[f]) { delete formErrors[f]; clearErr(f); }
  }
  function clearErr(key) {
    var box = app.querySelector('[data-err="' + key + '"]');
    if (box) {
      box.textContent = '';
      var wrap = box.closest ? box.closest('.field-wrap') : null;
      if (wrap) wrap.classList.remove('has-error');
    }
  }

  function wire() {
    document.addEventListener('click', onClick);
    document.addEventListener('input', onField);
    document.addEventListener('change', onField);
    document.addEventListener('submit', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-form') === 'new') {
        e.preventDefault();
        submitNew();
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal) { closeModal(); return; }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.id === 'reply') {
        e.preventDefault();
        sendReply(e.target.getAttribute('data-id'));
      }
    });
    window.addEventListener('hashchange', onData);
    Desk.subscribe(onData);                       // engineer GUI or another tab changed data
    setInterval(render, 30000);                   // refresh SLA timers
  }

  function init() {
    app = document.getElementById('app');
    modalRoot = document.getElementById('modal-root');
    toastRoot = document.getElementById('toasts');
    resetState();
    var c = me();
    if (c) lastSnap = snapshotOf(c.customerId);
    wire();
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
