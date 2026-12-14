# Generate inactive n8n imports from the shared runner template. No secrets are needed.
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [ValidatePattern('\A[A-Za-z][A-Za-z0-9]{1,9}\z')] [string[]] $Project,
  [Parameter(Mandatory)] [ValidateNotNullOrEmpty()] [string] $SshCredentialId,
  [string] $SshCredentialName = 'Cadence Agent Worker',
  [string] $HeaderCredentialId,
  [string] $OutputDir = (Join-Path $PSScriptRoot '../../data/runner-bots')
)
$ErrorActionPreference = 'Stop'
$template = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'n8n-role-bots.json') -Raw -Encoding UTF8
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
foreach ($key in ($Project | ForEach-Object { $_.ToUpperInvariant() } | Sort-Object -Unique)) {
  $workflow = $template.Replace('PROJECT_KEY', $key) | ConvertFrom-Json
  $workflow.active = $false
  foreach ($node in $workflow.nodes) {
    if ($node.type -eq 'n8n-nodes-base.webhook' -and $HeaderCredentialId) {
      $node.credentials.httpHeaderAuth = @{ id = $HeaderCredentialId; name = 'Cadence Role Bots' }
    }
    if ($node.type -ne 'n8n-nodes-base.ssh') { continue }
    $node.credentials.sshPrivateKey = @{ id = $SshCredentialId; name = $SshCredentialName }
  }
  $file = Join-Path $OutputDir "cadence-role-bots-$key.json"
  [IO.File]::WriteAllText($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($file),
    ($workflow | ConvertTo-Json -Depth 30), [Text.UTF8Encoding]::new($false))
  Get-Item -LiteralPath $file
}
