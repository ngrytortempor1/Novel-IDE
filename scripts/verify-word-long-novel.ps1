param([switch]$Full, [switch]$Worker, [string]$OwnerReceipt, [int]$TimeoutSeconds = 120)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
$taskOutput = Join-Path $taskRoot 'docs/quality/v1.2.1'
$taskDocx = Join-Path $taskOutput $(if ($Full) { 'wagahai-full.docx' } else { 'wagahai-word-sample.docx' })
$taskPdf = Join-Path $taskOutput $(if ($Full) { 'wagahai-word-vertical.pdf' } else { 'wagahai-word-sample.pdf' })
if (-not (Test-Path -LiteralPath $taskDocx)) { throw 'The Core DOCX export is required first.' }
if (-not $Worker) {
    # A separate hidden helper bounds calls that Word COM itself cannot cancel.
    $taskOwnership = Join-Path $taskOutput 'word-process-owner.json'
    if (Test-Path -LiteralPath $taskOwnership) { Remove-Item -LiteralPath $taskOwnership }
    $taskArgs = @('-NoProfile', '-File', ('"' + $PSCommandPath + '"'), '-Worker', '-OwnerReceipt', ('"' + $taskOwnership + '"'))
    if ($Full) { $taskArgs += '-Full' }
    $taskHelper = Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList $taskArgs -WindowStyle Hidden -PassThru
    $taskHelperStarted = $taskHelper.StartTime.ToUniversalTime().ToString('o')
    if (-not $taskHelper.WaitForExit($TimeoutSeconds * 1000)) {
        if (Test-Path -LiteralPath $taskOwnership) {
            $taskOwner = Get-Content -LiteralPath $taskOwnership -Raw | ConvertFrom-Json
            $taskOwnedWord = Get-Process -Id $taskOwner.process_id -ErrorAction SilentlyContinue
            if ($taskOwner.owned -eq $true -and $taskOwnedWord -and $taskOwnedWord.ProcessName -eq 'WINWORD' -and $taskOwnedWord.StartTime.ToUniversalTime().ToString('o') -eq $taskOwner.started_at) {
                Stop-Process -Id $taskOwnedWord.Id
            }
        }
        $taskCurrentHelper = Get-Process -Id $taskHelper.Id -ErrorAction SilentlyContinue
        if ($taskCurrentHelper -and $taskCurrentHelper.StartTime.ToUniversalTime().ToString('o') -eq $taskHelperStarted) { Stop-Process -Id $taskHelper.Id }
        [ordered]@{ status = 'timed_out'; source = Split-Path $taskDocx -Leaf; timeout_seconds = $TimeoutSeconds; checked_at = [DateTime]::UtcNow.ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskOutput 'word.json') -Encoding utf8
        throw 'Word rendering timed out; it is not a passing result.'
    }
    if ($taskHelper.ExitCode -ne 0) { throw 'Word rendering helper failed.' }
    Get-Content -LiteralPath (Join-Path $taskOutput 'word.json')
    exit
}
$taskWord = $null
$taskDocument = $null
$taskWordOwned = $false
$taskExistingWordIds = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
try {
    Write-Output 'Starting task-owned Word automation'
    $taskWord = New-Object -ComObject Word.Application
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class NovelWordWindow { [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId); }'
    [uint32]$taskWordId = 0
    [void][NovelWordWindow]::GetWindowThreadProcessId([IntPtr]$taskWord.Hwnd, [ref]$taskWordId)
    $taskOwned = Get-Process -Id $taskWordId
    if ($taskExistingWordIds -contains $taskOwned.Id) { throw 'Word reused an existing process; isolated rendering was not started.' }
    $taskWordOwned = $true
    @{ owned = $true; process_id = $taskOwned.Id; started_at = $taskOwned.StartTime.ToUniversalTime().ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath $OwnerReceipt -Encoding utf8
    Write-Output 'Word automation created'
    $taskWord.Visible = $false
    $taskWord.DisplayAlerts = 0
    # Open only the generated public-domain fixture, read-only, outside Recents.
    $taskDocument = $taskWord.Documents.OpenNoRepairDialog($taskDocx, $false, $true, $false)
    Write-Output 'Generated document opened read-only'
    $taskDocument.ExportAsFixedFormat($taskPdf, 17)
    $taskReceipt = [ordered]@{
        status = 'passed'
        renderer = 'Microsoft Word COM ExportAsFixedFormat'
        word_version = $taskWord.Version
        source = Split-Path $taskDocx -Leaf
        output = Split-Path $taskPdf -Leaf
        scope = $(if ($Full) { 'full novel' } else { 'representative opening excerpt; full Word rendering remains unresolved' })
        pages = $taskDocument.ComputeStatistics(2)
        document_read_only = $true
        checked_at = [DateTime]::UtcNow.ToString('o')
        limitations = @('Human Word editing and printer output were not exercised; rendered pages reviewed separately')
    }
    [System.IO.File]::WriteAllText((Join-Path $taskOutput 'word.json'), (($taskReceipt | ConvertTo-Json -Depth 5) + [Environment]::NewLine), [System.Text.UTF8Encoding]::new($false))
    $taskReceipt | ConvertTo-Json -Depth 5
} finally {
    if ($null -ne $taskDocument) { $taskDocument.Close(0); [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($taskDocument) }
    if ($null -ne $taskWord) { if ($taskWordOwned) { $taskWord.Quit(0) }; [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($taskWord) }
}
