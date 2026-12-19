$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -LiteralPath (Join-Path $root 'orca-plugin.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid version' }
$dist = Join-Path $root '.orca\dist'
$stage = Join-Path $dist "ChatMark-$version"
foreach ($folder in @($stage,(Join-Path $stage 'panel'),(Join-Path $stage 'src'),(Join-Path $stage 'assets'))) {
  [IO.Directory]::CreateDirectory($folder) | Out-Null
}
$files = @('orca-plugin.json','README.md','THIRD-PARTY-NOTICES.txt','package.json',
  'LICENSE','assets\icon.png','assets\cover.png','assets\views.png',
  'src\worker.mjs','src\cli.mjs','panel\index.html','panel\app.js','panel\style.css',
  'panel\clipboard.js','panel\reading.js','panel\ui.js','panel\storage.js','panel\source.js','panel\model.js')
foreach ($file in $files) {
  Copy-Item -LiteralPath (Join-Path $root $file) -Destination (Join-Path $stage $file) -Force
}
if (@(Get-ChildItem -LiteralPath $stage -File -Recurse -Force).Count -ne $files.Count) { throw 'Unexpected files in stage' }
$zip = Join-Path $dist "ChatMark-$version.zip"
Compress-Archive -LiteralPath $stage -DestinationPath $zip -Force
Write-Output $stage
Write-Output $zip
