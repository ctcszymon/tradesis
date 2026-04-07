[Setup]
AppId={{8A0C0ED8-3D9A-4F56-8A8F-1E72D9B0E311}
AppName=DeepView
AppVersion=0.1.0
AppPublisher=DeepView
DefaultDirName={autopf}\DeepView
DefaultGroupName=DeepView
DisableProgramGroupPage=yes
OutputDir=..\dist\installer
OutputBaseFilename=DeepView-Setup
Compression=lzma
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
SetupLogging=yes
UninstallDisplayIcon={app}\DeepView.exe
CloseApplications=force
ChangesAssociations=no
ChangesEnvironment=no

[Files]
Source: "..\dist\pyinstaller\DeepView\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Tasks]
Name: "desktopicon"; Description: "Utworz skrot na pulpicie"; Flags: unchecked

[Icons]
Name: "{autoprograms}\DeepView"; Filename: "{app}\DeepView.exe"
Name: "{autodesktop}\DeepView"; Filename: "{app}\DeepView.exe"; Tasks: desktopicon

[Dirs]
Name: "{localappdata}\DeepView"

[Run]
Filename: "{app}\DeepView.exe"; Description: "Uruchom DeepView"; Flags: nowait postinstall skipifsilent
