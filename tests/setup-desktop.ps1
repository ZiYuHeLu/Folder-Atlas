param(
  [int]$Port = 19181,
  [string]$ObsidianExe = "$env:LOCALAPPDATA/Programs/Obsidian/Obsidian.exe",
  [switch]$IncludePerformance
)

$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$manifest = Get-Content -Raw (Join-Path $project 'manifest.json') | ConvertFrom-Json
if (!(Test-Path -LiteralPath $ObsidianExe)) { throw "Obsidian executable not found." }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw "Choose an unused port." }

$testHome = Join-Path $env:TEMP ("vault-branch-canvas-qa-" + [guid]::NewGuid())
$vault = Join-Path $testHome 'Vault'
$profile = Join-Path $testHome 'Profile'
$plugin = Join-Path $vault ('.obsidian/plugins/' + $manifest.id)
foreach ($path in @($profile, $plugin, "$vault/Computer Science/AI/Empty", "$vault/Computer Science/Software", "$vault/Outside")) {
  [IO.Directory]::CreateDirectory($path) | Out-Null
}
foreach ($file in @('main.js', 'manifest.json', 'styles.css')) {
  Copy-Item -LiteralPath (Join-Path $project $file) -Destination $plugin
}
$noteName = [string][char]0x7b14 + [string][char]0x8bb0 + ' 2.md'
[IO.File]::WriteAllText("$vault/Computer Science/AI/$noteName", "# AI")
[IO.File]::WriteAllText("$vault/Computer Science/Software/$noteName", "# Software")
[IO.File]::WriteAllText("$vault/Computer Science/Overview.md", "# Overview")
[IO.File]::WriteAllText("$vault/.obsidian/community-plugins.json", '["vault-branch-canvas"]')
[IO.File]::WriteAllText("$vault/.obsidian/app.json", '{}')
[IO.File]::WriteAllText("$vault/.obsidian/vault-branch-canvas-qa.marker", '')
if ($IncludePerformance) {
  foreach ($count in @(100,500,1000,5000)) {
    for ($i = 1; $i -lt $count; $i++) {
      if ($i % 20 -eq 1) {
        $group = "$vault/Perf $count/Group $i"
        [IO.Directory]::CreateDirectory($group) | Out-Null
      } else {
        [IO.File]::WriteAllText("$group/Note $i.md", '')
      }
    }
  }
}
$config = @{ vaults = @{ '4ee341566324ccbb' = @{ path = $vault; ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); open = $true } } }
[IO.File]::WriteAllText("$profile/obsidian.json", ($config | ConvertTo-Json -Depth 5))
$package = "$env:APPDATA/obsidian/obsidian-$($manifest.minAppVersion).asar"
if (Test-Path -LiteralPath $package) { Copy-Item -LiteralPath $package -Destination $profile }
$profileOption = '--user-data-dir="' + $profile + '"'
$process = Start-Process -FilePath $ObsidianExe -ArgumentList @($profileOption, "--remote-debugging-port=$Port",
  '--remote-debugging-address=127.0.0.1') -WindowStyle Hidden -PassThru
[pscustomobject]@{ ProcessId = $process.Id; DebugPort = $Port; Vault = $vault; Profile = $profile }
