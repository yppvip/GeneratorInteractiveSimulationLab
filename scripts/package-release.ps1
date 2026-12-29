param(
    [Parameter(Mandatory)]
    [string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$name = "GIS-Lab-$version-windows-x64"
$destination = [IO.Path]::GetFullPath($OutputDirectory)
$archive = Join-Path $destination "$name.zip"
if (Test-Path -LiteralPath $archive) { throw "发行包已存在，请选择新的输出目录。$archive" }

$dist = Join-Path $root 'dist'
$index = Join-Path $dist 'index.html'
$assets = Join-Path $dist 'assets'
if (!(Test-Path -LiteralPath $index -PathType Leaf) -or !(Test-Path -LiteralPath $assets -PathType Container)) {
    throw '请先运行 pnpm.cmd build 生成完整 dist。'
}
$files = Get-ChildItem -LiteralPath $assets -File -Recurse
if (!$files -or !($files.Name -like 'simulation.worker-*.js')) { throw '缺少仿真 Worker 或静态资源。' }

$temporaryRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path
$stage = Join-Path $temporaryRoot ("GIS Lab " + [guid]::NewGuid())
$package = Join-Path $stage 'GIS Lab'
try {
    [void][IO.Directory]::CreateDirectory((Join-Path $package 'scripts'))
    [void][IO.Directory]::CreateDirectory((Join-Path $package 'dist'))
    Copy-Item -LiteralPath $index -Destination (Join-Path $package 'dist')
    Copy-Item -LiteralPath $assets -Destination (Join-Path $package 'dist') -Recurse
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'serve-static.mjs') -Destination (Join-Path $package 'scripts')
    $readme = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'RELEASE.md') -Encoding UTF8 -Raw
    $readme.Replace('@VERSION@', $version) | Set-Content -LiteralPath (Join-Path $package 'README.md') -Encoding UTF8 -NoNewline
    $manifest = Get-ChildItem -LiteralPath $package -Recurse -File | Sort-Object FullName | ForEach-Object {
        $relative = $_.FullName.Substring($package.Length + 1).Replace('\', '/')
        $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $relative"
    }
    $manifest | Set-Content -LiteralPath (Join-Path $package 'SHA256SUMS.txt') -Encoding ascii
    [void][IO.Directory]::CreateDirectory($destination)
    $zip = Join-Path $stage "$name.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($package, $zip, [IO.Compression.CompressionLevel]::Optimal, $true)
    [IO.File]::Move($zip, $archive)
    Get-FileHash -LiteralPath $archive -Algorithm SHA256
} finally {
    if ((Test-Path -LiteralPath $stage) -and (Split-Path -Parent (Resolve-Path -LiteralPath $stage).Path) -eq $temporaryRoot) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
