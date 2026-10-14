param([Parameter(Mandatory=$true)][string]$LiteralDirectory)
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class NovelShortPathProbe {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern uint GetShortPathName(string path, StringBuilder target, uint capacity);
}
'@
$buffer = New-Object System.Text.StringBuilder 32768
$length = [NovelShortPathProbe]::GetShortPathName($LiteralDirectory, $buffer, 32768)
if ($length -eq 0 -or $length -ge 32768) { throw 'Short path lookup failed' }
Write-Output $buffer.ToString()
