# Northwind Service Desk – ticketing tool mockup

Clickable mockup of a ticketing tool for a Microsoft partner / MSP. Two user interfaces share one data set and talk to each other live: a workspace for our engineers and a portal where customers report problems and questions about Microsoft products.

| Path | What it is |
|---|---|
| `web/index.html` | Launcher with a demo script and tabs: split view, agent workspace, customer portal |
| `web/agent.html` | Agent workspace: dashboard, queues, ticket handling, internal notes, customers and contacts, SLA policies, reports |
| `web/portal.html` | Customer portal: authorized contacts open tickets (severity A–D), follow progress and reply |
| `api/` | Small Azure Functions API that stores the shared demo data in Blob Storage |
| `infra/` | Bicep template: Static Web App + storage account |
| `tools/dev-server.js` | Local server for the site and the API, no install needed |
| `docs/CONCEPT.md` | **The detailed "what and how"**: roles, authorized contacts, severities, SLA rules, lifecycle, data model, target architecture, roadmap, open questions |
| `docs/DEPLOY.md` | **Deploying to Azure** step by step |

## Run it locally

```
node tools/dev-server.js
```

Open http://localhost:8080 and follow the five-minute demo on the page. Node.js 22 or later, nothing to install. Every browser that opens this address shares the same tickets ("shared data" badge in the header).

Opening `web/index.html` directly from disk also works, without the API: the data then lives in that one browser ("local data").

## Deploy to Azure

The site is an Azure Static Web App with a managed Functions API and one Blob Storage container. `docs/DEPLOY.md` has the commands; `.github/workflows/azure-static-web-apps.yml` deploys on every push to `main`.

## How it works

- `web/js/store.js` – data layer: demo data, ticket mutations, the SLA engine (business-hours maths, pause handling) and sync. With the API it polls `/api/state` every 3 seconds and merges concurrent changes; without it, it uses the browser's storage.
- `web/js/catalog.js` – Microsoft case-opening reasons: 8 areas → 78 products → about 500 reasons.
- `web/js/agent.js`, `web/js/portal.js` – the two interfaces. `web/css/base.css` holds the shared design tokens and components.

Tests: `node tools/test-api.js` covers the API logic.

## What is mocked

This is a mockup with fictional companies and people. Choosing a person in the app is not authentication, e-mail notifications, attachments and the Microsoft support integration are not implemented, and the authorized-contact rule and the hiding of internal notes are enforced in the browser only. A production system must enforce them on the server – see section 13 of the concept. Do not put real customer data into a deployed copy.
