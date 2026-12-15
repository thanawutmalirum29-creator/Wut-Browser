param(
  [Parameter(Mandatory=$true)][long]$WindowHandle,
  [Parameter(Mandatory=$true)][int]$OwnedProcessId,
  [Parameter(Mandatory=$true)][ValidateSet('key','text','click','capture')][string]$Action,
  [ValidateSet('Escape','F11','Backspace','ArrowLeft','ArrowRight','Tab','Enter','A')][string]$Key = 'Escape',
  [ValidateSet('none','control','shift')][string]$Modifier = 'none',
  [string]$Text = '',
  [double]$X = 0,
  [double]$Y = 0,
  [string]$OutputFile = ''
)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WutNativeTest {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MouseInput {
    public int dx, dy; public uint mouseData, flags, time; public UIntPtr extra;
  }
  [StructLayout(LayoutKind.Sequential)] public struct KeyInput {
    public ushort vk, scan; public uint flags, time; public UIntPtr extra;
  }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion {
    [FieldOffset(0)] public MouseInput mouse;
    [FieldOffset(0)] public KeyInput key;
  }
  [StructLayout(LayoutKind.Sequential)] public struct Input { public uint type; public InputUnion data; }
  [DllImport("user32.dll", SetLastError=true)] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", SetLastError=true)] public static extern bool IsWindow(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", SetLastError=true)] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool GetClientRect(IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint count, Input[] inputs, int size);
  public static uint Key(ushort key, ushort modifier) {
    int offset = modifier == 0 ? 0 : 1;
    var events = new Input[2 + 2 * offset];
    for (int i = 0; i < events.Length; i++) events[i].type = 1;
    if (offset == 1) {
      events[0].data.key.vk = events[3].data.key.vk = modifier;
      events[3].data.key.flags = 2;
    }
    events[offset].data.key.vk = events[offset + 1].data.key.vk = key;
    events[offset + 1].data.key.flags = 2;
    uint sent = SendInput((uint)events.Length, events, Marshal.SizeOf(typeof(Input)));
    if (sent > 0 && sent < (uint)events.Length) {
      // Release only keys whose down event this call inserted. Preserve the
      // failed count so cleanup can never turn partial input into acceptance.
      if (sent > (uint)offset && sent <= (uint)(offset + 1)) {
        var releaseKey = new Input[1]; releaseKey[0].type = 1;
        releaseKey[0].data.key.vk = key; releaseKey[0].data.key.flags = 2;
        SendInput(1, releaseKey, Marshal.SizeOf(typeof(Input)));
      }
      if (modifier != 0) {
        var releaseModifier = new Input[1]; releaseModifier[0].type = 1;
        releaseModifier[0].data.key.vk = modifier; releaseModifier[0].data.key.flags = 2;
        SendInput(1, releaseModifier, Marshal.SizeOf(typeof(Input)));
      }
    }
    return sent;
  }
  public static uint Text(string text) {
    var events = new Input[text.Length * 2];
    for (int i = 0; i < text.Length; i++) {
      events[2*i].type = events[2*i+1].type = 1;
      events[2*i].data.key.scan = events[2*i+1].data.key.scan = text[i];
      events[2*i].data.key.flags = 4;
      events[2*i+1].data.key.flags = 6;
    }
    return SendInput((uint)events.Length, events, Marshal.SizeOf(typeof(Input)));
  }
  public static uint Click() {
    var events = new Input[2];
    events[0].type = events[1].type = 0;
    events[0].data.mouse.flags = 2;
    events[1].data.mouse.flags = 4;
    return SendInput(2, events, Marshal.SizeOf(typeof(Input)));
  }
}
'@
[void][WutNativeTest]::SetProcessDPIAware()
$handle = [IntPtr]$WindowHandle
if (-not [WutNativeTest]::IsWindow($handle)) { throw 'Owned window does not exist' }
$actualProcessId = [uint32]0
[void][WutNativeTest]::GetWindowThreadProcessId($handle, [ref]$actualProcessId)
if ($actualProcessId -ne $OwnedProcessId) { throw 'Window is not owned by the expected Electron process' }
if ([WutNativeTest]::GetForegroundWindow() -ne $handle) { throw 'Owned Electron window is not foreground; refusing input/capture' }
$rect = New-Object WutNativeTest+Rect
$origin = New-Object WutNativeTest+Point
if (-not [WutNativeTest]::GetClientRect($handle,[ref]$rect) -or
    -not [WutNativeTest]::ClientToScreen($handle,[ref]$origin)) { throw 'Cannot resolve owned client coordinates' }
$width = $rect.right - $rect.left
$height = $rect.bottom - $rect.top
if ($width -le 0 -or $height -le 0) { throw 'Owned window has empty client bounds' }
$result = @{action=$Action; processId=$actualProcessId; foreground=$true; client=@{x=$origin.x;y=$origin.y;width=$width;height=$height}}
if ($Action -eq 'key' -or $Action -eq 'text' -or $Action -eq 'click') {
  foreach ($heldModifierKey in @(0x10,0x11,0x12,0x5B,0x5C)) {
    if (([WutNativeTest]::GetAsyncKeyState($heldModifierKey) -band 0x8000) -ne 0) {
      throw 'An external modifier is held; refusing to alter its state'
    }
  }
}
if ($Action -eq 'key') {
  $codes = @{Escape=0x1B;F11=0x7A;Backspace=0x08;ArrowLeft=0x25;ArrowRight=0x27;Tab=0x09;Enter=0x0D;A=0x41}
  $modifierCode = if ($Modifier -eq 'control') { 0x11 } elseif ($Modifier -eq 'shift') { 0x10 } else { 0 }
  $expected = if ($modifierCode -eq 0) { 2 } else { 4 }
  $sent = [WutNativeTest]::Key([ushort]$codes[$Key],[ushort]$modifierCode)
  if ($sent -ne $expected) { throw "SendInput accepted $sent of $expected key events" }
  $result.key = $Key; $result.modifier = $Modifier; $result.events = $sent
} elseif ($Action -eq 'text') {
  if (-not $Text -or $Text.Length -gt 256) { throw 'Native text requires 1 to 256 owned fixture code units' }
  $sent = [WutNativeTest]::Text($Text)
  $expected = 2 * $Text.Length
  if ($sent -ne $expected) { throw "SendInput accepted $sent of $expected Unicode events" }
  $result.events = $sent; $result.codeUnits = $Text.Length
} elseif ($Action -eq 'click') {
  if ([double]::IsNaN($X) -or [double]::IsNaN($Y) -or $X -lt 0 -or $X -ge 1 -or $Y -lt 0 -or $Y -ge 1) {
    throw 'Click must be inside the owned client area'
  }
  $px = $origin.x + [int][Math]::Floor($X * $width)
  $py = $origin.y + [int][Math]::Floor($Y * $height)
  if (-not [WutNativeTest]::SetCursorPos($px,$py)) { throw 'Cannot position owned test pointer' }
  $sent = [WutNativeTest]::Click()
  if ($sent -ne 2) { throw "SendInput accepted $sent of 2 pointer events" }
  $result.events=$sent; $result.point=@{x=$px;y=$py}
} else {
  if (-not $OutputFile -or (Test-Path -LiteralPath $OutputFile)) { throw 'Capture requires a fresh output file' }
  Add-Type -AssemblyName System.Drawing
  $bitmap = New-Object System.Drawing.Bitmap($width,$height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.CopyFromScreen($origin.x,$origin.y,0,0,$bitmap.Size)
    $bitmap.Save($OutputFile,[System.Drawing.Imaging.ImageFormat]::Png)
    $one=0; $two=0
    for ($cy=4; $cy -lt $height; $cy+=16) {
      for ($cx=4; $cx -lt $width; $cx+=16) {
        $pixel=$bitmap.GetPixel($cx,$cy)
        if ($pixel.R -eq 22 -and $pixel.G -eq 75 -and $pixel.B -eq 99) { $one++ }
        if ($pixel.R -eq 87 -and $pixel.G -eq 48 -and $pixel.B -eq 98) { $two++ }
      }
    }
    $result.fixtureColorSamples=@($one,$two)
    $result.file=[System.IO.Path]::GetFileName($OutputFile)
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
}
$result | ConvertTo-Json -Depth 5 -Compress
