; Build in Inno Setup 6 on Windows from a reviewed checkout. An operator
; supplies a signed .wut bundle and pins the verification key separately.
[Setup]
AppId=WutBrowser.Agent
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
AppName=Wut Agent
AppVersion=0.2.0
DefaultDirName={localappdata}\WutAgent
PrivilegesRequired=lowest
OutputBaseFilename=WutAgent-0.2.0
Compression=lzma
UninstallDisplayName=Wut Agent
WizardStyle=modern

[Tasks]
Name: startup; Description: "Start the Wut agent when I sign in"; Flags: unchecked

[Files]
Source: "start-agent.mjs"; DestDir: "{app}"
Source: "agent-package.mjs"; DestDir: "{app}"
Source: "agent.cmd"; DestDir: "{app}"
Source: "agent.wut"; DestDir: "{app}"
Source: "agent.wut.sig"; DestDir: "{app}"

[Icons]
Name: "{userprograms}\Wut Agent"; Filename: "{app}\agent.cmd"
Name: "{userstartup}\Wut Agent"; Filename: "{app}\agent.cmd"; Tasks: startup

[Code]
function InitializeSetup(): Boolean;
var
  ResultCode: Integer;
begin
  Result := Exec(ExpandConstant('{commonpf64}\nodejs\node.exe'),
    '-e "const [a,b]=process.versions.node.split(''.'').map(Number);process.exit(a>22||a===22&&b>=12?0:1)"',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0);
  if not Result then MsgBox('Install Node.js 22.12 or later (64 bit) before continuing.', mbError, MB_OK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    if not Exec(ExpandConstant('{commonpf64}\nodejs\node.exe'),
      ExpandConstant('"{app}\agent-package.mjs" install "{app}\agent.wut" "{localappdata}\Wut\trusted-agent.pub" "{app}"'),
      '', SW_HIDE, ewWaitUntilTerminated, ResultCode) or (ResultCode <> 0) then
      RaiseException('Agent installation failed. Check the pinned key, package signature, version and npm access.');
  end;
end;
