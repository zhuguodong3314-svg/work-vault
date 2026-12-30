' Work Vault Silent Launcher (Portable, Zero Console Window)
' Dynamically resolves paths from script location; checks 127.0.0.1:3789 bypassing proxy.
Option Explicit

Dim shell, fso, scriptDir, nodeExe, localNode, serverJs, healthUrl, appUrl, i
Set shell = CreateObject("WScript.Shell")
Set fso   = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
serverJs  = fso.BuildPath(scriptDir, "web-ui.mjs")
localNode = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe")
If fso.FileExists(localNode) Then
  nodeExe = localNode
Else
  nodeExe = "node.exe"
End If

healthUrl = "http://127.0.0.1:3789/api/v1/health"
appUrl    = "http://127.0.0.1:3789"

Function IsVaultAlive(url)
  IsVaultAlive = False
  On Error Resume Next
  Dim http, st
  Set http = CreateObject("WinHttp.WinHttpRequest.5.1")
  http.SetProxy 1 ' HTTPREQUEST_PROXYSETTING_DIRECT - bypass VPN/proxy for 127.0.0.1
  http.SetTimeouts 400, 400, 400, 600
  http.Open "GET", url, False
  http.Send
  If Err.Number = 0 Then
    st = http.Status
    If Err.Number = 0 Then
      If st = 200 Then IsVaultAlive = True
    End If
  End If
  Err.Clear
  On Error GoTo 0
End Function

If Not IsVaultAlive(healthUrl) Then
  ' Window style 0 = completely hidden (zero console window)
  shell.Run """" & nodeExe & """ """ & serverJs & """", 0, False
  For i = 1 To 25
    WScript.Sleep 200
    If IsVaultAlive(healthUrl) Then Exit For
  Next
End If

' Open dashboard directly in default browser
CreateObject("Shell.Application").ShellExecute appUrl, "", "", "open", 1
