# Install tdx-auto-selector deps (use Tsinghua mirror if pypi.org fails)
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root
py -3.13 -m pip install -r requirements-tdx-auto.txt -i https://pypi.tuna.tsinghua.edu.cn/simple --trusted-host pypi.tuna.tsinghua.edu.cn
