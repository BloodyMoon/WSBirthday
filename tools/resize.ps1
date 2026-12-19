# Resize + re-encode photos to JPEG (keeps folder structure, fixes EXIF rotation, strips metadata such as GPS).
# Usage: powershell -File tools/resize.ps1 -In private/photos -Out private/.build/photos
# JPG/PNG/BMP/GIF  -> System.Drawing
# HEIC/HEIF/DNG    -> Windows WIC via WinRT (uses whatever HEIC decoder is registered on this PC; nothing is installed)
param(
  [Parameter(Mandatory = $true)][string]$In,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$Max = 1400,
  [int]$Quality = 82
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$Quality)
$exts = @('.jpg', '.jpeg', '.png', '.bmp', '.gif')
$winrtExts = @('.heic', '.heif', '.dng')
$root = (Resolve-Path -LiteralPath $In).Path.TrimEnd('\')

# ---------- WinRT helpers ----------
$script:winrtReady = $false
function Init-WinRT {
  if ($script:winrtReady) { return }
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapEncoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
  $ms = [System.WindowsRuntimeSystemExtensions].GetMethods()
  $script:asTaskOp = ($ms | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  $script:asTaskAct = ($ms | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
  # Registered WIC decoders whose name mentions HEIC/HEIF (e.g. CopyTrans). Tried first, then the system default.
  $script:heicIds = @()
  $cat = 'HKLM:\SOFTWARE\Classes\CLSID\{7ED96837-96F0-4812-B211-F13C24117ED3}\Instance'
  if (Test-Path $cat) {
    Get-ChildItem $cat | ForEach-Object {
      $p = Get-ItemProperty $_.PSPath
      if ($p.FriendlyName -match 'hei[cf]') { $script:heicIds += [guid]$p.CLSID }
    }
  }
  $script:winrtReady = $true
}
function Await($op, [Type]$t) { $task = $script:asTaskOp.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
function AwaitAction($op) { $task = $script:asTaskAct.Invoke($null, @($op)); $task.Wait(-1) | Out-Null }

function Convert-WinRT([string]$src, [string]$dst) {
  Init-WinRT
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($src)) ([Windows.Storage.StorageFile])
  $sb = $null; $stream = $null
  foreach ($id in (@($script:heicIds) + @('default'))) {
    try {
      $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
      if ($id -is [guid]) { $d = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($id, $stream)) ([Windows.Graphics.Imaging.BitmapDecoder]) }
      else { $d = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder]) }
      $t = New-Object Windows.Graphics.Imaging.BitmapTransform
      $s = [Math]::Min(1.0, $Max / [Math]::Max($d.PixelWidth, $d.PixelHeight))
      $t.ScaledWidth = [uint32][Math]::Round($d.PixelWidth * $s)
      $t.ScaledHeight = [uint32][Math]::Round($d.PixelHeight * $s)
      $t.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
      # DNG: the RAW decoder leaves pixels unrotated and reading System.Photo.Orientation fails on it,
      # so let WIC apply the file's orientation itself (RespectExifOrientation below).
      # HEIC: the decoder already returns upright pixels.
      # Some decoders (e.g. CopyTrans) ignore EXIF orientation, so read it ourselves and rotate manually.
      $isRaw = [IO.Path]::GetExtension($src).ToLower() -eq '.dng'
      $o = 1
      if (-not $isRaw) { try {
        $props = Await ($d.BitmapProperties.GetPropertiesAsync([string[]]@('System.Photo.Orientation'))) ([Windows.Graphics.Imaging.BitmapPropertySet])
        if ($props.ContainsKey('System.Photo.Orientation')) { $o = [int]$props['System.Photo.Orientation'].Value }
      } catch {} }
      $mode = if ($isRaw) { [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation } else { [Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation }
      $R = [Windows.Graphics.Imaging.BitmapRotation]; $F = [Windows.Graphics.Imaging.BitmapFlip]
      switch ($o) {
        2 { $t.Flip = $F::Horizontal }
        3 { $t.Rotation = $R::Clockwise180Degrees }
        4 { $t.Flip = $F::Vertical }
        5 { $t.Flip = $F::Horizontal; $t.Rotation = $R::Clockwise270Degrees }
        6 { $t.Rotation = $R::Clockwise90Degrees }
        7 { $t.Flip = $F::Horizontal; $t.Rotation = $R::Clockwise90Degrees }
        8 { $t.Rotation = $R::Clockwise270Degrees }
      }
      $sb = Await ($d.GetSoftwareBitmapAsync(
          [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore, $t,
          $mode,
          [Windows.Graphics.Imaging.ColorManagementMode]::ColorManageToSRgb)) ([Windows.Graphics.Imaging.SoftwareBitmap])
      break
    } catch {
      $sb = $null
    } finally {
      if ($stream) { $stream.Dispose(); $stream = $null }
    }
  }
  if (-not $sb) { throw 'no working decoder on this PC' }

  $fs = [System.IO.File]::Open($dst, [System.IO.FileMode]::Create)
  try {
    $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
    $kvT = [System.Collections.Generic.KeyValuePair[string, Windows.Graphics.Imaging.BitmapTypedValue]]
    $opts = New-Object 'System.Collections.Generic.List[System.Collections.Generic.KeyValuePair[string,Windows.Graphics.Imaging.BitmapTypedValue]]'
    $q = New-Object Windows.Graphics.Imaging.BitmapTypedValue ([single]($Quality / 100.0)), ([Windows.Foundation.PropertyType]::Single)
    $opts.Add((New-Object $kvT 'ImageQuality', $q))
    $enc = Await ([Windows.Graphics.Imaging.BitmapEncoder]::CreateAsync([Windows.Graphics.Imaging.BitmapEncoder]::JpegEncoderId, $ras, $opts)) ([Windows.Graphics.Imaging.BitmapEncoder])
    $enc.SetSoftwareBitmap($sb)
    AwaitAction ($enc.FlushAsync())
  } finally {
    $fs.Dispose()
  }
}

# ---------- main ----------
Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object { ($exts + $winrtExts) -contains $_.Extension.ToLower() } | ForEach-Object {
  $rel = $_.FullName.Substring($root.Length).TrimStart('\')
  $dst = Join-Path $Out ([IO.Path]::ChangeExtension($rel, '.jpg'))
  if ((Test-Path -LiteralPath $dst) -and ((Get-Item -LiteralPath $dst).LastWriteTime -ge $_.LastWriteTime)) { return }
  New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null

  if ($winrtExts -contains $_.Extension.ToLower()) {
    try { Convert-WinRT $_.FullName $dst; Write-Host "  converted: $rel" }
    catch {
      if (Test-Path -LiteralPath $dst) { Remove-Item -LiteralPath $dst -Force }
      Write-Host "  FAILED: $rel  ($($_.Exception.Message))"
    }
    return
  }

  $img = [System.Drawing.Image]::FromFile($_.FullName)
  try {
    if ($img.PropertyIdList -contains 0x0112) {
      switch ([int]$img.GetPropertyItem(0x0112).Value[0]) {
        3 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipNone) }
        6 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone) }
        8 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipNone) }
      }
    }
    $s = [Math]::Min(1.0, $Max / [Math]::Max($img.Width, $img.Height))
    $w = [int]($img.Width * $s); $h = [int]($img.Height * $s)
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear([System.Drawing.Color]::White)
    $g.DrawImage($img, 0, 0, $w, $h)
    $g.Dispose()
    $bmp.Save($dst, $codec, $ep)
    $bmp.Dispose()
    Write-Host "  resized: $rel"
  } finally {
    $img.Dispose()
  }
}
