Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")
RepoDir = FSO.GetParentFolderName(WScript.ScriptFullName)
LoopBat = RepoDir & "\scripts\watchdog_loop.bat"

' Run self-restarting FastAPI backend silently on port 8000
WshShell.Run "cmd /c """ & LoopBat & """ backend", 0, False

WScript.Sleep 2000

' Run self-restarting Vite frontend silently on port 5173
WshShell.Run "cmd /c """ & LoopBat & """ frontend", 0, False
