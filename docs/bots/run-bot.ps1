<#
.SYNOPSIS
  Runs one Cadence role bot with a local agent CLI (the "platform bot" way, see docs/bots.md).

.EXAMPLE
  .\run-bot.ps1 -Role sm -Project AM -Repo D:\Repo\army-men -Cli codex
  .\run-bot.ps1 -Role ba -Project AM -Repo D:\Repo\army-men -Cli claude -DryRun

  The CLI must already have the Cadence MCP server registered as "cadence" (docs/bots.md).
  Output goes to the console and to <repo of this script>\..\..\data\bot-logs\<project>-<role>-<date>.log.
#>
param(
  [Parameter(Mandatory)] [ValidateSet('po', 'ba', 'sm', 'bug-police', 'qc', 'tech-lead')] [string] $Role,
  [Parameter(Mandatory)] [ValidatePattern('^[A-Za-z][A-Za-z0-9]{1,9}$')] [string] $Project,
  [Parameter(Mandatory)] [string] $Repo,
  [ValidateSet('codex', 'claude', 'agy', 'cursor')] [string] $Cli = 'codex',
  [switch] $DryRun
)
$ErrorActionPreference = 'Stop'

$promptDir = Join-Path $PSScriptRoot 'prompts'
$key = $Project.ToUpperInvariant()
$prompt = ((Get-Content -Raw (Join-Path $promptDir '_common.md')) + "`n" + (Get-Content -Raw (Join-Path $promptDir "$Role.md"))) `
  -replace '\{\{PROJECT\}\}', $key

if ($DryRun) { $prompt; return }
if (-not (Test-Path (Join-Path $Repo '.git'))) { throw "$Repo is not a git repo" }

$logDir = Join-Path $PSScriptRoot '..\..\data\bot-logs'   # data/ is ignored by git
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("{0}-{1}-{2:yyyy-MM-dd}.log" -f $key, $Role, (Get-Date))

Push-Location $Repo
try {
  switch ($Cli) {
    'codex'  { codex exec --sandbox workspace-write $prompt 2>&1 | Tee-Object -FilePath $log -Append }
    'claude' { claude -p $prompt --allowedTools 'Bash,Edit,Read,Write,mcp__cadence' 2>&1 | Tee-Object -FilePath $log -Append }
    'agy'    { agy -p $prompt --dangerously-skip-permissions 2>&1 | Tee-Object -FilePath $log -Append }
    'cursor' { cursor-agent -p $prompt --force 2>&1 | Tee-Object -FilePath $log -Append }
  }
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
