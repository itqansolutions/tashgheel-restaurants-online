' Starts the print agent itself with no window.
Option Explicit
Dim fso, sh, here, exe
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
exe = fso.BuildPath(here, "TashgheelPrintAgent.exe")
If Not fso.FileExists(exe) Then WScript.Quit 1
sh.CurrentDirectory = here
sh.Run """" & exe & """", 0, False
