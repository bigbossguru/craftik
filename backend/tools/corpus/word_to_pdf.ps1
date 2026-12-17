# Export every DOCX in a folder to PDF with Microsoft Word (Windows only).
# Each file gets its own Word process and a timeout: one long-lived automated Word
# instance was seen to hang without output.
# Usage: powershell -File word_to_pdf.ps1 <docx_dir> <pdf_dir>
param([string]$DocxDir, [string]$PdfDir, [int]$TimeoutSeconds = 90)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force $PdfDir | Out-Null
$PdfDir = (Resolve-Path $PdfDir).Path

foreach ($file in Get-ChildItem $DocxDir -Filter *.docx) {
    $out = Join-Path $PdfDir ($file.BaseName + ".pdf")
    $job = Start-Job -ArgumentList $file.FullName, $out -ScriptBlock {
        param($in, $out)
        $word = New-Object -ComObject Word.Application
        $word.Visible = $false
        $word.DisplayAlerts = 0  # no modal dialogs: they block automation
        try {
            $doc = $word.Documents.Open($in, $false, $true, $false)
            $doc.SaveAs2($out, 17)
            $doc.Close($false)
        } finally {
            $word.Quit()
        }
    }
    $done = Wait-Job $job -Timeout $TimeoutSeconds
    Remove-Job $job -Force -ErrorAction SilentlyContinue
    # Remove any automation instance left behind (never the user's own Word windows).
    Get-CimInstance Win32_Process -Filter "Name='WINWORD.EXE'" |
        Where-Object { $_.CommandLine -like '*/Automation*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    if ($done) { Write-Output "exported $($file.BaseName).pdf" } else { Write-Output "TIMEOUT $($file.Name)" }
}
