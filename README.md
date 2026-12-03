# Northwind Service Desk – ticketing tool mockup

Clickable mockup of a ticketing tool for a Microsoft partner / MSP. Three parts share one data set and update each other live: the agent workspace for our staff, a customer portal, and a shared mailbox whose emails are tracked, queued and routed.

| Path | What it is |
|---|---|
| `web/index.html` | Launcher with a demo script and tabs: split view, agent workspace, customer portal |
| `web/agent.html` | Agent workspace: dashboard, mailbox queues, team queues, tickets, customer administration, import, service levels, reports |
| `web/portal.html` | Customer portal: authorized contacts open tickets (severity A–D), follow progress and reply |
| `web/templates/` | CSV templates for importing customers, contacts, tenants and subscriptions |
| `api/` | Small Azure Functions API that stores the shared demo data in Blob Storage and accepts mail at `/api/mail/inbound` |
| `infra/` | Bicep template: Static Web App + storage account |
| `tools/dev-server.js` | Local server for the site and the API, no install needed |
| `docs/CONCEPT.md` | **The detailed "what and how"**: roles, SLA rules, lifecycle, customer data, mailbox routing, data model, target architecture, roadmap, open questions |
| `docs/IMPORT.md` | **CSV import reference**: columns, matching rules, Partner Center header names |
| `docs/DEPLOY.md` | **Deploying to Azure** step by step, and connecting a shared mailbox |

## Run it locally

```
node tools/dev-server.js
```

Open http://localhost:8080 and follow the five-minute demo on the page. Node.js 22 or later, nothing to install. Every browser that opens this address shares the same data ("shared data" badge in the header).

Opening `web/index.html` directly from disk also works, without the API: the data then lives in that one browser ("local data").

## Deploy to Azure

The site is an Azure Static Web App with a managed Functions API and one Blob Storage container. `docs/DEPLOY.md` has the commands; `.github/workflows/azure-static-web-apps.yml` deploys on every push to `main`.

## What it covers

- **Shared mailbox.** Every incoming email gets an `EM-` number, is matched to a customer and contact, and lands in a queue: Service Desk, a technical team, Sales or Account Management. Agents pick up, route, convert to a ticket, link to an existing ticket or close it.
- **Tickets and SLA timers.** Severity A–D, two SLA clocks per ticket, pauses on "Waiting on customer", internal notes that never reach the portal.
- **Customer administration.** Customers, contacts, Microsoft Entra tenants and subscriptions, maintained in the workspace or loaded from CSV (`docs/IMPORT.md`, `web/templates/`).
- **Service levels.** Plans, targets, coverage, business hours and the warning threshold are maintained by staff under System Settings, with a change log. Customers see them read-only.
- **Appearance.** Light, dark or system mode, navigation colour presets, accent colour and density, saved per browser (`web/js/theme.js`).

## How it works

- `web/js/store.js` – data layer: seed data, ticket and mailbox logic, the SLA engine (business-hours maths, pauses), service-level settings and sync. With the API it polls `/api/state` every 3 seconds and merges concurrent changes; without it, it uses the browser's storage.
- `web/js/import.js` – CSV parsing, import schemas, header aliases (including Partner Center names), column mapping and export.
- `web/js/theme.js` – appearance panel and its settings.
- `web/js/catalog.js` – Microsoft case-opening reasons: 8 areas → 78 products → about 500 reasons.
- `web/js/agent.js`, `web/js/portal.js` – the two interfaces. `web/css/base.css` holds the shared design tokens and components.

Tests: `node tools/test-api.js` covers the API logic.

## What is mocked

This is a mockup with fictional companies and people. Choosing a person in the app is not authentication. Not implemented: real sign-in, e-mail notifications, attachments, sending mail, the Microsoft Graph connection to a real mailbox and Partner Center sync (CSV import only). The shared mailbox is simulated in the browser unless `/api/mail/inbound` is fed (see `docs/DEPLOY.md`).

The authorized-contact rule, the hiding of internal notes and the check on service-level changes are enforced in the browser only. A production system must enforce them on the server – see section 13 of `docs/CONCEPT.md`. Do not put real customer data into a deployed copy.
