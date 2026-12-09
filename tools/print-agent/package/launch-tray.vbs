' Starts the Tashgheel print agent tray with no window at all.
Option Explicit
Dim fso, sh, here, ps1, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
ps1 = fso.BuildPath(here, "TashgheelPrintTray.ps1")
If Not fso.FileExists(ps1) Then WScript.Quit 1
sh.CurrentDirectory = here
cmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """"
sh.Run cmd, 0, False
