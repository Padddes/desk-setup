# Deploying the desk mockup to Azure

This guide puts the two GUIs (`agent.html` for workers, `portal.html` for customers) on Azure so they can share data across machines.

> **Mockup only.** Use fictional data. See [Limitations](#limitations) before you share the link with anyone.

## Prerequisites

- An Azure subscription where you can create resource groups and a Static Web App.
- Azure CLI 2.x (`az`) and Bicep (bundled with `az`). Check with `az version`, then `az bicep version`.
- Node.js 22 for local runs and for the test script. Node 22 is also the runtime on Azure (see step 1 below).
- Git access to this repository on GitHub, for Option A.
- Optional, for Option B: the Static Web Apps CLI, installed with `npm install -g @azure/static-web-apps-cli`.

## Architecture

1. The static site (`web/`) and the API (`api/`) deploy together to one **Azure Static Web App** (SWA).
2. SWA serves the static files and routes `/api/*` to a **managed Azure Functions** app that SWA runs for you (HTTP only, Node 22).
3. The API reads and writes **one JSON document** (`state.json`) in a **Blob Storage** container.
4. Writes use blob ETags (`ifMatch` / `ifNoneMatch`), so two writers cannot silently overwrite each other; the loser gets HTTP 409 and the current state.
5. Sign-in is required for every route by `web/staticwebapp.config.json`, so only signed-in visitors reach the API.

```mermaid
flowchart LR
  A[Browser: agent.html] -->|HTTPS, signed in| SWA
  P[Browser: portal.html] -->|HTTPS, signed in| SWA
  subgraph SWA[Azure Static Web App]
    S[static files from web/]
    F[/api/state managed Functions]
  end
  F -->|ifMatch / ifNoneMatch| BLOB[(Blob Storage: desk/state.json)]
```

## Step 1: Check the runtime and tests locally

```bash
cd desk-setup
node tools/test-api.js          # 14 unit tests for the API logic, no dependencies
```

The API runtime is set in `web/staticwebapp.config.json` as `"apiRuntime": "node:22"`. Node 22 is listed in the Microsoft docs as a supported managed-Functions runtime (Node.js 22.x, Functions 4.x). `api/package.json` declares `"engines": { "node": ">=22" }`.

## Step 2: Create the Azure resources (Bicep)

```bash
az login
az account set --subscription "<SUBSCRIPTION_ID_OR_NAME>"
az group create --name rg-northwind-desk --location westus2

az deployment group create \
  --resource-group rg-northwind-desk \
  --template-file infra/main.bicep \
  --parameters namePrefix=northwind location=westus2 sku=Free
```

Or edit `infra/main.parameters.sample.json` and pass it with `--parameters @infra/main.parameters.sample.json`.

- `location` must be a region where **Static Web Apps** is available. If the deployment fails with a location error, pick another region (the portal's Static Web Apps create form lists the choices).
- `sku` is `Free` (default) or `Standard`.
- The template creates a storage account (Standard_LRS, TLS 1.2 minimum, HTTPS only, no public blob access), the `desk` container, the Static Web App without a repository link, and the `STATE_STORAGE` / `STATE_CONTAINER` app settings for the API.

Read the outputs (names only, no keys or tokens):

```bash
az deployment group show --resource-group rg-northwind-desk --name main \
  --query "properties.outputs" -o json
```

The deployment name is `main` because the template file is `main.bicep`. The outputs are `staticWebAppName` and `staticWebAppHostname`.

Optional lint before deploying: `az bicep build --file infra/main.bicep`.

## Option A: GitHub Actions (recommended)

1. Get the deployment token. It is a secret, so do not paste it in chat or commit it.

   ```bash
   az staticwebapp secrets list \
     --name <STATIC_WEB_APP_NAME> \
     --resource-group rg-northwind-desk \
     --query "properties.apiKey" -o tsv
   ```

2. Store it as a repository secret named `AZURE_STATIC_WEB_APPS_API_TOKEN`. With the GitHub CLI you can pipe the token straight in so it never shows on screen:

   ```bash
   az staticwebapp secrets list --name <STATIC_WEB_APP_NAME> \
     --resource-group rg-northwind-desk --query "properties.apiKey" -o tsv \
     | gh secret set AZURE_STATIC_WEB_APPS_API_TOKEN --repo <OWNER>/<REPO>
   ```

   Or use GitHub: **Settings → Secrets and variables → Actions → New repository secret**.

3. Push to `main`, or run the workflow by hand (**Actions → Azure Static Web Apps → Run workflow**). The workflow `.github/workflows/azure-static-web-apps.yml` runs `node tools/test-api.js`, then deploys `web/` as the app and `api/` as the API. It does not build the site (`skip_app_build: true`), and there are no pull-request preview deployments.

4. Open `https://<STATIC_WEB_APP_HOSTNAME>` (the `staticWebAppHostname` output) and sign in.

## Option B: Manual deploy from a laptop with the SWA CLI

```bash
npm install -g @azure/static-web-apps-cli

TOKEN=$(az staticwebapp secrets list --name <STATIC_WEB_APP_NAME> \
  --resource-group rg-northwind-desk --query "properties.apiKey" -o tsv)

swa deploy ./web --api-location ./api --deployment-token "$TOKEN" --env production
```

- `--env production` is required. Without it the CLI deploys to a preview environment.
- Alternatively export `SWA_CLI_DEPLOYMENT_TOKEN` and leave out `--deployment-token`.
- Do not commit the token. Clear the shell variable when you are done: `unset TOKEN`.

## Local run

```bash
node tools/dev-server.js            # then open http://localhost:8080
PORT=3000 node tools/dev-server.js  # another port
node tools/dev-server.js --persist ~/desk-state.json   # keep data across restarts (file outside the repo)
```

- The server serves `web/` (or the repo root if `web/index.html` is missing), and runs `/api/state` through the same `api/src/lib/state-logic.js` as Azure, with in-memory storage.
- Open the page in two different browsers to see them share data.
- Local mode has no Microsoft sign-in.
- You can still open the HTML files directly from disk (`file://`). That is the single-browser "local" mode that works without the API.

## Access control

The default `staticwebapp.config.json` requires sign-in for everything (`/*` with `allowedRoles: ["authenticated"]`), and redirects unauthenticated visitors to `/.auth/login/aad`. **Be aware:** by default, any Microsoft account can sign in, and the built-in GitHub provider also accepts any GitHub account. Pick one of the options below.

**Option 1: Invite specific people with a custom role (works on Free).**

1. In the portal, open the Static Web App and go to **Role management**. Invite each person by email and give them a role, for example `deskuser`. Free plans allow 25 invitations.
2. In `web/staticwebapp.config.json`, change the roles on the site rule from `authenticated` to your role:

   ```json
   { "route": "/*", "allowedRoles": ["deskuser"] }
   ```

   Keep `/.auth/*` as `anonymous`, so sign-in still works. Optionally add a `403` response override for people who sign in but do not have the role.
3. Block the GitHub provider, so only Microsoft sign-in is offered. Routes are matched in order and the first match wins, so put this entry **first** in the `routes` array, before the `/.auth/*` rule:

   ```json
   { "route": "/.auth/login/github", "statusCode": 404 }
   ```

**Option 2: Restrict to one Microsoft Entra ID tenant (Standard plan).** Register your own Entra ID provider in the SWA configuration. The preconfigured provider accepts any Microsoft account, so a custom provider is the way to limit sign-in to one tenant. This needs the Standard plan (`sku=Standard`). Follow the Microsoft Entra ID steps in <https://learn.microsoft.com/azure/static-web-apps/authentication-custom?tabs=aad>.

**Public demo.** To let anyone open the site, change the `/*` rule to `"allowedRoles": ["anonymous"]` (or delete the rule). Everything, including the API and all data, then becomes readable and writable by anyone on the internet. Do not do this with anything but fictional data.

## Cost

- Free plan: the Static Web App, its managed API, and 100 GB/month of bandwidth are included. Free plans allow 250 MB per environment. The managed API is included on Free.
- Storage: a single small JSON blob on Standard_LRS. Expect a few cents per month. Check the Azure pricing calculator for your region.
- Standard plan: a monthly base fee applies. See the Static Web Apps pricing page.

## Limitations

This is still a **mockup**:

- The "who am I" picker inside the app is **not real authentication**. Anyone signed in to Azure can pick any persona.
- The whole data set is **one JSON blob**, readable and writable by every signed-in visitor, for as long as this deployment exists.
- Internal notes are hidden only by the UI. They are present in the data the API returns.
- Use **fictional data only**. Do not put real customer, employee, or secret information in it.
- For the production architecture (real identity, per-tenant data, audit, and access rules), see **docs/CONCEPT.md, section 12**.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `/api/state` returns **404** | The API was not deployed or the route is wrong. Check that the workflow has `api_location: api` (or `--api-location ./api` for the CLI), that `api/host.json` and `api/package.json` exist, and that `web/staticwebapp.config.json` sets `"apiRuntime": "node:22"`. Read the deploy job's logs for the API build step. |
| `/api/state` returns **500** | Usually `STATE_STORAGE` is missing. Confirm the Bicep deployment finished and that the Static Web App has the `STATE_STORAGE` and `STATE_CONTAINER` app settings (the `appsettings` child of the Static Web App). Re-run `az deployment group create` if they are missing. |
| Sign-in **loop** (the page keeps redirecting to sign-in) | Check that the `/.auth/*` route is `anonymous` and that the `/*` rule and the `401` response override match `web/staticwebapp.config.json`. Also check that the signed-in user has the role named in `allowedRoles`, and that a custom domain or forwarding gateway is not changing the host. |
| Save returns **409** repeatedly | Two writers are racing, or a client is keeping a stale etag. This is expected behavior: the client must reload the state from the 409 response and retry. |
| Deploy fails with a **location** error | The chosen `location` does not support Static Web Apps. Use another region. |
| Local dev server says `web/` but the page is missing | Check that `web/index.html` exists. If it does not, the server serves the repo root instead. |
