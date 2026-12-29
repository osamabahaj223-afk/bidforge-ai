# BidForge AI on Windows (Docker Desktop): the .bat files in this folder call this script.
#
#   start             start BidForge (builds the images the first time) and open it in the browser
#   stop              stop BidForge; the database, uploads and settings are kept
#   status            show what is running, whether demo mode is on and the addresses to use
#   demo-on           turn the demo workspaces on (sample data, published demo password)
#   demo-off          turn them off; real workspaces keep working
#   create-workspace  create a real workspace and its first admin (prints a temporary password once)
#   share-on          let other computers on the local network open BidForge over HTTPS
#   share-off         stop sharing; BidForge is reachable from this PC only
#   backup            save the database, uploads and .env in one password-encrypted file
#
# Settings are kept in the .env file next to compose.yaml. Written for Windows PowerShell 5.1.
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('start', 'stop', 'status', 'demo-on', 'demo-off', 'create-workspace', 'share-on', 'share-off', 'backup')]
  [string]$Action,
  [string]$Root = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path $Root).Path
$EnvFile = Join-Path $Root '.env'
$LocalUrl = 'http://localhost:3000'
$LanPort = 8443
$CertInContainer = '/data/caddy/pki/authorities/local/root.crt'
$CertOnDisk = Join-Path $Root 'BidForge-network-certificate.crt'
Set-Location $Root

function Say([string]$Text, [string]$Color = 'Gray') { Write-Host $Text -ForegroundColor $Color }
function Step([string]$Text) { Write-Host ''; Write-Host $Text -ForegroundColor Cyan }
function Fail([string]$Text) { Write-Host ''; Write-Host $Text -ForegroundColor Red; exit 1 }

# ---------------------------------------------------------------- .env helpers

function Read-EnvLines {
  if (-not (Test-Path $EnvFile)) { return @() }
  return @(Get-Content -LiteralPath $EnvFile)
}

function Write-EnvLines([string[]]$Lines) {
  # UTF-8 without a byte-order mark: Docker Compose would read a BOM as part of the first name.
  $utf8 = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllLines($EnvFile, $Lines, $utf8)
}

function Get-EnvValue([string]$Name) {
  foreach ($line in Read-EnvLines) {
    if ($line -match "^\s*$([regex]::Escape($Name))\s*=(.*)$") { return $Matches[1].Trim().Trim('"') }
  }
  return $null
}

function Set-EnvValue([string]$Name, [string]$Value) {
  $out = New-Object System.Collections.Generic.List[string]
  $done = $false
  foreach ($line in Read-EnvLines) {
    if ($line -match "^\s*$([regex]::Escape($Name))\s*=") {
      if (-not $done) { $out.Add("$Name=$Value"); $done = $true }
    } else {
      $out.Add($line)
    }
  }
  if (-not $done) { $out.Add("$Name=$Value") }
  Write-EnvLines $out.ToArray()
}

function Remove-EnvValue([string]$Name) {
  $kept = @(Read-EnvLines | Where-Object { $_ -notmatch "^\s*$([regex]::Escape($Name))\s*=" })
  Write-EnvLines $kept
}

function Get-Profiles {
  $raw = Get-EnvValue 'COMPOSE_PROFILES'
  if (-not $raw) { return @() }
  return @($raw.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}

function Set-Profiles([string[]]$Profiles) {
  $list = @($Profiles | Where-Object { $_ } | Select-Object -Unique)
  if ($list.Count -eq 0) { Remove-EnvValue 'COMPOSE_PROFILES' } else { Set-EnvValue 'COMPOSE_PROFILES' ($list -join ',') }
}

# ---------------------------------------------------------------- this install's secrets

# Values that were published in the BidForge repository: never good enough to keep.
$PublishedSecrets = @(
  'local-only-session-secret-not-for-production-0001',
  'local-only-file-token-secret-not-for-production-01',
  'dev-only-session-secret-do-not-use-in-production-32bytes',
  'dev-only-file-token-secret-do-not-use-in-production-32b'
)

function New-Secret {
  $bytes = New-Object byte[] 48
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return ([Convert]::ToBase64String($bytes)).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Ensure-Secrets {
  # compose.yaml reads these from .env and will not start without them. Each PC makes its own once.
  $made = $false
  foreach ($name in @('SESSION_SECRET', 'FILE_TOKEN_SECRET', 'AI_KEY_ENCRYPTION_SECRET')) {
    $value = Get-EnvValue $name
    if (-not $value -or $value.Length -lt 32 -or ($PublishedSecrets -contains $value)) {
      Set-EnvValue $name (New-Secret)
      $made = $true
    }
  }
  if ($made) {
    Say 'Made new private keys for this PC and saved them in the .env file. Keep that file private.' 'Yellow'
    Say 'Everyone signs in again once. Saved AI keys and authenticator apps keep working.' 'Yellow'
  }
}

function Test-DemoOn { return (Get-EnvValue 'ENABLE_DEMO_MODE') -eq 'true' }
function Test-SharingOn { return (Get-Profiles) -contains 'lan' }

# ---------------------------------------------------------------- Docker helpers

function Invoke-Native([scriptblock]$Block) {
  # Windows PowerShell 5.1 turns every line a program writes to stderr into an error record once that
  # stream is redirected, and with $ErrorActionPreference = 'Stop' the first one ends the script.
  # Docker writes ordinary progress there ("Copying ...", "Container ... Started", warnings), so every
  # docker call runs through here with 'Continue' and is judged by its exit code alone.
  $saved = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $Block } finally { $ErrorActionPreference = $saved }
}

function Assert-Docker {
  Invoke-Native { & docker info *> $null }
  if ($LASTEXITCODE -ne 0) {
    Fail 'Docker Desktop is not running. Open Docker Desktop, wait until it says "Engine running", then try again.'
  }
}

function Invoke-Compose([string[]]$Arguments) {
  # Out-Host keeps Docker's output on screen and out of any function's return value.
  Invoke-Native { & docker compose @Arguments | Out-Host }
  if ($LASTEXITCODE -ne 0) { Fail "Docker could not finish 'docker compose $($Arguments -join ' ')'. The lines above say why." }
}

function Test-AppRunning {
  $id = Invoke-Native { & docker compose ps -q --status running app 2>$null }
  return [bool]$id
}

function Wait-ForApp {
  for ($i = 0; $i -lt 60; $i++) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "$LocalUrl/api/health"
      if ($r.StatusCode -eq 200) { return $true }
    } catch { }
    Start-Sleep -Seconds 3
  }
  return $false
}

function Get-RealWorkspaceCount {
  # Runs as the database superuser inside the postgres container; prints a number only.
  $out = Invoke-Native { & docker compose exec -T postgres psql -U postgres -d bidforge -tAc 'SELECT count(*) FROM tenants WHERE is_demo = false' 2>$null }
  if ($LASTEXITCODE -ne 0) { return -1 }
  $n = 0
  if ([int]::TryParse(("$out").Trim(), [ref]$n)) { return $n }
  return -1
}

function Get-LanAddress {
  # The IPv4 address of the network adapter that has a default gateway (Wi-Fi or Ethernet).
  try {
    $cfg = Get-NetIPConfiguration -ErrorAction Stop |
      Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } |
      Select-Object -First 1
    if ($cfg -and $cfg.IPv4Address) { return @($cfg.IPv4Address)[0].IPAddress }
  } catch { }
  return $null
}

function Test-IPv4([string]$Text) {
  if ($Text -notmatch '^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$') { return $false }
  foreach ($i in 1..4) { if ([int]$Matches[$i] -gt 255) { return $false } }
  return $true
}

function Show-Addresses {
  Say ''
  Say "On this PC:        $LocalUrl" 'Green'
  if (Test-SharingOn) {
    $ip = Get-EnvValue 'BIDFORGE_LAN_IP'
    Say "Other computers:   https://${ip}:$LanPort" 'Green'
    $now = Get-LanAddress
    if ($now -and $ip -and $now -ne $ip) {
      Say "This PC's network address is now $now, not $ip. Run SHARE-ON-NETWORK-ON again to update it." 'Yellow'
    }
  }
  if (Test-DemoOn) { Say 'Demo mode:         on (sample workspaces with a published password)' 'Yellow' }
  else { Say 'Demo mode:         off' }
}

function Restart-WithSettings {
  Step 'Applying the new setting (BidForge restarts; this takes about a minute)...'
  Invoke-Compose @('up', '-d', '--remove-orphans')
  if (-not (Wait-ForApp)) { Fail 'BidForge did not answer after the restart. Run CHECK-STATUS and send a screenshot.' }
}

# ---------------------------------------------------------------- actions

function Ensure-DemoSetting {
  # Demo mode is off unless .env turns it on. A PC that already ran BidForge before this change keeps
  # it on, so nobody loses the sample workspaces they were using; new installs start with it off.
  if ($null -ne (Get-EnvValue 'ENABLE_DEMO_MODE')) { return }
  $existing = Invoke-Native { & docker volume ls -q --filter 'name=bidforge-local_pgdata' 2>$null }
  if ($LASTEXITCODE -ne 0) { return }
  if ("$existing".Trim()) {
    Set-EnvValue 'ENABLE_DEMO_MODE' 'true'
    Say 'Demo mode stays on for this PC, as before. Run DEMO-MODE-OFF when real people use BidForge.' 'Yellow'
  } else {
    Set-EnvValue 'ENABLE_DEMO_MODE' 'false'
  }
}

function Do-Start {
  Assert-Docker
  Ensure-DemoSetting
  Step 'Step 1 of 2: starting BidForge. The first start can take 5 to 15 minutes.'
  Invoke-Compose @('up', '-d', '--build', '--remove-orphans')
  if (-not (Wait-ForApp)) { Fail 'BidForge did not answer at http://localhost:3000. Run CHECK-STATUS and send a screenshot.' }
  Step 'Step 2 of 2: opening BidForge in your browser.'
  Start-Process $LocalUrl
  Show-Addresses
  if (-not (Test-DemoOn) -and (Get-RealWorkspaceCount) -eq 0) {
    Say ''
    Say 'There is no workspace to sign in to yet. Run CREATE-WORKSPACE to make one for your company,' 'Yellow'
    Say 'or DEMO-MODE-ON to try the sample workspaces first.' 'Yellow'
  }
  Say ''
  Say 'Done. You can close this window; BidForge keeps running until you run STOP-BIDFORGE.' 'Green'
}

function Do-Stop {
  Assert-Docker
  Step 'Stopping BidForge. Your data and settings are kept.'
  Invoke-Compose @('--profile', 'lan', '--profile', 'antivirus', 'down')
  Say ''
  Say 'BidForge is stopped. Run START-BIDFORGE to start it again.' 'Green'
}

function Do-Status {
  Assert-Docker
  Step 'Parts of BidForge (app, postgres and clamav should say Up; migrate runs once and exits):'
  Invoke-Native { & docker compose --profile lan --profile antivirus ps -a --format 'table {{.Service}}\t{{.Status}}' | Out-Host }
  Show-Addresses
}

function Do-DemoOn {
  Assert-Docker
  if (Test-SharingOn) {
    Say 'Note: BidForge is shared on your network, so anyone there can sign in to the demo workspaces' 'Yellow'
    Say 'with the published demo password. They only hold sample data, never your real workspaces.' 'Yellow'
  }
  Set-EnvValue 'ENABLE_DEMO_MODE' 'true'
  if (Test-AppRunning) { Restart-WithSettings }
  Say ''
  Say 'Demo mode is on. The sample Riyadh and Jeddah workspaces can be signed in to again.' 'Green'
}

function Do-DemoOff {
  Assert-Docker
  Step 'Checking for a real (non-demo) workspace...'
  Invoke-Compose @('up', '-d', 'postgres')
  $count = Get-RealWorkspaceCount
  if ($count -eq 0) {
    Say ''
    Say 'You have no real workspace yet. With demo mode off, nobody could sign in.' 'Yellow'
    $answer = Read-Host 'Create one now? Type Y and press Enter (anything else cancels)'
    if ($answer -notmatch '^[Yy]') { Say 'Nothing changed. Demo mode is still on.'; return }
    if (-not (Do-CreateWorkspace)) { Say 'Nothing changed. Demo mode is still on.'; return }
  } elseif ($count -lt 0) {
    Say 'Could not check the database, so demo mode was left as it is. Run CHECK-STATUS and send a screenshot.' 'Yellow'
    return
  }
  Set-EnvValue 'ENABLE_DEMO_MODE' 'false'
  if (Test-AppRunning) { Restart-WithSettings }
  Say ''
  Say 'Demo mode is off. The demo accounts can no longer sign in; their sample data stays, hidden.' 'Green'
  Say 'Sign in with your real workspace admin account. DEMO-MODE-ON turns the demo back on.' 'Green'
}

function Read-Required([string]$Prompt, [string]$Pattern, [string]$Hint, [string]$Default = '') {
  while ($true) {
    $label = $Prompt
    if ($Default) { $label = "$Prompt [$Default]" }
    $v = (Read-Host $label).Trim()
    if (-not $v -and $Default) { $v = $Default }
    if ($v -and $v -match $Pattern) { return $v }
    Say "  $Hint" 'Yellow'
  }
}

function Do-CreateWorkspace {
  Assert-Docker
  Step 'Create a real workspace and its first admin. Press Ctrl+C to cancel.'
  $name = Read-Required 'Company name' '^[^"<>]{2,120}$' 'Use 2 to 120 characters, without " < or >.'
  $suggested = ($name.ToLower() -replace '[^a-z0-9]+', '-').Trim('-')
  if ($suggested.Length -gt 40) { $suggested = $suggested.Substring(0, 40).Trim('-') }
  if ($suggested.Length -lt 2) { $suggested = '' }
  $slug = Read-Required 'Short name (a-z, 0-9 and -)' '^[a-z0-9-]{2,40}$' 'Use 2 to 40 characters: lowercase letters, digits and hyphens.' $suggested
  $email = Read-Required 'Admin email address' '^[^\s@"]+@[^\s@"]+\.[^\s@"]+$' 'Enter a valid email address.'
  $adminName = Read-Required 'Admin full name' '^[^"<>]{2,120}$' 'Use 2 to 120 characters, without " < or >.'
  Say '  The margin floor is the lowest profit margin (in %) a bid may have before it needs an exception approval.'
  $margin = Read-Required 'Margin floor %' '^\d{1,2}(\.\d{1,2})?$' 'Enter a percentage such as 15 or 22.5.'

  Step 'Creating the workspace...'
  Invoke-Native {
    & docker compose run --rm --no-TTY migrate npx tsx scripts/create-tenant.ts `
      --name $name --slug $slug --admin-email $email --admin-name $adminName --margin-floor $margin | Out-Host
  }
  if ($LASTEXITCODE -ne 0) { Say 'The workspace was not created. The lines above say why.' 'Red'; return $false }
  Say ''
  Say 'Write down the temporary password shown above now: it is not shown again.' 'Yellow'
  Say 'Sign in with it, then change it under your account settings.' 'Yellow'
  return $true
}

function Do-ShareOn {
  Assert-Docker
  $detected = Get-LanAddress
  Step 'Share BidForge with other computers on your network (same Wi-Fi or office network).'
  if ($detected) { Say "This PC's network address looks like: $detected" }
  else { Say "Could not find this PC's network address by itself. Find it with the ipconfig command (IPv4 Address)." 'Yellow' }
  while ($true) {
    $prompt = 'Press Enter to use it, or type the address'
    if (-not $detected) { $prompt = 'Type this PC''s IPv4 address' }
    $typed = (Read-Host $prompt).Trim()
    $ip = $detected
    if ($typed) { $ip = $typed }
    if ($ip -and (Test-IPv4 $ip)) { break }
    Say '  Enter an address like 192.168.1.20.' 'Yellow'
  }

  if (Test-DemoOn) {
    Say ''
    Say 'Demo mode is on: anyone on your network could sign in to the demo workspaces with the published' 'Yellow'
    Say 'demo password. They hold sample data only, never your real workspaces. DEMO-MODE-OFF turns them off.' 'Yellow'
  }

  Set-EnvValue 'BIDFORGE_LAN_IP' $ip
  Set-EnvValue 'APP_BASE_URL' "https://${ip}:$LanPort"
  Set-EnvValue 'TRUSTED_PROXY_HOPS' '1'
  Set-Profiles (@(Get-Profiles) + 'lan')
  Restart-WithSettings

  Step 'Saving the network certificate...'
  $saved = $false
  for ($i = 0; $i -lt 20 -and -not $saved; $i++) {
    Invoke-Native { & docker compose cp "lan-proxy:$CertInContainer" $CertOnDisk *> $null }
    if ($LASTEXITCODE -eq 0 -and (Test-Path $CertOnDisk)) { $saved = $true } else { Start-Sleep -Seconds 2 }
  }

  Say ''
  Say "BidForge is shared. On another computer on the same network, open:  https://${ip}:$LanPort" 'Green'
  Say ''
  Say 'The first time, the browser warns that the connection is not private, because the certificate'
  Say 'comes from this PC and not from a public authority. Either:'
  Say '  - click Advanced, then Continue (the warning comes back on each new computer), or'
  if ($saved) {
    Say "  - copy $(Split-Path -Leaf $CertOnDisk) from this folder to the other computer, double-click it,"
    Say '    choose Install Certificate > Local Machine > Trusted Root Certification Authorities.'
  } else {
    Say '  - (the certificate file could not be saved; run SHARE-ON-NETWORK-ON again to retry)'
  }
  Say ''
  Say 'If the other computer cannot connect: on this PC, allow Docker Desktop through Windows Firewall'
  Say 'for Private networks, and make sure the network is set to Private, not Public.'
  Say 'This PC must stay on with BidForge running. SHARE-ON-NETWORK-OFF stops sharing.'
}

function Do-ShareOff {
  Assert-Docker
  Set-Profiles (@(Get-Profiles) | Where-Object { $_ -ne 'lan' })
  Remove-EnvValue 'BIDFORGE_LAN_IP'
  Remove-EnvValue 'TRUSTED_PROXY_HOPS'
  Set-EnvValue 'APP_BASE_URL' $LocalUrl
  Step 'Stopping the network entrance...'
  Invoke-Compose @('--profile', 'lan', 'rm', '--stop', '--force', 'lan-proxy')
  if (Test-AppRunning) { Restart-WithSettings }
  Say ''
  Say "Sharing is off. BidForge opens on this PC only, at $LocalUrl." 'Green'
}

function Read-BackupPassword {
  while ($true) {
    $first = Read-Host 'Choose a backup password (12 or more characters; you need it to restore)' -AsSecureString
    $second = Read-Host 'Type the same password again' -AsSecureString
    $a = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($first))
    $b = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($second))
    if ($a -ne $b) { Say '  The two passwords are different. Try again.' 'Yellow'; continue }
    if ($a.Length -lt 12) { Say '  Use at least 12 characters.' 'Yellow'; continue }
    return $a
  }
}

function Do-Backup {
  Assert-Docker
  if (-not (Test-AppRunning)) { Fail 'BidForge is not running. Run START-BIDFORGE first, then BACKUP-BIDFORGE.' }
  $defaultDir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'BidForge-backups'
  Say 'Backups hold every tender, quote and price. Save them on an external drive or a folder that is'
  Say 'copied off this PC, and keep the password somewhere safe: without it the backup cannot be opened.'
  $dest = Read-Host "Folder for the backup [$defaultDir]"
  if (-not "$dest".Trim()) { $dest = $defaultDir }
  $dest = "$dest".Trim()
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  $stamp = Get-Date -Format 'yyyyMMdd-HHmm'
  $work = Join-Path $dest ".bidforge-backup-work-$stamp"
  $final = Join-Path $dest "BidForge-backup-$stamp.bfbak"
  $secret = Read-BackupPassword
  New-Item -ItemType Directory -Force -Path $work | Out-Null
  try {
    Step 'Step 1 of 4: copying the database.'
    Invoke-Native { & docker compose exec -T postgres sh -c 'pg_dump -U postgres -d bidforge -Fc -f /tmp/bidforge.dump' | Out-Host }
    if ($LASTEXITCODE -ne 0) { Fail 'The database copy failed. The lines above say why.' }
    Invoke-Native { & docker compose cp postgres:/tmp/bidforge.dump (Join-Path $work 'bidforge.dump') *> $null }
    if ($LASTEXITCODE -ne 0) { Fail 'The database copy could not be saved to the backup folder.' }
    Invoke-Native { & docker compose exec -T postgres rm -f /tmp/bidforge.dump *> $null }

    Step 'Step 2 of 4: copying uploaded files and exports.'
    Invoke-Native { & docker compose run --rm --no-deps -T -v "${work}:/backup" --entrypoint tar app -C /data -czf /backup/storage.tgz storage | Out-Host }
    if ($LASTEXITCODE -ne 0) { Fail 'The uploaded files could not be copied.' }
    # The keys in .env open saved AI keys and authenticator apps after a restore, so they travel with it.
    Copy-Item -LiteralPath $EnvFile -Destination (Join-Path $work 'env.txt')

    Step 'Step 3 of 4: packing and encrypting.'
    Compress-Archive -Path (Join-Path $work 'bidforge.dump'), (Join-Path $work 'storage.tgz'), (Join-Path $work 'env.txt') -DestinationPath (Join-Path $work 'bundle.zip') -Force
    $env:BACKUP_PASSWORD = $secret
    Invoke-Native { & docker compose run --rm --no-deps -T -e BACKUP_PASSWORD -v "${work}:/backup" --entrypoint node migrate scripts/backup-crypto.mjs encrypt /backup/bundle.zip /backup/bundle.bfbak | Out-Host }
    if ($LASTEXITCODE -ne 0) { Fail 'Encrypting the backup failed. The lines above say why. Nothing was saved.' }

    Step 'Step 4 of 4: checking that the password opens the backup.'
    Invoke-Native { & docker compose run --rm --no-deps -T -e BACKUP_PASSWORD -v "${work}:/backup" --entrypoint node migrate scripts/backup-crypto.mjs verify /backup/bundle.bfbak | Out-Host }
    if ($LASTEXITCODE -ne 0) { Fail 'The new backup did not pass its check. Nothing was saved; run BACKUP-BIDFORGE again.' }
    Move-Item -LiteralPath (Join-Path $work 'bundle.bfbak') -Destination $final
  } finally {
    Remove-Item Env:\BACKUP_PASSWORD -ErrorAction SilentlyContinue
    # Only this run's own work folder, which holds unencrypted copies, is removed.
    if ($work -and (Split-Path -Leaf $work) -like '.bidforge-backup-work-*' -and (Test-Path -LiteralPath $work)) {
      Remove-Item -LiteralPath $work -Recurse -Force
    }
  }
  Say ''
  Say "Done. The encrypted backup is $final" 'Green'
  Say 'Copy it off this PC (an external drive or another location). RUNBOOKS/backup-restore.md says how to restore it.' 'Green'
}

Ensure-Secrets

switch ($Action) {
  'start' { Do-Start }
  'stop' { Do-Stop }
  'status' { Do-Status }
  'demo-on' { Do-DemoOn }
  'demo-off' { Do-DemoOff }
  'create-workspace' { [void](Do-CreateWorkspace) }
  'share-on' { Do-ShareOn }
  'share-off' { Do-ShareOff }
  'backup' { Do-Backup }
}
