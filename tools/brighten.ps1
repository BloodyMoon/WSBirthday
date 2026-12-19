# Shadow lift: brighten dark areas only; highlights (sky, sea) barely change.
# RGB is scaled by the luminance gain so colours do not wash out.
# Usage: powershell -File tools/brighten.ps1 -In a.jpg -Out b.jpg [-Amount 0.5]   (Amount 0.1 = subtle ... 1 = strong)
param(
  [Parameter(Mandatory = $true)][string]$In,
  [Parameter(Mandatory = $true)][string]$Out,
  [double]$Amount = 0.5,
  [int]$Quality = 82
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public static class ShadowLift {
  public static void Apply(Bitmap bmp, double amount) {
    // luminance curve y = x + a*x*(1-x)^2*2.5 : strongest around 1/3 brightness, 0 and 1 unchanged
    double[] gain = new double[256];
    for (int i = 0; i < 256; i++) {
      double x = i / 255.0;
      double y = Math.Min(1.0, x + amount * x * (1 - x) * (1 - x) * 2.5);
      gain[i] = i == 0 ? 1.0 : y / x;
    }
    var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
    var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
    int bytes = Math.Abs(data.Stride) * bmp.Height;
    byte[] px = new byte[bytes];
    Marshal.Copy(data.Scan0, px, 0, bytes);
    for (int row = 0; row < bmp.Height; row++) {
      int o = row * data.Stride;
      for (int col = 0; col < bmp.Width; col++, o += 3) {
        int b = px[o], g = px[o + 1], r = px[o + 2];
        int l = (int)(0.299 * r + 0.587 * g + 0.114 * b + 0.5);
        double k = gain[Math.Min(255, l)];
        px[o] = (byte)Math.Min(255, b * k + 0.5);
        px[o + 1] = (byte)Math.Min(255, g * k + 0.5);
        px[o + 2] = (byte)Math.Min(255, r * k + 0.5);
      }
    }
    Marshal.Copy(px, 0, data.Scan0, bytes);
    bmp.UnlockBits(data);
  }
}
'@

$src = [System.Drawing.Image]::FromFile($In)
try {
  $bmp = New-Object System.Drawing.Bitmap $src.Width, $src.Height, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.DrawImage($src, 0, 0, $src.Width, $src.Height)
  $g.Dispose()
} finally {
  $src.Dispose()
}
[ShadowLift]::Apply($bmp, [Math]::Max(0.0, [Math]::Min(1.0, $Amount)))
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$Quality)
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
$bmp.Save($Out, $codec, $ep)
$bmp.Dispose()
