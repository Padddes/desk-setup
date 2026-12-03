/* CSV import for customer master data: parsing, templates, column mapping, preview.
 * The actual write is Desk.importRecords (store.js). Columns are matched by header name, not by position;
 * `aliases` lists other header spellings that are recognised automatically (e.g. from a Partner Center export).
 * Any other header can be mapped by hand in the import dialog.
 */
(function () {
  'use strict';
  var Desk = (window.Desk = window.Desk || {});
  function F(key, label, required, example, aliases, help) { return { key: key, label: label, required: !!required, example: example, aliases: aliases || [], help: help || '' }; }
  var CUSTOMER_REF = [
    F('customerNumber', 'Customer number', false, 'K-1005', ['customer no', 'customer number', 'customer id (internal)', 'kundennummer', 'account number'], 'Our own customer number. Used to find the customer.'),
    F('customerName', 'Customer name', false, 'Contoso Bakery GmbH', ['customer', 'customer name', 'company', 'company name', 'customername', 'organization', 'kunde'], 'Used to find the customer when no number, tenant ID or domain matches.')
  ];
  Desk.IMPORT_SCHEMAS = {
    customers: { label: 'Customers', file: 'customers-template.csv', fields: [
      F('customerNumber', 'Customer number', false, 'K-1005', ['customer no', 'customer number', 'kundennummer', 'account number'], 'Leave empty to get the next free number.'),
      F('name', 'Company name', true, 'Contoso Bakery GmbH', ['name', 'company', 'company name', 'customer name', 'customername', 'organization', 'display name', 'companyname']),
      F('plan', 'Support plan', false, 'Standard', ['plan', 'sla', 'sla plan', 'support plan', 'contract'], 'Premium, Standard or Basic. Default: Standard.'),
      F('accountManager', 'Account manager', false, 'david.roth@northwind-msp.example', ['account manager', 'owner', 'account owner'], 'Name or email of one of our staff.'),
      F('country', 'Country', false, 'Germany', ['country', 'country/region', 'market', 'land']),
      F('tenantId', 'Tenant ID', false, '11111111-2222-3333-4444-555555555555', ['tenant id', 'tenantid', 'microsoft id', 'customer tenant id', 'customertenantid', 'customer id', 'customerid', 'directory id'], 'Microsoft Entra tenant GUID. Creates or updates the tenant record too.'),
      F('primaryDomain', 'Primary domain', false, 'contosobakery.example', ['primary domain', 'primary domain name', 'domain', 'domain name', 'customer domain name', 'customerdomainname', 'default domain'], 'Emails from this domain are matched to the customer.'),
      F('relationship', 'Relationship', false, 'CSP + GDAP', ['relationship', 'relationship type', 'relationship to partner']),
      F('notes', 'Notes', false, 'Bakery chain, 14 shops', ['notes', 'comment', 'comments', 'description'])
    ] },
    contacts: { label: 'Contacts', file: 'contacts-template.csv', fields: CUSTOMER_REF.concat([
      F('name', 'Full name', false, 'Anna Keller', ['name', 'full name', 'display name', 'displayname', 'contact'], 'Either full name, or first and last name.'),
      F('firstName', 'First name', false, 'Anna', ['first name', 'firstname', 'given name', 'givenname', 'vorname']),
      F('lastName', 'Last name', false, 'Keller', ['last name', 'lastname', 'surname', 'family name', 'nachname']),
      F('email', 'Email', true, 'anna.keller@contosobakery.example', ['email', 'e-mail', 'email address', 'mail', 'user principal name', 'userprincipalname', 'upn'], 'Identifies the contact. If no customer column is given, the email domain is used to find the customer.'),
      F('phone', 'Phone', false, '+49 30 5550 140', ['phone', 'telephone', 'phone number', 'mobile', 'business phone', 'telefon']),
      F('role', 'Role', false, 'IT Manager', ['role', 'job title', 'jobtitle', 'title', 'position', 'funktion']),
      F('authorized', 'Authorized contact', false, 'yes', ['authorized', 'authorised', 'authorized contact', 'may open tickets', 'berechtigt'], 'yes / no. Only authorized contacts may open tickets.')
    ]) },
    tenants: { label: 'Tenants', file: 'tenants-template.csv', fields: CUSTOMER_REF.concat([
      F('tenantName', 'Tenant name', false, 'Contoso Bakery', ['tenant name', 'tenant', 'display name', 'directory name']),
      F('tenantId', 'Tenant ID', false, '11111111-2222-3333-4444-555555555555', ['tenant id', 'tenantid', 'microsoft id', 'customer tenant id', 'customertenantid', 'customer id', 'customerid', 'directory id'], 'Tenant ID or primary domain is required.'),
      F('primaryDomain', 'Primary domain', false, 'contosobakery.example', ['primary domain', 'primary domain name', 'domain', 'domain name', 'customer domain name', 'customerdomainname', 'default domain']),
      F('domains', 'Additional domains', false, 'contosobakery.onmicrosoft.example;contoso-shop.example', ['domains', 'additional domains', 'other domains', 'verified domains'], 'Separated by semicolons.'),
      F('relationship', 'Relationship', false, 'CSP + GDAP', ['relationship', 'relationship type', 'relationship to partner'])
    ]) },
    subscriptions: { label: 'Subscriptions', file: 'subscriptions-template.csv', fields: CUSTOMER_REF.concat([
      F('tenantId', 'Tenant ID', false, '11111111-2222-3333-4444-555555555555', ['tenant id', 'tenantid', 'microsoft id', 'customer tenant id', 'customertenantid', 'customer id', 'customerid'], 'Finds the customer and the tenant the subscription belongs to.'),
      F('domain', 'Customer domain', false, 'contosobakery.example', ['domain', 'primary domain', 'primary domain name', 'customer domain name', 'customerdomainname', 'domain name', 'domainname']),
      F('subscriptionId', 'Subscription ID', false, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', ['subscription id', 'subscriptionid', 'id'], 'Microsoft subscription GUID. Used to update an existing subscription.'),
      F('offerName', 'Product / offer', true, 'Microsoft 365 Business Premium', ['offer', 'offer name', 'offername', 'product', 'product name', 'productname', 'subscription', 'subscription name', 'subscription description', 'subscriptiondescription', 'friendly name', 'friendlyname', 'nickname', 'sku name', 'skuname', 'name']),
      F('sku', 'SKU / product ID', false, 'SPB', ['sku', 'sku id', 'skuid', 'product id', 'productid', 'offer id', 'offerid', 'part number']),
      F('quantity', 'Quantity', false, '25', ['quantity', 'qty', 'billable quantity', 'billablequantity', 'licenses', 'licences', 'seats', 'license count', 'total licenses', 'anzahl']),
      F('status', 'Status', false, 'Active', ['status', 'state', 'subscription status']),
      F('billingCycle', 'Billing cycle', false, 'Monthly', ['billing cycle', 'billingcycle', 'billing frequency', 'billingfrequency', 'billing cycle type', 'billingcycletype', 'billing']),
      F('term', 'Term', false, 'P1Y', ['term', 'term duration', 'termduration', 'term and billing cycle', 'termandbillingcycle', 'commitment'], 'For example P1M, P1Y, P3Y.'),
      F('startDate', 'Start date', false, '2026-01-01', ['start date', 'startdate', 'effective start date', 'effectivestartdate', 'subscription start date', 'subscriptionstartdate', 'creation date', 'creationdate', 'charge start date', 'chargestartdate'], 'yyyy-mm-dd, dd.mm.yyyy or mm/dd/yyyy.'),
      F('renewalDate', 'Renewal / end date', false, '2026-12-31', ['renewal date', 'renewaldate', 'end date', 'enddate', 'commitment end date', 'commitmentenddate', 'subscription end date', 'subscriptionenddate', 'expiry date', 'expiration date', 'charge end date', 'chargeenddate']),
      F('autoRenew', 'Auto-renew', false, 'yes', ['auto renew', 'autorenew', 'auto-renew', 'auto renew enabled', 'autorenewenabled'])
    ]) }
  };

  function canon(h) { return String(h == null ? '' : h).replace(/^﻿/, '').trim().toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' '); }
  function cell(v) { v = String(v == null ? '' : v); return /[",;\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }

  Desk.csv = {
    /** Parses CSV text. Detects comma, semicolon or tab as delimiter; handles quotes, escaped quotes, CRLF and a BOM. */
    parse: function (text) {
      text = String(text || '').replace(/^﻿/, '');
      var first = text.split(/\r?\n/)[0] || '', counts = { ',': 0, ';': 0, '\t': 0 }, q = false, i, ch;
      for (i = 0; i < first.length; i++) { ch = first[i]; if (ch === '"') q = !q; else if (!q && counts[ch] !== undefined) counts[ch]++; }
      var delim = counts[';'] > counts[','] ? ';' : ','; if (counts['\t'] > counts[delim]) delim = '\t';
      var rows = [], row = [], cur = ''; q = false;
      for (i = 0; i < text.length; i++) {
        ch = text[i];
        if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
        else if (ch === '"') q = true;
        else if (ch === delim) { row.push(cur); cur = ''; }
        else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; rows.push(row); row = []; }
        else cur += ch;
      }
      if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
      rows = rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
      return { delimiter: delim, headers: (rows[0] || []).map(function (h) { return String(h).replace(/^﻿/, '').trim(); }), rows: rows.slice(1) };
    },
    stringify: function (rows) { return rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n'; }
  };

  Desk.importer = {
    kinds: function () { return Object.keys(Desk.IMPORT_SCHEMAS); },
    schema: function (kind) { return Desk.IMPORT_SCHEMAS[kind]; },
    /** CSV template: header row plus one example row. */
    template: function (kind) {
      var f = Desk.IMPORT_SCHEMAS[kind].fields;
      return Desk.csv.stringify([f.map(function (x) { return x.label; }), f.map(function (x) { return x.example; })]);
    },
    /** { fieldKey: columnIndex } for every header that is recognised by label, key or alias. */
    autoMap: function (kind, headers) {
      var map = {}, used = {};
      Desk.IMPORT_SCHEMAS[kind].fields.forEach(function (f) {
        var names = [canon(f.label), canon(f.key)].concat(f.aliases.map(canon));
        for (var n = 0; n < names.length; n++) {
          for (var i = 0; i < headers.length; i++) if (!used[i] && canon(headers[i]) === names[n]) { map[f.key] = i; used[i] = true; return; }
        }
      });
      return map;
    },
    /** Turns parsed rows into records using the mapping. */
    records: function (kind, rows, map) {
      return rows.map(function (r) {
        var o = {}; Object.keys(map).forEach(function (k) { var i = map[k]; if (i !== '' && i != null && i >= 0) o[k] = String(r[i] == null ? '' : r[i]).trim(); });
        return o;
      });
    },
    /** Required fields that are not mapped yet. */
    missing: function (kind, map) {
      return Desk.IMPORT_SCHEMAS[kind].fields.filter(function (f) { return f.required && (map[f.key] == null || map[f.key] === ''); }).map(function (f) { return f.label; });
    },
    /** Current data as CSV in the template's format (round-trips through the import). */
    exportCsv: function (kind) {
      var db = Desk.db(), f = Desk.IMPORT_SCHEMAS[kind].fields, rows = [f.map(function (x) { return x.label; })];
      function cust(id) { var c = Desk.customer(id) || {}; return { customerNumber: c.number || '', customerName: c.name || '' }; }
      var list = [];
      if (kind === 'customers') list = db.customers.map(function (c) {
        var t = Desk.tenantsOf(c.id)[0] || {}, am = c.accountManagerId ? Desk.agent(c.accountManagerId) : null;
        return { customerNumber: c.number, name: c.name, plan: c.plan, accountManager: am ? am.email : '', country: c.country || '', tenantId: t.tenantId || '', primaryDomain: t.primaryDomain || '', relationship: t.relationship || '', notes: c.notes || '' };
      });
      if (kind === 'contacts') list = db.contacts.map(function (k) { var o = cust(k.customerId); o.name = k.name; o.email = k.email; o.phone = k.phone; o.role = k.role; o.authorized = k.authorized ? 'yes' : 'no'; return o; });
      if (kind === 'tenants') list = db.tenants.map(function (t) { var o = cust(t.customerId); o.tenantName = t.name; o.tenantId = t.tenantId; o.primaryDomain = t.primaryDomain; o.domains = (t.domains || []).join(';'); o.relationship = t.relationship; return o; });
      if (kind === 'subscriptions') list = db.subscriptions.map(function (x) {
        var o = cust(x.customerId), t = x.tenantId ? Desk.tenant(x.tenantId) : null;
        o.tenantId = t ? t.tenantId : ''; o.domain = t ? t.primaryDomain : ''; o.subscriptionId = x.subscriptionId; o.offerName = x.offerName; o.sku = x.sku; o.quantity = x.quantity; o.status = x.status;
        o.billingCycle = x.billingCycle; o.term = x.term; o.startDate = x.startDate; o.renewalDate = x.renewalDate; o.autoRenew = x.autoRenew ? 'yes' : 'no'; return o;
      });
      list.forEach(function (o) { rows.push(f.map(function (x) { return o[x.key] == null ? '' : o[x.key]; })); });
      return Desk.csv.stringify(rows);
    }
  };
})();
