# Portal thumbnails (512x384, 512x512, 512x340 JPG) for each game, taken with headless Edge
# from tools/thumb.html. Needs the site served on http://localhost:8765.
# Usage: powershell -File tools/make_thumbs.ps1 OUT_DIR [game ...]
param([Parameter(Mandatory = $true)][string]$Out, [string[]]$Games)

Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$meta = Get-Content (Join-Path $root "tools\portal-meta.json") -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $Games) { $Games = $meta.PSObject.Properties.Name }
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$prof = Join-Path $env:TEMP "pz-edge-thumb"
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 90L

foreach ($g in $Games) {
  $title = [uri]::EscapeDataString($meta.$g.name)
  $sizes = @("512x384", "512x512", "512x340")
  $procs = foreach ($s in $sizes) {
    $w, $h = $s.Split("x")
    $png = Join-Path $Out "$g-$s.png"
    $url = "http://localhost:8765/tools/thumb.html?g=../games/$g&t=$title"
    Start-Process -FilePath $edge -PassThru -WindowStyle Hidden -ArgumentList @(
      "--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars",
      "--mute-audio", "--user-data-dir=$prof-$s", "--window-size=$w,$h", "--virtual-time-budget=9000",
      "--screenshot=$png", $url)
  }
  foreach ($p in $procs) { $p.WaitForExit(60000) | Out-Null }
  foreach ($s in $sizes) {
    $png = Join-Path $Out "$g-$s.png"
    if (Test-Path $png) {
      $img = [System.Drawing.Image]::FromFile($png)
      $img.Save([IO.Path]::ChangeExtension($png, ".jpg"), $codec, $ep)
      $img.Dispose()
      Remove-Item $png
    } else { Write-Output "MISSING $g $s" }
  }
  Write-Output "done $g"
}
