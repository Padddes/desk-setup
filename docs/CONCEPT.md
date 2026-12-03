# Northwind Service Desk: Concept and Productization Guide

| Item | Value |
|---|---|
| Document | Concept specification, version 0.1 (draft) |
| Date | 2026-12-03 |
| Company name | "Northwind" is a placeholder (see open question Q1) |
| Source of truth for numbers | `js/store.js` (SLA plans, severities, statuses, business hours, pause rules, seed data) |
| Audience | Business owner, service management, engineers building the production system |

This document explains what the Northwind Service Desk is, how the clickable mockup demonstrates it, and how to turn it into a production product. Every number, status and rule in sections 5 to 10 and 12 is taken from `js/store.js`. Where this document proposes a rule that the mockup does not implement, the text says so explicitly.

---

## 1. Purpose and scope

### 1.1 What the tool is

The Northwind Service Desk is a ticketing tool for a Microsoft partner / managed service provider (MSP). Customers report incidents, ask questions and request changes about Microsoft products (Azure, Microsoft 365, Dynamics 365, Power Platform, Entra ID, on-premises Windows Server and SQL Server, and licensing). Each ticket carries a severity (A to D), a service-level agreement (SLA) based on the customer's contract plan, and a Microsoft classification (category, product, reason) that drives routing and, where needed, a case with Microsoft.

The tool has two user interfaces that share one data set:

| Interface | Users | Purpose |
|---|---|---|
| Agent workspace (worker GUI) | Northwind staff: service desk agents, engineers, team leads, account managers, administrators | Work the queues, handle tickets, talk to customers, watch SLA timers, manage customers and contacts |
| Customer portal | Customer staff who have a contact record with a customer | Open tickets (authorized contacts only), follow progress, reply, see the company's SLA |

### 1.2 Who uses it

- **Customers** (roughly 10 to 100 people per customer organization): IT managers, cloud administrators, ERP managers. Most of them only read tickets; a small number are authorized to open tickets.
- **Northwind staff**: service desk (first line, phone and portal), engineers (second line, per Microsoft workload), team leads (queue and SLA oversight), account managers (customer relationship, contract and contact administration), administrators (configuration, SLA policies, catalogue).

### 1.3 What the mockup does

The mockup is a static, browser-only prototype that proves the concept end to end:

- Two GUIs, the agent workspace and the customer portal, that read and write one shared data set. A change in one is visible in the other within the same browser (see section 9.3).
- Ticket creation with severity and the customer's SLA targets shown before submitting.
- Public replies, internal notes, assignment, status and severity changes, and a full history per ticket.
- The SLA engine: two clocks per ticket, business-hour calculation, pauses on "Waiting on customer", states ok / warning / breached / met / paused.
- Authorization: only authorized contacts can create tickets in the portal; agents can change authorization.
- A shared mailbox whose incoming emails are tracked as EM-numbers, matched to customers and routed to queues (section 10).
- Customer administration: customers, contacts, Microsoft Entra tenants and subscriptions, maintained by hand or loaded from CSV files (section 4).
- Worker-side service level settings: plans, targets, coverage, business hours, warning threshold and pause statuses, with a change log (section 6.11).
- Appearance settings (light, dark, navigation theme, accent colour, density) in both interfaces (section 11.4).
- Seed data for four customers, ten contacts, seven agents, eight tickets, five tenants, eleven subscriptions and seven sample emails, and a "Reset demo data" button.

### 1.4 What the mockup deliberately does not do

The mockup is not secure and not multi-user. The table lists the main gaps. Section 13 describes how each is closed in production.

| Area | Mockup | Production |
|---|---|---|
| Storage | Browser `localStorage` (one browser, one origin) | Relational database on Azure SQL or PostgreSQL |
| Authentication | "Sign in" stores a contact or agent id in `localStorage`; no password, no MFA | Microsoft Entra ID (workers), Entra External ID / B2B (customer contacts) |
| Tenant isolation | Client decides what to show | Server-side, derived from the authenticated identity |
| Internal notes | The UI hides them; the data layer returns them | Filtered on the server; never sent to the portal |
| Authorization checks | Enforced for portal ticket creation in `Desk.createTicket` and for service-level settings (`staff()`, agent actors only); not for other agent-side changes | Enforced server-side for every operation, including settings (administrator role, section 13.5) |
| Notifications | Live sync between tabs only | Email with reply-by-email, Teams for severity A, optional SMS / phone bridge |
| Email intake | Simulated in the agent GUI (`Desk.receiveEmail`) or posted to `POST /api/mail/inbound`; no real mailbox is read and no mail is sent | Microsoft Graph change notifications on the shared mailbox, or a Power Automate flow (section 10.9) |
| Attachments | Not implemented | Blob Storage with malware scanning |
| Holidays and time zones | Browser local time, no holidays | Service calendar per region, holiday calendars, contract time zone |
| Audit trail | Free-text history per ticket | Append-only audit log for tickets, contacts, authorization and SLA changes |
| Reporting | Basic counts and SLA compliance bars in the worker GUI | Reports on SLA compliance, volume, backlog, first-contact categories, with export |

---

## 2. Running the mockup and the demo script

### 2.1 Files

| File | Role |
|---|---|
| `web/index.html` | Launcher, demo script, split view (both GUIs side by side in two iframes), "Reset demo data" |
| `web/agent.html`, `web/js/agent.js`, `web/css/agent.css` | Worker GUI |
| `web/portal.html`, `web/js/portal.js`, `web/css/portal.css` | Customer portal |
| `web/js/store.js` | Shared data layer: data model, optional sync through `/api/state`, SLA engine, mutations, seed data |
| `web/js/catalog.js` | Microsoft case-opening catalogue (categories, products, reasons) |
| `web/js/import.js` | CSV parsing, import schemas, header aliases (including Partner Center), column mapping, CSV export |
| `web/js/theme.js` | Appearance settings: mode, navigation theme, accent colour, density |
| `web/templates/*.csv` | Import templates for customers, contacts, tenants and subscriptions |
| `docs/IMPORT.md` | Reference for the CSV import: columns, matching rules, Partner Center mapping |
| `web/css/base.css` | Shared design tokens and components |

### 2.2 How to run

1. Open a terminal in the repository root and run `node tools/dev-server.js` (Node.js 22 or later, nothing to install).
2. Open `http://localhost:8080` in a current Chrome, Edge or Firefox browser.
3. Click **Split view**. The left frame is the agent workspace, the right frame is the customer portal.

The mockup runs in one of two modes, shown as a badge in the launcher header:

| Mode | When | What is shared |
|---|---|---|
| Shared data | Served together with the `/api/state` API: locally by `tools/dev-server.js`, or on Azure Static Web Apps (see `docs/DEPLOY.md`) | Every browser on every machine sees the same tickets. Clients poll every 3 seconds; concurrent writes are merged by replaying the local operations on top of the newest server state. |
| Local data | `web/index.html` opened directly from disk, or served by a plain static host without the API | One browser only. Tabs and frames of that browser stay in sync through the `storage` event. |

Who is "signed in" (the chosen agent and portal contact) is always kept per browser.

Use **Reset demo data** in the header to restore the seed data. It calls `Desk.reset()`, which re-seeds the data set and writes it to `localStorage`. Timestamps in the seed data are relative to the reset time, so SLA states start from the moment of reset.

### 2.3 Demo script (ten steps)

The steps use the seed data. Customer: Marigold Health Clinics (`cu4`, plan Premium). Authorized contact: Ben Whitfield (`ct9`). Normal contact: Chloe Tran (`ct10`, not authorized). Account manager: Lena Hoffmann (`ag1`).

| Step | Where | Action | What you should see (and where it comes from in `store.js`) |
|---|---|---|---|
| 1 | Launcher | Click **Split view** | Left: agent workspace. Right: customer portal. |
| 2 | Portal (right) | Sign in as **Ben Whitfield**, Marigold Health Clinics | Portal shows the company's tickets, including CS-10007 (Open, Exchange Online). Ben is authorized, so **New ticket** is available. |
| 3 | Portal (right) | Create a ticket: product area Microsoft 365, product Exchange Online, a reason from the catalogue, severity **B**, title and description | The SLA panel shows Premium B: first response 1 h, resolution 8 h, both 24x7. On submit: ticket `CS-10009` is created with status New and source Portal (`Desk.createTicket`). The agent-side unread counter is set to 1. |
| 4 | Agent (left) | A notification appears (live sync). Open `CS-10009`, assign it to **Lena Hoffmann** | The unread counter on the ticket is cleared when opened (`Desk.markRead('agent')`). The history gets "Assignee changed: Unassigned → Lena Hoffmann". The response clock is still running. |
| 5 | Agent (left) | Send a **public reply**: "Hello Ben, I have picked up your case. Please send two message IDs." | `firstResponseAt` is set, the response clock stops (state met if the reply is within the 1 h target), the status changes New → Open, and the portal's unread counter for Ben rises by 1 (`Desk.addMessage`). |
| 6 | Agent (left) | Add an **internal note**: "Suspect inbound connector certificate expired, check EOP." | The note appears in the agent view only, marked internal. It does not change the status, does not stop the clock again, and does not increase the portal's unread counter. Switch to the portal: the note is not there. |
| 7 | Agent (left) | Set status to **Waiting on customer** | A pause opens at the current time (`Desk.updateTicket` → `setStatus`). The resolution clock shows state paused. The history records the status change. |
| 8 | Portal (right) | Ben replies: "Message IDs are attached in the next mail." | The open pause closes, the status changes to Open and the history records "Customer replied – status set to Open, SLA clock resumed" (`Desk.addMessage`). The resolution clock runs again. |
| 9 | Agent (left) | Set status to **Resolved**, then in the portal Ben replies "Thanks, works again" | Resolved stops the resolution clock (state met if within 8 h). Ben's reply reopens the ticket: status Open, "Customer replied – ticket reopened". |
| 10 | Portal, then agent | Sign out, sign in as **Chloe Tran**. Try **New ticket**. Then in the agent workspace open Customers → Marigold Health Clinics, authorize Chloe. Back in the portal, retry. | First attempt is blocked: `Desk.createTicket` throws "Only authorized contacts can create tickets." After `Desk.setAuthorized(ct10, true)` the portal unlocks immediately through the `storage` event. |

Step 10 demonstrates the central authorization rule (section 4). Step 6 demonstrates the separation of public replies and internal notes (section 9).

### 2.4 Mockup behaviors to be aware of during the demo

These behaviors are intentional in the prototype or are known gaps. Details are in the sections given.

- Changing the severity changes the SLA targets of the whole ticket immediately, because targets are computed from the current severity and the time since creation (section 6.9).
- A ticket that is reopened from Resolved keeps the time spent in Resolved on the resolution clock (section 6.9).
- Internal notes are filtered only by the UI in the mockup (section 9.5).
- The store does not write a history entry for the automatic New → Open change; only "First response sent" is logged.

---

## 3. Roles and permissions

### 3.1 Roles

Worker roles (Northwind staff):

| Role | Typical person | Scope |
|---|---|---|
| Service desk agent | First-line agent, phone and portal | All customers; works the shared queues |
| Engineer | Second-line specialist for a Microsoft workload (in seed data: Azure & Cloud, Modern Workplace, Dynamics & Power Platform, On-Premises & Infrastructure, Security & Identity) | Tickets assigned to them and their team's queue |
| Team lead | Queue and SLA owner for a team (seed: Sara Lindqvist, Service Desk) | All tickets of the team; escalation point |
| Account manager | Owns the commercial relationship with one or more customers (`accountManagerId`) | All tickets of their customers; authorization decisions |
| Sales | Sales executive; handles quote, pricing and renewal requests | Sales queue and the emails routed to it (section 10.6); no ticket ownership by default |
| Administrator | Configuration owner | SLA policies, catalogue, teams, users, roles |

Customer roles:

| Role | Who gets it | Scope |
|---|---|---|
| Authorized contact | Contact with `authorized = true` and `active` | Reads all company tickets; opens tickets; replies publicly |
| Contact (read-only) | Any other active contact of the customer (`authorized = false`) | Reads all company tickets; no actions |

### 3.2 Permission matrix

Legend: **Yes** = allowed; **No** = not allowed; **Own** = only tickets assigned to the user; **Team** = tickets of the user's team; **Customers** = tickets and contacts of the user's assigned customers; **All** = every customer.

| Role | View company tickets | Create ticket | Public reply | Change severity | Close / reopen | See internal notes | Manage contacts | Edit SLA policies |
|---|---|---|---|---|---|---|---|---|
| **Worker side** | | | | | | | | |
| Service desk agent | All | Yes (on behalf of a customer) | Yes | Yes; A only with the conditions of section 5.2 | Yes | Yes | Add and edit contacts; no authorization changes | No |
| Engineer | Own and Team | Yes (on behalf, for own work) | Yes, on own tickets | Yes, C and D on own tickets; A and B only with team lead | Yes, on own tickets | Yes, on own tickets | No | No |
| Team lead | Team | Yes | Yes | Yes | Yes | Yes | Add, edit, authorize and revoke for team customers | No |
| Account manager | Customers | Yes | Yes | Yes, with customer agreement | Yes | Yes | Add, edit, authorize and revoke for their customers | No |
| Administrator | All | Yes | Yes | Yes | Yes | Yes | Yes | Yes (SLA plans, catalogue, teams, roles) |
| **Customer side** | | | | | | | | |
| Authorized contact | All company tickets | Yes | Yes | Request only (agent decides) | Close a Resolved ticket; reopen by replying | No | Request only (via account manager) | No |
| Contact (read-only) | All company tickets | No | No | No | No | No | No | No |

Notes:

- "Own" and "Team" are the production defaults. The mockup shows all tickets to all agents.
- The severity rules in the matrix are detailed in section 5.4.
- Authorization changes are restricted to account managers, team leads and administrators because they change who can spend the customer's support entitlement (section 4.3).
- Whether a read-only contact should see all company tickets or only the tickets they reported is open question Q12.

Email permissions (section 10.4). These are proposed production rules. The mockup does not enforce them.

| Role | Email queues visible | Pick up | Create ticket | Add to ticket | Route to Sales | Route to Account Management | Forward to team | Reply | Close without ticket |
|---|---|---|---|---|---|---|---|---|---|
| Service desk agent | All | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Engineer | Own queue and own items | Yes | Yes, on own work | Yes | No | No | Yes, back to Service Desk only | Yes, on own items | Yes, on own items |
| Team lead | Team and Service Desk | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Sales | Sales | Yes | No | No | No | No | Yes, back to Service Desk only | Yes, on own items | Yes, on own items |
| Account manager | Account Management and emails of their customers | Yes | Yes, for their customers | Yes | Yes | No | Yes | Yes | Yes |
| Administrator | All | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |

### 3.3 Enforcement

- In production, every permission in the matrix is enforced on the server (section 13.5). The interface only hides what is not allowed.
- The mockup enforces two rules in the data layer: `Desk.createTicket` refuses a contact-created ticket when the contact is not authorized or not active, and `staff()` in `store.js` refuses service-level settings changes unless the actor is an agent (a browser-side check, see section 6.11). Other rules are documented here for production.
- Role membership is stored with the agent (`role`, `team`) in the mockup as free text. Production uses an explicit role-to-permission mapping that is audited when changed.

---

## 4. Customers and contacts

### 4.1 Model

- A **customer** is a company with a contract, a plan (Premium, Standard or Basic), a customer number, a country, an account manager, an active flag and free-text notes. Its Microsoft Entra tenants and subscriptions are separate records linked to it (section 4.6).
- A **contact** is a person at a customer. A contact belongs to exactly one customer (`customerId`). A contact can be authorized or not, and can be active or inactive.
- Seed data: four customers (Alpenblick Logistik GmbH, Premium; Fjordline Retail AS, Standard; Kestrel Engineering Ltd, Basic; Marigold Health Clinics, Premium) and ten contacts. Authorized contacts in the seed data: Markus Steiner and Petra Wagner (Alpenblick), Ingrid Solberg (Fjordline), Helen Carter (Kestrel), Dr. Amara Okafor and Ben Whitfield (Marigold). Not authorized: Felix Braun, Anders Nygaard, Owen Price, Chloe Tran.

### 4.2 Authorized and normal contacts

| Property | Authorized contact | Normal contact |
|---|---|---|
| `authorized` | `true` | `false` |
| Can open tickets in the portal | Yes | No |
| Can read company tickets | Yes | Yes |
| Can reply to a ticket | Yes (public replies) | No (read-only) |
| Typical role | IT manager, cloud administrator, ERP manager | Dispatcher, store operations, CAD engineer, practice manager |

**Rule: only authorized contacts can open tickets in the portal.** The check is `Desk.canCreateTicket(contactId)`: the contact must exist, be authorized and not be inactive (`active !== false`). `Desk.createTicket` refuses a contact-created ticket otherwise.

Rationale: every ticket consumes support entitlement and may start a Microsoft case. The customer decides who may spend it, and the contract defines how many people that can be.

### 4.3 Granting and revoking authorization

- **Who may grant or revoke**: account manager of the customer, team lead of the customer's team, or administrator. Service desk agents may not change authorization on their own; they may request it.
- **Production flow**: a request (from a contact, from the customer's authorized contact by email, or by phone) is recorded as a ticket of type "Billing / Licensing" or as an account request, the account manager confirms with a known authorized contact, and the change is made with the reason recorded.
- **Revocation**: immediate when a person leaves the customer or the customer asks. Revocation sets `authorized = false` and, for leavers, `active = false`. Revocation does not delete the person; tickets keep their history.
- **Recommended production rule: contract-defined maximum number of authorized contacts.** Each customer contract states how many authorized contacts are allowed (a field on the contract, for example 2 for Basic, 3 for Standard, 5 for Premium, to be decided in Q5). The system refuses an authorization that would exceed the maximum unless an account manager raises the limit with a recorded reason.
- The mockup does not enforce a maximum. Seed data has one to two authorized contacts per customer.

### 4.4 What agents do when a non-authorized person calls or writes

A person who is not authorized (for example Felix Braun or Chloe Tran) may call the service desk or write to a shared mailbox. The procedure:

1. The agent does not open a ticket in the name of the caller's company without verification, because the customer has not authorized this person to spend support.
2. The agent records the request as a **contact note** on the customer record (not a ticket), with the caller's name, role, the request in one sentence and the time.
3. The agent asks the caller to have an authorized contact open the ticket or confirm it by email, and offers the portal link.
4. **Exception for severity A**: if production is down and no authorized contact can be reached, the agent may open a severity A ticket on behalf of the customer. The ticket records the caller in the description ("reported by ... not authorized, verified by callback to the number on record for ...") and the agent calls back an authorized contact the same hour. The exception is logged and reviewed by the team lead the next business day.
5. The agent never gives the caller access to ticket content or to the portal on their own account.

In the mockup the caller's request is handled by the agent creating the ticket with `actor.type = 'agent'`, which the data layer allows for any contact id. Production must check that the contact belongs to the customer and must record "reported by" as a separate field (section 12, `Ticket.reportedBy`, proposed).

### 4.5 Audit trail for contacts

Every change to a customer or contact is written to the audit log with actor, timestamp, before and after values and a reason for authorization changes:

- Contact created, edited, deactivated or removed.
- `authorized` set to true or false, with the reason and the approving account manager.
- Customer plan, account manager or tenant changed.
- Contact removed: production uses soft delete. The mockup hard-deletes (`Desk.removeContact`), which leaves tickets with a dangling `contactId`. See section 9.4 and section 12 for consequences.

### 4.6 Tenants and subscriptions

A **tenant** is a Microsoft Entra tenant of a customer, reached through the partner relationship. A customer can have several (the seed data gives Alpenblick Logistik a production and a test tenant). A **subscription** is a Microsoft offer bought for one customer, and optionally for one of its tenants.

| Record | Fields in `store.js` | Belongs to |
|---|---|---|
| Tenant (`db.tenants`, `Desk.saveTenant`) | `name`, `tenantId` (Entra tenant GUID), `primaryDomain`, `domains` (further verified domains), `relationship` (CSP, CSP + GDAP, Advisor / DAP, Enterprise Agreement, Direct / no relationship), `notes` | one customer (`customerId`) |
| Subscription (`db.subscriptions`, `Desk.saveSubscription`) | `subscriptionId` (Microsoft GUID), `offerName`, `sku`, `quantity`, `status` (Active, Suspended, Expired, Deleted, Pending), `billingCycle` (Monthly, Annual, Triennial, One-time), `term`, `startDate`, `renewalDate`, `autoRenew` | one customer (`customerId`) and optionally one tenant (`tenantId`) |

Rules in the mockup:

- The primary and additional domains of a tenant are used for matching: an email from one of them identifies the customer when no contact matches (section 10.2).
- An active subscription whose renewal date is within 60 days is marked "renews in N days"; one past its renewal date is marked "expired".
- Removing a tenant clears the tenant link of its subscriptions; the subscriptions are kept.
- A customer with tickets or emails is deactivated, not deleted (`Desk.removeCustomer`), and its contacts are deactivated with it, so the history stays intact.

Production: tenants and subscriptions come from Partner Center (section 4.8 and phase 3 in section 14). The mockup has no link to Partner Center.

### 4.7 Maintaining customer data in the agent workspace

Customer Administration in the navigator has four lists with search, filters and counts: **Customers**, **Contacts**, **Tenants** and **Subscriptions**. Each customer record has tabs for its contacts, tenants, subscriptions, tickets, emails and SLA plan. Staff add and edit records in forms; contacts can be authorized, revoked and deactivated from the contact list.

- Authorization is changed in the workspace with `Desk.setAuthorized`. The mockup does not record a reason or an approver; production does (section 4.3).
- The customer's plan is chosen from the plans in the service-level settings (section 6.11).
- Every list can be exported to CSV in the same format as the import templates (section 4.8).

### 4.8 Importing and exporting CSV data

**Import data** (Customer Administration, `#/import`) loads customers, contacts, tenants and subscriptions from CSV. The wizard runs in four steps:

1. **Choose the kind** of record to import.
2. **Choose a template or file.** Each kind has a template in `web/templates/` (a header row and one example row). A file is read in the browser; comma, semicolon and tab separated files are recognised.
3. **Map the columns.** Columns are matched by header name, not by position. Every name in the reference is recognised automatically, including alternative spellings. Any other header can be assigned to a field by hand; unmapped columns are ignored.
4. **Preview and import.** Rows that match an existing record update it, other rows create one, and rows that cannot be used are listed with the reason (for example "Customer not found"). Importing the same file twice creates no duplicates.

Matching uses natural keys (`Desk.importRecords`):

| Record | Matched by, in this order |
|---|---|
| Customer | Customer number, tenant ID, a domain of one of its tenants, then the exact company name |
| Tenant | Tenant ID; without one, the primary domain |
| Contact | Email address; the customer is found through the customer columns or the email domain |
| Subscription | Subscription ID; without one, the same offer on the same customer and tenant |

Recommended order when starting from nothing: **customers, then tenants, then contacts, then subscriptions**, because each later kind must find its customer. Imported contacts are not authorized unless the "Authorized contact" column says yes. Full column lists and the matching rules are in `docs/IMPORT.md`.

**Partner Center.** Columns from the Partner Center customer and subscription exports, and from the invoice reconciliation file, are recognised as header aliases (for example Microsoft ID, Company name, Primary domain name, Subscription ID, Name, Quantity, Billing cycle; `docs/IMPORT.md` lists them). Contacts are not in Partner Center exports and come from the contacts template or a Microsoft 365 user export.

**Caveat.** Partner Center export column names vary by report and change over time. The column-mapping step exists for this reason: a header that is named differently is assigned once by hand. Verify the mappings against a real export before relying on an import.

**Export.** Each list can be exported as CSV in the template's format. The export can be edited in a spreadsheet and imported again.

Limits of the mockup: the import writes to the browser's demo data with no approval step and no undo other than Reset demo data; files must be UTF-8 text (Excel workbooks must be saved as CSV first). Production imports directly from the Partner Center API on a schedule and keeps the file import for corrections (phase 3, section 14).

---

## 5. Severity model

### 5.1 Definitions

Severity describes the business impact of the problem. The text and examples below are taken from `Desk.SEVERITIES` and the seed tickets.

| Code | Label | Definition (from `store.js`) | Examples in Microsoft workloads | Customer obligation |
|---|---|---|---|---|
| A | Critical | Production down or business-critical service unavailable. No workaround. | Azure VMs running SAP application servers unreachable (seed CS-10008); Exchange Online not delivering mail for the whole tenant; Entra ID sign-in failing for all users; Dynamics 365 production environment unavailable | A reachable contact 24x7 by phone, an authorized contact who can make decisions, and a named person for the bridge call. Severity A on a Basic contract is still handled during business hours (section 6.1). |
| B | High | Major functionality severely impaired. Workaround is difficult or unavailable. | Inbound external mail delayed by hours (seed CS-10007); invoices cannot be posted in Business Central (seed CS-10006); a DC replication failure that blocks sign-ins for one site | Authorized contact available during the coverage window, prompt answers to requests for information |
| C | Medium | Partial, non-critical loss of functionality. A workaround exists. | AD replication errors with a workaround (seed CS-10005); a Power Automate flow failing intermittently (seed CS-10002) | Answers within a working day; implements the workaround where needed |
| D | Low | General question, advisory or cosmetic issue. No business impact. | Licence comparison for a compliance scenario (seed CS-10003); a best-practice question on Conditional Access design | Normal priority; may be scheduled with the customer |

Default severity when a ticket is created without one is C (`Desk.createTicket`). In production the portal forces the customer to choose, with the definitions shown next to the choice.

### 5.2 Who may raise severity

- **Customer**: an authorized contact may choose any severity when opening a ticket and may request a change later. The request is a suggestion until the agent confirms.
- **Agent**: a service desk agent may set B, C or D immediately when the ticket description clearly fits, and informs the customer. Setting A requires the description to show that production is affected and no workaround exists, and the agent must confirm an authorized contact who can be reached 24x7. An engineer may raise a ticket they own to A only after informing the team lead.
- **Raising to A creates a notification** to the team lead and, in production, a Teams message (section 9.6). The response clock is not restarted: the severity change re-bases the targets (section 6.9).

### 5.3 Who may lower severity

- The agent proposes the lower severity with a reason (for example "workaround confirmed by customer"). The customer must agree, or the agent records that the customer did not object within two business hours.
- Customers may ask to lower a severity; the agent decides.
- Lowering from A to B or from B to C is typically done after a workaround is confirmed. Lowering from A requires the team lead's approval.

### 5.4 Downgrade and upgrade rules (production)

| Change | Who | Condition | Logged |
|---|---|---|---|
| Any to A | Agent (with team lead informed), or the customer's request confirmed by an agent | Production affected, no workaround, 24x7 contact confirmed | Yes, with the reason |
| A to B or B to C | Agent with customer agreement | Workaround confirmed in writing | Yes, with the reason |
| To D | Agent | Question or advisory only, no business impact | Yes |
| Any to a lower severity without agreement | Not allowed | Only the team lead may override, with a recorded reason | Yes |

The mockup allows any user to change severity; production enforces the table above on the server.

### 5.5 Customer obligations per severity

- **A**: a 24x7 reachable contact with a phone number on record, the bridge call on the customer side, and a decision maker who can approve changes during the incident. Customers without a 24x7 contact cannot receive the Premium 24x7 targets for A; the contract must state this (section 6.1).
- **B**: an authorized contact who answers within the coverage window.
- **C and D**: answers within a working day for information requests.

---

## 6. SLA model

### 6.1 Plans and coverage

Each customer has a plan: Premium, Standard or Basic (`customer.plan`). If a customer has no plan, the mockup uses the default plan from the settings (`db.settings.defaultPlan`, Standard when delivered; `Desk.slaTargets`). Production must refuse to create tickets for customers without a plan (section 15, Q4).

| Plan | Severity A coverage | Severity B coverage | Severity C coverage | Severity D coverage |
|---|---|---|---|---|
| Premium | 24x7 | 24x7 | Business hours | Business hours |
| Standard | 24x7 | Business hours | Business hours | Business hours |
| Basic | Business hours | Business hours | Business hours | Business hours |

Coverage `24x7` means wall-clock time. Coverage `business` means only Monday to Friday, 08:00 to 18:00 (`Desk.BUSINESS`), counted in business time.

### 6.2 Targets by plan

Targets come from the plan settings (`db.settings.plans`, read as `Desk.SLA_PLANS`). The tables below are the delivered values; staff can change them (section 6.11). Minutes are converted to readable durations. For business coverage, one **business day is 10 business hours** (Mon to Fri, 08:00 to 18:00). "bh" means business hours.

**Premium**

| Severity | Coverage | First response | Resolution |
|---|---|---|---|
| A | 24x7 | 15 min | 4 h |
| B | 24x7 | 1 h | 8 h |
| C | Business | 4 bh | 20 bh (2 business days) |
| D | Business | 8 bh (under 1 business day) | 50 bh (5 business days) |

**Standard**

| Severity | Coverage | First response | Resolution |
|---|---|---|---|
| A | 24x7 | 30 min | 8 h |
| B | Business | 2 bh | 10 bh (1 business day) |
| C | Business | 8 bh (1 business day) | 30 bh (3 business days) |
| D | Business | 10 bh (1 business day) | 70 bh (7 business days) |

**Basic**

| Severity | Coverage | First response | Resolution |
|---|---|---|---|
| A | Business | 1 bh (60 min) | 10 bh (1 business day) |
| B | Business | 4 bh | 20 bh (2 business days) |
| C | Business | 10 bh (1 business day) | 50 bh (5 business days) |
| D | Business | 20 bh (2 business days) | 100 bh (10 business days) |

Reading the tables: a Standard customer's severity B ticket must have a first public reply within 2 business hours and must be resolved within 10 business hours. A Basic customer's severity A ticket also runs only in business hours, which is a point to make clearly in the contract.

### 6.3 Business hours calculation

- The clock runs only on the business days, 08:00 to 18:00 in the service calendar time zone (`Desk.BUSINESS`: `startHour 8`, `endHour 18`, days 1 to 5 when delivered; the hours and days are editable, section 6.11).
- Elapsed time is `Desk.elapsed(from, to, coverage)`: for `24x7` it is the difference of the timestamps; for `business` it sums the overlap with each business window.
- The due time is `Desk.addTime(from, target, coverage)`: starting from the creation time, the target is consumed across business windows.

Worked examples (computed with the rules above):

| Scenario | Result |
|---|---|
| Standard B ticket created Monday 09:00, first reply Monday 10:30 | Response clock stops at 1.5 bh of the 2 bh target: state met |
| Premium C ticket created Friday 16:00 | Response due 4 bh later: 2 bh on Friday (16:00 to 18:00) plus 2 bh on Monday, so due Monday 10:00 |
| Basic A ticket created Friday 17:30 | Response (1 bh) due Monday 08:30: 30 min on Friday, 30 min on Monday |
| Premium B ticket created Monday 10:00, Waiting on customer from 11:00 to 15:00 (4 h), no reply yet | Resolution target 8 h plus 4 h of pause: due Monday 22:00 |

Limitations of the mockup and production to-dos: no public holidays; the time zone is the browser's local zone; see section 6.8.

### 6.4 The two clocks

Each ticket has two independent clocks. Both start at `createdAt`.

| Clock | Starts | Stops | Pauses | Mockup field |
|---|---|---|---|---|
| Response | Ticket created | First **public** agent message (`firstResponseAt`) | Never | `Desk.sla(...).response` |
| Resolution | Ticket created | First transition to Resolved or Closed (`resolvedAt`) | While status is Waiting on customer | `Desk.sla(...).resolution` |

Each clock reports `targetMs`, `usedMs`, `remainingMs` (negative when overdue), `pct` (used divided by target), `dueAt`, `stoppedAt` and `state`.

- `dueAt` for the response clock is creation plus target.
- `dueAt` for the resolution clock is creation plus target plus total paused time, so a pause moves the due date by the length of the pause.

### 6.5 When the response clock stops

The response clock stops at the first **public** message from an agent (`Desk.addMessage` with `authorType: 'agent'` and `internal: false`). Internal notes never stop it.

Production rules to add:

- Automatic acknowledgements ("we have received your ticket") do not count as a first response.
- Only a message that a person writes to the customer counts.
- A first response from an engineer who is not assigned to the ticket counts, but is reported.

### 6.6 The pause rule

- **Waiting on customer pauses the resolution clock.** Entering this status opens a pause; leaving it closes the pause. Only the status in `Desk.PAUSE_STATUSES` pauses the clock. Waiting on customer is the delivered value; staff can choose other statuses, but never New, Resolved or Closed (section 6.11).
- **Waiting on Microsoft does not pause the resolution clock.** This is the mockup's rule. It is a commercial decision: the partner remains accountable for the Microsoft case. The alternative is open question Q7.
- The response clock is never paused.
- A customer reply on a ticket in Waiting on customer closes the pause and moves the ticket to Open automatically (section 7.3).
- Time spent in Waiting on customer is subtracted from the resolution clock only; `dueAt` is shifted by the same amount.

### 6.7 Clock states

`Desk.sla` returns one of five states per clock. Precedence is top to bottom.

| State | Meaning | Condition in `store.js` |
|---|---|---|
| met | Clock stopped within target | Stopped (first reply or resolved) and used less than or equal to target |
| breached | Target exceeded | Stopped with used above target, or still running with used above target (checked before paused) |
| paused | Clock is stopped by a pause and not yet over target | Running, a pause is open |
| warning | 75% or more of the target used | Running, not paused, `used / target` at least `Desk.WARN_AT` (0.75 when delivered; the threshold can be set between 50% and 95%, section 6.11) |
| ok | Running and under 75% | All other running cases |

For list views the mockup shows the worse of the two clocks, in this order: breached, warning, ok, paused, met (`Desk.slaWorst`).

### 6.8 Production to-dos for business hours

- **Public holidays**: a holiday calendar per service location. Germany's holidays differ by state (for example Bavaria and Hamburg), Norway and the UK have their own. The calendar is a configuration table, not code.
- **Time zones**: decide whether business hours follow Northwind's service calendar or the customer's time zone (open question Q3). Store all timestamps in UTC; compute business time in the chosen zone.
- **Coverage per contract**: the 24x7 and business coverage per severity is a contract attribute, not a constant. Copy the default table into the contract template and allow overrides.
- **Per-severity clock segments**: store the severity history so that changing severity does not re-base the whole ticket (section 6.9).

### 6.9 Known gaps in the mockup's SLA engine

- **Severity change re-bases the targets.** Targets come from the current severity (`Desk.slaTargets(ticket)`), and elapsed time is measured from creation. Raising a ticket from C to A therefore immediately shows the 15 min response target against the whole time since creation, which may show "breached" at once. Production should split the clock into segments per severity, or rule that the new target starts from the change time, and record the rule in the history.
- **Reopen keeps the time in Resolved on the resolution clock.** `setStatus` clears `resolvedAt` when a ticket is reopened, but the clock is still measured from `createdAt`. Time between Resolved and the reopen therefore counts as elapsed. Production must add a pause-like interval for "Resolved" or stop and restart the clock deliberately. Decide which behavior the contract promises.
- **Plan change re-bases the targets.** A customer's plan change is applied to all open tickets immediately. Production should apply the plan that was valid at ticket creation, or record the change.
- **The first-response change from New to Open is not written to the history.** Only "First response sent" is logged.

### 6.10 Escalation chain (recommended)

| Trigger | Notify | Channel | Action expected |
|---|---|---|---|
| Response or resolution clock reaches 75% (warning) | Assignee | Email and in-app | Reply or plan the next step |
| Clock breached | Assignee and team lead | Email, in-app, Teams for A | Team lead reviews within the hour (business hours) |
| Severity A breached, or any A in warning | Team lead and service manager | Teams, phone | Bridge call, decision on engineering resources |
| Two or more breaches in the same week on one customer | Account manager and service manager | Email | Service review with the customer |

The chain is a production rule. The mockup shows warning and breached states on the timers but sends no notifications.

### 6.11 Worker-side service level settings

Staff maintain the service levels under **System Settings > Service levels** in the agent workspace, and review them under **System Settings > Change log**. The settings are stored in the shared data set (`db.settings`), so every worker sees the same values. The customer portal only reads them.

| Setting | What staff can change | Rule in the mockup |
|---|---|---|
| Plans | Add, rename and delete plans. Per plan and severity: response target, resolution target and coverage (24x7 or business) | At least one plan must remain. A plan in use can be deleted only when its customers are moved to another plan. Renaming moves the customers along. Both targets must be above zero and the resolution target cannot be shorter than the response target |
| Default plan | The plan used for a customer without one | Must be an existing plan |
| Severities | Name and description of A to D | A name is required. The codes stay fixed |
| Business hours | Start hour, end hour and the business days | The end hour must be after the start hour; at least one day |
| Warning threshold | The share of a target used before the clock shows "At risk" | Between 50% and 95% |
| Pause statuses | The statuses that stop the resolution clock | New, Resolved and Closed cannot pause the clock |
| Reset | Back to the delivered values | Customers on a plan that no longer exists move to the default plan |

Every change writes one entry to the change log (`db.settingsLog`): the time, the person and the text, for example "Changed warning threshold" or 'Plan "Standard" renamed to "Core"'. The log keeps the latest 200 entries.

Customers see the result read-only in the portal's SLA page: their own plan's coverage and targets (section 11.2).

**Enforcement.** In the mockup the check is in the browser only. `staff()` in `store.js` requires an agent actor, so the portal cannot call the settings functions, but anyone who runs the browser code can. The permission matrix (section 3.2) gives this to the administrator role. Production limits the changes to the service desk admin role, enforces it on the server and writes each change to the audit log (section 13.5).

---

## 7. Ticket lifecycle

### 7.1 Statuses

The six statuses are `Desk.STATUSES`.

| Status | Meaning | Resolution clock |
|---|---|---|
| New | Created, no public reply from Northwind yet | Running |
| Open | Being worked on | Running |
| Waiting on customer | Northwind needs information or an action from the customer | Paused |
| Waiting on Microsoft | Northwind has opened or is following a case with Microsoft | Running |
| Resolved | Solution delivered; the customer has not confirmed closing | Stopped (`resolvedAt` set) |
| Closed | Finished. Closing time is recorded | Stopped |

### 7.2 State diagram

```mermaid
stateDiagram-v2
    [*] --> New : ticket created in portal or by agent
    New --> Open : first public agent reply
    New --> WaitingCustomer : agent sets status
    New --> WaitingMicrosoft : agent sets status
    Open --> WaitingCustomer : agent sets status, pause starts
    Open --> WaitingMicrosoft : agent sets status
    WaitingCustomer --> Open : customer replies, pause ends
    WaitingMicrosoft --> Open : agent sets status
    WaitingCustomer --> WaitingMicrosoft : agent sets status, pause ends
    WaitingMicrosoft --> WaitingCustomer : agent sets status, pause starts
    Open --> Resolved : agent resolves
    WaitingCustomer --> Resolved : agent resolves
    WaitingMicrosoft --> Resolved : agent resolves
    Resolved --> Open : customer replies, ticket reopened
    Resolved --> Closed : agent closes or auto-close after 5 business days
    Open --> Closed : agent closes
    Closed --> Open : agent reopens (production rule)
    state "Waiting on customer" as WaitingCustomer
    state "Waiting on Microsoft" as WaitingMicrosoft
```

The diagram shows the transitions the data layer allows. `Desk.updateTicket` accepts any status value; the arrows above are the business rules. Production enforces them on the server and rejects other transitions.

### 7.3 Automatic transitions implemented in `store.js`

| Trigger | Automatic transition | Other effects |
|---|---|---|
| Public agent reply while status is New | New to Open | `firstResponseAt` set on first public reply; response clock stops; history "First response sent – response SLA stopped" |
| Customer reply while status is Waiting on customer | Waiting on customer to Open | Open pause closes; history "Customer replied – status set to Open, SLA clock resumed" |
| Customer reply while status is Resolved | Resolved to Open | `resolvedAt` cleared; history "Customer replied – ticket reopened" |

Manual transitions made by an agent (via `Desk.updateTicket`):

- Any status to Waiting on customer opens a pause. Any status away from Waiting on customer closes it.
- Any status to Resolved or Closed sets `resolvedAt` if not already set; Closed also sets `closedAt`.
- Any status other than Resolved or Closed clears `resolvedAt` and `closedAt`.

Customer replies on a Closed ticket are stored, but the status stays Closed. Production rule in section 7.4.

### 7.4 Production rules

- **Auto-close after 5 business days in Resolved** (recommended). After five business days (50 bh of business time) in Resolved without a customer reply, the ticket moves to Closed and the customer receives a closing notice with a link to reopen by replying.
- A customer reply on a Closed ticket opens a **follow-up ticket** linked to the old one (recommended), so SLA clocks start fresh and reporting stays clean. Reopening a Closed ticket is allowed only for an agent with a reason.
- Resolved requires a resolution note that the customer can read. The mockup does not enforce this.
- Waiting on customer without a reply for a defined period (for example 10 business days) moves to Resolved with a notice. Period to be decided (Q8).

---

## 8. Case classification

### 8.1 Case types

`Desk.CASE_TYPES` defines seven types. The default is Incident / Break-fix.

| Case type | Use for | Recommended usual severity (proposal) |
|---|---|---|
| Incident / Break-fix | Something that worked and no longer does | Set by impact, A to C |
| Service request | Standard request: create a policy, add a user, change a configuration | C or D |
| Question / How-to | Information, guidance, "how do I" | D |
| Advisory / Consulting | Design, review, architecture or licence advice; may become a project | D; project work billed separately |
| Change request | Planned change needing approval (for example a Conditional Access change in a regulated environment) | C or D; change window and approval recorded |
| Security incident | Suspected compromise, phishing campaign, leaked credentials | A or B until triaged; security team involved |
| Billing / Licensing | Invoices, licence counts, subscription questions | D or C; account manager involved |

The case type does not change SLA targets. In the mockup only severity and the customer's plan decide the targets (`Desk.slaTargets`). The usual severities above are guidance for agents, not rules.

### 8.2 The Microsoft catalogue

The catalogue (`js/catalog.js`) is a three-level tree: **category, then product, then reason** (the case-opening reason). It holds 8 categories, 78 products and 497 reasons; every product also offers "Other / not listed". The mockup stores the category id (`categoryId`) and the product and reason as text (`product`, `reason`) on the ticket.

| Category id | Area | Products | Example products | Example reasons (first product) |
|---|---|---|---|---|
| `onprem` | On-Premises & Infrastructure | 12 | Windows Server, SQL Server, Exchange Server, SharePoint Server | Active Directory replication; Domain controller health / DCDIAG errors; Server role installation failure |
| `azure` | Microsoft Azure | 17 | Virtual Machines, Virtual Network / VPN / ExpressRoute, App Service & Functions, Azure SQL Database / Managed Instance | VM not starting / boot failure; VM performance / high CPU; Disk attach / detach failure |
| `m365` | Microsoft 365 | 10 | Exchange Online, Microsoft Teams, SharePoint Online, OneDrive for Business | Mail flow / delivery delays; Mailbox migration (hybrid / cutover); Spam / phishing false positive |
| `dynamics` | Dynamics 365 | 11 | Dynamics 365 Business Central, Dynamics 365 Finance, Dynamics 365 Supply Chain Management, Dynamics 365 Sales | Posting / journal errors; Extension (AL) deployment failure; Dimension / G/L setup issue |
| `power` | Power Platform | 7 | Power Automate, Power Apps, Power BI, Dataverse | Flow failing / run errors; Connector authentication expired; Throttling / API limits |
| `security` | Security, Identity & Compliance | 9 | Microsoft Entra ID, Entra Connect / Cloud Sync, Microsoft Defender for Endpoint, Microsoft Defender for Office 365 | Conditional Access policy; Sign-in failures / error codes (AADSTS); MFA registration / method issue |
| `devtools` | Developer Tools & Data | 6 | Visual Studio / .NET, GitHub Enterprise, Microsoft Fabric, Azure Data Factory / Synapse | Build failure / NuGet restore; Visual Studio license / activation; Debugger attach issue |
| `licensing` | Licensing, Billing & Subscriptions | 6 | Microsoft 365 licensing, Azure billing & invoices, CSP / NCE subscriptions, Dynamics 365 licensing | License recommendation / comparison; License assignment error; License removal / reclaim |

The catalogue is plain data. Adding a product or reason is a one-line change in `js/catalog.js`; in production it becomes an admin-maintained table.

### 8.3 Why the cascade matters

Category, product and reason are not decoration. They drive four things:

1. **Routing.** The category maps to a default team. Seed data shows this mapping for five categories: `onprem` to On-Premises & Infrastructure (CS-10001, CS-10005), `m365` to Modern Workplace (CS-10007), `dynamics` and `power` to Dynamics & Power Platform (CS-10002, CS-10006), `security` to Security & Identity (CS-10004). The `azure` and `licensing` tickets in the seed (CS-10008, CS-10003) were not routed to a team and stayed with the default Service Desk. A production routing table maps category and product to a team and skill level.
2. **Reporting.** Volume, SLA compliance and mean time to resolve are reported per product and reason. Without the cascade the reports are just counts per customer.
3. **Mapping to a Microsoft support case.** When a case must be opened with Microsoft, the product and reason answer the same questions as Microsoft's support form (service and problem area). Keeping the Northwind catalogue aligned with Microsoft's names avoids re-classification.
4. **Knowledge and automation.** Known reasons link to knowledge base articles and to the playbook for that reason (phase 4).

Rule (production): a category, product and reason are required before a ticket can be set to Waiting on Microsoft. The mockup does not enforce this.

### 8.4 Microsoft case number and escalation workflow

The ticket has a `msCaseNumber` field (seed CS-10006 carries `2612030040001234`). The change is logged as "Microsoft case no. changed".

Escalation workflow:

1. The engineer confirms that the problem needs Microsoft (product defect, service incident or entitlement limit) and records the reason in an internal note.
2. The engineer opens a case with Microsoft through the support channel the partner contract provides (Unified or Premier support, or partner-led support through a Microsoft partner support contract; the contract type is open question Q13). The severity used with Microsoft follows the Northwind severity, not the customer's wish.
3. The case number is written into the ticket. The status moves to Waiting on Microsoft and the customer receives a public update with the expected next step.
4. Microsoft's updates are added as internal notes, and public updates are written by the engineer. The Microsoft case status is not automated in the mockup; production integration is phase 3.
5. When the fix is delivered the ticket moves to Resolved. The customer receives the resolution and the Microsoft case is closed by the engineer.

The mockup's resolution clock keeps running during Waiting on Microsoft (section 6.6).

---

## 9. Communication between the two GUIs

### 9.1 Public replies and internal notes

Each message has a flag `internal`.

| Type | Who writes | Visible to customer | Stops response clock | Changes status | Increments customer unread counter |
|---|---|---|---|---|---|
| Public agent reply | Agent | Yes | Yes, the first one | New to Open | Yes |
| Internal note | Agent | No | No | No | No |
| Customer reply (public) | Authorized contact | Yes (to the team) | No | Waiting on customer to Open; Resolved to Open | No (increments the agent counter) |

Only authorized contacts can write a customer message in the portal. Read-only contacts see the conversation but have no reply box.

### 9.2 Unread counters per side

Each ticket keeps two counters: `unreadAgent` (new items for the agent workspace) and `unreadCustomer` (new items for the portal). Rules in `store.js`:

| Event | `unreadAgent` | `unreadCustomer` |
|---|---|---|
| Customer creates a ticket | 1 | 0 |
| Agent creates a ticket (on behalf) | 0 | 1 |
| Customer posts a message | +1 | unchanged |
| Agent posts a public reply | unchanged | +1 |
| Agent posts an internal note | unchanged | unchanged |
| Agent changes status or severity | unchanged | +1 |
| Agent changes only assignee, team or classification | unchanged | unchanged |
| Customer-side ticket update | +1 | unchanged |
| The side opens the ticket (`Desk.markRead`) | reset to 0 for that side | reset to 0 for that side |

Production adds per-user read state so that two agents see the same ticket correctly, and a "mention" counter for messages that name a person.

### 9.3 Live notifications

- **Mockup**: the `storage` event on the shared key `desk.db.v2` notifies all open windows of the same origin. `Desk.subscribe` lets each GUI re-render when data changes. The agent workspace shows a notification (toast) when the portal creates a ticket or posts a message.
- **Production**: the API pushes events over a real-time channel (Azure Web PubSub or Azure SignalR Service, section 13). Events are per tenant and per user, and clients reconnect and fetch missed events by sequence number.

### 9.4 History and audit events

Every ticket has a history of events. Each event has a timestamp, an actor type (agent, contact or system), an actor id and a text. The mockup writes free text. Production writes structured events:

| Event type | Example text in the mockup |
|---|---|
| ticket.created | Ticket created with severity B via Portal |
| message.first_response | First response sent – response SLA stopped |
| status.changed | Status changed: Open → Waiting on customer |
| severity.changed | Severity changed: C → B |
| assignee.changed | Assignee changed: Unassigned → Lena Hoffmann |
| customer.replied | Customer replied – status set to Open, SLA clock resumed |
| customer.reopened | Customer replied – ticket reopened |
| microsoft_case.changed | Microsoft case no. changed |

The audit log is wider than the ticket history. It also records contact and authorization changes (section 4.5), SLA plan edits and logins. Production audit records are append-only and retained as defined in section 13.5.

### 9.5 What the customer never sees

- Internal notes, in every form, including their existence and author.
- The internal history of assignment, team and SLA targets (the customer sees the status and the public due dates only).
- Other customers' tickets and contacts.
- Agent email addresses and the team structure beyond the first name and role of the assigned engineer.
- Contact notes and account notes.

The mockup filters internal notes in the interface only. The data layer returns every message, including `internal: true`. Production must filter on the server, with separate response shapes for the portal (section 13.5).

### 9.6 Production channels

| Channel | Used for | Notes |
|---|---|---|
| Email notification | Every public message, status change to Waiting on customer and Resolved | Sent from a Northwind domain; includes ticket number in subject |
| Reply-by-email | Customer replies by email | Reply to the notification; the inbound message is matched to the ticket by ticket number in the subject or a token in the reply address. Only from an authorized contact; other senders are held for review |
| Teams notification | Severity A creation, A breach, A warning | To the on-call channel and the team lead |
| Portal | Everything else | The portal is the system of record |
| SMS or phone bridge (optional) | Severity A when no response within the first response target | Automated call to the on-call engineer and the customer's 24x7 contact; the call is logged as a message |

Notification content is minimal: ticket number, status and a link. Ticket text is not sent in email bodies; the customer reads it in the portal after signing in.

---

## 10. Shared mailbox and email routing

### 10.1 Purpose

Northwind receives customer mail at one shared address (`support@northwind-msp.example`, the constant `Desk.MAILBOX` in `store.js`). Before this section, mail was handled outside the tool, and nobody could see who had answered what. The shared mailbox feature makes every incoming email a tracked item with a number (`EM-1001`, `EM-1002`, ...), puts it in a queue for an agent, and lets the agent:

- match the sender to a customer and contact,
- turn the email into a ticket, or add it to a ticket that already exists,
- route it to Sales or Account Management, or forward it to a technical team,
- close it without a ticket when no work is needed.

The mockup implements the tracking, matching, queues and routing in the browser data layer (`web/js/store.js`, section "shared mailbox: every incoming email is tracked and queued"). The server only receives raw emails: `POST /api/mail/inbound` appends them to the `inbound` list of the shared state document, and the browser moves them into the tracked list on its next load (`Desk.ingestInbound`). See docs/DEPLOY.md, "Connect a shared mailbox".

### 10.2 Intake flow

```mermaid
flowchart TD
    A[Email arrives in the shared mailbox] --> B[Tracked as EM-number<br/>status New, queue Service Desk]
    B --> C{Sender address equals<br/>a contact address?}
    C -- yes --> D[Customer and contact found<br/>authorized = contact flag]
    C -- no --> E{Sender domain is a domain<br/>of a customer tenant?}
    E -- yes --> F[Customer found, person unknown<br/>authorized = unknown]
    E -- no --> G[Unknown sender<br/>authorized = unknown]
    D --> H{Ticket number CS-nnnnn in subject or body,<br/>ticket of the same customer, not Closed,<br/>sender authorized or original requester?}
    H -- yes --> I[Appended to the ticket conversation<br/>status Linked; a ticket that was Waiting on customer<br/>or Resolved goes back to Open]
    H -- no --> Q[Stays in queue Service Desk<br/>suggested queue from keywords]
    F --> Q
    G --> Q
    Q --> R[An agent picks it up and chooses an action, see 10.4]
```

Rules, as implemented in `triage()` in `store.js`:

| Step | Rule | Result |
|---|---|---|
| Sender matching | Exact match of the sender address with a contact's address (case-insensitive) | Customer and contact are set; `authorized` is the contact's flag |
| Sender matching | No contact, but the sender domain is the primary or an additional domain of one of the customer's tenants | Customer is set, `contactId` stays empty, `authorized = null` |
| Sender matching | Neither | Unknown sender, `authorized = null` |
| Ticket reference | Pattern `CS-` followed by four or more digits, found in subject or body. The mockup checks both; the first match is used | `mentionsTicketId` is set when the ticket exists |
| Auto-link | All four must hold: the sender is a known contact (exact address match); the ticket's customer equals the contact's customer; the ticket is not Closed; and the contact is either authorized or the ticket's original requester (`contactId`) | Email is appended to the ticket conversation as a message, status `Linked`, the email history says "Automatically linked" |
| Re-open | Auto-link to a ticket in `Waiting on customer` or `Resolved` | Ticket status becomes `Open` (the customer answered) |
| Queue | Everything else | Queue `Service Desk`, `suggestedQueue` from the keyword table (10.6) |

The auto-link rule needs every condition in the table above. Mail from anyone else, including an unknown sender or a contact of the same customer who is neither authorized nor the requester, stays in the queue for an agent to decide (10.5).

The mockup never creates a ticket automatically. Every ticket from an email is created by an agent (10.4).

### 10.3 Email states

The statuses are the values of `Desk.EMAIL_STATUSES` in `store.js`.

| Status | Meaning | How an email gets there in the mockup |
|---|---|---|
| New | Tracked, nobody is working on it | Intake; unassigned by `assignEmail(id, null)`; routed by `routeEmail` (to Sales, Account Management or a team); reopened without an assignee |
| In progress | An agent has picked it up | `assignEmail` to an agent; `routeEmail` to Account Management assigns the customer's account manager directly, which sets `In progress` |
| Converted | Turned into a new ticket | `emailToTicket`; the email keeps `ticketId` |
| Linked | Added to an existing ticket | `linkEmail`, or automatically at intake (10.2) |
| Closed | Finished without a ticket: answered, spam, duplicate | `closeEmail` with a reason; `reopenEmail` returns it to `New` or `In progress` |

Only `New` and `In progress` are open (`Desk.isEmailOpen`). Unread emails are marked with the `unread` flag, which is cleared when an agent opens the email.

### 10.4 Actions an agent has

| Action | Typical person | Mockup function | Effect |
|---|---|---|---|
| Pick up | Service desk agent, or the engineer of the queue | `Desk.assignEmail` | Email gets the assignee and status `In progress`; the queue does not change |
| Create ticket | Service desk agent (first line) or the engineer who picked it up | `Desk.emailToTicket` | New ticket with `source = Email`; the email becomes `Converted` and keeps the ticket number. The ticket team is the queue if it is a technical team, otherwise Service Desk |
| Add to existing ticket | Agent who finds the customer's open ticket | `Desk.linkEmail` | Email is appended to the conversation; status `Linked` |
| Route to Sales | Service desk agent | `Desk.routeEmail(id, 'Sales')` | Queue Sales, status `New`, no assignee. Quote, pricing, renewal and purchase requests (10.6) |
| Route to account manager | Service desk agent | `Desk.routeEmail(id, 'Account Management')` | Queue Account Management, assigned directly to the customer's account manager (`accountManagerId`), status `In progress` |
| Forward to technical team | Service desk agent or team lead | `Desk.routeEmail(id, team)` | Queue becomes the team, status `New`, the history says "Forwarded from ... to ..." |
| Reply | The agent who owns the email | `Desk.replyEmail` | Reply is recorded in the email history. Nothing is sent: the mockup has no outgoing mail (10.9) |
| Close without ticket | Agent | `Desk.closeEmail` | Status `Closed` with a reason |

### 10.5 Emails from unauthorized or unknown senders

**Rule.** An email from a sender who is not an authorized contact (`authorized = false`) or from an unknown sender (`authorized = null`) never becomes a ticket automatically. Creating a ticket from it requires a manual check by the agent.

**What the agent does.** Before creating a ticket, the agent verifies the request with an authorized contact of the customer: a call back to a number already on record, or a reply to the authorized contact. Only then is the ticket created. If the sender is a known person who is not authorized, the agent asks the account manager whether the person may open tickets (section 4.4). If the sender is unknown, the agent closes the email as spam or asks the sender to contact the customer's authorized contact. The verification is recorded in the email history (the close reason or a reply).

**Mockup limits.** The mockup relies on the agent for this rule: `Desk.emailToTicket` does not check authorization. The auto-link rule (10.2) does not link mail from a contact who is not authorized, unless that contact is the original requester of the ticket. In production, a read-only contact's email must be stored as an internal item or held for review, not posted as a public message (section 4.4 and section 13.5).

### 10.6 Queues and routing keywords

**Queues.** The queue names come from the seed data in `store.js` (`db.teams`, plus `Desk.BUSINESS_QUEUES`).

| Queue | Type | Who works it (seed data) |
|---|---|---|
| Service Desk | First-line queue, default for every new email | Service desk agents; team lead Sara Lindqvist |
| Azure & Cloud | Technical team | Engineers of the team (seed: Lena Hoffmann) |
| Modern Workplace | Technical team | Engineers of the team (seed: Jonas Becker) |
| Dynamics & Power Platform | Technical team | Engineers of the team (seed: Mira Yilmaz) |
| On-Premises & Infrastructure | Technical team | Engineers of the team (seed: Tobias Krüger) |
| Security & Identity | Technical team | Engineers of the team |
| Sales | Business queue | Sales executives (seed: Nina Albrecht) |
| Account Management | Business queue | Account manager of the customer (`accountManagerId`; seed agent David Roth) |

**Suggested queue.** `Desk.suggestQueue(subject, body)` returns the first queue whose keywords match the subject and body, in the order below. It is a starting point for the agent and is stored as `suggestedQueue`. It does not route the email by itself.

| Order | Queue | Keywords (case-insensitive, word match) |
|---|---|---|
| 1 | Account Management | contract, invoice, billing dispute, complaint, unhappy, escalate (any form), account manager, service review, terminate, cancel / cancellation |
| 2 | Sales | quote, quotation, offer, pricing, price list, purchase, buy, order, additional licenses or licences, renewal, upgrade to, trial, Angebot |
| 3 | Security & Identity | phishing (any form), mfa, entra, conditional access, defender, sentinel, compromised, breach, ransomware, password reset |
| 4 | Azure & Cloud | azure, virtual machine, vm, subscription, expressroute, vpn gateway, aks, app service, storage account |
| 5 | Dynamics & Power Platform | dynamics, business central, d365, power automate, power apps, power bi, dataverse |
| 6 | Modern Workplace | teams, outlook, exchange, mailbox, sharepoint, onedrive, intune, office, copilot |
| 7 | On-Premises & Infrastructure | windows server, domain controller, active directory, sql server, hyper-v, file server, print server, rds |

No match: no suggestion, the email stays in Service Desk. The keyword list is a starting point. Production replaces it with a rules table that team leads maintain (10.9), and may add an AI classification that only suggests a queue.

### 10.7 Email data model

The tracked email, as built by `triage()` in `store.js`:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `EM-` and a number from `nextEmail` |
| `receivedAt` | number (ms) | Time of receipt. The intake sets it from `receivedAt` in the raw email, or the time it was processed |
| `mailbox` | string | Address that received the email (`to`, or `Desk.MAILBOX`) |
| `from` | `{ name, address }` | Sender; the address is stored in lower case |
| `subject`, `body` | string | Subject (`(no subject)` if empty) and plain text body |
| `contactId`, `customerId` | string or null | Matched contact and customer (10.2) |
| `authorized` | true, false or null | Contact's authorization flag, or null for an unknown sender |
| `status` | string | One of the states in 10.3 |
| `queue` | string | Current queue: a team name or `Sales` or `Account Management` |
| `suggestedQueue` | string | Keyword suggestion (10.6), empty if none |
| `assigneeId` | string or null | Agent who picked it up |
| `ticketId` | string or null | Ticket created from or linked to the email |
| `mentionsTicketId` | string or null | Ticket number found in subject or body, if it exists |
| `unread` | boolean | Not yet opened by an agent |
| `replies` | list of `{ at, agentId, body }` | Replies recorded with `replyEmail` |
| `history` | list | Events written by `log()`: receipt, matching, pick-up, routing, conversion, closing |
| `messageId` | string or null | Internet Message-ID from the raw intake, copied by `triage()` (see the note below the raw intake table) |

**Raw intake email** (the server contract; `state.inbound` in the shared state document, written by `POST /api/mail/inbound`):

| Field | Type | Meaning |
|---|---|---|
| `from` | `{ name, address }` | Sender |
| `subject`, `body` | string | Subject and plain text body (HTML is converted to text by the server) |
| `to` | string or null | Mailbox that received the email |
| `receivedAt` | number (ms) | Time of receipt |
| `messageId` | string or null | Internet Message-ID, used to drop duplicates on the server while the email is in `inbound` or in `emails` |

`triage()` copies `messageId` onto the tracked email. The server drops a repeated delivery when the same `messageId` is still in `inbound` or already in `emails` (`api/src/lib/mail-logic.js`).

### 10.8 SLA for emails

The mockup does not compute an SLA for emails. The ticket SLA (section 6) applies only once a ticket exists. The recommended rule for production is: the first-response clock for an email starts at `receivedAt`, using the business hours of the customer's plan (section 6.3), and stops at the first reply that the agent sends from the shared mailbox. Emails that are only routed do not stop the clock. An email converted to a ticket keeps the original receipt time as the start of the first-response clock. This is a design proposal and is not implemented.

### 10.9 Production notes

- **Intake.** Use Microsoft Graph change notifications on the shared mailbox, with the application permission `Mail.Read` restricted to that mailbox, or a Power Automate flow as an interim solution (docs/DEPLOY.md, "Connect a shared mailbox").
- **De-duplication.** Key on the RFC 2822 Internet Message-ID (`internetMessageId`), stored with the email. The mockup keeps the field only in the raw intake.
- **Attachments.** Store them in Blob Storage with malware scanning, not in the state document (section 13.1). The mockup does not handle attachments.
- **Loops and auto-replies.** Detect automatic mail (headers such as `Auto-Submitted`, `Precedence: bulk` and `List-Id`, and mailer-daemon senders) and file it as Closed without a notification. This prevents mail loops between two mailboxes.
- **Acknowledgement.** Send an automatic acknowledgement with the ticket number in the subject, for example `[CS-10010] Your request`, so that replies carry the number and can be linked by the rule in 10.2.
- **Routing rules.** Keep the keyword table (10.6) as a rules table in the database, maintained by team leads, with an order and an owner for each rule. Changes are logged. Optionally, an AI classifier may suggest a queue; the suggestion is shown to the agent and never applied automatically (section 14, phase 4).
- **Permissions.** Pick up, routing and ticket creation follow the matrix in section 3.2 and are enforced on the server.
- **Outgoing replies.** The mockup only records a reply. Production sends it from the shared mailbox (Microsoft Graph `sendMail`, application permission `Mail.Send`, scoped to the mailbox), so that it appears in Sent Items.

## 11. Screens

Each screen lists the data it uses from `store.js`.

### 11.1 Worker GUI (agent workspace)

| Screen | Purpose | Main content | Data used |
|---|---|---|---|
| Dashboard | Start of the shift: what needs attention | Counters: my open tickets, unread items, warnings and breaches per severity, tickets waiting on customer, tickets in Waiting on Microsoft; a "my customers" panel with open tickets per customer | `Desk.db()`, `Desk.sla`, `Desk.slaWorst`, `unreadAgent` |
| Ticket queues | Work lists | Views: My tickets, Team queue, Unassigned, SLA at risk (warning or breached, sorted by remaining time), Waiting on customer, Waiting on Microsoft, All. Columns: ID, severity, customer, title, status, assignee, the worse SLA clock with remaining time | `Desk.slaWorst`, `Desk.sla().response/resolution.remainingMs` |
| Ticket detail | Handle one ticket | Header: ID, severity (change control), status (change control), assignee, team, source, created time. SLA panel with both clocks, due times, pauses listed. Conversation: public replies and internal notes in one timeline with a clear visual difference. Reply box with a switch "public / internal". Side panel: case type, category, product, reason, environment, impact, Microsoft case number, customer contact, history | `Desk.ticket`, `Desk.addMessage`, `Desk.updateTicket`, `Desk.markRead`, `Desk.sla` |
| New ticket on behalf | Open a ticket for a customer who called | Choose customer (search), choose contact (only contacts of that customer, with authorization shown), severity with SLA targets, classification cascade, title, description, source = Phone or Email, optional assignee | `Desk.createTicket` with `actor.type = 'agent'` |
| Customer administration | Maintain customer master data (section 4) | Lists of customers, contacts, tenants and subscriptions with search, filters and counts. Customer record with tabs for contacts, tenants, subscriptions, tickets, emails and SLA plan. Contacts: role, authorized badge, active flag; buttons to add, edit, authorize, revoke, deactivate. Import data: CSV wizard (section 4.8) | `Desk.customer`, `Desk.contactsOf`, `Desk.saveContact`, `Desk.setAuthorized`, `Desk.removeContact`, `Desk.saveTenant`, `Desk.saveSubscription`, `Desk.importRecords`, `Desk.importer` |
| Mailbox | Work the shared mailbox | Queues: Service Desk, the technical teams, Sales and Account Management, with counts of new and unread emails. Email detail: sender with the matched customer and contact (and whether the contact is authorized), the email text, the suggested queue, the actions of section 10.4, history and replies. Unread count in the header | `Desk.emailsIn`, `Desk.email`, `Desk.receiveEmail`, `Desk.ingestInbound`, `Desk.assignEmail`, `Desk.routeEmail`, `Desk.emailToTicket`, `Desk.linkEmail`, `Desk.replyEmail`, `Desk.closeEmail`, `Desk.markEmailRead` |
| Service levels (System Settings) | Maintain the plans and SLA settings (section 6.11) | Plans with targets and coverage per severity, default plan, severity names, business hours, warning threshold, pause statuses, reset. Change log on a separate page. Read-only SLA overview under Service Levels | `Desk.settings`, `Desk.savePlan`, `Desk.removePlan`, `Desk.saveSlaSettings`, `Desk.resetSlaSettings`, `Desk.settingsLog` |
| Reports | Management view | Tickets by severity and product, SLA compliance per plan (met and breached share), mean time to first response, backlog by status, reopened tickets. Filter by customer, team and period. Production only | Derived from tickets and history |

Global elements: search by ticket number, customer or title; the list of unread items in the header; a live indicator that shows the connection state.

### 11.2 Customer portal

| Screen | Purpose | Main content |
|---|---|---|
| Sign in | Identify the person and their customer | Production: Entra External ID sign-in with MFA. Mockup: pick the contact |
| Home | Overview for the company | Counters: open tickets, waiting on you (Waiting on customer), resolved in the last 30 days; a button **New ticket** for authorized contacts, hidden or disabled for read-only contacts with an explanation |
| My tickets | Company-wide list | All company tickets with status in plain language, severity, last update, unread badge. Filter by status and by person who opened it |
| New ticket wizard | Open a ticket (authorized contacts only) | Steps: 1 Microsoft area (category), 2 product, 3 reason, 4 severity with the definitions and the company's own SLA targets for each option, 5 title, description, environment (Production, Test, Development), business impact, 6 review and submit. Result: ticket number and an acknowledgement |
| Ticket detail | Follow progress and reply | Status with a short explanation, the due date of the next response or resolution (public dates only), public conversation only, reply box (authorized contacts only), button to mark Resolved as accepted |
| Contacts | Company contacts | List with name, role, authorized badge. No edit actions; a link to request a change from the account manager |
| SLA page | The company's contract | Plan name, coverage per severity, first response and resolution targets per severity, and what counts as business hours |

Customers see the status labels of section 7.1 with a sentence each, for example "Waiting on customer: we need your reply to continue".

---

### 11.3 Agent workspace layout

The agent workspace follows a ServiceNow-style layout, so that staff who know that kind of tool find their way quickly:

- **Banner.** A dark bar in the navigation colour, with the signed-in agent, global search, the Appearance button and the unread indicator.
- **Application navigator.** A left column with groups: Self-Service, Mailbox, Tickets, Team queues, Sales & Accounts, Customer Administration, Service Levels, Reports and System Settings. Items show counts where they are meaningful. A filter box narrows the groups and items; groups can be collapsed.
- **List views.** A title with the record count, a search with a choice of column, filter drop-downs, and a breadcrumb line that states the filters in plain words (for example "State is open > Sorted by SLA urgency"). Column headers sort. The footer shows "Rows 1 - n of m".
- **Record forms.** A header with the record number, status and severity, and actions (for example Assign to me, Resolve, Update). Fields are laid out in two columns. Related lists are shown as tabs with counts.
- **Activity stream.** Messages are labelled as they are: "Additional comments" for messages the customer can see, "Work notes" for internal notes that are never shown in the portal, and "Email received" for mail. The composer has the same choice, with the labels "Additional comments (customer visible)" and "Work notes (internal, not visible to the customer)".

The portal uses the same shared components (`web/css/base.css`) but is a separate, simpler interface (section 11.2).

### 11.4 Appearance

Both interfaces and the launcher have an **Appearance** button that opens one panel with four settings:

| Setting | Values | What it changes |
|---|---|---|
| Mode | Light, Dark, Match system | Colours of the content area. "Match system" follows the operating system's light or dark setting |
| Navigation theme | Slate, Midnight, Forest, Plum, Graphite, Petrol | Colours of the banner and the navigator |
| Accent colour | Green (default), Blue, Teal, Violet, Magenta, Orange, Amber, Red, or any custom colour | Primary buttons, the active module and selected items |
| Density | Comfortable (default), Compact | Spacing of rows and forms |

The settings are saved in the browser (`localStorage`, key `desk.theme`), not in the shared data. Each person keeps their own look on each browser, and Reset demo data does not change it. A change made in one frame of the launcher is passed to the other frames at once. The panel's Reset button returns to the defaults: light, Slate, Green, Comfortable.
---

## 12. Data model

### 12.1 Entity tables

The tables list every field the data layer creates or reads. Types are the JavaScript value types in `store.js`; production types are given in the last column where they differ.

**Customer** (`db.customers`, created by `Desk.saveCustomer` or `Desk.importRecords`)

| Field | Type | Description | Production type |
|---|---|---|---|
| id | string | Identifier, seed `cu1` to `cu4`; generated as `cu` plus random characters | uuid |
| name | string | Legal company name | string(200) |
| plan | string | Name of a plan in `db.settings.plans`; `Premium`, `Standard` or `Basic` when delivered | enum, FK to SLA plan |
| number | string | Customer number, for example `K-1004` | string, unique |
| accountManagerId | string | Agent id of the account manager | FK to Agent |
| country | string | Country, used for display and for holiday calendars in production (section 6.8) | string |
| active | boolean | `false` for a deactivated customer (section 4.6) | boolean |
| notes | string | Free text for the account | text |
| tenant | string | Legacy: one primary domain. Older data sets with only this field are converted into a tenant record when loaded; the tenant records are used everywhere else | removed (use Tenant) |

**Contact** (`db.contacts`, created by `Desk.saveContact`)

| Field | Type | Description | Production type |
|---|---|---|---|
| id | string | Identifier, seed `ct1` to `ct10` | uuid |
| customerId | string | The customer the person belongs to | FK to Customer |
| name | string | Full name | string |
| email | string | Work email; used for notifications and reply-by-email | string, unique per customer |
| phone | string | Phone in international format; used for severity A | string |
| role | string | Job title, for example "Head of IT" | string |
| authorized | boolean | May open tickets in the portal | boolean, with audit |
| active | boolean | `false` for leavers; inactive contacts cannot log in | boolean |

**Agent** (`db.agents`)

| Field | Type | Description | Production type |
|---|---|---|---|
| id | string | Identifier, seed `ag1` to `ag5` | uuid, equals Entra object id |
| name | string | Display name | string |
| email | string | Northwind email | string |
| team | string | Team name, one of `db.teams` | FK to Team |
| role | string | Job title (free text in the mockup) | FK to Role |

`db.teams` is a list of eight names: the six technical and first-line teams (Service Desk, Azure & Cloud, Modern Workplace, Dynamics & Power Platform, On-Premises & Infrastructure, Security & Identity) and the two business queues Sales and Account Management, which exist for routing (section 10.6). Production adds a Team table.

**Tenant** (`db.tenants`, created by `Desk.saveTenant` or `Desk.importRecords`)

| Field | Type | Description | Production type |
|---|---|---|---|
| id | string | Identifier, seed `tn1` to `tn5`; generated as `tn` plus random characters | uuid |
| customerId | string | The customer the tenant belongs to | FK to Customer |
| name | string | Display name of the tenant | string |
| tenantId | string | Microsoft Entra tenant GUID | string, unique |
| primaryDomain | string | Primary domain; used to match emails (section 10.2) | string |
| domains | list of string | Further verified domains of the tenant | child table |
| relationship | string | One of `Desk.RELATIONSHIPS` (CSP, CSP + GDAP, Advisor / DAP, Enterprise Agreement, Direct / no relationship) | enum |
| notes | string | Free text | text |

**Subscription** (`db.subscriptions`, created by `Desk.saveSubscription` or `Desk.importRecords`)

| Field | Type | Description | Production type |
|---|---|---|---|
| id | string | Identifier, seed `sb1` to `sb11`; generated as `sb` plus random characters | uuid |
| customerId | string | The customer that buys the subscription | FK to Customer |
| tenantId | string or null | The tenant record it belongs to; cleared when that tenant is removed | FK to Tenant, nullable |
| subscriptionId | string | Microsoft subscription GUID, used to match imports | string, unique |
| offerName | string | Product or offer name, for example "Microsoft 365 E3" | string |
| sku | string | Microsoft SKU or product ID, for example `SPE_E3` | string |
| quantity | integer | Number of licences or units | integer |
| status | string | One of `Desk.SUB_STATUSES`: Active, Suspended, Expired, Deleted, Pending | enum |
| billingCycle | string | One of `Desk.BILLING_CYCLES`: Monthly, Annual, Triennial, One-time | enum |
| term | string | Duration as an ISO period, for example `P1Y`; empty for one-time | string |
| startDate, renewalDate | date | `yyyy-mm-dd`; renewal is the end of the commitment | date |
| autoRenew | boolean | Whether the subscription renews automatically | boolean |

**Settings** (`db.settings`, one object, edited under System Settings; section 6.11)

| Field | Type | Description |
|---|---|---|
| plans | map of plan name to targets | One entry per plan, with `A` to `D`, each `{ response, resolution, cov }` in minutes and `24x7` or `business`. Read as `Desk.SLA_PLANS` |
| defaultPlan | string | Plan used for a customer without one |
| severities | map of `A` to `D` | `{ code, label, desc }`; read as `Desk.SEVERITIES` |
| business | object | `{ startHour, endHour, days }`; days are 0 (Sunday) to 6 (Saturday) |
| warnAt | number | Warning threshold, between 0.5 and 0.95 |
| pauseStatuses | list of string | Statuses that pause the resolution clock |

**Settings log** (`db.settingsLog`, newest first, at most 200 entries)

| Field | Type | Description |
|---|---|---|
| at | timestamp | Time of the change |
| actorId | string | Agent who made the change |
| text | string | Human-readable description, for example "Changed warning threshold" |

**Email** (`db.emails`, and the raw intake `db.inbound`) is described in section 10.7 and is not repeated here.

**Ticket** (`db.tickets`, created by `Desk.createTicket`)

| Field | Type | Description | Production type |
|---|---|---|---|
| id | string | Ticket number, `CS-` plus a sequence; the next number is `db.nextNumber`, starting at 10009 | string, unique, sequence per tenant |
| customerId | string | Customer | FK |
| contactId | string | Contact who opened it or on whose behalf it was opened | FK |
| title | string | Short summary | string(200) |
| description | string | Full description | text |
| severity | string | `A`, `B`, `C` or `D`; default C | enum |
| caseType | string | One of the seven case types | enum |
| categoryId | string | Catalogue category id, for example `azure` | FK to catalogue |
| product | string | Catalogue product name (text in the mockup) | FK to catalogue |
| reason | string | Catalogue reason (text in the mockup) | FK to catalogue |
| environment | string | Production, Test, Development; default Production | enum |
| impact | string | Business impact in the customer's words | text |
| msCaseNumber | string | Microsoft support case number, empty if none | string |
| status | string | One of the six statuses | enum |
| assigneeId | string or null | Assigned agent | FK to Agent, nullable |
| team | string | Responsible team; default Service Desk | FK to Team |
| source | string | Portal, Phone, Email; default Phone for agent-created tickets | enum |
| createdAt | timestamp | Creation time (ms since epoch in the mockup) | datetime, UTC |
| updatedAt | timestamp | Last change | datetime, UTC |
| firstResponseAt | timestamp or null | First public agent message; stops the response clock | datetime, UTC |
| resolvedAt | timestamp or null | First Resolved or Closed; cleared on reopen | datetime, UTC |
| closedAt | timestamp or null | Set on Closed | datetime, UTC |
| pauses | array of Pause | Pauses of the resolution clock | child table |
| messages | array of Message | Conversation | child table |
| history | array of HistoryEvent | Event log | child table |
| unreadAgent | integer | Unread items for the agent workspace | integer |
| unreadCustomer | integer | Unread items for the portal | integer |

Proposed additions for production (not in the mockup): `reportedBy` (text, for non-authorized callers, section 4.4), `severityHistory` (segments, section 6.9), `planAtCreation` (SLA plan used, section 6.9), `resolutionNote`, `reopenCount`, `followUpOf`.

**Message** (`ticket.messages`, created by `Desk.addMessage`)

| Field | Type | Description | Production type |
|---|---|---|---|
| id | string | Identifier, mockup `m` plus random characters | uuid |
| at | timestamp | Time written | datetime, UTC |
| authorType | string | `agent` or `contact` | enum |
| authorId | string | Agent id or contact id | FK, polymorphic by authorType |
| body | string | Message text | text |
| internal | boolean | `true` for internal notes; never sent to the portal | boolean, filtered server-side |

**HistoryEvent** (`ticket.history`, written by `log` in `store.js`)

| Field | Type | Description | Production type |
|---|---|---|---|
| at | timestamp | Time of the event | datetime, UTC |
| actorType | string | `agent`, `contact` or `system` | enum |
| actorId | string or null | Actor id; null for system | FK, nullable |
| text | string | Human-readable text | structured: eventType, field, from, to |

**Pause** (`ticket.pauses`, written by `setStatus`)

| Field | Type | Description | Production type |
|---|---|---|---|
| from | timestamp | Start of the pause | datetime, UTC |
| to | timestamp or null | End of the pause; null while open | datetime, UTC, nullable |

**SLA plan** (`db.settings.plans`, read through `Desk.SLA_PLANS`; one row per plan and severity; editable, section 6.11)

| Field | Type | Description | Production type |
|---|---|---|---|
| plan | string | `Premium`, `Standard` or `Basic` | enum |
| severity | string | `A`, `B`, `C` or `D` | enum |
| response | integer | First response target in minutes, measured in the coverage (for example 60 for 1 h) | integer minutes |
| resolution | integer | Resolution target in minutes, measured in the coverage (for example 1200 for 20 bh) | integer minutes |
| cov | string | `24x7` or `business` | enum |

Reference data in `store.js` (not stored per ticket): `Desk.STATUSES`, `Desk.CASE_TYPES`, `Desk.EMAIL_STATUSES`, and the lists `Desk.RELATIONSHIPS`, `Desk.SUB_STATUSES` and `Desk.BILLING_CYCLES`. The values in `db.settings` are the editable part: `Desk.SEVERITIES` (code, label, description), `Desk.PAUSE_STATUSES` (delivered as Waiting on customer only), `Desk.BUSINESS` (delivered as 8 to 18, Monday to Friday) and `Desk.WARN_AT` (delivered as 0.75).

### 12.2 Entity relationship diagram

```mermaid
erDiagram
    CUSTOMER ||--o{ CONTACT : "has people"
    CUSTOMER ||--o{ TICKET : "owns"
    CONTACT ||--o{ TICKET : "opens or is named on"
    AGENT |o--o{ TICKET : "assigned to"
    AGENT }o--|| CUSTOMER : "account manager of"
    TEAM ||--o{ AGENT : "has members"
    TEAM |o--o{ TICKET : "responsible for"
    SLA_PLAN ||--o{ CUSTOMER : "plan of"
    TICKET ||--o{ MESSAGE : "conversation"
    TICKET ||--o{ HISTORY_EVENT : "history"
    TICKET ||--o{ PAUSE : "resolution pauses"
    CUSTOMER |o--o{ EMAIL : "sender matched to"
    CONTACT |o--o{ EMAIL : "sender matched to"
    TICKET |o--o{ EMAIL : "converted from or linked to"
    AGENT |o--o{ EMAIL : "picked up by"
    TEAM |o--o{ EMAIL : "queue"
    CUSTOMER ||--o{ TENANT : "has"
    CUSTOMER ||--o{ SUBSCRIPTION : "buys"
    TENANT |o--o{ SUBSCRIPTION : "holds"
    AGENT |o--o{ SETTINGS_LOG : "made change"
    SETTINGS ||--o{ SLA_PLAN : "contains"

    CUSTOMER {
        string id PK
        string name
        string plan FK
        string tenant
        string number
        string accountManagerId FK
        string country
        boolean active
        string notes
    }
    TENANT {
        string id PK
        string customerId FK
        string name
        string tenantId
        string primaryDomain
        string relationship
        string notes
    }
    SUBSCRIPTION {
        string id PK
        string customerId FK
        string tenantId FK
        string subscriptionId
        string offerName
        string sku
        int quantity
        string status
        string billingCycle
        string term
        string startDate
        string renewalDate
        boolean autoRenew
    }
    SETTINGS {
        string defaultPlan
        number warnAt
        string pauseStatuses
    }
    SETTINGS_LOG {
        datetime at
        string actorId FK
        string text
    }
    CONTACT {
        string id PK
        string customerId FK
        string name
        string email
        string phone
        string role
        boolean authorized
        boolean active
    }
    AGENT {
        string id PK
        string name
        string email
        string team FK
        string role
    }
    TEAM {
        string name PK
    }
    TICKET {
        string id PK
        string customerId FK
        string contactId FK
        string title
        string severity
        string caseType
        string categoryId
        string product
        string reason
        string environment
        string msCaseNumber
        string status
        string assigneeId FK
        string team FK
        string source
        datetime createdAt
        datetime firstResponseAt
        datetime resolvedAt
        datetime closedAt
        int unreadAgent
        int unreadCustomer
    }
    MESSAGE {
        string id PK
        string ticketId FK
        datetime at
        string authorType
        string authorId
        string body
        boolean internal
    }
    HISTORY_EVENT {
        string ticketId FK
        datetime at
        string actorType
        string actorId
        string text
    }
    PAUSE {
        string ticketId FK
        datetime from
        datetime to
    }
    SLA_PLAN {
        string plan PK
        string severity PK
        int response
        int resolution
        string cov
    }

    EMAIL {
        string id PK
        number receivedAt
        string fromAddress
        string fromName
        string mailbox
        string subject
        string body
        string customerId FK
        string contactId FK
        boolean authorized
        string status
        string queue FK
        string suggestedQueue
        string assigneeId FK
        string ticketId FK
        string mentionsTicketId FK
        boolean unread
    }
```

Notes on the diagram: `MESSAGE.authorId` refers to an Agent or a Contact depending on `authorType`; production uses two nullable foreign keys or a discriminator table. `TEAM` is a list in the mockup, shown here as a table for production. Relationships to `SLA_PLAN` are through the customer's plan name and the ticket's severity.

---

## 13. From mockup to production

### 13.1 Target architecture

The company is a Microsoft shop, so the target stack is Microsoft Azure and Entra ID. The architecture separates the two user interfaces, one API, one database and the Azure services used for identity, real-time, email and files.

```mermaid
flowchart LR
    subgraph Users
        W["Northwind staff browser"]
        C["Customer browser"]
        MAIL["Customer email"]
        TEAMS["Microsoft Teams"]
    end

    subgraph Identity
        ENTRA["Microsoft Entra ID (workers)"]
        EXT["Entra External ID (customer contacts)"]
    end

    subgraph Frontend
        SPA_W["Agent SPA (React and TypeScript)"]
        SPA_C["Portal SPA (React and TypeScript)"]
        CDN["Azure Static Web Apps or Front Door"]
    end

    subgraph Backend
        API["Ticket API (ASP.NET Core or Node, on App Service or Container Apps)"]
        SLA["SLA engine (same service, pure functions)"]
        JOBS["Background jobs (SLA warnings, auto-close, notifications)"]
        RT["Azure Web PubSub or SignalR"]
        Q["Azure Service Bus queue"]
    end

    subgraph Data
        DB[("Azure SQL or PostgreSQL")]
        BLOB[("Blob Storage with malware scanning")]
        KV["Azure Key Vault"]
    end

    subgraph Messaging
        ACS["Azure Communication Services email"]
        GRAPH["Microsoft Graph (shared mailbox for reply-by-email)"]
        TEAMSHOOK["Teams incoming webhook or Graph"]
    end

    AI["Application Insights and Log Analytics"]
    MSAPI["Microsoft support channel (phase 3)"]

    W --> CDN --> SPA_W
    C --> CDN --> SPA_C
    W --> ENTRA
    C --> EXT
    SPA_W --> API
    SPA_C --> API
    SPA_W <--> RT
    SPA_C <--> RT
    API --> SLA
    API --> DB
    API --> BLOB
    API --> KV
    API --> Q
    JOBS --> Q
    JOBS --> DB
    Q --> ACS --> MAIL
    MAIL --> GRAPH --> API
    JOBS --> TEAMSHOOK --> TEAMS
    API --> RT
    API --> AI
    JOBS --> MSAPI
```

### 13.2 Stack choices and justification

| Layer | Choice | Why |
|---|---|---|
| Frontends | Two React and TypeScript single-page applications (agent workspace, customer portal) | Same component library and types for both, separate builds so that the portal can be hardened and deployed without the internal tool; matches the mockup's two-GUI structure |
| API | ASP.NET Core (current LTS) or Node with TypeScript | ASP.NET Core fits the Microsoft shop's skills and Entra ID integration out of the box; Node is an acceptable alternative if the team is stronger in TypeScript |
| Hosting | Azure App Service, or Azure Container Apps if more than one service emerges | Managed platform, TLS and scaling without operating servers |
| Database | Azure SQL (or PostgreSQL Flexible Server) | Relational data with strong constraints for tickets, contacts and history; row-level security can enforce tenant isolation as a second layer |
| Workers identity | Microsoft Entra ID with Conditional Access and MFA | Staff already use it; roles map to Entra groups or app roles |
| Customer identity | Entra External ID (customer tenant or B2B guest invitation) | Customers sign in with their own accounts; the contact record links the identity to the customer and the authorization |
| Real time | Azure Web PubSub or Azure SignalR Service | Replaces the browser `storage` event; scales beyond one browser and sends events to the right tenant and user |
| Email | Azure Communication Services Email for outgoing; Microsoft Graph with a shared mailbox for reply-by-email | Notifications from a Northwind domain; replies come back through a mailbox that Northwind controls |
| Files | Blob Storage with Microsoft Defender for Storage | Attachments are uploaded through short-lived SAS links, scanned, and never served directly from the API |
| Background work | Azure Service Bus and scheduled jobs (Azure Functions or a container job) | SLA warnings, escalations, auto-close after five business days and notifications run outside the request path |
| Secrets | Azure Key Vault and managed identities | No secrets in configuration files |
| Observability | Application Insights and Log Analytics | Traces across API, jobs and frontends; SLA metrics as custom metrics |

Alternative worth evaluating: **Dynamics 365 Customer Service with a Power Pages portal** (section 13.3).

### 13.3 Alternative: Dynamics 365 Customer Service and Power Pages

Choose this path instead of a custom build when:

- The company already licenses Dynamics 365 or is planning to, and wants the service desk in the same platform as sales and finance.
- Standard features are enough: cases, queues, knowledge articles, SLA and entitlement management, email-to-case, and Entra sign-in for workers.
- The team prefers configuration to code and has Power Platform skills.

Trade-offs to weigh:

| Aspect | Custom build (React, API, Azure SQL) | Dynamics 365 Customer Service and Power Pages |
|---|---|---|
| Fit to this concept | Exact: severity model, the authorization rule, the pause rule and the two GUIs are built as specified | Close: cases map to tickets, entitlements to plans, and SLA rules to targets; some rules need custom plug-ins or flows |
| Time to first version | Longer; needs a development team | Shorter for the basic workflow |
| Licence cost | Azure consumption and development effort | Per-user licences for agents, plus portal capacity for customers; check current pricing |
| Control and lock-in | Full control; you own the code | Platform rules; upgrades are handled by Microsoft |
| Customer portal | Custom, full UX control | Power Pages: capable, with a learning curve for layout and identity configuration |
| Operating effort | You run the service | Microsoft runs the platform |

Recommendation for the business owner: if Northwind already uses Dynamics 365 for other business processes, evaluate that path first (two to three weeks of proof of concept against section 5 to 9). If not, the custom build is the cleaner fit for the concept and the mockup.

### 13.4 REST API sketch

All endpoints are under `/v1`. Authentication is a bearer token (Entra ID for workers, Entra External ID for contacts). The server derives the customer scope from the token; a customer id in a request is never trusted for scope.

| Method | Path | Scope | Purpose |
|---|---|---|---|
| GET | /v1/me | Any | Current person, role, customer (for contacts) and permissions |
| GET | /v1/catalog | Any | Categories, products and reasons (catalogue) |
| GET | /v1/sla-plans | Any | Plans and targets; contacts see only their own plan |
| GET | /v1/tickets | Contact: company. Worker: queue filters | List tickets with filters: status, severity, assignee, queue, customer |
| POST | /v1/tickets | Contact: authorized only. Worker: on behalf | Create a ticket; the server checks authorization (section 13.5) |
| GET | /v1/tickets/{id} | Contact: company. Worker: scope | Ticket detail; `messages` filtered by scope (internal only for workers) |
| PATCH | /v1/tickets/{id} | Worker | Change status, severity, assignee, team, classification, Microsoft case number, title; each change writes an audit event |
| POST | /v1/tickets/{id}/messages | Contact: authorized, public only. Worker: public or internal | Add a message; `internal` is ignored for contacts |
| POST | /v1/tickets/{id}/read | Worker or contact | Mark read for that side |
| GET | /v1/tickets/{id}/history | Worker | Structured history events |
| GET | /v1/tickets/{id}/sla | Contact and worker | Both clocks, pauses, due times (contacts see public fields only) |
| POST | /v1/tickets/{id}/attachments | Contact and worker | Request an upload URL (SAS) and register the file after scanning |
| GET | /v1/customers | Worker | Customer list, scoped by role |
| POST, PATCH | /v1/customers, /v1/customers/{id} | Admin, account manager | Create and edit customer |
| GET | /v1/customers/{id}/contacts | Worker; contacts see their own company | Contact list |
| POST | /v1/customers/{id}/contacts | Worker with contact rights | Create contact |
| PATCH | /v1/contacts/{id} | Worker with contact rights | Edit contact fields |
| PUT | /v1/contacts/{id}/authorization | Account manager, team lead, admin | Set or revoke authorization; requires a reason; checks the contract maximum |
| DELETE | /v1/contacts/{id} | Admin | Soft delete (sets inactive and removed) |
| PUT | /v1/sla-plans/{plan} | Admin | Change targets; writes an audit event |
| GET | /v1/agents, /v1/teams | Worker | Lists for assignment and routing |
| GET | /v1/reports/sla, /v1/reports/volume | Team lead, admin | Reports (phase 4) |
| POST | /v1/realtime/negotiate | Any authenticated user | Returns the connection for real-time events, scoped to the user and tenant |

Errors use standard HTTP codes. A refused ticket creation returns 403 with the reason "contact not authorized", the same text as the mockup's error.

### 13.5 Security requirements

| Requirement | Detail |
|---|---|
| Tenant isolation on the server | Every query for a customer filters by the customer id from the authenticated identity (contact to customer mapping). Client-supplied customer ids are ignored for contacts. Add database row-level security as a second layer |
| Authorization on ticket creation | The server checks, for every creation by a contact: the contact exists, belongs to the token's customer, has `authorized = true` and `active = true`, and the customer has a plan. This is the production version of `Desk.canCreateTicket` |
| Authorization on replies | Contacts may post only public messages, and only on tickets of their customer. Read-only contacts receive 403 |
| Internal notes filtered server-side | The portal's data access returns a separate response shape with no internal messages and no internal history. Internal notes are never serialized for contacts, even when the client asks for them |
| Role-based access | Permissions in section 3.2 enforced per endpoint; roles come from Entra groups or app roles; changes to roles are audited |
| Settings and customer data | Changes to service-level settings (plans, targets, coverage, business hours, warning threshold, pause statuses) need the service desk admin role, checked on the server. Imports and edits of tenants and subscriptions need an account manager, team lead or administrator role (proposal, matching section 3.2) |
| Audit log | Append-only table or service; records actor, timestamp, action, before and after values and reason for authorization and SLA changes; not editable by the application |
| Authentication | MFA for workers through Conditional Access; MFA for customer contacts through Entra External ID policies; sessions expire; tokens are validated on every call |
| Input handling | Server-side validation of all fields (length, enum values, catalogue membership); output encoding in the SPAs; file uploads limited in size and type |
| Attachments | Upload through SAS links with short lifetime; malware scan before the file is available; downloads through the API with the same scope checks |
| Email | SPF, DKIM and DMARC for the Northwind domain; reply-by-email accepted only from the authorized contact's address; other senders held for review |
| Data protection (GDPR) | Data processing agreement with the customer; data stored in an EU region; access and erasure requests handled through the account manager; personal data in tickets may be pseudonymized on erasure while ticket content needed for legal retention is kept |
| Retention | Ticket content and audit log retained for a period set with legal counsel (open question Q10); contact data deleted or anonymized after the retention period; backups follow the same rules |
| Secrets and keys | Key Vault for all secrets; managed identities for service-to-service access; no keys in source control |
| Monitoring and incidents | Alerts for failed authorization checks, unusual volumes of contact creations and failing jobs; a runbook for account takeover of a customer contact |

### 13.6 Non-functional requirements

These are proposals for the business owner to confirm. The numbers are assumptions until the contract and expected volumes are known.

| Area | Requirement (proposed) |
|---|---|
| Availability | 99.9% monthly for the API and portal; 99.5% for the agent workspace outside business hours |
| Performance | Ticket list loads in under 2 seconds for 500 visible tickets; ticket detail under 1 second; live event delivered to the screen within 5 seconds |
| SLA accuracy | Clock computations are done by the server with second precision; the due time shown in the UI equals the time the server computes; a unit test suite covers business hour edges (weekends, 08:00, 18:00, holidays) |
| Scale | Initial assumption: up to 100 customers, 50 agents, several thousand tickets per year; design so that 10 times this works without re-architecture |
| Time | All timestamps stored in UTC; displayed in the user's time zone; business hours computed in the service calendar time zone |
| Localization | English first; German as second language (open question Q6); dates and numbers formatted per locale |
| Accessibility | WCAG 2.2 AA for both interfaces; keyboard operation for the agent workspace |
| Browser support | Current versions of Edge, Chrome, Firefox and Safari |
| Backup and recovery | Recovery point objective 15 minutes; recovery time objective 4 hours; restore tested every quarter |
| Maintainability | Infrastructure as code; automated tests for the SLA engine, authorization and status transitions; deployment through a pipeline with approval for production |
| Audit | Every write operation produces an audit event within the same transaction |

---

## 14. Implementation roadmap

Each phase has deliverables and acceptance criteria. Acceptance criteria use the rules in `store.js` as the reference, so they can be tested directly.

Status in the mockup: customer master data (section 4), CSV import, worker-side service-level settings (section 6.11) and appearance settings (section 11.4) exist in the mockup. Their production acceptance criteria are still open. Real sign-in, server-side enforcement, the Microsoft Graph mailbox connection, attachments, notifications and Partner Center API sync are not in the mockup.

### Phase 1: MVP (core ticket handling)

| Deliverable | Acceptance criteria |
|---|---|
| Entra ID sign-in for workers and Entra External ID sign-in for contacts | A worker sees only the tools for their role; a contact sees only their company's tickets; a contact not linked to a customer cannot sign in to the portal |
| Data model and migrations for section 12 | Schema matches section 12; seed data loads from a script that mirrors `js/store.js` seed |
| Ticket creation in the portal, with authorization check on the server | An authorized contact creates a ticket with severity and the company's SLA shown. A non-authorized contact receives 403 and the message "Only authorized contacts can create tickets." The check is covered by an automated test |
| Ticket creation on behalf (agents) | Agent creates a ticket for a contact of the customer; the contact must belong to the customer; source Phone or Email is recorded |
| Public replies and internal notes | An internal note never appears in any portal response (tested with an authorized contact's token). The first public agent reply sets the first response time |
| Status and severity changes with history | Each change produces a structured history event; status transitions follow section 7.3 for automatic changes |
| Customers and contacts administration | Authorization change requires a reason, is audited, and respects the contract maximum once that value is configured (phase 1 may use a fixed maximum) |
| Live updates between the two frontends | A portal reply appears on the agent side within 5 seconds without reload; unread counters follow the rules in section 9.2 |

### Phase 2: SLA automation and notifications

| Deliverable | Acceptance criteria |
|---|---|
| SLA engine as a tested library used by the API and jobs | Unit tests reproduce the examples in section 6.3, including the Friday 16:00 Premium C case (due Monday 10:00) and the pause example (due Monday 22:00) |
| Holiday calendars and service time zone | A public holiday in the calendar is excluded from business time; changing the calendar recalculates open tickets |
| Warning and breach jobs | A running clock crossing 75% triggers a warning notification once; crossing the target triggers breach once |
| Escalation chain (section 6.10) | Severity A breach notifies the team lead and the service manager within 5 minutes |
| Email notifications and reply-by-email | A customer email reply lands as a public message on the right ticket; an email from an unknown sender is held, not posted |
| Teams notification for severity A | Creation and breach of a severity A ticket post to the configured Teams channel |
| Auto-close and follow-up rules (section 7.4) | A ticket in Resolved for five business days is closed; a reply on a closed ticket creates a linked follow-up ticket |
| Severity change rules (section 5.4) | A severity change without the required agreement is refused; the SLA segment rule from section 6.9 is applied and tested |
| Shared mailbox intake through Microsoft Graph change notifications (section 10.9) | A new email in the shared mailbox appears as an email item in the queue (proposed target: within one minute); the same Internet Message-ID is stored once; a notification with a wrong client state is rejected |
| Email matching and routing (sections 10.2 and 10.6) | A sender who matches a contact is linked to the customer; an email with a ticket number from a known contact of that customer is appended to the ticket and reopens a ticket that was Waiting on customer or Resolved; an unknown sender never becomes a ticket automatically |
| Email first-response clock (section 10.8) | The clock for an email starts at receipt and stops at the first reply sent from the shared mailbox; business hours follow the customer's plan |

### Phase 3: Integrations

| Deliverable | Acceptance criteria |
|---|---|
| Microsoft support channel integration (opening and tracking Microsoft cases, phase 3 in section 8.4) | A ticket can open a Microsoft case with the right product and reason; the case number is stored; the case status is shown as an internal note on change |
| Monitoring integration (Azure Monitor alerts create tickets) | An Azure alert of severity 0 or 1 creates a severity A ticket on the mapped customer with the alert text; duplicate alerts are grouped |
| Teams integration beyond notifications (ticket from a Teams message to an agent) | An agent can open a ticket from a Teams message in a shared channel; the message is linked to the ticket |
| Directory sync (Entra groups to team membership) | A user added to the Entra group of a team appears in that team within one hour |
| Dynamics 365 or ERP link (optional) | Customer number is matched to the ERP account; invoices are visible to the account manager only |
| Partner Center API sync for customers, tenants and subscriptions (replaces the CSV import as the normal source, section 4.8) | A scheduled sync creates and updates the same records as the CSV import, matched by the same keys; a changed subscription quantity is visible in the customer record within one day; the CSV import remains for corrections |
| Outgoing replies from the shared mailbox (section 10.9) | A reply is sent through Microsoft Graph from the shared mailbox, appears in Sent Items, carries the ticket number in its subject, and is recorded in the email history |

### Phase 4: Reporting, knowledge base, CSAT and AI assist

| Deliverable | Acceptance criteria |
|---|---|
| Reports (section 11.1) | SLA compliance per plan and severity matches the SLA engine for a sample period; reports can be exported |
| Knowledge base linked to catalogue reasons | Each reason has at least one linked article; an agent can attach an article to a public reply; articles are scoped to the customer or public |
| Customer satisfaction (CSAT) survey after resolution | A survey is sent once after Resolved; results appear per engineer and product; no survey is sent for severity A during an open incident |
| AI assist for agents (summaries, suggested reply, classification suggestion) | Suggestions are shown to the agent and never sent automatically; personal data of other customers is never included in a prompt; the agent can measure acceptance rate |
| Time tracking per ticket (for billing) | Time entries link to the ticket and to the customer's contract; totals per month match the billing export |

---

## 15. Open questions for the business owner

| # | Question | Why it matters | Assumption in this document |
|---|---|---|---|
| Q1 | Company name, branding and logo. Is "Northwind" a placeholder for the final name? | Screens, emails, domain names and the Microsoft tenant | Placeholder "Northwind" |
| Q2 | Real SLA numbers and contract plans. Are the Premium, Standard and Basic targets in section 6 final? Which contracts use which plan? | All SLA states depend on these | Delivered values from `store.js`; staff can edit them in the mockup (section 6.11) |
| Q3 | Business hours, time zones and holidays. Is business time based on Northwind's service calendar or the customer's time zone? Which holiday calendars (Germany by state, Norway, UK)? | Business-hour SLA calculation and due times | Mon to Fri 08:00 to 18:00 in one service time zone; no holidays |
| Q4 | Customers without a plan. Should a ticket be refused until a plan is set? | The mockup uses the default plan from the settings (Standard when delivered) | Refuse ticket creation without a plan |
| Q5 | Maximum number of authorized contacts per contract. What values for Basic, Standard and Premium? Who may exceed the limit? | Authorization rule and customer cost | Recommended, numbers not set |
| Q6 | Languages. Is German required from day one? Which language do customer notifications use? | Localization effort and email templates | English first; German second |
| Q7 | Waiting on Microsoft. Should time spent waiting for Microsoft pause the resolution clock? | Commercial exposure and SLA credibility | Does not pause (mockup rule) |
| Q8 | Waiting on customer timeout. After how long without a reply does a ticket move to Resolved? | Auto-close and backlog | Five business days in Resolved; no timeout for Waiting on customer |
| Q9 | Attachments. Which file types are allowed and what is the maximum size? Do logs and screenshots need redaction? | Storage, scanning and privacy | Not in the mockup; proposal: 25 MB per file, common document and image types |
| Q10 | Retention period for tickets, messages and audit logs. Are there legal or customer requirements? | GDPR and storage design | Set with legal counsel before launch |
| Q11 | On-call process for severity A. Who is on call, how are they reached, what is the escalation time, and is there a paid on-call allowance? | Severity A promise to customers | Team lead and service manager; phone and Teams |
| Q12 | Visibility of tickets for read-only contacts. Do they see all company tickets, or only their own? | Privacy inside the customer company | All company tickets |
| Q13 | Microsoft partner support contract. Which contract type (Unified, Premier, partner-led) covers escalations to Microsoft, and what severity mapping does it use? | Escalation workflow and cost of Microsoft cases | Unknown; workflow written generically |
| Q14 | Billing and time tracking. Is time recorded per ticket and billed per hour, per plan or per block? | Reporting, invoicing and the Billing / Licensing case type | Not in the mockup; phase 4 |
| Q15 | Existing tools to migrate from. Which ticket system, mailboxes and spreadsheets hold current tickets and contacts? | Data migration and history | Tickets are not migrated, new tickets only. Customer master data can be loaded from CSV (section 4.8) |
| Q16 | Build or buy. Is the custom build (section 13.2) preferred over Dynamics 365 Customer Service with Power Pages (section 13.3)? | Budget, timeline and team | Custom build as the reference architecture |
| Q17 | Customer self-registration. Can customers register their own contacts, or does an account manager always create them? | Authorization and security | Account manager creates contacts |
| Q18 | Partner Center source. Which Partner Center exports or API feed the customer, tenant and subscription data, and how often? Who checks the column mapping when Microsoft changes a report? | Column names vary by report and over time; wrong mappings create wrong subscriptions | CSV import with the column-mapping step; API sync in phase 3 |

---

## 16. Glossary

| Term | Meaning in this document |
|---|---|
| Authorized contact | A customer contact with `authorized = true` who may open tickets in the portal and reply publicly |
| Business day | Ten business hours: Monday to Friday, 08:00 to 18:00 (`Desk.BUSINESS`). Used for targets on business coverage |
| Business hours (bh) | Hours inside the business window. Only these count for business coverage |
| Catalogue | The Microsoft case-opening structure: category, then product, then reason |
| Category | Top level of the catalogue, for example `azure` or `m365` |
| Contact | A person at a customer. Authorized or not, active or not |
| Coverage | `24x7` (wall-clock time) or `business` (business hours). Set per plan and severity |
| CSAT | Customer satisfaction survey after resolution |
| Customer | A company with a plan, a tenant and an account manager |
| Entitlement | The support rights a customer has under its contract (plan, number of authorized contacts, coverage) |
| Entra ID | Microsoft's identity service for Northwind staff |
| Entra External ID | Microsoft's identity service for customer contacts (external identities, including B2B guests) |
| Internal note | A message visible only to Northwind staff. Never sent to the customer |
| Microsoft case | A support case opened with Microsoft, referenced in the ticket by `msCaseNumber` |
| Pause | A period during which the resolution clock does not run. Opened by Waiting on customer |
| Plan | The SLA plan of a customer: Premium, Standard or Basic |
| Product | The Microsoft product of a ticket, second level of the catalogue |
| Reason | The problem type under a product, third level of the catalogue, used for routing and reporting |
| Resolution clock | The clock from creation to Resolved or Closed, minus pauses. Target per severity and plan |
| Response clock | The clock from creation to the first public agent reply. Target per severity and plan. Never paused |
| Severity | A, B, C or D: the business impact of a ticket. Drives the SLA targets |
| SLA | Service-level agreement: the targets for response and resolution |
| SLA state | ok, warning, breached, met or paused, for each clock |
| Subscription | A Microsoft offer bought by a customer, optionally for one of its tenants. Section 4.6 |
| Tenant | A Microsoft Entra tenant of a customer, reached through the partner relationship. Section 4.6 |
| Unread counter | Number of items per side (agent or customer) not yet seen, stored on the ticket |
| Waiting on customer | Status that pauses the resolution clock |
| Waiting on Microsoft | Status used while a Microsoft case is open. Does not pause the clock (mockup rule) |
