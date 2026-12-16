# Generate inactive n8n imports from the shared runner template. No secrets are needed.
# The PO, BA, SM and QC also run on a schedule (cron, in -Timezone or n8n's GENERIC_TIMEZONE);
# pass an empty string to drop one schedule, or -NoSchedule to drop them all.
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [ValidatePattern('\A[A-Za-z][A-Za-z0-9]{1,9}\z')] [string[]] $Project,
  [Parameter(Mandatory)] [ValidateNotNullOrEmpty()] [string] $SshCredentialId,
  [string] $SshCredentialName = 'Cadence Agent Worker',
  [string] $HeaderCredentialId,
  [string] $PoCron = '30 7 * * 1-5',
  [string] $BaCron = '0 9 * * 1-5',
  [string] $SmCron = '15 8-18 * * 1-5',
  [string] $QcCron = '0 18 * * 1-5',
  [string] $Timezone,
  [switch] $NoSchedule,
  [string] $OutputDir = (Join-Path $PSScriptRoot '../../data/runner-bots')
)
$ErrorActionPreference = 'Stop'
$template = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'n8n-role-bots.json') -Raw -Encoding UTF8
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
foreach ($key in ($Project | ForEach-Object { $_.ToUpperInvariant() } | Sort-Object -Unique)) {
  $workflow = $template.Replace('PROJECT_KEY', $key) | ConvertFrom-Json
  $workflow.active = $false
  if ($Timezone) { $workflow.settings | Add-Member -NotePropertyName timezone -NotePropertyValue $Timezone -Force }
  $crons = @{ 'PO schedule' = $PoCron; 'BA schedule' = $BaCron; 'SM schedule' = $SmCron; 'QC schedule' = $QcCron }
  $drop = @($workflow.nodes | Where-Object { $_.type -eq 'n8n-nodes-base.scheduleTrigger' -and ($NoSchedule -or -not $crons[$_.name]) } | ForEach-Object name)
  $workflow.nodes = @($workflow.nodes | Where-Object { $drop -notcontains $_.name })
  foreach ($name in $drop) { $workflow.connections.PSObject.Properties.Remove($name) }
  foreach ($node in $workflow.nodes) {
    if ($node.type -eq 'n8n-nodes-base.webhook' -and $HeaderCredentialId) {
      $node.credentials.httpHeaderAuth = @{ id = $HeaderCredentialId; name = 'Cadence Role Bots' }
    }
    if ($node.type -eq 'n8n-nodes-base.scheduleTrigger') {
      $node.parameters.rule.interval[0].expression = $crons[$node.name]
      continue
    }
    if ($node.type -ne 'n8n-nodes-base.ssh') { continue }
    $node.credentials.sshPrivateKey = @{ id = $SshCredentialId; name = $SshCredentialName }
  }
  $file = Join-Path $OutputDir "cadence-role-bots-$key.json"
  [IO.File]::WriteAllText($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($file),
    ($workflow | ConvertTo-Json -Depth 30), [Text.UTF8Encoding]::new($false))
  Get-Item -LiteralPath $file
}
