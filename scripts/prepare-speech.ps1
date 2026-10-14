param([Parameter(Mandatory=$true)][string]$Source,[Parameter(Mandatory=$true)][string]$Output)
$ErrorActionPreference = 'Stop'
$taskSource = [System.IO.File]::ReadAllText($Source,[System.Text.Encoding]::UTF8)
Add-Type -TypeDefinition $taskSource -ReferencedAssemblies @('System.Speech','System.Web.Extensions') -OutputAssembly $Output -OutputType ConsoleApplication
