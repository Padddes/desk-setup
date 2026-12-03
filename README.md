# Northwind Service Desk – ticketing tool mockup

Clickable mockup of a ticketing tool for a Microsoft partner / MSP. Two user interfaces share one data set and talk to each other live:

| File | What it is |
|---|---|
| `index.html` | Launcher, demo script and a split view with both interfaces side by side |
| `agent.html` | Workspace for our engineers: dashboard, queues, ticket handling, customers and contacts, SLA policies, reports |
| `portal.html` | Customer portal: authorized contacts open tickets (severity A–D), follow progress and reply |
| `docs/CONCEPT.md` | **The detailed "what and how"**: roles, authorized contacts, severities, SLA rules, lifecycle, data model, target architecture, roadmap, open questions |

## Run it

No install, no server, no build. Open `index.html` in Chrome, Edge or Firefox and follow the five-minute demo on that page.

If your browser restricts `file://` pages, serve the folder instead: `npx serve .` or `python -m http.server`, then open the printed address.

## How it works

- `js/store.js` – shared data layer: seed data, ticket mutations, the SLA engine (business-hours maths, pause handling) and change notifications. Data is kept in the browser's `localStorage`; the `storage` event keeps both interfaces in sync across tabs and iframes.
- `js/catalog.js` – Microsoft case-opening reasons: 8 areas (on-premises, Azure, Microsoft 365, Dynamics 365, Power Platform, security & identity, developer tools & data, licensing) → products → reasons.
- `js/agent.js`, `js/portal.js` – the two interfaces. `css/base.css` holds the shared design tokens and components.

"Reset demo data" (launcher or agent workspace) restores the initial state. Company, customer and person names are fictional.

## What is mocked

Sign-in (you pick a person instead of authenticating), e-mail notifications, attachments and the Microsoft support integration are not implemented. Authorization and internal-note filtering happen in the browser here and must be enforced on the server in a real system – see section 12 of the concept.
