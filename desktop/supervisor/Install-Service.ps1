# Run once as an administrator from a managed installation under Program Files.
param(
  [Parameter(Mandatory=$true)] [string]$Application,
  [Parameter(Mandatory=$true)] [string]$UserData,
  [switch]$Remove
)
$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath $Application).Path
$base = Split-Path -Parent $exe
$supervisor = Join-Path $base 'resources\app\supervisor'
$state = Join-Path (Resolve-Path -LiteralPath $UserData).Path 'supervisor'
$flag = Join-Path $state 'managed-service'
$service = Join-Path $base 'WutSupervisor.exe'
if (!$base.StartsWith($env:ProgramFiles + '\', [StringComparison]::OrdinalIgnoreCase) -or
    $supervisor -ne $PSScriptRoot -or (Get-AuthenticodeSignature $exe).Status -ne 'Valid') {
  throw 'A signed administrator-owned machine installation is required.'
}
if ($Remove) {
  Stop-Service WutSupervisor
  sc.exe delete WutSupervisor
  if ($LASTEXITCODE) { throw 'Could not delete WutSupervisor' }
  Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $service -Force
  exit
}
if (Get-Service WutSupervisor -ErrorAction SilentlyContinue) { throw 'Service already exists.' }
if (!(Test-Path -LiteralPath $state -PathType Container) -or
    (Get-Item -LiteralPath $state).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
  throw 'Open Wut once and supply its existing local application data directory.'
}
$csc = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc '/target:exe' '/reference:System.ServiceProcess.dll' "/out:$service" (Join-Path $supervisor 'WindowsService.cs')
if ($LASTEXITCODE) { throw 'Could not compile the Windows Service adapter.' }
$command = '"{0}" "{1}" "{2}"' -f $service, $exe, $state
New-Service -Name WutSupervisor -BinaryPathName $command -StartupType Automatic
try {
  sc.exe config WutSupervisor obj= 'NT AUTHORITY\LocalService'
  if ($LASTEXITCODE) { throw 'Cannot set restricted service account.' }
  sc.exe sidtype WutSupervisor unrestricted
  if ($LASTEXITCODE) { throw 'Cannot assign service identity.' }
  icacls.exe $state /grant 'NT SERVICE\WutSupervisor:(OI)(CI)M'
  if ($LASTEXITCODE) { throw 'Cannot grant access to supervisor state.' }
  New-Item -ItemType File -Path $flag -Force | Out-Null
  Start-Service WutSupervisor
} catch {
  sc.exe delete WutSupervisor
  Remove-Item -LiteralPath $flag -ErrorAction SilentlyContinue
  throw
}
