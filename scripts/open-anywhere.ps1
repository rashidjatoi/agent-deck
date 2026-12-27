# Adds "Open in Agent Deck" to File Explorer and a "deck" command, for this Windows user only.
# Undo with: powershell -ExecutionPolicy Bypass -File scripts\open-anywhere.ps1 -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$app = Split-Path $PSScriptRoot -Parent
$exe = Join-Path $app 'node_modules\electron\dist\electron.exe'
$cmdFile = Join-Path $env:USERPROFILE '.local\bin\deck.cmd'
$mark = 'rem Agent Deck launcher'
$keys = 'Directory\shell\AgentDeck', 'Directory\Background\shell\AgentDeck', 'Drive\shell\AgentDeck' | ForEach-Object { "HKCU:\Software\Classes\$_" }
$ours = (Test-Path $cmdFile) -and ((Get-Content $cmdFile -Raw) -match $mark)

if ($Remove) {
  foreach ($k in $keys) { if (Test-Path $k) { Remove-Item $k -Recurse } }
  if ($ours) { Remove-Item $cmdFile }
  'Removed.'
  return
}
if (-not (Test-Path $exe)) { throw 'Run npm install in the agent-deck folder first.' }
foreach ($k in $keys) {
  New-Item "$k\command" -Force | Out-Null
  Set-ItemProperty $k -Name '(Default)' -Value 'Open in Agent Deck'
  Set-ItemProperty $k -Name 'Icon' -Value (Join-Path $app 'icon.ico')
  # The final \. keeps drive roots and folder names that end in a space intact.
  Set-ItemProperty "$k\command" -Name '(Default)' -Value ('"{0}" "{1}" "%V\."' -f $exe, $app)
}
if ((Test-Path $cmdFile) -and -not $ours) { "Skipped the deck command: $cmdFile belongs to something else."; return }
New-Item -ItemType Directory -Force (Split-Path $cmdFile) | Out-Null
@"
@echo off
$mark
setlocal
set "T=%~1"
if "%T%"=="" set "T=%CD%"
start "" "$exe" "$app" "%T%\."
"@ | Out-File $cmdFile -Encoding ascii
'Added "Open in Agent Deck" to File Explorer, and the deck command.'
