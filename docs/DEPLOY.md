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
node tools/test-api.js          # 29 unit tests for the API and mail intake logic, no dependencies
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
- `mailInboundKey` (secure) sets the `MAIL_INBOUND_KEY` app setting for the mail intake. It defaults to empty, which disables mail intake (HTTP 503). This template writes `MAIL_INBOUND_KEY` on every deployment, so a deployment that leaves the parameter out sets the key back to empty. See "Connect a shared mailbox" below for how to supply it.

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

## Connect a shared mailbox

Every email that arrives in the shared mailbox (for example `support@northwind-msp.example`) should be tracked in the tool and put in a queue for an agent. The browser data layer (`web/js/store.js`) does the tracking, sender matching, routing and queues. The server only has to deliver the raw email into the shared state. This is what `POST /api/mail/inbound` does.

**The endpoint contract**

- Request: `POST https://<STATIC_WEB_APP_HOSTNAME>/api/mail/inbound` with header `x-desk-key: <MAIL_INBOUND_KEY>` and a JSON body:

  ```json
  {
    "from": "Name <address@customer.example>",
    "subject": "Subject text",
    "body": "Plain text or HTML",
    "to": "support@northwind-msp.example",
    "receivedAt": "2026-01-02T03:04:05Z",
    "messageId": "<internet-message-id>"
  }
  ```

  `from` may also be a bare address or `{ "name": "...", "address": "..." }`. `to`, `receivedAt` (ISO string or milliseconds) and `messageId` are optional. HTML in `body` is converted to text.
- Responses: `202 {"queued": true}` when accepted. `200 {"duplicate": true}` when the `messageId` is already known. `400` for an invalid address, a subject over 500 characters, or invalid JSON. `401` for a missing or wrong key. `409` when the state does not exist yet: open the site once in a browser first, so the demo data is created. `413` when the request is over 256 KB or the body is over 100 KB. `503` when `MAIL_INBOUND_KEY` is not set. Every response carries `Cache-Control: no-store`.
- Local equivalent: `node tools/dev-server.js` accepts the same request with the key `dev-key` (or `MAIL_INBOUND_KEY` if you set it). The server prints a ready-to-copy curl command at startup.
- The browser turns each queued email into a tracked email (`EM-…`) when it next loads the state. Only emails still in the `inbound` list are compared by `messageId` on the server. The browser does not copy `messageId` onto the tracked email yet, so a message that was already tracked and is posted again is not detected as a duplicate unless the browser copies the field.

**Setting the key**

Generate a long random value and keep it out of the repository and out of chat. Store it as an app setting with the Azure CLI:

```bash
KEY=$(openssl rand -hex 32)
az staticwebapp appsettings set \
  --name <STATIC_WEB_APP_NAME> \
  --resource-group rg-northwind-desk \
  --setting-names "MAIL_INBOUND_KEY=$KEY"
unset KEY
```

Put the same value in the mail flow's `x-desk-key` header. If you also deploy with Bicep, pass the same value as `mailInboundKey`, or the next deployment clears it (see Step 2). Check it with `az staticwebapp appsettings list --name <STATIC_WEB_APP_NAME> --resource-group rg-northwind-desk` and do not paste the output into chat.

**Test with curl** (the API route is anonymous, so no sign-in is needed for this request):

```bash
curl -i -X POST "https://<STATIC_WEB_APP_HOSTNAME>/api/mail/inbound" \
  -H "x-desk-key: $KEY" -H "Content-Type: application/json" \
  -d '{"from":"Test Customer <test@alpenblick.example>","subject":"Test mail","body":"Hello","messageId":"<test-1@alpenblick.example>"}'
```

Expect `HTTP/2 202`. Send the same request again and expect `200` with `"duplicate": true`. Without the header, expect `401`. The result appears in the agent GUI's Mailbox module after the next load. To read the state, sign in to the site in a browser: `/api/state` also needs sign-in.

Route order: `web/staticwebapp.config.json` lists `/api/mail/inbound` with `allowedRoles: ["anonymous"]` before the `/*` rule. Routing rules are evaluated in order and the first match wins, so this route is reachable without sign-in and the rest of the site still needs it.

### Option 1 (recommended for the mockup, no code): Power Automate cloud flow

This needs no code in the repository. A cloud flow watches the shared mailbox and posts each new email to the endpoint.

1. In Power Automate, create an **Automated cloud flow**. Add the trigger **When a new email arrives in a shared mailbox (V2)** from the Office 365 Outlook connector and select the shared mailbox in its mailbox field (the exact field label is shown in the designer and was not checked in Learn). The trigger's operation ID is `SharedMailboxOnNewEmailV2`. (Verified in Microsoft Learn: the connector page lists the trigger under this name, and the V2 trigger replaces the deprecated "shared mailbox" trigger.)
2. Keep **Only with Attachments** at **No**, so the flow runs for all mail. Keep **Include Attachments** at **No** for the mockup, because attachments are not stored by the endpoint. Microsoft Learn notes that the trigger output then has no attachment content.
3. Add the **HTTP** action (built-in, not an Outlook action) with these settings:
   - **Method:** `POST`
   - **URI:** `https://<STATIC_WEB_APP_HOSTNAME>/api/mail/inbound`
   - **Headers:** `x-desk-key` = the key, `Content-Type` = `application/json`. Store the key in the flow's connection or variable, not as plain text in a shared flow.
   - **Body** (JSON). Insert the dynamic content from the trigger as shown:

     | JSON field | Dynamic content from the trigger | Notes |
     |---|---|---|
     | `from` | **From** | Sender address (type `email` in the connector). |
     | `subject` | **Subject** | |
     | `body` | **Body** | HTML content. The endpoint converts it to text. |
     | `to` | **To** (or the mailbox address) | Optional. |
     | `receivedAt` | **Received Time** | ISO date-time string, accepted as is. |
     | `messageId` | **Internet Message Id** | Use this one, not **Message Id**. Learn describes **Message Id** as the unique identifier of the message in the mailbox, and **Internet Message Id** as the RFC 2822 id that stays the same across mailboxes. |

     Use **Body Preview** only if you want a shorter text. The endpoint takes `body`. The connector's `GraphClientReceiveMessage` payload lists these fields (`from`, `subject`, `body`, `bodyPreview`, `receivedDateTime`, `internetMessageId`), and the designer shows them under these labels.

   **Escaping.** Subject and body can contain quotes and line breaks, so inserting them directly into a JSON text can break the JSON. Build the body with an expression that escapes them, for example a **Compose** action whose result is passed to the HTTP action. Test with a subject that contains a double quote before you rely on the flow. This escaping was not verified in Microsoft Learn for this document.
4. Save the flow and send a test email to the shared mailbox. Check the flow run history, and check that the email appears in the agent GUI's Mailbox module.

**Licensing and limits (verify before you rely on the flow).**

- Microsoft Learn's licensing FAQ says every trigger and action run counts as one action toward the daily limit, and actions inside a loop count per iteration. One email with one HTTP action is at least two actions (trigger and HTTP).
- Microsoft Learn says premium connectors need a premium license. The **HTTP** action is not in the Learn list of premium connectors that was checked for this document. Do not assume it is free or premium: check the **Premium** badge on the action in your environment and the Power Automate licence in the Power Platform admin center.
- The trigger skips emails over the size limit set by your Exchange admin (or 50 MB, whichever is less), skips protected emails, and the Learn troubleshooting pages list further limits for shared mailboxes. One known limitation: the trigger does not work for user-to-user shared mailboxes unless one of the users has full access to the other mailbox. Check that the mailbox is a Microsoft 365 shared mailbox.
- If the trigger does not fire, Learn's troubleshooting page advises checking that the flow account has access to the mailbox. Grant that access in Exchange Online first.

### Option 2 (production, design only, not implemented): Microsoft Graph change notifications

This option is a design. No code for it exists in the repository. Use it when the intake must be reliable, must not depend on a flow owner's license, and must be controlled by the tenant admin.

1. **Permission.** Register an app in Microsoft Entra ID with the application permission **Mail.Read** (admin consent). Do not use a delegated permission: a change subscription on a shared mailbox has no signed-in user.
2. **Scope the app to one mailbox.** An unscoped `Mail.Read` lets the app read every mailbox in the tenant. Microsoft Learn describes two ways to limit it:
   - **RBAC for Applications in Exchange Online** (current). Create a service principal pointer, a management scope that filters on the shared mailbox, and a role assignment with the **Application Mail.Read** role (list the role names with `Get-ManagementRole`). Use `New-ServicePrincipal`, `New-ManagementScope` and `New-ManagementRoleAssignment` in Exchange PowerShell (`Connect-ExchangeOnline`). Test with `Test-ServicePrincipalAuthorization`.
   - **Application access policies** are legacy. Microsoft Learn says new configurations should not use `New-ApplicationAccessPolicy`.
   - Remove the unscoped `Mail.Read` consent in Entra ID. Microsoft Learn states that the Entra grant and the Exchange RBAC grant combine as a union, so an unscoped grant defeats the scope.
3. **Create the subscription.** `POST https://graph.microsoft.com/v1.0/subscriptions` with:

   ```json
   {
     "changeType": "created",
     "notificationUrl": "https://<STATIC_WEB_APP_HOSTNAME>/api/mail/graph-notify",
     "lifecycleNotificationUrl": "https://<STATIC_WEB_APP_HOSTNAME>/api/mail/graph-lifecycle",
     "resource": "users/<shared-mailbox-id>/mailFolders('inbox')/messages",
     "expirationDateTime": "<now + 2 days, see the lifetime below>",
     "clientState": "<random secret, stored as an app setting>"
   }
   ```

   - **Lifetime.** Microsoft Learn's subscription lifetime table gives **10,080 minutes (under seven days)** as the maximum for Outlook `message` subscriptions without resource data. Subscriptions with resource data in the notification are limited to **1,440 minutes**. A request with an expiration under 45 minutes from now is set to 45 minutes from now. Renew before expiry with `PATCH /subscriptions/{id}` and a new `expirationDateTime`.
   - **Lifecycle notifications** are supported for Outlook `message` subscriptions, according to Microsoft Learn. Subscribe to them so the app learns when the subscription is removed or notifications were missed. The lifecycle endpoint must also answer the validation request.
   - **Duplicate subscriptions** for the same resource and change type are refused with `409 Conflict`.
4. **Validation handshake.** When the subscription is created, Microsoft Graph sends `POST <notificationUrl>?validationToken=<token>`. The endpoint must answer within 10 seconds with HTTP `200`, `Content-Type: text/plain`, and the URL-decoded token in the body, as plain text. Otherwise the subscription is not created.
5. **Notifications.** Graph posts a collection of notifications. Check `clientState` against the stored secret on every notification and drop any that do not match. A notification without resource data contains only the resource URL, so fetch the message with `GET /users/<shared-mailbox-id>/messages/{id}` (the app needs `Mail.Read`). Answer `2xx` within 3 seconds. Learn says Graph retries a notification that is not acknowledged within 3 seconds for up to four hours, and that slow endpoints can have notifications dropped, so queue the work and return `202` quickly.
6. **Processing.** Fetch the message, map it to the same raw shape as the endpoint contract above (`internetMessageId` as `messageId`), and call the same logic that `POST /api/mail/inbound` uses. Then the deduplication, queue and routing behave the same in both options. Store attachments in Blob Storage, not in the state document (production design, see docs/CONCEPT.md, section 10).
7. **Operations.** Alert on missed notifications and on subscription renewal failures. Keep a second route for lifecycle events.

**Outbound replies (not implemented).** In the mockup, **Reply** on an email only records the text in the email's history (`Desk.replyEmail` in `web/js/store.js`). Nothing is sent. In production the reply is sent from the shared mailbox with Microsoft Graph `POST /users/{mailbox}/sendMail` (or `POST /me/sendMail` for a delegated user). It needs the application permission **Mail.Send**, which requires admin consent and can be scoped with the same RBAC for Applications method as above. Microsoft Learn notes that `sendMail` saves the message in Sent Items. The production flow should also add the ticket number to the subject of the reply, so the customer's answer can be linked to the ticket.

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
- For the production architecture (real identity, per-tenant data, audit, and access rules), see **docs/CONCEPT.md, section 13**.
- The shared mailbox is not connected to a real mailbox unless you set up one of the options in "Connect a shared mailbox". Replies from the agent GUI are only recorded, never sent.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `/api/state` returns **404** | The API was not deployed or the route is wrong. Check that the workflow has `api_location: api` (or `--api-location ./api` for the CLI), that `api/host.json` and `api/package.json` exist, and that `web/staticwebapp.config.json` sets `"apiRuntime": "node:22"`. Read the deploy job's logs for the API build step. |
| `/api/state` returns **500** | Usually `STATE_STORAGE` is missing. Confirm the Bicep deployment finished and that the Static Web App has the `STATE_STORAGE` and `STATE_CONTAINER` app settings (the `appsettings` child of the Static Web App). Re-run `az deployment group create` if they are missing. |
| Sign-in **loop** (the page keeps redirecting to sign-in) | Check that the `/.auth/*` route is `anonymous` and that the `/*` rule and the `401` response override match `web/staticwebapp.config.json`. Also check that the signed-in user has the role named in `allowedRoles`, and that a custom domain or forwarding gateway is not changing the host. |
| Save returns **409** repeatedly | Two writers are racing, or a client is keeping a stale etag. This is expected behavior: the client must reload the state from the 409 response and retry. |
| Deploy fails with a **location** error | The chosen `location` does not support Static Web Apps. Use another region. |
| Local dev server says `web/` but the page is missing | Check that `web/index.html` exists. If it does not, the server serves the repo root instead. |
