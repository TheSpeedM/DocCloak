# Create Start menu shortcuts for DocCloak (open+start, stop)
$here = $PSScriptRoot
$root = (Resolve-Path "$here\..\..").Path
$programs = [Environment]::GetFolderPath('Programs')
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$psArgs = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File"

# .lnk icons must be .ico -> wrap the 32px png in a minimal ico container (png-in-ico, Vista+)
$png = [IO.File]::ReadAllBytes("$root\public\favicon-32x32.png")
$ico = New-Object IO.MemoryStream
$w = New-Object IO.BinaryWriter($ico)
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]1)
$w.Write([byte]32); $w.Write([byte]32); $w.Write([byte]0); $w.Write([byte]0)
$w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$png.Length); $w.Write([uint32]22)
$w.Write($png)
[IO.File]::WriteAllBytes("$here\doccloak.ico", $ico.ToArray())

$shell = New-Object -ComObject WScript.Shell

$lnk = $shell.CreateShortcut("$programs\DocCloak.lnk")
$lnk.TargetPath = $ps
$lnk.Arguments = "$psArgs `"$here\start-doccloak.ps1`" -ToolOnly"
$lnk.WorkingDirectory = $root
$lnk.IconLocation = "$here\doccloak.ico"
$lnk.Description = "Anonymize text locally before sending it to AI"
$lnk.WindowStyle = 7
$lnk.Save()

$lnk = $shell.CreateShortcut("$programs\Stop DocCloak.lnk")
$lnk.TargetPath = $ps
$lnk.Arguments = "$psArgs `"$here\stop-doccloak.ps1`""
$lnk.WorkingDirectory = $root
$lnk.IconLocation = "$here\doccloak.ico"
$lnk.Description = "Stop the local DocCloak server"
$lnk.WindowStyle = 7
$lnk.Save()

Get-ChildItem "$programs\*DocCloak*.lnk" | Select-Object Name
