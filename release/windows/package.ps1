param(
  [Parameter(Mandatory=$true)][string]$RuntimeDirectory,
  [string]$Output
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
if (!$Output) { $Output = Join-Path $project 'Pocket-Ledger-Windows-x64.zip' }
$Output = [IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $Output) { throw "Output already exists: $Output" }

$node = Join-Path $RuntimeDirectory 'node.exe'
$sums = Join-Path $RuntimeDirectory 'SHASUMS256.txt'
$license = Join-Path $RuntimeDirectory 'Node-LICENSE.txt'
$checksumLine = Select-String -LiteralPath $sums -Pattern '^([a-f0-9]{64})\s+win-x64/node\.exe$'
$expected = $checksumLine.Matches.Groups[1].Value
$actual = (Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash
if (!$expected -or $expected -ine $actual) { throw 'The Windows x64 Node executable does not match the release checksums.' }
$version = & $node --version
if ($LASTEXITCODE -ne 0 -or $version -ne 'v24.23.0') { throw 'Expected the Windows x64 Node.js v24.23.0 runtime.' }

$staging = Join-Path ([IO.Path]::GetTempPath()) ("pocket-ledger-stage-" + [Guid]::NewGuid())
$app = Join-Path $staging 'Pocket Ledger'
foreach ($directory in @('runtime','dist/server','dist/assets','scripts','drizzle/meta')) {
  New-Item -Path (Join-Path $app $directory) -ItemType Directory -Force | Out-Null
}

# Stage explicit release inputs. Never package an existing app folder.
$files = @(
  'package.json',
  'dist/server/index.js',
  'dist/assets/rive.js',
  'dist/assets/rive.wasm',
  'dist/assets/rive_fallback.wasm',
  'dist/assets/credit-card-icon.riv',
  'dist/assets/RiveRuntime-LICENSE.txt',
  'scripts/local-server.mjs',
  'scripts/read-screenshot.ps1',
  'scripts/read-screenshot-paddle.py',
  'scripts/requirements-ocr.txt',
  'drizzle/meta/_journal.json'
)
foreach ($file in $files) {
  Copy-Item -LiteralPath (Join-Path $project $file) -Destination (Join-Path $app $file)
}
$journal = Get-Content -LiteralPath (Join-Path $project 'drizzle/meta/_journal.json') -Raw | ConvertFrom-Json
foreach ($entry in $journal.entries) {
  if ($entry.tag -notmatch '^\d{4}_[a-z_]+$') { throw "Invalid migration tag: $($entry.tag)" }
  $file = "drizzle/$($entry.tag).sql"
  Copy-Item -LiteralPath (Join-Path $project $file) -Destination (Join-Path $app $file)
}
foreach ($file in @('start-local.cmd','START HERE.txt','THIRD-PARTY-NOTICES.txt')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $app
}
Copy-Item -LiteralPath $node -Destination (Join-Path $app 'runtime/node.exe')
Copy-Item -LiteralPath $license -Destination (Join-Path $app 'runtime/Node-LICENSE.txt')
[IO.Compression.ZipFile]::CreateFromDirectory($staging,$Output,[IO.Compression.CompressionLevel]::Optimal,$false)
Get-Item -LiteralPath $Output | Select-Object FullName,Length
