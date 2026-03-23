# MySQL 安装脚本 - 需以管理员身份运行 PowerShell
# 右键 PowerShell -> 以管理员身份运行，然后执行: .\scripts\install-mysql.ps1

Set-ExecutionPolicy Bypass -Scope Process -Force
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072

Write-Host "正在安装 Chocolatey..." -ForegroundColor Cyan
iex ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))

# 刷新环境变量
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")

Write-Host "正在安装 MySQL..." -ForegroundColor Cyan
choco install mysql -y

Write-Host "`n安装完成！请关闭并重新打开终端，然后执行：" -ForegroundColor Green
Write-Host "  mysql -u root -e `"CREATE DATABASE IF NOT EXISTS stock_monitor;`"" -ForegroundColor Yellow
Write-Host "`n首次登录 MySQL 可能需设置 root 密码，或使用 mysql -u root 无密码登录" -ForegroundColor Gray
