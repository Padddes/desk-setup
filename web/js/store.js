/* ServiceDesk mockup – shared data layer (no backend).
 * Both GUIs (agent.html, portal.html) load this file. State lives in localStorage,
 * so two tabs / iframes see each other's changes instantly via the "storage" event.
 * Everything is exposed on the global `Desk`. See docs/CONCEPT.md for the data model.
 */
(function () {
  'use strict';
  var KEY = 'desk.db.v2';
  var MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  var Desk = (window.Desk = window.Desk || {});

  /* ---------- reference data ---------- */
  Desk.SEVERITIES = {
    A: { code: 'A', label: 'Critical', desc: 'Production down or business-critical service unavailable. No workaround.' },
    B: { code: 'B', label: 'High', desc: 'Major functionality severely impaired. Workaround is difficult or unavailable.' },
    C: { code: 'C', label: 'Medium', desc: 'Partial, non-critical loss of functionality. A workaround exists.' },
    D: { code: 'D', label: 'Low', desc: 'General question, advisory or cosmetic issue. No business impact.' }
  };
  Desk.STATUSES = ['New', 'Open', 'Waiting on customer', 'Waiting on Microsoft', 'Resolved', 'Closed'];
  Desk.PAUSE_STATUSES = ['Waiting on customer']; // resolution clock stops in these
  Desk.CASE_TYPES = ['Incident / Break-fix', 'Service request', 'Question / How-to', 'Advisory / Consulting', 'Change request', 'Security incident', 'Billing / Licensing'];
  Desk.BUSINESS = { startHour: 8, endHour: 18, days: [1, 2, 3, 4, 5] }; // Mon-Fri 08:00-18:00 local

  // minutes; cov = '24x7' or 'business'
  Desk.SLA_PLANS = {
    Premium: {
      A: { response: 15, resolution: 4 * 60, cov: '24x7' },
      B: { response: 60, resolution: 8 * 60, cov: '24x7' },
      C: { response: 4 * 60, resolution: 2 * 10 * 60, cov: 'business' },
      D: { response: 8 * 60, resolution: 5 * 10 * 60, cov: 'business' }
    },
    Standard: {
      A: { response: 30, resolution: 8 * 60, cov: '24x7' },
      B: { response: 2 * 60, resolution: 10 * 60, cov: 'business' },
      C: { response: 8 * 60, resolution: 3 * 10 * 60, cov: 'business' },
      D: { response: 10 * 60, resolution: 7 * 10 * 60, cov: 'business' }
    },
    Basic: {
      A: { response: 60, resolution: 10 * 60, cov: 'business' },
      B: { response: 4 * 60, resolution: 2 * 10 * 60, cov: 'business' },
      C: { response: 10 * 60, resolution: 5 * 10 * 60, cov: 'business' },
      D: { response: 2 * 10 * 60, resolution: 10 * 10 * 60, cov: 'business' }
    }
  };
  Desk.WARN_AT = 0.75; // SLA turns "warning" when 75% of the time is used

  /* ---------- storage (falls back to memory where the browser blocks localStorage, e.g. sandboxed frames) ---------- */
  var mem = {};
  var store = {
    get: function (k) { try { var v = localStorage.getItem(k); return v === null ? (k in mem ? mem[k] : null) : v; } catch (e) { return k in mem ? mem[k] : null; } },
    set: function (k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch (e) { /* memory only */ } },
    del: function (k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) { /* memory only */ } }
  };

  /* ---------- persistence + pub/sub ---------- */
  var listeners = [];
  var cache = null;
  function load() {
    if (cache) return cache;
    try { cache = JSON.parse(store.get(KEY)); } catch (e) { cache = null; }
    if (!cache || !cache.tickets) { cache = seed(); store.set(KEY, JSON.stringify(cache)); }
    return normalize(cache);
  }
  /* States written by an older version (or by the server intake) may lack newer fields. */
  function normalize(db) {
    if (!db.emails) db.emails = [];
    if (!db.nextEmail) db.nextEmail = 1001;
    if (!db.inbound) db.inbound = [];
    if (!db.subscriptions) db.subscriptions = [];
    if (!db.tenants) { // older data kept one domain per customer
      db.tenants = [];
      db.customers.forEach(function (c) { if (c.tenant) db.tenants.push({ id: 'tn-' + c.id, customerId: c.id, name: c.name, tenantId: '', primaryDomain: c.tenant, domains: [], relationship: 'CSP', notes: '' }); });
    }
    ['Sales', 'Account Management'].forEach(function (q) { if (db.teams.indexOf(q) === -1) db.teams.push(q); });
    if (!db.settings) db.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    if (!db.settingsLog) db.settingsLog = [];
    if (appliedDb !== db) { applySettings(db.settings); appliedDb = db; }
    return db;
  }
  /* Service-level settings live in the data set (db.settings) so every user sees the same values. The objects
   * Desk.SLA_PLANS, Desk.SEVERITIES, Desk.BUSINESS, Desk.PAUSE_STATUSES and Desk.WARN_AT are kept in step with them. */
  var DEFAULT_SETTINGS = { plans: Desk.SLA_PLANS, defaultPlan: 'Standard', severities: Desk.SEVERITIES, business: Desk.BUSINESS, warnAt: Desk.WARN_AT, pauseStatuses: Desk.PAUSE_STATUSES };
  DEFAULT_SETTINGS = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  var appliedDb = null;
  function refill(target, source) { Object.keys(target).forEach(function (k) { delete target[k]; }); Object.keys(source).forEach(function (k) { target[k] = source[k]; }); }
  function applySettings(st) {
    refill(Desk.SLA_PLANS, st.plans);
    ['A', 'B', 'C', 'D'].forEach(function (k) { Desk.SEVERITIES[k].label = st.severities[k].label; Desk.SEVERITIES[k].desc = st.severities[k].desc; });
    Desk.BUSINESS.startHour = st.business.startHour; Desk.BUSINESS.endHour = st.business.endHour; Desk.BUSINESS.days = st.business.days.slice();
    Desk.WARN_AT = st.warnAt;
    try { document.documentElement.style.setProperty('--warn-at', Math.round(st.warnAt * 100) + '%'); } catch (e) { /* no DOM */ }
    Desk.PAUSE_STATUSES.length = 0; st.pauseStatuses.forEach(function (x) { Desk.PAUSE_STATUSES.push(x); });
    if (Desk.PLANS) { Desk.PLANS.length = 0; Object.keys(st.plans).forEach(function (x) { Desk.PLANS.push(x); }); }
  }
  function save() {
    var json = JSON.stringify(cache);
    store.set(KEY, json);
    post({ desk: 'state', json: json });
    notify();
  }
  function notify() { listeners.slice().forEach(function (fn) { try { fn(cache); } catch (e) { console.error(e); } }); }
  window.addEventListener('storage', function (e) {
    if (e.key === KEY || e.key === null) { cache = null; load(); notify(); }
    else if (e.key && e.key.indexOf('desk.session.') === 0) notify();
  });

  /* Frame bridge: when the GUIs run as frames inside index.html, changes also travel by postMessage
   * (child -> launcher -> other child). This keeps them in sync where frames cannot share localStorage. */
  var framed = false;
  try { framed = !window.DESK_ROOT && window.parent && window.parent !== window; } catch (e) { framed = !window.DESK_ROOT; }
  if (framed) document.documentElement.classList.add('framed');
  function post(msg) { if (framed) { try { window.parent.postMessage(msg, '*'); } catch (e) { /* not embedded */ } } }
  window.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || typeof m !== 'object') return;
    if (m.desk === 'state' && typeof m.json === 'string') {
      if (m.json === mem[KEY]) return;
      try { var next = JSON.parse(m.json); if (!next || !next.tickets) return; cache = normalize(next); } catch (err) { return; }
      store.set(KEY, m.json); notify();
    } else if (m.desk === 'session' && m.side) {
      if (m.id) store.set('desk.session.' + m.side, m.id); else store.del('desk.session.' + m.side);
      notify();
    }
  });
  /** Used by the launcher (index.html) to relay a message into a GUI frame. */
  Desk.relay = function (targetWindow, msg) { try { targetWindow.postMessage(msg, '*'); } catch (e) { /* frame gone */ } };
  Desk.stateJson = function () { load(); return JSON.stringify(cache); };
  post({ desk: 'hello' });
  /** Subscribe to any data change (local or from the other GUI). Returns an unsubscribe fn. */
  Desk.subscribe = function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (l) { return l !== fn; }); }; };
  Desk.db = function () { return load(); };
  Desk.reset = function () { cache = seed(); normalize(cache); save(); };

  /* ---------- sessions (who is "logged in" in each GUI) ---------- */
  Desk.session = {
    get: function (side) { return store.get('desk.session.' + side) || null; }, // side: 'agent' | 'portal'
    set: function (side, id) { if (id) store.set('desk.session.' + side, id); else store.del('desk.session.' + side); }
  };

  /* ---------- lookups ---------- */
  function by(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  Desk.customer = function (id) { return by(load().customers, id); };
  Desk.contact = function (id) { return by(load().contacts, id); };
  Desk.agent = function (id) { return by(load().agents, id); };
  Desk.ticket = function (id) { return by(load().tickets, id); };
  Desk.contactsOf = function (customerId) { return load().contacts.filter(function (c) { return c.customerId === customerId; }); };
  Desk.ticketsOf = function (customerId) { return load().tickets.filter(function (t) { return t.customerId === customerId; }); };
  /** Only authorized contacts may open tickets. */
  Desk.canCreateTicket = function (contactId) { var c = Desk.contact(contactId); return !!(c && c.authorized && c.active !== false); };
  Desk.authorName = function (type, id) {
    if (type === 'system') return 'System';
    var p = type === 'agent' ? Desk.agent(id) : Desk.contact(id);
    return p ? p.name : 'Unknown';
  };

  /* ---------- business-time maths ---------- */
  function isBizDay(d) { return Desk.BUSINESS.days.indexOf(d.getDay()) !== -1; }
  function dayWindow(d) {
    var s = new Date(d); s.setHours(Desk.BUSINESS.startHour, 0, 0, 0);
    var e = new Date(d); e.setHours(Desk.BUSINESS.endHour, 0, 0, 0);
    return [s.getTime(), e.getTime()];
  }
  /** Elapsed ms between two timestamps within the coverage window. */
  Desk.elapsed = function (from, to, cov) {
    if (to <= from) return 0;
    if (cov === '24x7') return to - from;
    var total = 0, d = new Date(from); d.setHours(0, 0, 0, 0);
    for (var guard = 0; d.getTime() < to && guard < 3700; guard++) {
      if (isBizDay(d)) { var w = dayWindow(d); total += Math.max(0, Math.min(w[1], to) - Math.max(w[0], from)); }
      d.setDate(d.getDate() + 1);
    }
    return total;
  };
  /** Timestamp reached after `ms` of coverage time has passed since `from`. */
  Desk.addTime = function (from, ms, cov) {
    if (cov === '24x7') return from + ms;
    var d = new Date(from); d.setHours(0, 0, 0, 0);
    for (var guard = 0; guard < 3700; guard++) {
      if (isBizDay(d)) {
        var w = dayWindow(d), s = Math.max(w[0], from), avail = w[1] - s;
        if (avail > 0) { if (ms <= avail) return s + ms; ms -= avail; }
      }
      d.setDate(d.getDate() + 1);
    }
    return from + ms;
  };

  /* ---------- SLA engine ---------- */
  Desk.slaTargets = function (ticket) {
    var cust = Desk.customer(ticket.customerId);
    var plan = Desk.SLA_PLANS[cust && cust.plan] || Desk.SLA_PLANS[load().settings.defaultPlan] || Desk.SLA_PLANS[Object.keys(Desk.SLA_PLANS)[0]];
    return plan[ticket.severity];
  };
  function clock(start, targetMs, cov, stoppedAt, pausedMs, isPaused, now) {
    var due = Desk.addTime(start, targetMs + pausedMs, cov);
    var end = stoppedAt || now;
    var used = Math.max(0, Desk.elapsed(start, end, cov) - pausedMs);
    var pct = targetMs ? used / targetMs : 0;
    var state;
    if (stoppedAt) state = used <= targetMs ? 'met' : 'breached';
    else if (used > targetMs) state = 'breached';
    else if (isPaused) state = 'paused';
    else state = pct >= Desk.WARN_AT ? 'warning' : 'ok';
    return { dueAt: due, stoppedAt: stoppedAt || null, targetMs: targetMs, usedMs: used, remainingMs: targetMs - used, pct: pct, state: state, cov: cov };
  }
  /** Returns { response: clock, resolution: clock, targets }.  clock.state: ok | warning | breached | met | paused */
  Desk.sla = function (ticket, now) {
    now = now || Date.now();
    var t = Desk.slaTargets(ticket), paused = 0, isPaused = false;
    (ticket.pauses || []).forEach(function (p) {
      paused += Desk.elapsed(p.from, p.to || now, t.cov);
      if (!p.to) isPaused = true;
    });
    return {
      targets: t,
      response: clock(ticket.createdAt, t.response * MIN, t.cov, ticket.firstResponseAt, 0, false, now),
      resolution: clock(ticket.createdAt, t.resolution * MIN, t.cov, ticket.resolvedAt, paused, isPaused, now)
    };
  };
  /** Worst state of the two clocks, for list views. */
  Desk.slaWorst = function (ticket, now) {
    var s = Desk.sla(ticket, now), order = ['breached', 'warning', 'ok', 'paused', 'met'];
    var a = order.indexOf(s.response.state), b = order.indexOf(s.resolution.state);
    return order[Math.min(a, b)];
  };

  /* ---------- formatting helpers ---------- */
  Desk.fmtDuration = function (ms) {
    var neg = ms < 0; ms = Math.abs(ms);
    var d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / MIN);
    var s = d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm';
    return (neg ? '-' : '') + s;
  };
  Desk.fmtMinutes = function (mins) { return Desk.fmtDuration(mins * MIN); };
  Desk.fmtDate = function (ts) {
    if (!ts) return '–';
    return new Date(ts).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  Desk.fmtAgo = function (ts) {
    var diff = Date.now() - ts;
    if (diff < MIN) return 'just now';
    return Desk.fmtDuration(diff) + ' ago';
  };
  Desk.escape = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  Desk.initials = function (name) { return String(name || '?').split(/\s+/).map(function (p) { return p[0]; }).slice(0, 2).join('').toUpperCase(); };

  /* ---------- in-page confirm dialog (window.confirm is blocked in embedded/sandboxed pages) ---------- */
  Desk.confirm = function (message, okLabel, onYes, onNo) {
    var back = document.createElement('div');
    back.className = 'modal-back'; back.style.zIndex = 70;
    back.innerHTML = '<div class="modal" role="alertdialog" aria-modal="true" style="max-width:440px"><div class="modal-b">' + Desk.escape(message) +
      '</div><div class="modal-f"><button class="btn" data-no>Cancel</button><button class="btn primary" data-yes>' + Desk.escape(okLabel || 'OK') + '</button></div></div>';
    function close(yes) { document.removeEventListener('keydown', key, true); back.remove(); var fn = yes ? onYes : onNo; if (fn) fn(); }
    function key(e) { if (e.key === 'Escape') { e.stopPropagation(); close(false); } }
    back.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target.hasAttribute('data-yes')) close(true);
      else if (e.target.hasAttribute('data-no') || e.target === back) close(false);
    });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(back);
    back.querySelector('[data-yes]').focus();
  };

  /* ---------- mutations ---------- */
  function uid(p) { return p + Math.random().toString(36).slice(2, 9); }
  function log(ticket, actorType, actorId, text, at) {
    ticket.history.push({ at: at || Date.now(), actorType: actorType, actorId: actorId || null, text: text });
  }
  function setStatus(ticket, status, at) {
    var was = ticket.status; if (was === status) return;
    ticket.pauses = ticket.pauses || [];
    var open = ticket.pauses.filter(function (p) { return !p.to; })[0];
    if (open && Desk.PAUSE_STATUSES.indexOf(status) === -1) open.to = at;
    if (!open && Desk.PAUSE_STATUSES.indexOf(status) !== -1) ticket.pauses.push({ from: at, to: null });
    if (status === 'Resolved' || status === 'Closed') { if (!ticket.resolvedAt) ticket.resolvedAt = at; if (status === 'Closed') ticket.closedAt = at; }
    else { ticket.resolvedAt = null; ticket.closedAt = null; } // reopened
    ticket.status = status;
  }

  /**
   * Create a ticket. data: { customerId, contactId, title, description, severity, caseType,
   * categoryId, product, reason, environment, impact }.  actor: { type:'contact'|'agent', id }.
   * Throws if a contact without authorization tries to create one.
   */
  Desk.createTicket = function (data, actor) {
    var db = load(), now = Date.now();
    if (actor.type === 'contact' && !Desk.canCreateTicket(actor.id)) throw new Error('Only authorized contacts can create tickets.');
    var t = {
      id: 'CS-' + (db.nextNumber++), customerId: data.customerId, contactId: data.contactId,
      title: data.title, description: data.description || '', severity: data.severity || 'C',
      caseType: data.caseType || Desk.CASE_TYPES[0], categoryId: data.categoryId || '', product: data.product || '', reason: data.reason || '',
      environment: data.environment || '', impact: data.impact || '', msCaseNumber: '',
      status: 'New', assigneeId: null, team: data.team || 'Service Desk', source: actor.type === 'contact' ? 'Portal' : (data.source || 'Phone'),
      createdAt: now, updatedAt: now, firstResponseAt: null, resolvedAt: null, closedAt: null,
      pauses: [], messages: [], history: [], unreadAgent: actor.type === 'contact' ? 1 : 0, unreadCustomer: actor.type === 'agent' ? 1 : 0
    };
    log(t, actor.type, actor.id, 'Ticket created with severity ' + t.severity + ' via ' + t.source, now);
    db.tickets.unshift(t); save(); return t;
  };

  /** Add a message. msg: { authorType:'agent'|'contact', authorId, body, internal:boolean }. Internal notes are never shown in the portal. */
  Desk.addMessage = function (ticketId, msg) {
    var t = Desk.ticket(ticketId), now = Date.now(); if (!t) return null;
    var m = { id: uid('m'), at: now, authorType: msg.authorType, authorId: msg.authorId, body: msg.body, internal: !!msg.internal };
    t.messages.push(m); t.updatedAt = now;
    if (msg.authorType === 'agent' && !m.internal) {
      if (!t.firstResponseAt) { t.firstResponseAt = now; log(t, 'system', null, 'First response sent – response SLA stopped', now); }
      if (t.status === 'New') setStatus(t, 'Open', now);
      t.unreadCustomer = (t.unreadCustomer || 0) + 1;
    }
    if (msg.authorType === 'contact') {
      t.unreadAgent = (t.unreadAgent || 0) + 1;
      if (t.status === 'Waiting on customer') { setStatus(t, 'Open', now); log(t, 'system', null, 'Customer replied – status set to Open, SLA clock resumed', now); }
      if (t.status === 'Resolved') { setStatus(t, 'Open', now); log(t, 'system', null, 'Customer replied – ticket reopened', now); }
    }
    save(); return m;
  };

  /** Patch a ticket (status, severity, assigneeId, team, categoryId, product, reason, caseType, msCaseNumber, title ...). Writes history. */
  Desk.updateTicket = function (ticketId, patch, actor) {
    var t = Desk.ticket(ticketId), now = Date.now(); if (!t) return null;
    actor = actor || { type: 'system', id: null };
    Object.keys(patch).forEach(function (k) {
      if (t[k] === patch[k]) return;
      var from = t[k], to = patch[k];
      if (k === 'status') setStatus(t, to, now);
      else t[k] = to;
      if (k === 'assigneeId') { from = from ? Desk.authorName('agent', from) : 'Unassigned'; to = to ? Desk.authorName('agent', to) : 'Unassigned'; }
      log(t, actor.type, actor.id, label(k) + ' changed: ' + (from || '–') + ' → ' + (to || '–'), now);
    });
    t.updatedAt = now;
    if (actor.type === 'agent') t.unreadCustomer = (t.unreadCustomer || 0) + (patch.status || patch.severity ? 1 : 0);
    if (actor.type === 'contact') t.unreadAgent = (t.unreadAgent || 0) + 1;
    save(); return t;
  };
  function label(k) { return ({ assigneeId: 'Assignee', msCaseNumber: 'Microsoft case no.', categoryId: 'Category', caseType: 'Case type' })[k] || k.charAt(0).toUpperCase() + k.slice(1); }

  /** side: 'agent' | 'customer' – clears the unread counter for that side. */
  Desk.markRead = function (ticketId, side) {
    var t = Desk.ticket(ticketId); if (!t) return;
    var k = side === 'agent' ? 'unreadAgent' : 'unreadCustomer';
    if (t[k]) { t[k] = 0; save(); }
  };

  /* ---------- shared mailbox: every incoming email is tracked and queued ----------
   * email: { id:'EM-1001', receivedAt, mailbox, from:{name,address}, subject, body,
   *          contactId, customerId, authorized (true|false|null = unknown sender),
   *          status: New | In progress | Converted | Linked | Closed, queue (a team name), suggestedQueue,
   *          assigneeId, ticketId, mentionsTicketId, unread, replies:[{at,agentId,body}], history:[...] }
   * In production the mail arrives through Microsoft Graph / Power Automate (docs/DEPLOY.md); here it is
   * simulated in the agent GUI or posted to /api/mail/inbound.
   */
  Desk.MAILBOX = 'support@northwind-msp.example';
  Desk.EMAIL_STATUSES = ['New', 'In progress', 'Converted', 'Linked', 'Closed'];
  Desk.BUSINESS_QUEUES = ['Sales', 'Account Management']; // non-technical queues an email can be routed to
  var ROUTING_HINTS = [
    ['Account Management', /\b(contract|invoice|billing dispute|complaint|unhappy|escalat\w*|account manager|service review|terminate|cancel(l)?ation)\b/i],
    ['Sales', /\b(quote|quotation|offer|pricing|price list|purchase|buy|order|additional licen[cs]es|renewal|upgrade to|trial|angebot)\b/i],
    ['Security & Identity', /\b(phish\w*|mfa|entra|conditional access|defender|sentinel|compromised|breach|ransomware|password reset)\b/i],
    ['Azure & Cloud', /\b(azure|virtual machine|vm|subscription|expressroute|vpn gateway|aks|app service|storage account)\b/i],
    ['Dynamics & Power Platform', /\b(dynamics|business central|d365|power automate|power apps|power bi|dataverse)\b/i],
    ['Modern Workplace', /\b(teams|outlook|exchange|mailbox|sharepoint|onedrive|intune|office|copilot)\b/i],
    ['On-Premises & Infrastructure', /\b(windows server|domain controller|active directory|sql server|hyper-v|file server|print server|rds)\b/i]
  ];
  /** Team/queue suggested from the subject and body, or '' when nothing matches. */
  Desk.suggestQueue = function (subject, body) {
    var text = (subject || '') + '\n' + (body || '');
    for (var i = 0; i < ROUTING_HINTS.length; i++) if (ROUTING_HINTS[i][1].test(text)) return ROUTING_HINTS[i][0];
    return '';
  };
  Desk.email = function (id) { return by(load().emails, id); };
  Desk.emailsIn = function (queue) { return load().emails.filter(function (e) { return e.queue === queue; }); };
  Desk.isEmailOpen = function (e) { return e.status === 'New' || e.status === 'In progress'; };

  function triage(db, raw, at) {
    var addr = String((raw.from && raw.from.address) || '').trim().toLowerCase(), domain = addr.split('@')[1] || '';
    var contact = db.contacts.filter(function (c) { return c.email.toLowerCase() === addr; })[0] || null;
    var cust = contact ? by(db.customers, contact.customerId) : customerByDomain(db, domain);
    var e = {
      id: 'EM-' + (db.nextEmail++), receivedAt: at, mailbox: raw.to || Desk.MAILBOX,
      from: { name: (raw.from && raw.from.name) || addr, address: addr }, subject: raw.subject || '(no subject)', body: raw.body || '',
      contactId: contact ? contact.id : null, customerId: cust ? cust.id : null, authorized: contact ? !!contact.authorized : null,
      status: 'New', queue: 'Service Desk', suggestedQueue: Desk.suggestQueue(raw.subject, raw.body),
      assigneeId: null, ticketId: null, mentionsTicketId: null, unread: true, replies: [], history: [], messageId: raw.messageId || null
    };
    log(e, 'system', null, 'Email received in ' + e.mailbox + (contact ? ' – sender matched to ' + contact.name + (contact.authorized ? ' (authorized contact)' : ' (not authorized)')
      : cust ? ' – sender domain matched to ' + cust.name + ', person unknown' : ' – unknown sender'), at);
    var ref = /\bCS-\d{4,}\b/i.exec(e.subject + ' ' + e.body), t = ref ? by(db.tickets, ref[0].toUpperCase()) : null;
    if (t) {
      e.mentionsTicketId = t.id;
      // A reply from a known contact of the ticket's customer is threaded into the ticket automatically.
      // (only authorized contacts and the original requester – others stay in the queue for an agent to decide)
      if (contact && t.customerId === contact.customerId && t.status !== 'Closed' && (contact.authorized || contact.id === t.contactId)) attach(e, t, at, true);
    }
    db.emails.unshift(e);
    return e;
  }
  function attach(e, t, at, auto) {
    var m = { id: uid('m'), at: at, authorType: e.contactId ? 'contact' : 'agent', authorId: e.contactId || null, body: e.body, internal: !e.contactId, via: 'email' };
    if (!e.contactId) m.body = 'Email from ' + e.from.name + ' <' + e.from.address + '>\nSubject: ' + e.subject + '\n\n' + e.body;
    t.messages.push(m); t.updatedAt = at; t.unreadAgent = (t.unreadAgent || 0) + 1;
    if (e.contactId && (t.status === 'Waiting on customer' || t.status === 'Resolved')) {
      setStatus(t, 'Open', at); log(t, 'system', null, 'Customer replied by email – status set to Open', at);
    }
    log(t, 'system', null, 'Email ' + e.id + ' added to the conversation', at);
    e.status = 'Linked'; e.ticketId = t.id; e.queue = t.team || e.queue;
    log(e, 'system', null, (auto ? 'Automatically linked' : 'Linked') + ' to ticket ' + t.id, at);
  }
  /** Simulates / records an incoming email. raw: { from:{name,address}, subject, body, to? } */
  Desk.receiveEmail = function (raw) { var e = triage(load(), raw, Date.now()); save(); return e; };
  /** Moves emails delivered by the server (/api/mail/inbound) from the raw intake list into the tracked queue. */
  Desk.ingestInbound = function () {
    var db = load(); if (!db.inbound || !db.inbound.length) return;
    db.inbound.forEach(function (raw) { triage(db, raw, raw.receivedAt || Date.now()); });
    db.inbound = []; save();
  };
  Desk.markEmailRead = function (id) { var e = Desk.email(id); if (e && e.unread) { e.unread = false; save(); } };
  /** Pick up (assign) an email. agentId null puts it back into the queue. */
  Desk.assignEmail = function (id, agentId, actor) {
    var e = Desk.email(id), now = Date.now(); if (!e || e.assigneeId === agentId) return e;
    e.assigneeId = agentId || null;
    if (Desk.isEmailOpen(e)) e.status = agentId ? 'In progress' : 'New';
    log(e, actor.type, actor.id, agentId ? 'Picked up by ' + Desk.authorName('agent', agentId) : 'Returned to queue ' + e.queue, now);
    save(); return e;
  };
  /** Route to Sales / Account Management or forward to a technical team. Account Management goes straight to the customer's account manager. */
  Desk.routeEmail = function (id, queue, note, actor) {
    var e = Desk.email(id), now = Date.now(); if (!e || !queue) return e;
    var from = e.queue, cust = e.customerId ? Desk.customer(e.customerId) : null;
    e.queue = queue; e.assigneeId = null; e.unread = true;
    if (!Desk.isEmailOpen(e)) e.status = 'New'; else e.status = 'New';
    log(e, actor.type, actor.id, (Desk.BUSINESS_QUEUES.indexOf(queue) !== -1 ? 'Routed' : 'Forwarded') + ' from ' + from + ' to ' + queue + (note ? ' – ' + note : ''), now);
    if (queue === 'Account Management' && cust && cust.accountManagerId) {
      e.assigneeId = cust.accountManagerId; e.status = 'In progress';
      log(e, 'system', null, 'Assigned to account manager ' + Desk.authorName('agent', cust.accountManagerId), now);
    }
    save(); return e;
  };
  /** Create a ticket from an email. data as for createTicket (contactId required). */
  Desk.emailToTicket = function (id, data, actor) {
    var e = Desk.email(id); if (!e) return null;
    data.source = 'Email'; if (!data.team) data.team = Desk.BUSINESS_QUEUES.indexOf(e.queue) === -1 ? e.queue : 'Service Desk';
    var t = impl.createTicket ? impl.createTicket(data, actor) : Desk.createTicket(data, actor);
    e.status = 'Converted'; e.ticketId = t.id; e.unread = false;
    log(e, actor.type, actor.id, 'Converted to ticket ' + t.id, Date.now());
    log(t, 'system', null, 'Created from email ' + e.id + ' (' + e.from.address + ')', Date.now());
    save(); return t;
  };
  /** Add the email to an existing ticket's conversation. */
  Desk.linkEmail = function (id, ticketId, actor) {
    var e = Desk.email(id), t = Desk.ticket(ticketId); if (!e || !t) return null;
    attach(e, t, Date.now(), false); e.unread = false; save(); return t;
  };
  /** Record a reply sent from the shared mailbox (mock: nothing is actually sent). */
  Desk.replyEmail = function (id, body, actor) {
    var e = Desk.email(id), now = Date.now(); if (!e) return null;
    e.replies.push({ at: now, agentId: actor.id, body: body });
    log(e, actor.type, actor.id, 'Reply sent from ' + e.mailbox + ' to ' + e.from.address, now);
    save(); return e;
  };
  /** Close without a ticket (answered, spam, duplicate ...) or reopen. */
  Desk.closeEmail = function (id, reason, actor) {
    var e = Desk.email(id); if (!e) return null;
    e.status = 'Closed'; e.unread = false; log(e, actor.type, actor.id, 'Closed' + (reason ? ' – ' + reason : ''), Date.now()); save(); return e;
  };
  Desk.reopenEmail = function (id, actor) {
    var e = Desk.email(id); if (!e) return null;
    e.status = e.assigneeId ? 'In progress' : 'New'; log(e, actor.type, actor.id, 'Reopened', Date.now()); save(); return e;
  };

  /* ---------- customer / contact administration (agent GUI) ---------- */
  Desk.saveContact = function (c) {
    var db = load();
    if (c.id) Object.assign(Desk.contact(c.id), c);
    else { c.id = uid('ct'); c.active = true; db.contacts.push(c); }
    save(); return c;
  };
  Desk.setAuthorized = function (contactId, authorized) { var c = Desk.contact(contactId); if (c) { c.authorized = !!authorized; save(); } };
  Desk.removeContact = function (contactId) { var db = load(); db.contacts = db.contacts.filter(function (c) { return c.id !== contactId; }); save(); };
  Desk.saveCustomer = function (c) {
    var db = load();
    if (c.id) Object.assign(Desk.customer(c.id), c);
    else { c.id = uid('cu'); if (c.active === undefined) c.active = true; db.customers.push(c); }
    save(); return c;
  };

  /* ---------- customer master data: customers, tenants, subscriptions ----------
   * customer:     { id, number, name, plan, accountManagerId, country, notes, active }
   * tenant:       { id, customerId, name, tenantId (Microsoft Entra tenant GUID), primaryDomain, domains:[...], relationship, notes }
   * subscription: { id, customerId, tenantId (our tenant record id), subscriptionId (Microsoft GUID), offerName, sku, quantity,
   *                 status, billingCycle, term, startDate, renewalDate (ISO yyyy-mm-dd), autoRenew }
   */
  Desk.RELATIONSHIPS = ['CSP', 'CSP + GDAP', 'Advisor / DAP', 'Enterprise Agreement', 'Direct / no relationship'];
  Desk.SUB_STATUSES = ['Active', 'Suspended', 'Expired', 'Deleted', 'Pending'];
  Desk.BILLING_CYCLES = ['Monthly', 'Annual', 'Triennial', 'One-time'];
  Desk.PLANS = Object.keys(Desk.SLA_PLANS);
  function customerByDomain(db, domain) {
    if (!domain) return null;
    var t = (db.tenants || []).filter(function (x) { return [x.primaryDomain].concat(x.domains || []).some(function (d) { return d && d.toLowerCase() === domain; }); })[0];
    return t ? by(db.customers, t.customerId) : null;
  }
  Desk.tenant = function (id) { return by(load().tenants, id); };
  Desk.subscription = function (id) { return by(load().subscriptions, id); };
  Desk.tenantsOf = function (customerId) { return load().tenants.filter(function (t) { return t.customerId === customerId; }); };
  Desk.subscriptionsOf = function (customerId) { return load().subscriptions.filter(function (x) { return x.customerId === customerId; }); };
  function upsert(list, rec, prefix) {
    if (rec.id && by(list, rec.id)) { Object.assign(by(list, rec.id), rec); return by(list, rec.id); }
    rec.id = uid(prefix); list.push(rec); return rec;
  }
  Desk.saveTenant = function (t) { var r = upsert(load().tenants, t, 'tn'); if (!r.domains) r.domains = []; save(); return r; };
  Desk.removeTenant = function (id) {
    var db = load(); db.tenants = db.tenants.filter(function (t) { return t.id !== id; });
    db.subscriptions.forEach(function (x) { if (x.tenantId === id) x.tenantId = null; }); save();
  };
  Desk.saveSubscription = function (x) { var r = upsert(load().subscriptions, x, 'sb'); r.quantity = Number(r.quantity) || 0; save(); return r; };
  Desk.removeSubscription = function (id) { var db = load(); db.subscriptions = db.subscriptions.filter(function (x) { return x.id !== id; }); save(); };
  /** Customers with tickets or emails are deactivated instead of deleted, so history stays intact. Returns 'removed' | 'deactivated'. */
  Desk.removeCustomer = function (id) {
    var db = load(), c = Desk.customer(id); if (!c) return null;
    var used = db.tickets.some(function (t) { return t.customerId === id; }) || db.emails.some(function (e) { return e.customerId === id; });
    if (used) { c.active = false; db.contacts.forEach(function (k) { if (k.customerId === id) k.active = false; }); save(); return 'deactivated'; }
    db.customers = db.customers.filter(function (x) { return x.id !== id; });
    db.contacts = db.contacts.filter(function (x) { return x.customerId !== id; });
    db.tenants = db.tenants.filter(function (x) { return x.customerId !== id; });
    db.subscriptions = db.subscriptions.filter(function (x) { return x.customerId !== id; });
    save(); return 'removed';
  };

  /**
   * Bulk import (used by js/import.js after parsing and column mapping).
   * kind: 'customers' | 'contacts' | 'tenants' | 'subscriptions';  records: plain objects with the schema's field keys.
   * Existing records are updated (matched by natural key), new ones created. Returns { created, updated, skipped:[{row, reason}] }.
   */
  Desk.importRecords = function (kind, records, opts) {
    var db = load(), res = { created: 0, updated: 0, skipped: [] }; opts = opts || {};
    function norm(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
    function findCustomer(r) {
      var n = norm(r.customerNumber), nm = norm(r.customerName || r.name), tid = norm(r.tenantId), dom = norm(r.primaryDomain || r.domain);
      var c = null;
      if (n) c = db.customers.filter(function (x) { return norm(x.number) === n; })[0];
      if (!c && tid) { var t = db.tenants.filter(function (x) { return norm(x.tenantId) === tid; })[0]; if (t) c = by(db.customers, t.customerId); }
      if (!c && dom) c = customerByDomain(db, dom);
      if (!c && nm) c = db.customers.filter(function (x) { return norm(x.name) === nm; })[0];
      return c || null;
    }
    function newCustomer(r) {
      var max = 1000; db.customers.forEach(function (x) { var m = /(\d+)$/.exec(x.number || ''); if (m) max = Math.max(max, +m[1]); });
      var c = { id: uid('cu'), number: r.customerNumber || 'K-' + (max + 1), name: r.customerName || r.name, plan: Desk.SLA_PLANS[r.plan] ? r.plan : db.settings.defaultPlan,
        accountManagerId: null, country: r.country || '', notes: r.notes || '', active: true };
      db.customers.push(c); res.created++; return c;
    }
    function tenantFor(c, r) {
      var tid = norm(r.tenantId), dom = norm(r.primaryDomain || r.domain); if (!tid && !dom) return null;
      var t = db.tenants.filter(function (x) { return (tid && norm(x.tenantId) === tid) || (!tid && dom && norm(x.primaryDomain) === dom); })[0];
      if (!t) { t = { id: uid('tn'), customerId: c.id, name: r.tenantName || c.name, tenantId: r.tenantId || '', primaryDomain: r.primaryDomain || r.domain || '', domains: [], relationship: r.relationship || 'CSP', notes: '' }; db.tenants.push(t); }
      else { if (r.tenantId) t.tenantId = r.tenantId; if (r.primaryDomain) t.primaryDomain = r.primaryDomain; if (r.relationship) t.relationship = r.relationship; if (r.tenantName) t.name = r.tenantName; }
      if (r.domains) String(r.domains).split(/[;|,\s]+/).forEach(function (d) { d = d.trim(); if (d && norm(d) !== norm(t.primaryDomain) && t.domains.map(norm).indexOf(norm(d)) === -1) t.domains.push(d); });
      return t;
    }
    function agentId(v) { var n = norm(v); if (!n) return undefined; var a = db.agents.filter(function (x) { return norm(x.email) === n || norm(x.name) === n; })[0]; return a ? a.id : undefined; }
    function yes(v) { return /^(1|y|yes|true|x|ja|authorized|authorised)$/i.test(String(v == null ? '' : v).trim()); }
    records.forEach(function (r, i) {
      var row = i + 1, c;
      if (kind === 'customers') {
        if (!norm(r.name)) return res.skipped.push({ row: row, reason: 'Company name is missing' });
        c = findCustomer(r);
        if (!c) c = newCustomer(r); else { res.updated++; if (r.name) c.name = r.name; if (Desk.SLA_PLANS[r.plan]) c.plan = r.plan; if (r.country) c.country = r.country; if (r.notes) c.notes = r.notes; if (r.customerNumber) c.number = r.customerNumber; }
        var am = agentId(r.accountManager); if (am) c.accountManagerId = am;
        tenantFor(c, r);
      } else if (kind === 'tenants') {
        c = findCustomer(r);
        if (!c && opts.createCustomers && norm(r.customerName)) c = newCustomer(r);
        if (!c) return res.skipped.push({ row: row, reason: 'Customer not found (' + (r.customerNumber || r.customerName || 'no customer given') + ')' });
        if (!norm(r.tenantId) && !norm(r.primaryDomain)) return res.skipped.push({ row: row, reason: 'Tenant ID or primary domain is required' });
        var before = db.tenants.length; tenantFor(c, r); if (db.tenants.length > before) res.created++; else res.updated++;
      } else if (kind === 'contacts') {
        var mail = norm(r.email);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return res.skipped.push({ row: row, reason: 'Email address is missing or invalid' });
        if (!r.domain) r.domain = mail.split('@')[1];
        c = findCustomer(r);
        if (!c) return res.skipped.push({ row: row, reason: 'Customer not found (' + (r.customerNumber || r.customerName || r.domain) + ')' });
        var k = db.contacts.filter(function (x) { return norm(x.email) === mail; })[0];
        var name = r.name || [r.firstName, r.lastName].filter(Boolean).join(' ');
        if (!k) { if (!norm(name)) return res.skipped.push({ row: row, reason: 'Name is missing' }); k = { id: uid('ct'), customerId: c.id, name: name, email: r.email.trim(), phone: '', role: '', authorized: false, active: true }; db.contacts.push(k); res.created++; }
        else { res.updated++; if (name) k.name = name; k.customerId = c.id; }
        if (r.phone) k.phone = r.phone; if (r.role) k.role = r.role; if (norm(r.authorized)) k.authorized = yes(r.authorized);
      } else if (kind === 'subscriptions') {
        if (!norm(r.offerName)) return res.skipped.push({ row: row, reason: 'Product / offer name is missing' });
        c = findCustomer(r);
        if (!c && opts.createCustomers && norm(r.customerName)) c = newCustomer(r);
        if (!c) return res.skipped.push({ row: row, reason: 'Customer not found (' + (r.customerNumber || r.customerName || r.tenantId || r.domain || 'no customer given') + ')' });
        var t = tenantFor(c, r) || db.tenants.filter(function (x) { return x.customerId === c.id; })[0] || null;
        var sid = norm(r.subscriptionId);
        var x = db.subscriptions.filter(function (q) { return sid ? norm(q.subscriptionId) === sid : (q.customerId === c.id && norm(q.offerName) === norm(r.offerName) && (!t || q.tenantId === t.id)); })[0];
        if (!x) { x = { id: uid('sb'), customerId: c.id, tenantId: t ? t.id : null, subscriptionId: r.subscriptionId || '', offerName: r.offerName, sku: '', quantity: 0, status: 'Active', billingCycle: '', term: '', startDate: '', renewalDate: '', autoRenew: true }; db.subscriptions.push(x); res.created++; }
        else res.updated++;
        x.customerId = c.id; if (t) x.tenantId = t.id; x.offerName = r.offerName;
        if (r.sku) x.sku = r.sku; if (norm(r.quantity)) x.quantity = parseInt(String(r.quantity).replace(/[^\d-]/g, ''), 10) || 0;
        if (r.status) x.status = r.status.charAt(0).toUpperCase() + r.status.slice(1).toLowerCase();
        if (r.billingCycle) x.billingCycle = r.billingCycle; if (r.term) x.term = r.term;
        if (r.startDate) x.startDate = isoDate(r.startDate); if (r.renewalDate) x.renewalDate = isoDate(r.renewalDate);
        if (norm(r.autoRenew)) x.autoRenew = yes(r.autoRenew);
      }
    });
    save(); return res;
  };
  function isoDate(v) {
    var s = String(v).trim(), m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return m[1] + '-' + m[2] + '-' + m[3];
    if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); // dd.mm.yyyy
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s))) return m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2); // mm/dd/yyyy
    var d = new Date(s); return isNaN(d) ? s : d.toISOString().slice(0, 10);
  }

  /* ---------- service-level settings (worker side only) ----------
   * Changed in the agent workspace under Settings. The customer portal only reads them.
   * Every mutation requires actor.type === 'agent' and is written to db.settingsLog.
   * In production this check must run on the server and be limited to an admin role.
   */
  function staff(actor) { if (!actor || actor.type !== 'agent' || !Desk.agent(actor.id)) throw new Error('Only service desk staff can change settings.'); }
  function slog(actor, text) { var db = load(); db.settingsLog.unshift({ at: Date.now(), actorId: actor.id, text: text }); if (db.settingsLog.length > 200) db.settingsLog.length = 200; }
  function done() { applySettings(load().settings); save(); }
  function cleanTargets(t) {
    var out = {};
    ['A', 'B', 'C', 'D'].forEach(function (k) {
      var x = (t && t[k]) || {}, resp = Math.round(Number(x.response)), res = Math.round(Number(x.resolution));
      if (!(resp > 0) || !(res > 0)) throw new Error('Severity ' + k + ': response and resolution time must be greater than zero.');
      if (res < resp) throw new Error('Severity ' + k + ': the resolution time cannot be shorter than the response time.');
      out[k] = { response: resp, resolution: res, cov: x.cov === '24x7' ? '24x7' : 'business' };
    });
    return out;
  }
  Desk.settings = function () { return load().settings; };
  Desk.settingsLog = function () { return load().settingsLog; };
  Desk.customersOnPlan = function (name) { return load().customers.filter(function (c) { return c.plan === name; }); };
  /** Create (oldName null) or change a service plan. targets: { A:{response, resolution (minutes), cov:'24x7'|'business'}, B.., C.., D.. }. Renaming moves its customers along. */
  Desk.savePlan = function (oldName, name, targets, actor) {
    staff(actor);
    var st = load().settings; name = String(name || '').trim();
    if (!name) throw new Error('The plan needs a name.');
    if (name !== oldName && st.plans[name]) throw new Error('A plan called "' + name + '" already exists.');
    if (oldName && !st.plans[oldName]) throw new Error('Plan "' + oldName + '" does not exist.');
    var clean = cleanTargets(targets), plans = {};
    if (!oldName) { st.plans[name] = clean; slog(actor, 'Plan "' + name + '" created'); return done(); }
    Object.keys(st.plans).forEach(function (k) { plans[k === oldName ? name : k] = k === oldName ? clean : st.plans[k]; }); // keeps the order
    var before = JSON.stringify(st.plans[oldName]); st.plans = plans;
    if (name !== oldName) {
      load().customers.forEach(function (c) { if (c.plan === oldName) c.plan = name; });
      if (st.defaultPlan === oldName) st.defaultPlan = name;
      slog(actor, 'Plan "' + oldName + '" renamed to "' + name + '"');
    }
    if (before !== JSON.stringify(clean)) slog(actor, 'Targets of plan "' + name + '" changed');
    done();
  };
  /** Delete a plan. Its customers move to `moveTo` (required when the plan is in use). */
  Desk.removePlan = function (name, moveTo, actor) {
    staff(actor);
    var st = load().settings, users = Desk.customersOnPlan(name);
    if (!st.plans[name]) return;
    if (Object.keys(st.plans).length === 1) throw new Error('At least one plan must remain.');
    if (users.length && (!moveTo || !st.plans[moveTo] || moveTo === name)) throw new Error(users.length + ' customer(s) use this plan. Choose the plan they should move to.');
    users.forEach(function (c) { c.plan = moveTo; });
    delete st.plans[name];
    if (st.defaultPlan === name) st.defaultPlan = moveTo && st.plans[moveTo] ? moveTo : Object.keys(st.plans)[0];
    slog(actor, 'Plan "' + name + '" deleted' + (users.length ? ', ' + users.length + ' customer(s) moved to "' + moveTo + '"' : ''));
    done();
  };
  /** patch may contain: defaultPlan, severities {A:{label,desc},..}, business {startHour,endHour,days[0-6]}, warnAt (0.5-0.95), pauseStatuses [..]. */
  Desk.saveSlaSettings = function (patch, actor) {
    staff(actor);
    var st = load().settings, changed = [];
    if (patch.defaultPlan && patch.defaultPlan !== st.defaultPlan) { if (!st.plans[patch.defaultPlan]) throw new Error('Unknown plan.'); st.defaultPlan = patch.defaultPlan; changed.push('default plan'); }
    if (patch.severities) {
      ['A', 'B', 'C', 'D'].forEach(function (k) {
        var x = patch.severities[k]; if (!x) return;
        if (!String(x.label || '').trim()) throw new Error('Severity ' + k + ' needs a name.');
        st.severities[k].label = String(x.label).trim(); st.severities[k].desc = String(x.desc || '').trim();
      });
      changed.push('severity names');
    }
    if (patch.business) {
      var b = patch.business, s0 = Math.round(Number(b.startHour)), e0 = Math.round(Number(b.endHour)), days = (b.days || []).map(Number).filter(function (d) { return d >= 0 && d <= 6; });
      if (!(s0 >= 0 && e0 <= 24 && e0 > s0)) throw new Error('Business hours must end after they start.');
      if (!days.length) throw new Error('Choose at least one business day.');
      st.business = { startHour: s0, endHour: e0, days: days.sort() }; changed.push('business hours');
    }
    if (patch.warnAt != null) { var w = Number(patch.warnAt); if (!(w >= 0.5 && w <= 0.95)) throw new Error('The warning threshold must be between 50% and 95%.'); st.warnAt = w; changed.push('warning threshold'); }
    if (patch.pauseStatuses) { st.pauseStatuses = patch.pauseStatuses.filter(function (x) { return Desk.STATUSES.indexOf(x) !== -1 && x !== 'Resolved' && x !== 'Closed' && x !== 'New'; }); changed.push('statuses that pause the clock'); }
    if (changed.length) slog(actor, 'Changed ' + changed.join(', '));
    done();
  };
  /** Back to the delivered values. Customers on a plan that no longer exists move to the default plan. */
  Desk.resetSlaSettings = function (actor) {
    staff(actor);
    var db = load(); db.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    db.customers.forEach(function (c) { if (!db.settings.plans[c.plan]) c.plan = db.settings.defaultPlan; });
    slog(actor, 'Service-level settings reset to the delivered values'); done();
  };

  /* ---------- shared mode: sync through /api/state when the site is served with the API ----------
   * Opened from disk (file://) or from a plain static host, the mockup stays in "local" mode (one browser).
   * Served by Azure Static Web Apps or tools/dev-server.js, the whole data set is one JSON document
   * behind /api/state. Writes use optimistic concurrency: every mutation is also recorded as an
   * operation; if the server has a newer version we adopt it and replay the pending operations on top.
   */
  var API = 'api/state', POLL_MS = 3000;
  var remote = { on: false, etag: null, busy: false, timer: null };
  var pending = [], impl = {}, dirty = false, quiet = false;
  var _save = save, _notify = notify;
  save = function () { dirty = true; _save(); };
  notify = function () { if (!quiet) _notify(); };
  ['reset', 'createTicket', 'addMessage', 'updateTicket', 'markRead', 'saveContact', 'setAuthorized', 'removeContact', 'saveCustomer',
    'receiveEmail', 'ingestInbound', 'markEmailRead', 'assignEmail', 'routeEmail', 'emailToTicket', 'linkEmail', 'replyEmail', 'closeEmail', 'reopenEmail',
    'saveTenant', 'removeTenant', 'saveSubscription', 'removeSubscription', 'removeCustomer', 'importRecords',
    'savePlan', 'removePlan', 'saveSlaSettings', 'resetSlaSettings'].forEach(function (name) {
    impl[name] = Desk[name];
    Desk[name] = function () {
      var args = Array.prototype.slice.call(arguments), copy = JSON.parse(JSON.stringify(args));
      dirty = false;
      var result = impl[name].apply(Desk, args);
      if (remote.on && dirty) { pending.push({ name: name, args: copy }); flush(); }
      return result;
    };
  });
  /** 'local' (this browser only) or 'shared' (synced through the API). */
  Desk.mode = function () { return remote.on ? 'shared' : 'local'; };

  function call(method, url, body) {
    return fetch(url, { method: method, cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        if (r.status === 204) return { status: 204 };
        return r.json().then(function (j) { return { status: r.status, json: j }; });
      });
  }
  function adopt(state, etag) {
    cache = normalize(state); remote.etag = etag;
    var json = JSON.stringify(cache);
    store.set(KEY, json); post({ desk: 'state', json: json });
  }
  function replay() {
    quiet = true;
    pending.forEach(function (op) { try { impl[op.name].apply(Desk, JSON.parse(JSON.stringify(op.args))); } catch (e) { console.warn('Could not re-apply ' + op.name, e); } });
    quiet = false;
  }
  function flush() {
    if (remote.busy || !pending.length) return;
    remote.busy = true;
    var sent = pending.length;
    call('PUT', API, { etag: remote.etag, state: cache }).then(function (res) {
      remote.busy = false;
      if (res.status === 200) { remote.etag = res.json.etag; pending.splice(0, sent); }
      else if (res.status === 409) { adopt(res.json.state, res.json.etag); replay(); _notify(); }
      else throw new Error('Unexpected status ' + res.status);
      flush();
    }).catch(function (e) { remote.busy = false; console.warn('Sync failed, retrying', e); setTimeout(flush, POLL_MS); });
  }
  function poll() {
    if (remote.busy || pending.length || document.hidden) return;
    call('GET', API + '?v=' + encodeURIComponent(remote.etag || '')).then(function (res) {
      if (res.status !== 200 || remote.busy || pending.length) return;
      if (res.json.state) { adopt(res.json.state, res.json.etag); _notify(); if (cache.inbound.length) Desk.ingestInbound(); }
    }).catch(function () { /* offline – keep showing the last known state */ });
  }
  function connect() {
    if (!/^https?:$/.test(location.protocol) || location.origin === 'null' || window.origin === 'null' || !window.fetch) return; // no API from disk or sandboxed frames
    call('GET', API).then(function (res) {
      if (res.status !== 200 || !res.json || !('etag' in res.json)) return; // no API here: stay local
      remote.on = true;
      if (res.json.state) { adopt(res.json.state, res.json.etag); if (cache.inbound.length) setTimeout(Desk.ingestInbound, 0); }
      else { load(); pending.push({ name: 'reset', args: [] }); flush(); } // first visitor publishes the demo data
      _notify();
      remote.timer = setInterval(poll, POLL_MS);
      document.addEventListener('visibilitychange', poll);
    }).catch(function () { /* no API reachable: stay local */ });
  }
  connect();


  /* ---------- seed data ---------- */
  function seed() {
    var now = Date.now();
    var db = {
      nextNumber: 10009, nextEmail: 1001, emails: [], inbound: [],
      agents: [
        { id: 'ag1', name: 'Lena Hoffmann', email: 'lena.hoffmann@northwind-msp.example', team: 'Azure & Cloud', role: 'Senior Engineer' },
        { id: 'ag2', name: 'Jonas Becker', email: 'jonas.becker@northwind-msp.example', team: 'Modern Workplace', role: 'Engineer' },
        { id: 'ag3', name: 'Mira Yilmaz', email: 'mira.yilmaz@northwind-msp.example', team: 'Dynamics & Power Platform', role: 'Consultant' },
        { id: 'ag4', name: 'Tobias Krüger', email: 'tobias.krueger@northwind-msp.example', team: 'On-Premises & Infrastructure', role: 'Engineer' },
        { id: 'ag5', name: 'Sara Lindqvist', email: 'sara.lindqvist@northwind-msp.example', team: 'Service Desk', role: 'Team Lead' },
        { id: 'ag6', name: 'Nina Albrecht', email: 'nina.albrecht@northwind-msp.example', team: 'Sales', role: 'Sales Executive' },
        { id: 'ag7', name: 'David Roth', email: 'david.roth@northwind-msp.example', team: 'Account Management', role: 'Account Manager' }
      ],
      teams: ['Service Desk', 'Azure & Cloud', 'Modern Workplace', 'Dynamics & Power Platform', 'On-Premises & Infrastructure', 'Security & Identity', 'Sales', 'Account Management'],
      customers: [
        { id: 'cu1', name: 'Alpenblick Logistik GmbH', plan: 'Premium', tenant: 'alpenblick.example', number: 'K-1001', accountManagerId: 'ag7', notes: '24x7 contract. SAP integration on Azure.' },
        { id: 'cu2', name: 'Fjordline Retail AS', plan: 'Standard', tenant: 'fjordline.example', number: 'K-1002', accountManagerId: 'ag7', notes: 'Dynamics 365 Business Central + M365 E3.' },
        { id: 'cu3', name: 'Kestrel Engineering Ltd', plan: 'Basic', tenant: 'kestrel-eng.example', number: 'K-1003', accountManagerId: 'ag4', notes: 'Mostly on-prem. Migration to Azure planned.' },
        { id: 'cu4', name: 'Marigold Health Clinics', plan: 'Premium', tenant: 'marigoldhealth.example', number: 'K-1004', accountManagerId: 'ag1', notes: 'Regulated environment – change approval required.' }
      ],
      contacts: [
        { id: 'ct1', customerId: 'cu1', name: 'Markus Steiner', email: 'm.steiner@alpenblick.example', phone: '+49 89 5550 101', role: 'Head of IT', authorized: true, active: true },
        { id: 'ct2', customerId: 'cu1', name: 'Petra Wagner', email: 'p.wagner@alpenblick.example', phone: '+49 89 5550 102', role: 'Cloud Administrator', authorized: true, active: true },
        { id: 'ct3', customerId: 'cu1', name: 'Felix Braun', email: 'f.braun@alpenblick.example', phone: '+49 89 5550 103', role: 'Dispatcher', authorized: false, active: true },
        { id: 'ct4', customerId: 'cu2', name: 'Ingrid Solberg', email: 'ingrid.solberg@fjordline.example', phone: '+47 22 55 01 01', role: 'ERP Manager', authorized: true, active: true },
        { id: 'ct5', customerId: 'cu2', name: 'Anders Nygaard', email: 'anders.nygaard@fjordline.example', phone: '+47 22 55 01 02', role: 'Store Operations', authorized: false, active: true },
        { id: 'ct6', customerId: 'cu3', name: 'Helen Carter', email: 'helen.carter@kestrel-eng.example', phone: '+44 20 7946 0101', role: 'IT Manager', authorized: true, active: true },
        { id: 'ct7', customerId: 'cu3', name: 'Owen Price', email: 'owen.price@kestrel-eng.example', phone: '+44 20 7946 0102', role: 'CAD Engineer', authorized: false, active: true },
        { id: 'ct8', customerId: 'cu4', name: 'Dr. Amara Okafor', email: 'a.okafor@marigoldhealth.example', phone: '+44 161 496 0101', role: 'CIO', authorized: true, active: true },
        { id: 'ct9', customerId: 'cu4', name: 'Ben Whitfield', email: 'b.whitfield@marigoldhealth.example', phone: '+44 161 496 0102', role: 'Systems Administrator', authorized: true, active: true },
        { id: 'ct10', customerId: 'cu4', name: 'Chloe Tran', email: 'c.tran@marigoldhealth.example', phone: '+44 161 496 0103', role: 'Practice Manager', authorized: false, active: true }
      ],
      tickets: []
    };
    function mk(n, o) {
      var created = now - o.ago;
      var t = {
        id: 'CS-' + n, customerId: o.cu, contactId: o.ct, title: o.title, description: o.desc, severity: o.sev,
        caseType: o.type || 'Incident / Break-fix', categoryId: o.cat, product: o.product, reason: o.reason,
        environment: o.env || 'Production', impact: o.impact || '', msCaseNumber: o.ms || '',
        status: 'New', assigneeId: o.ag || null, team: o.team || 'Service Desk', source: o.source || 'Portal',
        createdAt: created, updatedAt: created, firstResponseAt: null, resolvedAt: null, closedAt: null,
        pauses: [], messages: [], history: [], unreadAgent: o.ua || 0, unreadCustomer: o.uc || 0
      };
      log(t, 'contact', o.ct, 'Ticket created with severity ' + o.sev + ' via ' + t.source, created);
      (o.msgs || []).forEach(function (m) {
        var at = created + m[0];
        t.messages.push({ id: uid('m'), at: at, authorType: m[1], authorId: m[2], body: m[3], internal: !!m[4] });
        if (m[1] === 'agent' && !m[4] && !t.firstResponseAt) { t.firstResponseAt = at; t.status = 'Open'; log(t, 'system', null, 'First response sent – response SLA stopped', at); }
        t.updatedAt = at;
      });
      if (o.ag) log(t, 'agent', 'ag5', 'Assignee changed: Unassigned → ' + by(db.agents, o.ag).name, created + 2 * MIN);
      if (o.status && o.status !== t.status) {
        var at = created + (o.statusAfter || o.ago * 0.6);
        log(t, 'agent', o.ag || 'ag5', 'Status changed: ' + t.status + ' → ' + o.status, at);
        setStatus(t, o.status, at); t.updatedAt = Math.max(t.updatedAt, at);
      }
      db.tickets.push(t);
    }
    mk(10008, { cu: 'cu1', ct: 'ct2', sev: 'A', ago: 9 * MIN, cat: 'azure', product: 'Virtual Machines', reason: 'VM not starting / boot failure', title: 'Production SAP application servers unreachable in West Europe', desc: 'Since 5 minutes both SAP app server VMs (sapapp01, sapapp02) are not reachable. Azure portal shows "VM agent not ready". Warehouse scanning is down.', impact: 'All 3 warehouses cannot book goods – approx. 400 users.', ua: 1 });
    mk(10007, { cu: 'cu4', ct: 'ct9', sev: 'B', ago: 50 * MIN, cat: 'm365', product: 'Exchange Online', reason: 'Mail flow / delivery delays', title: 'Inbound mail from external senders delayed by 2+ hours', desc: 'External mail arrives heavily delayed since this morning. Internal mail is fine. Message trace shows "Pending" at the connector.', impact: 'Appointment confirmations from partner labs are late.', ag: 'ag2', team: 'Modern Workplace', uc: 1, msgs: [[12 * MIN, 'agent', 'ag2', 'Hello Ben, I have picked up your case. Could you send me two message IDs of affected mails so I can run an extended trace?'], [14 * MIN, 'agent', 'ag2', 'Suspect the inbound connector cert expired – check EOP config before calling MS.', true]] });
    mk(10006, { cu: 'cu2', ct: 'ct4', sev: 'B', ago: 5 * HOUR, cat: 'dynamics', product: 'Dynamics 365 Business Central', reason: 'Posting / journal errors', title: 'Sales invoices cannot be posted – "Gen. Posting Setup" error', desc: 'Since the update last night no sales invoice can be posted in company FJORD-NO. Error: "The Gen. Posting Setup does not exist".', impact: 'Invoicing blocked for the Norwegian entity.', ag: 'ag3', team: 'Dynamics & Power Platform', status: 'Waiting on Microsoft', statusAfter: 3 * HOUR, ms: '2612030040001234', msgs: [[35 * MIN, 'agent', 'ag3', 'Hi Ingrid, I can reproduce the error in your sandbox. It looks related to the 27.2 minor update. I am opening a case with Microsoft and will keep you posted.'], [50 * MIN, 'contact', 'ct4', 'Thanks Mira. Is there a workaround so we can at least post the urgent ones?'], [70 * MIN, 'agent', 'ag3', 'Yes – as a temporary workaround I added the missing posting group combination in the setup. Please try posting invoice SI-20418 again.'], [3 * HOUR, 'agent', 'ag3', 'MS case opened as Sev B, engineer assigned.', true]] });
    mk(10005, { cu: 'cu3', ct: 'ct6', sev: 'C', ago: 26 * HOUR, cat: 'onprem', product: 'Windows Server', reason: 'Active Directory replication', title: 'AD replication errors between DC01 and DC03', desc: 'repadmin /showrepl reports error 8606 (insufficient attributes) between DC01 and DC03 since the weekend.', ag: 'ag4', team: 'On-Premises & Infrastructure', status: 'Waiting on customer', statusAfter: 4 * HOUR, uc: 1, msgs: [[3 * HOUR, 'agent', 'ag4', 'Hello Helen, this points to lingering objects. Could you run "repadmin /removelingeringobjects" in advisory mode on DC03 and send me the output? Instructions attached in the KB article.'], [4 * HOUR, 'agent', 'ag4', 'Waiting for the advisory-mode output from the customer.', true]] });
    mk(10004, { cu: 'cu1', ct: 'ct1', sev: 'C', ago: 2 * DAY, type: 'Service request', cat: 'security', product: 'Microsoft Entra ID', reason: 'Conditional Access policy', title: 'New Conditional Access policy for external contractors', desc: 'We need a CA policy that forces MFA and compliant device for the group "EXT-Contractors", excluding the break-glass accounts.', ag: 'ag1', team: 'Security & Identity', ua: 1, msgs: [[2 * HOUR, 'agent', 'ag1', 'Hi Markus, understood. I prepared the policy in report-only mode. Can you confirm the two break-glass accounts that must be excluded?'], [20 * HOUR, 'contact', 'ct1', 'Confirmed: bg-admin01 and bg-admin02. Please enable it on Friday after 18:00.']] });
    mk(10003, { cu: 'cu4', ct: 'ct8', sev: 'D', ago: 3 * DAY, type: 'Question / How-to', cat: 'licensing', product: 'Microsoft 365 licensing', reason: 'License recommendation / comparison', title: 'Difference between M365 E3 and E5 for our compliance needs', desc: 'We are evaluating whether E5 Compliance is needed for our retention requirements or if E3 plus add-ons is enough.', ag: 'ag5', status: 'Resolved', statusAfter: 2 * DAY, msgs: [[5 * HOUR, 'agent', 'ag5', 'Hello Dr. Okafor, I have put together a comparison for your scenario. In short: E3 + the Purview add-on covers your retention labels; E5 is only needed if you want automatic classification.'], [30 * HOUR, 'contact', 'ct8', 'That answers it, thank you.']] });
    mk(10002, { cu: 'cu2', ct: 'ct4', sev: 'C', ago: 6 * DAY, cat: 'power', product: 'Power Automate', reason: 'Flow failing / run errors', title: 'Approval flow for purchase orders fails with 429', desc: 'The PO approval flow fails intermittently with "429 Too Many Requests" on the Dataverse connector.', ag: 'ag3', team: 'Dynamics & Power Platform', status: 'Closed', statusAfter: 3 * DAY, msgs: [[4 * HOUR, 'agent', 'ag3', 'Hi Ingrid, the flow hits the service protection limits. I added a concurrency limit of 5 and a retry policy – please monitor for the next days.'], [2 * DAY, 'contact', 'ct4', 'No more failures since your change. You can close it.']] });
    mk(10001, { cu: 'cu3', ct: 'ct6', sev: 'B', ago: 8 * DAY, cat: 'onprem', product: 'SQL Server', reason: 'Performance / slow queries', title: 'ERP database extremely slow after index maintenance', desc: 'Since the weekend maintenance job the ERP queries take 10x longer. CPU on SQL01 is at 95%.', ag: 'ag4', team: 'On-Premises & Infrastructure', status: 'Closed', statusAfter: 6 * DAY, msgs: [[6 * HOUR, 'agent', 'ag4', 'Hello Helen, sorry for the late first reply. Statistics were not updated after the rebuild. I ran sp_updatestats and performance is back to normal.'], [7 * HOUR, 'contact', 'ct6', 'Confirmed, much better.']] });
    var G = function (n) { return '0000' + n + 'a1b-7c2d-4e3f-9a10-5b6c7d8e9f0' + n; };
    db.tenants = [
      { id: 'tn1', customerId: 'cu1', name: 'Alpenblick Logistik', tenantId: G(1), primaryDomain: 'alpenblick.example', domains: ['alpenblick.onmicrosoft.example'], relationship: 'CSP + GDAP', notes: 'Production tenant' },
      { id: 'tn2', customerId: 'cu1', name: 'Alpenblick Test', tenantId: G(2), primaryDomain: 'alpenblick-test.example', domains: [], relationship: 'CSP + GDAP', notes: 'Test and staging tenant' },
      { id: 'tn3', customerId: 'cu2', name: 'Fjordline Retail', tenantId: G(3), primaryDomain: 'fjordline.example', domains: ['fjordline.onmicrosoft.example'], relationship: 'CSP + GDAP', notes: '' },
      { id: 'tn4', customerId: 'cu3', name: 'Kestrel Engineering', tenantId: G(4), primaryDomain: 'kestrel-eng.example', domains: [], relationship: 'Advisor / DAP', notes: 'Hybrid, Entra Connect' },
      { id: 'tn5', customerId: 'cu4', name: 'Marigold Health Clinics', tenantId: G(5), primaryDomain: 'marigoldhealth.example', domains: ['marigold-clinics.example'], relationship: 'CSP + GDAP', notes: '' }
    ];
    var iso = function (offsetDays) { return new Date(now + offsetDays * DAY).toISOString().slice(0, 10); };
    db.subscriptions = [
      ['cu1', 'tn1', 'Microsoft 365 E3', 'SPE_E3', 420, 'Active', 'Annual', 'P1Y', -210, 155],
      ['cu1', 'tn1', 'Microsoft 365 Copilot', 'Microsoft_365_Copilot', 60, 'Active', 'Annual', 'P1Y', -90, 275],
      ['cu1', 'tn1', 'Azure plan', 'DZH318Z0BPS6', 1, 'Active', 'Monthly', '', -700, 0],
      ['cu1', 'tn2', 'Microsoft 365 Business Premium', 'SPB', 10, 'Active', 'Monthly', 'P1M', -400, 12],
      ['cu2', 'tn3', 'Microsoft 365 E3', 'SPE_E3', 180, 'Active', 'Annual', 'P1Y', -330, 35],
      ['cu2', 'tn3', 'Dynamics 365 Business Central Essentials', 'DYN365_BUSCENTRAL_ESSENTIAL', 45, 'Active', 'Annual', 'P1Y', -330, 35],
      ['cu2', 'tn3', 'Power Automate Premium', 'POWERAUTOMATE_ATTENDED_RPA', 8, 'Suspended', 'Monthly', 'P1M', -500, -4],
      ['cu3', 'tn4', 'Microsoft 365 Business Standard', 'O365_BUSINESS_PREMIUM', 75, 'Active', 'Annual', 'P1Y', -120, 245],
      ['cu4', 'tn5', 'Microsoft 365 E5', 'SPE_E5', 260, 'Active', 'Annual', 'P1Y', -300, 65],
      ['cu4', 'tn5', 'Microsoft Defender for Endpoint P2', 'WIN_DEF_ATP', 260, 'Active', 'Annual', 'P1Y', -300, 65],
      ['cu4', 'tn5', 'Azure plan', 'DZH318Z0BPS6', 1, 'Active', 'Monthly', '', -640, 0]
    ].map(function (x, i) {
      return { id: 'sb' + (i + 1), customerId: x[0], tenantId: x[1], subscriptionId: G(i % 9 + 1).replace('0000', '5ub' + (i % 10)), offerName: x[2], sku: x[3], quantity: x[4], status: x[5],
        billingCycle: x[6], term: x[7], startDate: iso(x[8]), renewalDate: x[9] ? iso(x[9]) : '', autoRenew: x[5] === 'Active' };
    });
    db.customers.forEach(function (c) { c.active = true; c.country = { cu1: 'Germany', cu2: 'Norway', cu3: 'United Kingdom', cu4: 'United Kingdom' }[c.id]; });
    // shared mailbox: oldest first, so the newest ends up on top
    [
      [3 * DAY, 'Newsletter Team', 'news@cloud-events-weekly.example', 'Your weekly cloud events digest', 'Top 10 sessions you should not miss this week. Unsubscribe at any time.'],
      [20 * HOUR, 'Ingrid Solberg', 'ingrid.solberg@fjordline.example', 'Question about our last invoice and contract renewal', 'Hello,\n\nthe October invoice lists 14 consulting hours we cannot match to any ticket. Could our account manager call me? We also need to talk about the contract renewal in January.\n\nRegards\nIngrid'],
      [6 * HOUR, 'Helen Carter', 'helen.carter@kestrel-eng.example', 'RE: [CS-10005] AD replication errors between DC01 and DC03', 'Hi Tobias,\n\nadvisory mode found 37 lingering objects on DC03, output attached. Shall I run the removal now or do you want to do it together?\n\nHelen'],
      [3 * HOUR, 'Lukas Meier', 'l.meier@alpenblick.example', 'Quote for 40 additional Microsoft 365 Copilot licences', 'Good morning,\n\nwe would like to roll out Copilot to the dispatch team. Please send an offer for 40 additional licences including onboarding.\n\nLukas Meier, Purchasing'],
      [70 * MIN, 'Felix Braun', 'f.braun@alpenblick.example', 'Scanner app cannot sign in since this morning', 'Hi support,\n\nthe handheld scanners in warehouse 2 show "AADSTS50076 – MFA required" when signing in to the scanning app. About 25 colleagues are affected.\n\nFelix'],
      [12 * MIN, 'Ben Whitfield', 'b.whitfield@marigoldhealth.example', 'Teams calling: outbound calls fail with 403 at two clinics', 'Hello,\n\nsince 09:30 outbound PSTN calls from the Leeds and York clinics fail with "403 Forbidden". Inbound works. Direct Routing via our SBC. Please open a ticket, severity B.\n\nBen']
    ].forEach(function (m) { triage(db, { from: { name: m[1], address: m[2] }, subject: m[3], body: m[4] }, now - m[0]); });
    by(db.emails, 'EM-1001').status = 'Closed'; by(db.emails, 'EM-1001').unread = false;
    log(by(db.emails, 'EM-1001'), 'agent', 'ag5', 'Closed – newsletter, no action', now - 2 * DAY);
    return db;
  }
})();
