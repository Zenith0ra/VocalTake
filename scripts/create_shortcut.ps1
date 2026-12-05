# 在桌面创建「Vocal Take」快捷方式
param(
    [string]$Target = (Join-Path $PSScriptRoot '..\VocalTake.exe'),
    [string]$Name = 'Vocal Take'
)

$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath $Target).Path
if (-not (Test-Path -LiteralPath $exe)) {
    Write-Error "找不到 $exe，请先运行 build_exe.cmd"
    exit 1
}

$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop "$Name.lnk"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = Split-Path -Parent $exe
$shortcut.IconLocation = "$exe,0"
$shortcut.Description = 'Vocal Take'
$shortcut.Save()

Write-Host "已创建桌面快捷方式：$link"
