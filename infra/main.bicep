// Northwind desk mockup: Static Web App (static files + managed Functions API) and the Blob Storage
// account that holds the one shared state document. Deploy with:
//   az deployment group create -g <rg> -f infra/main.bicep -p infra/main.parameters.json
targetScope = 'resourceGroup'

@description('Short prefix for resource names. Lowercase letters and digits only, 3-12 characters. Storage names get a suffix, so keep it short.')
@minLength(3)
@maxLength(12)
param namePrefix string

@description('Region for both resources. Storage works in most regions. Static Web Apps is only available in some regions: if the deployment reports a location error, pick another region.')
param location string = resourceGroup().location

@description('Static Web Apps pricing tier. Free is fine for the mockup. Standard unlocks custom Entra ID providers and more quota.')
@allowed([
  'Free'
  'Standard'
])
param sku string = 'Free'

@description('Blob container that holds state.json.')
param containerName string = 'desk'

@secure()
@description('Shared key for POST /api/mail/inbound (sent by the mail flow in the x-desk-key header). Empty means mail intake is disabled (HTTP 503). This template writes MAIL_INBOUND_KEY on every deployment, so a deployment that omits this parameter sets the key back to empty.')
param mailInboundKey string = ''

var uniqueSuffix = uniqueString(resourceGroup().id)
var storageAccountName = take('${toLower(namePrefix)}st${uniqueSuffix}', 24)
var staticWebAppName = '${toLower(namePrefix)}-swa-${uniqueSuffix}'

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageAccountName
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
    accessTier: 'Hot'
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  name: 'default'
  parent: storage
}

resource stateContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  name: containerName
  parent: blobService
  properties: {
    publicAccess: 'None'
  }
}

// Not linked to a repository: content is pushed with the deployment token (see docs/DEPLOY.md).
resource staticWebApp 'Microsoft.Web/staticSites@2025-03-01' = {
  name: staticWebAppName
  location: location
  sku: {
    name: sku
    tier: sku
  }
  properties: {}
}

// App settings for the managed Functions API. The connection string is built at deploy time
// from the storage key and is never written to outputs.
resource staticWebAppSettings 'Microsoft.Web/staticSites/config@2025-03-01' = {
  name: 'appsettings'
  parent: staticWebApp
  properties: {
    STATE_STORAGE: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
    STATE_CONTAINER: containerName
    MAIL_INBOUND_KEY: mailInboundKey
  }
}

output staticWebAppName string = staticWebApp.name
output staticWebAppHostname string = staticWebApp.properties.defaultHostname
