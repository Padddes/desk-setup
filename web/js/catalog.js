var Desk = (window.Desk = window.Desk || {});

(function () {
  var OTHER = 'Other / not listed';

  var CATALOG = [
    {
      id: 'onprem',
      name: 'On-Premises & Infrastructure',
      products: [
        { name: 'Windows Server', reasons: ['Active Directory replication', 'Domain controller health / DCDIAG errors', 'Server role installation failure', 'Windows Update / patching failure', 'Blue screen (BSOD) / crash dump analysis', 'Performance / high CPU or memory', 'Group Policy not applying', 'DNS resolution issues'] },
        { name: 'SQL Server', reasons: ['Performance / slow queries', 'Always On availability group failover', 'Backup / restore failure', 'Installation or patching error', 'Deadlocks / blocking', 'TempDB contention', 'Login / authentication failure', 'Log shipping lag'] },
        { name: 'Exchange Server', reasons: ['Mail flow / transport queue backlog', 'Database mount / failover (DAG)', 'Certificate / TLS configuration', 'Hybrid configuration issue', 'Cumulative update installation failure', 'Client connectivity (Outlook / OWA)', 'Mailbox database growth / backup'] },
        { name: 'SharePoint Server', reasons: ['Farm health / search crawl errors', 'Content database growth', 'Upgrade / patch failure', 'Service application not starting', 'Site collection permissions', 'Workflow / custom solution error'] },
        { name: 'System Center (SCCM/SCOM/VMM)', reasons: ['Software deployment failure (ConfigMgr)', 'Client not reporting to site', 'Monitoring alert noise / management pack', 'Operations Manager agent health', 'VMM host / library issue', 'Patch compliance reporting gap'] },
        { name: 'Hyper-V & Failover Clustering', reasons: ['Cluster quorum loss', 'Live migration failure', 'VM will not start on host', 'Cluster Shared Volume (CSV) issue', 'Hyper-V Replica sync error', 'Integration services / guest tools outdated'] },
        { name: 'Windows Client (10/11)', reasons: ['Upgrade to Windows 11 blocked', 'Profile corruption / login loop', 'Intune / Autopilot enrolment failure', 'Driver / hardware compatibility', 'Print spooler failure', 'BitLocker recovery prompt'] },
        { name: 'Remote Desktop Services', reasons: ['Session host connection broker failure', 'RD Gateway certificate / connectivity', 'RDS licensing server error', 'Slow sign-in on session host', 'Profile / FSLogix container issue', 'Published app not launching'] },
        { name: 'Azure Stack HCI / Azure Local', reasons: ['Cluster validation failure', 'Deployment / cloud registration error', 'Storage Spaces Direct degraded volume', 'Solution / OEM update failure', 'Azure Arc connectivity loss', 'Network ATC intent configuration'] },
        { name: 'Skype for Business Server', reasons: ['Meeting join / audio issues', 'Federation / external access failure', 'Edge server certificate issue', 'Call quality (QoE) problems', 'Migration to Teams coexistence', 'Dial-in conference / PSTN issue'] },
        { name: 'AD FS & Certificate Services', reasons: ['AD FS sign-in failure (event 307 / 364)', 'Token signing certificate renewal', 'Relying party trust configuration', 'Extended Protection / Kerberos issue', 'AD CS certificate issuance failure', 'Certificate revocation (CRL / OCSP) error', 'Smart card / PKI enrolment problem'] },
        { name: 'Dynamics on-prem (NAV / AX / CRM)', reasons: ['NAV C/AL customisation error', 'AX 2012 batch job failure', 'CRM on-prem deployment / upgrade', 'ISV add-on conflict', 'Report rendering / SSRS error', 'Database upgrade blocked'] }
      ]
    },
    {
      id: 'azure',
      name: 'Microsoft Azure',
      products: [
        { name: 'Virtual Machines', reasons: ['VM not starting / boot failure', 'VM performance / high CPU', 'Disk attach / detach failure', 'Extension installation failure', 'Scale set instance health', 'Resize or SKU unavailable in region', 'RDP / SSH connectivity to VM', 'Guest OS update / patching issue'] },
        { name: 'Virtual Network / VPN / ExpressRoute', reasons: ['VPN gateway tunnel down', 'ExpressRoute circuit provisioning / BGP peering', 'NSG rule blocking traffic', 'DNS resolution across VNets', 'VNet peering not connecting', 'Route table / UDR issue', 'Private endpoint connectivity'] },
        { name: 'App Service & Functions', reasons: ['App not starting / 5xx errors', 'Deployment slot swap failure', 'Cold start / Function timeout', 'Custom domain / TLS certificate', 'Scaling / plan limits', 'Managed identity access to resources', 'Application Insights data missing'] },
        { name: 'Azure SQL Database / Managed Instance', reasons: ['Performance / DTU or vCore exhaustion', 'Failover group / geo-replication', 'Connection failures / firewall', 'Point-in-time restore request', 'Elastic pool sizing', 'Managed Instance migration (DMS)', 'Query Store / index recommendations'] },
        { name: 'Storage Accounts', reasons: ['Access denied / SAS token error', 'Blob throughput throttling', 'Storage account firewall / private link', 'Data Lake (ADLS Gen2) permissions', 'Lifecycle management policy', 'Replication / failover (GRS)', 'Azure Files mount failure'] },
        { name: 'Azure Kubernetes Service', reasons: ['Node pool not scaling', 'Pods stuck in Pending / CrashLoop', 'Ingress / load balancer not routing', 'Cluster upgrade failure', 'Entra ID / workload identity integration', 'Persistent volume (PVC) mount error', 'Cluster autoscaler behaviour'] },
        { name: 'Azure Virtual Desktop', reasons: ['Session host unavailable', 'User cannot connect to desktop', 'FSLogix profile slow sign-in', 'Host pool scaling plan', 'Graphics / GPU performance', 'MSIX app attach issue'] },
        { name: 'Backup & Site Recovery', reasons: ['Backup job failed', 'Restore point not visible', 'Replication health critical (ASR)', 'Test failover issue', 'Soft delete / retention question', 'Vault permissions / RBAC'] },
        { name: 'Azure Monitor / Log Analytics', reasons: ['Missing logs / data ingestion gap', 'Alert rule not firing', 'KQL query performance', 'Log Analytics workspace cost / retention', 'Diagnostic settings not exporting', 'Action group / notification failure'] },
        { name: 'Load Balancer / Application Gateway / Front Door', reasons: ['Backend pool health probe failing', '502 / 503 from Application Gateway', 'WAF blocking legitimate traffic', 'Front Door routing / caching behaviour', 'SSL certificate renewal', 'Session affinity / sticky sessions'] },
        { name: 'Azure Arc', reasons: ['Server shows disconnected', 'Arc agent install / upgrade failure', 'Arc-enabled Kubernetes onboarding', 'Azure Policy guest configuration', 'Extension not deploying', 'Arc SQL / data services setup'] },
        { name: 'Azure OpenAI / AI Foundry', reasons: ['Quota / TPM limit reached', 'Deployment region / model availability', 'Content filter false positive', 'Private endpoint for OpenAI', 'Fine-tuning job failure', 'Authentication (Entra / API key) error', 'Throttling 429 responses'] },
        { name: 'Cosmos DB', reasons: ['Request rate too large (429)', 'Partition key / hot partition', 'Throughput (RU/s) cost optimisation', 'Global distribution / failover', 'Change feed not delivering', 'Backup restore request'] },
        { name: 'Key Vault', reasons: ['Access denied to secret / key', 'Managed HSM / key rotation', 'Soft delete / purge protection', 'Firewall blocking application access', 'Certificate auto-renewal failure', 'Throttling limits'] },
        { name: 'Azure DevOps', reasons: ['Pipeline agent offline / not picking jobs', 'Release / deployment failure', 'Service connection authentication', 'Repos permissions / branch policy', 'Artifacts feed access', 'Organisation billing / parallel jobs'] },
        { name: 'Subscription / Quota / Cost Management', reasons: ['Quota increase request', 'Subscription limit reached', 'Unexpected cost spike investigation', 'Budget alert configuration', 'Resource provider not registered', 'Subscription transfer / ownership change'] },
        { name: 'Azure Migrate', reasons: ['Discovery not finding servers', 'Replication appliance health', 'Assessment sizing / readiness report', 'Migration cutover failure', 'Dependency analysis issue', 'Appliance certificate / registration error'] }
      ]
    },
    {
      id: 'm365',
      name: 'Microsoft 365',
      products: [
        { name: 'Exchange Online', reasons: ['Mail flow / delivery delays', 'Mailbox migration (hybrid / cutover)', 'Spam / phishing false positive', 'Shared mailbox / permissions', 'Outlook connectivity / autodiscover', 'Journaling / retention policy', 'Distribution group / dynamic group membership', 'Mailbox storage / archive quota'] },
        { name: 'Microsoft Teams', reasons: ['Meeting join / audio or video issues', 'Teams calling / PSTN outage', 'Teams policy assignment not applied', 'Guest access / external sharing', 'Teams Phone number porting', 'Channel / team creation restrictions', 'Teams client sign-in or cache issue'] },
        { name: 'SharePoint Online', reasons: ['Site access / sharing permissions', 'Sync client (OneDrive) errors', 'Search results missing', 'Site provisioning / site template', 'Storage quota / storage limit', 'Document library version / recycle bin restore', 'Modern web part rendering issue'] },
        { name: 'OneDrive for Business', reasons: ['Sync client not syncing', 'Known Folder Move not working', 'File restore / recycle bin', 'Storage quota / user migration', 'Files On-Demand issue', 'Sharing link problem'] },
        { name: 'Microsoft 365 Apps (Office)', reasons: ['Activation / license not applied', 'Click-to-Run update failure', 'Add-in not loading', 'Office crashes / freezes', 'Outlook profile / OST issue', 'Macro policy / trust center'] },
        { name: 'Intune / Endpoint Management', reasons: ['Device enrolment failure', 'Compliance policy not evaluating', 'App deployment failure (Win32 / LOB)', 'Configuration profile conflict', 'Autopilot profile issue', 'Remote wipe / retire not completing', 'Windows Update for Business ring issue'] },
        { name: 'Microsoft 365 Copilot', reasons: ['Copilot not showing in apps', 'Copilot answers missing tenant data (Graph grounding)', 'Copilot licensing / assignment', 'Sensitivity label / oversharing concern', 'Copilot connector configuration', 'Copilot Chat access policy'] },
        { name: 'Tenant administration & Service Health', reasons: ['Service incident / outage investigation', 'Admin role assignment', 'Tenant-wide MFA / security defaults', 'Domain add / verification', 'Message center change impact', 'Audit log search request'] },
        { name: 'Viva / Planner / other apps', reasons: ['Planner plan sync / task not showing', 'Viva Engage community setup', 'Viva Insights data missing', 'Forms response export', 'Bookings configuration', 'Whiteboard / Stream access'] },
        { name: 'Windows 365 / Cloud PC', reasons: ['Cloud PC provisioning failure', 'Cloud PC not connecting', 'Cloud PC performance / resize', 'Provisioning policy assignment', 'Cloud PC user settings / backup', 'Custom image upload failure'] }
      ]
    },
    {
      id: 'dynamics',
      name: 'Dynamics 365',
      products: [
        { name: 'Dynamics 365 Business Central', reasons: ['Posting / journal errors', 'Extension (AL) deployment failure', 'Dimension / G/L setup issue', 'Performance / long-running reports', 'Upgrade to new BC version', 'Permission set / user access', 'Power BI / Excel integration', 'Data migration / import error'] },
        { name: 'Dynamics 365 Finance', reasons: ['Period close / fiscal calendar issue', 'Batch job failure', 'Data entity import / export error', 'Intercompany posting problem', 'Security role / access denied', 'Deployment (LCS) / environment refresh'] },
        { name: 'Dynamics 365 Supply Chain Management', reasons: ['Inventory reservation / on-hand mismatch', 'Production order / BOM error', 'Warehouse wave / pick issue', 'MRP run performance', 'Costing / cost roll-up', 'Purchase order approval issue'] },
        { name: 'Dynamics 365 Sales', reasons: ['Lead / opportunity routing', 'Sales forecast configuration', 'Outlook / Teams integration', 'Duplicate detection rules', 'Mobile app sync', 'Sales accelerator / sequences'] },
        { name: 'Dynamics 365 Customer Service', reasons: ['Case routing / queue not assigning', 'SLA timers not firing', 'Omnichannel / live chat', 'Knowledge article search', 'Entitlement configuration', 'Service console performance'] },
        { name: 'Dynamics 365 Field Service', reasons: ['Work order scheduling / resource booking', 'Mobile app offline sync', 'Inventory / product consumption', 'Agreement / booking setup', 'IoT alert integration', 'Custom workflow error'] },
        { name: 'Dynamics 365 Customer Insights / Marketing', reasons: ['Segment / audience not refreshing', 'Journey send failure', 'Data unification / identity resolution', 'Email deliverability / domain authentication', 'Connector / data source error', 'Consent / preference management'] },
        { name: 'Dynamics 365 Human Resources', reasons: ['Employee onboarding workflow', 'Leave / absence balance error', 'Position management', 'Payroll integration', 'Employee self-service access', 'Benefits enrolment issue'] },
        { name: 'Dynamics 365 Project Operations', reasons: ['Project billing / invoice generation', 'Resource scheduling', 'Time & expense approval', 'Project budget / cost tracking', 'Integration with Finance', 'Project contract / funding setup'] },
        { name: 'Dynamics 365 Commerce', reasons: ['POS sign-in / offline mode', 'Channel database / catalog publish', 'Payment connector failure', 'Store replenishment', 'E-commerce price / promotion not applied', 'Commerce Scale Unit (CSU) health'] },
        { name: 'Lifecycle Services (LCS) / environments', reasons: ['Environment deployment failure', 'Environment refresh / copy', 'Hotfix / platform update install', 'Environment performance / unhealthy state', 'Access to LCS project', 'Database backup / restore request', 'Monitoring & diagnostics'] }
      ]
    },
    {
      id: 'power',
      name: 'Power Platform',
      products: [
        { name: 'Power Automate', reasons: ['Flow failing / run errors', 'Connector authentication expired', 'Throttling / API limits', 'Desktop flow (RPA) machine issue', 'Approval flow not sending', 'Premium connector licensing', 'Solution import / ALM issue', 'Trigger not firing'] },
        { name: 'Power Apps', reasons: ['App performance / delegation warning', 'Canvas app data source connection', 'Model-driven app form loading', 'Solution deployment / ALM', 'Sharing / app permissions', 'Component library issue'] },
        { name: 'Power BI', reasons: ['Dataset refresh failing', 'Gateway connection / data source', 'Row-level security not applied', 'Report performance / DAX', 'Capacity / Premium workspace', 'Embedding / token error', 'Sharing / app audience access'] },
        { name: 'Dataverse', reasons: ['Storage capacity exceeded', 'Table / column provisioning failure', 'Plug-in / business rule error', 'Environment lookup / relationship issue', 'Performance / API request limits', 'Environment backup / restore'] },
        { name: 'Copilot Studio', reasons: ['Bot not answering / topic fallback', 'Generative answers grounding', 'Channel integration (Teams / web)', 'Authentication for custom connector', 'Publishing / solution error', 'Capacity / message quota'] },
        { name: 'Power Pages', reasons: ['Site not loading / 404', 'Table permissions access denied', 'Custom domain / SSL', 'Web API configuration', 'Site performance', 'Portal migration to Power Pages'] },
        { name: 'Environments / Admin center / DLP', reasons: ['Environment creation failure', 'DLP policy blocking connector', 'Capacity / storage allocation', 'Managed environment configuration', 'Admin role / tenant access', 'Environment region move'] }
      ]
    },
    {
      id: 'security',
      name: 'Security, Identity & Compliance',
      products: [
        { name: 'Microsoft Entra ID', reasons: ['Conditional Access policy', 'Sign-in failures / error codes (AADSTS)', 'MFA registration / method issue', 'Enterprise app SSO configuration', 'User provisioning (SCIM) error', 'Group-based licensing / dynamic groups', 'Password writeback / self-service reset', 'Risky sign-in / identity protection'] },
        { name: 'Entra Connect / Cloud Sync', reasons: ['Sync errors / object not syncing', 'Password hash sync not working', 'Installation / upgrade of Entra Connect', 'Duplicate attribute / UPN conflict', 'Staging mode / failover server', 'Device writeback'] },
        { name: 'Microsoft Defender for Endpoint', reasons: ['Sensor onboarding failure', 'Device not reporting / inactive', 'Attack surface reduction rule blocking app', 'EDR alert investigation', 'Tamper protection issue', 'Automated investigation not remediating'] },
        { name: 'Microsoft Defender for Office 365', reasons: ['Safe Links blocking URL', 'Safe Attachments detonation delay', 'Anti-phishing policy tuning', 'Quarantine release request', 'Threat Explorer investigation', 'Impersonation protection'] },
        { name: 'Microsoft Defender for Cloud', reasons: ['Secure score recommendation', 'Regulatory compliance dashboard', 'Defender plan enablement', 'Agentless scanning not working', 'Vulnerability assessment findings', 'Just-in-time VM access'] },
        { name: 'Microsoft Sentinel', reasons: ['Data connector not ingesting', 'Analytics rule not triggering', 'Playbook (Logic App) failure', 'Workbook / dashboard error', 'Cost / ingestion tier question', 'Threat hunting query help', 'UEBA / entity behaviour'] },
        { name: 'Microsoft Purview (compliance, DLP, eDiscovery)', reasons: ['DLP policy false positive', 'eDiscovery hold / search export', 'Sensitivity label not applying', 'Retention policy conflict', 'Insider risk alert', 'Audit log retention'] },
        { name: 'Privileged Identity Management', reasons: ['PIM activation request stuck', 'Eligible role assignment', 'Access review configuration', 'Emergency / break-glass account', 'PIM alert remediation', 'PIM role settings / approval workflow'] },
        { name: 'Entra External ID / B2B / B2C', reasons: ['B2B guest invitation / redemption failure', 'B2C user flow customisation', 'Custom policy (IEF) error', 'Social identity provider setup', 'Cross-tenant access settings', 'Token issuance / app registration'] }
      ]
    },
    {
      id: 'devtools',
      name: 'Developer Tools & Data',
      products: [
        { name: 'Visual Studio / .NET', reasons: ['Build failure / NuGet restore', 'Visual Studio license / activation', 'Debugger attach issue', '.NET upgrade assistant help', 'Azure SDK authentication in local dev', 'Installer / update error'] },
        { name: 'GitHub Enterprise', reasons: ['SAML SSO enforcement', 'Actions runner / workflow failure', 'Copilot seat assignment', 'Repository permissions / rulesets', 'Enterprise audit log export', 'GitHub Advanced Security alerts'] },
        { name: 'Microsoft Fabric', reasons: ['Capacity throttling / CU exhaustion', 'Lakehouse / Warehouse query error', 'Pipeline / dataflow refresh failure', 'OneLake shortcut access', 'Workspace / capacity assignment', 'Mirroring source connection'] },
        { name: 'Azure Data Factory / Synapse', reasons: ['Pipeline activity failure', 'Integration runtime offline', 'Linked service authentication', 'Mapping data flow performance', 'Synapse Spark pool issue', 'Git integration / ARM deployment'] },
        { name: 'Microsoft Graph API', reasons: ['Permission consent / admin consent', 'Throttling 429 responses', 'Delta query / change tracking', 'Batch request errors', 'Token / app registration error', 'Missing data in response'] },
        { name: 'SQL Server Integration / Reporting Services', reasons: ['SSIS package execution failure', 'SSIS catalog / deployment', 'SSRS report rendering error', 'Subscription / delivery failure', 'Data source credentials', 'Upgrade to Power BI Report Server'] }
      ]
    },
    {
      id: 'licensing',
      name: 'Licensing, Billing & Subscriptions',
      products: [
        { name: 'Microsoft 365 licensing', reasons: ['License recommendation / comparison', 'License assignment error', 'License removal / reclaim', 'Add-on license not appearing', 'Group-based licensing error', 'Unused licenses / true-up', 'E3 to E5 upgrade pricing'] },
        { name: 'Azure billing & invoices', reasons: ['Invoice discrepancy', 'Payment method / billing profile', 'Reserved instance purchase / exchange', 'Credit / prepayment balance', 'Billing account transfer', 'Tax exemption / VAT details'] },
        { name: 'CSP / NCE subscriptions', reasons: ['Subscription renewal / expiry', 'Subscription change (seat add / reduce)', 'Commitment / term change', 'Auto-renewal setting', 'Partner-of-record / GDAP access', 'Suspended subscription reactivation'] },
        { name: 'Dynamics 365 licensing', reasons: ['License type / user vs device', 'Attach / add-on license', 'License compliance audit', 'Production vs sandbox license', 'Read-only / team member license', 'License transfer between users'] },
        { name: 'Volume licensing / Software Assurance', reasons: ['Enrollment renewal', 'Software Assurance benefits', 'License key / MPSD download', 'Agreement migration (EA to MCA)', 'Compliance / true-forward', 'Enrollment true-up / reporting'] },
        { name: 'Windows / Server activation (KMS, MAK)', reasons: ['KMS host activation failure', 'MAK key activation', 'Activation after hardware change', 'Product key not accepted', 'License count / activation threshold', 'Activation server / KMS host migration'] }
      ]
    }
  ];

  function copy(list) {
    return list.slice(0);
  }

  function findCategory(id) {
    for (var i = 0; i < CATALOG.length; i++) {
      if (CATALOG[i].id === id) return CATALOG[i];
    }
    return null;
  }

  function findProduct(category, productName) {
    if (!category) return null;
    for (var i = 0; i < category.products.length; i++) {
      if (category.products[i].name === productName) return category.products[i];
    }
    return null;
  }

  Desk.CATALOG = CATALOG;

  Desk.catalog = {
    categories: function () {
      return CATALOG;
    },
    category: function (id) {
      return findCategory(id);
    },
    products: function (categoryId) {
      var cat = findCategory(categoryId);
      if (!cat) return [];
      var names = [];
      for (var i = 0; i < cat.products.length; i++) names.push(cat.products[i].name);
      return names;
    },
    reasons: function (categoryId, productName) {
      var prod = findProduct(findCategory(categoryId), productName);
      if (!prod) return [OTHER];
      return copy(prod.reasons).concat([OTHER]);
    }
  };
})();
