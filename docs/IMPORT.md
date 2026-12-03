# Importing customers, contacts, tenants and subscriptions

Customer master data can be maintained by hand in the agent workspace (Customer Administration) or loaded in bulk from CSV files on the **Import data** page. This document describes the file format and how exports from Microsoft Partner Center fit in.

## How the import works

1. Choose what to import: customers, contacts, tenants or subscriptions. Import in that order when starting from nothing, because contacts, tenants and subscriptions must find their customer.
2. Choose a file or paste its content. Comma, semicolon and tab separated files are recognised, with or without a byte-order mark, with quoted values.
3. Check the column mapping. Columns are matched **by header name, not by position**. Every header in the tables below is recognised automatically, including the alternative spellings; any other header can be assigned by hand. Columns that are not mapped are ignored.
4. Review the preview and import. Rows that match an existing record update it, other rows create a new record, and rows that cannot be used are listed with the reason. Importing the same file twice does not create duplicates.

Template files with a header row and one example row are in `web/templates/`. The export function in each list produces the same format, so an export can be edited in Excel and imported again.

## How records are matched

| Record | Matched by, in this order |
|---|---|
| Customer | Customer number, then tenant ID, then a domain of one of its tenants, then the exact company name |
| Tenant | Tenant ID; if the row has none, the primary domain |
| Contact | Email address. Without a customer column the customer is found through the email domain |
| Subscription | Subscription ID; if the row has none, the same product on the same customer and tenant |

New customers get the next free customer number and the Standard plan unless the file says otherwise. Imported contacts are **not authorized** unless the "Authorized contact" column says yes.

## Customers

Template: `web/templates/customers-template.csv`

| Column | Required | Example | Also recognised as | Notes |
|---|---|---|---|---|
| Customer number |  | `K-1005` | customer no, customer number, kundennummer, account number | Leave empty to get the next free number. |
| Company name | yes | `Contoso Bakery GmbH` | name, company, company name, customer name, customername, organization, display name, companyname |  |
| Support plan |  | `Standard` | plan, sla, sla plan, support plan, contract | Premium, Standard or Basic. Default: Standard. |
| Account manager |  | `david.roth@northwind-msp.example` | account manager, owner, account owner | Name or email of one of our staff. |
| Country |  | `Germany` | country, country/region, market, land |  |
| Tenant ID |  | `11111111-2222-3333-4444-555555555555` | tenant id, tenantid, microsoft id, customer tenant id, customertenantid, customer id, customerid, directory id | Microsoft Entra tenant GUID. Creates or updates the tenant record too. |
| Primary domain |  | `contosobakery.example` | primary domain, primary domain name, domain, domain name, customer domain name, customerdomainname, default domain | Emails from this domain are matched to the customer. |
| Relationship |  | `CSP + GDAP` | relationship, relationship type, relationship to partner |  |
| Notes |  | `Bakery chain, 14 shops` | notes, comment, comments, description |  |

## Contacts

Template: `web/templates/contacts-template.csv`

| Column | Required | Example | Also recognised as | Notes |
|---|---|---|---|---|
| Customer number |  | `K-1005` | customer no, customer number, customer id (internal), kundennummer, account number | Our own customer number. Used to find the customer. |
| Customer name |  | `Contoso Bakery GmbH` | customer, customer name, company, company name, customername, organization, kunde | Used to find the customer when no number, tenant ID or domain matches. |
| Full name |  | `Anna Keller` | name, full name, display name, displayname, contact | Either full name, or first and last name. |
| First name |  | `Anna` | first name, firstname, given name, givenname, vorname |  |
| Last name |  | `Keller` | last name, lastname, surname, family name, nachname |  |
| Email | yes | `anna.keller@contosobakery.example` | email, e-mail, email address, mail, user principal name, userprincipalname, upn | Identifies the contact. If no customer column is given, the email domain is used to find the customer. |
| Phone |  | `+49 30 5550 140` | phone, telephone, phone number, mobile, business phone, telefon |  |
| Role |  | `IT Manager` | role, job title, jobtitle, title, position, funktion |  |
| Authorized contact |  | `yes` | authorized, authorised, authorized contact, may open tickets, berechtigt | yes / no. Only authorized contacts may open tickets. |

## Tenants

Template: `web/templates/tenants-template.csv`

| Column | Required | Example | Also recognised as | Notes |
|---|---|---|---|---|
| Customer number |  | `K-1005` | customer no, customer number, customer id (internal), kundennummer, account number | Our own customer number. Used to find the customer. |
| Customer name |  | `Contoso Bakery GmbH` | customer, customer name, company, company name, customername, organization, kunde | Used to find the customer when no number, tenant ID or domain matches. |
| Tenant name |  | `Contoso Bakery` | tenant name, tenant, display name, directory name |  |
| Tenant ID |  | `11111111-2222-3333-4444-555555555555` | tenant id, tenantid, microsoft id, customer tenant id, customertenantid, customer id, customerid, directory id | Tenant ID or primary domain is required. |
| Primary domain |  | `contosobakery.example` | primary domain, primary domain name, domain, domain name, customer domain name, customerdomainname, default domain |  |
| Additional domains |  | `contosobakery.onmicrosoft.example;contoso-shop.example` | domains, additional domains, other domains, verified domains | Separated by semicolons. |
| Relationship |  | `CSP + GDAP` | relationship, relationship type, relationship to partner |  |

## Subscriptions

Template: `web/templates/subscriptions-template.csv`

| Column | Required | Example | Also recognised as | Notes |
|---|---|---|---|---|
| Customer number |  | `K-1005` | customer no, customer number, customer id (internal), kundennummer, account number | Our own customer number. Used to find the customer. |
| Customer name |  | `Contoso Bakery GmbH` | customer, customer name, company, company name, customername, organization, kunde | Used to find the customer when no number, tenant ID or domain matches. |
| Tenant ID |  | `11111111-2222-3333-4444-555555555555` | tenant id, tenantid, microsoft id, customer tenant id, customertenantid, customer id, customerid | Finds the customer and the tenant the subscription belongs to. |
| Customer domain |  | `contosobakery.example` | domain, primary domain, primary domain name, customer domain name, customerdomainname, domain name, domainname |  |
| Subscription ID |  | `aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee` | subscription id, subscriptionid, id | Microsoft subscription GUID. Used to update an existing subscription. |
| Product / offer | yes | `Microsoft 365 Business Premium` | offer, offer name, offername, product, product name, productname, subscription, subscription name, subscription description, subscriptiondescription, friendly name, friendlyname, nickname, sku name, skuname, name |  |
| SKU / product ID |  | `SPB` | sku, sku id, skuid, product id, productid, offer id, offerid, part number |  |
| Quantity |  | `25` | quantity, qty, billable quantity, billablequantity, licenses, licences, seats, license count, total licenses, anzahl |  |
| Status |  | `Active` | status, state, subscription status |  |
| Billing cycle |  | `Monthly` | billing cycle, billingcycle, billing frequency, billingfrequency, billing cycle type, billingcycletype, billing |  |
| Term |  | `P1Y` | term, term duration, termduration, term and billing cycle, termandbillingcycle, commitment | For example P1M, P1Y, P3Y. |
| Start date |  | `2026-01-01` | start date, startdate, effective start date, effectivestartdate, subscription start date, subscriptionstartdate, creation date, creationdate, charge start date, chargestartdate | yyyy-mm-dd, dd.mm.yyyy or mm/dd/yyyy. |
| Renewal / end date |  | `2026-12-31` | renewal date, renewaldate, end date, enddate, commitment end date, commitmentenddate, subscription end date, subscriptionenddate, expiry date, expiration date, charge end date, chargeenddate |  |
| Auto-renew |  | `yes` | auto renew, autorenew, auto-renew, auto renew enabled, autorenewenabled |  |

Header names are compared without regard to upper and lower case, underscores or hyphens.

## Using Partner Center exports

The column names below come from the Microsoft documentation. The Partner Center pages describe the export columns as labels, not as a literal header row, so check the mapping step on the first import; a header that is spelled differently in your file only needs to be assigned once in that step.

| Partner Center source | Import as | Columns that are used |
|---|---|---|
| Customers > **Export customers** (Customers.csv) | Customers | Microsoft ID → Tenant ID, Company name → Company name, Primary domain name → Primary domain, Relationship → Relationship. Tags is ignored. Creates the customer and its tenant in one step. |
| Customer > Subscriptions > **Export all subscriptions** | Subscriptions | Subscription ID, Name → Product / offer, Quantity, Status, Billing cycle. This export is per customer and has no customer column: add a column "Customer name" or "Tenant ID" before importing. Promotion and Reseller are ignored. |
| Billing > **invoice reconciliation file** (new commerce) | Subscriptions | CustomerId → Tenant ID, CustomerName, CustomerDomainName, SubscriptionId, SubscriptionDescription → Product / offer, SkuId → SKU, BillableQuantity → Quantity, BillingFrequency, TermAndBillingCycle, ChargeStartDate, ChargeEndDate. One subscription can appear on several lines; later lines update the same record. |
| Partner Center API (customers, subscriptions) saved as CSV | Customers / Subscriptions | tenantId, domain, companyName; id, offerName, friendlyName, offerId, quantity, status, billingCycle, effectiveStartDate, commitmentEndDate, autoRenewEnabled |

Contacts are not part of Partner Center exports. Use the contacts template, or a user export from the Microsoft 365 admin center (Display name, User principal name, Title, Phone number are recognised) and add the "Authorized contact" column.

## Limits of the mockup

- The import runs in the browser and writes to the demo data set; there is no approval step and no undo other than "Reset demo data".
- Files are read as UTF-8 text. Excel workbooks (.xlsx) must be saved as CSV first.
- A production version should import directly from the Partner Center API on a schedule and keep the file import for corrections. See docs/CONCEPT.md.
