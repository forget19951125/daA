#!/usr/bin/env python3
"""
快速测试 akshare K 线拉取是否正常
用法: python scripts/test-akshare-klines.py [YYYYMMDD]
"""
import sys
import os

# 强制直连，避免系统代理导致 ProxyError
for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
    os.environ.pop(k, None)
os.environ.setdefault("NO_PROXY", "*")
os.environ.setdefault("no_proxy", "*")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server", "scanner"))
os.chdir(os.path.join(os.path.dirname(__file__), "..", "server", "scanner"))

import requests
_orig = requests.Session.request
def _no_proxy(self, *a, **kw):
    kw.setdefault("proxies", {"http": None, "https": None})
    return _orig(self, *a, **kw)
requests.Session.request = _no_proxy

import akshare as ak
from datetime import datetime

def main():
    scan_date = sys.argv[1] if len(sys.argv) > 1 else datetime.now().strftime("%Y%m%d")
    # 测试几只常见股票
    codes = ["000001", "600519", "300750", "002594", "601318"]
    print(f"测试日期: {scan_date}")
    print("-" * 50)
    ok = 0
    for code in codes:
        try:
            symbol = f"sh{code}" if code.startswith(("6", "9")) else f"sz{code}"
            df = ak.stock_zh_a_daily(
                symbol=symbol,
                adjust="qfq",
                start_date="20260301",
                end_date=scan_date,
            )
            if df is not None and len(df) > 0:
                date_col = "date" if "date" in df.columns else "日期"
                last_date = df.iloc[-1][date_col]
                last_str = last_date.strftime("%Y%m%d") if hasattr(last_date, "strftime") else str(last_date).replace("-", "")
                has_today = last_str == scan_date
                print(f"  {code}: OK, {len(df)} 条, 最新日期={last_str}, 含{scan_date}={has_today}")
                ok += 1
            else:
                print(f"  {code}: 空数据")
        except Exception as e:
            print(f"  {code}: 失败 - {type(e).__name__}: {e}")
    print("-" * 50)
    print(f"成功: {ok}/{len(codes)}")
    return 0 if ok == len(codes) else 1

if __name__ == "__main__":
    sys.exit(main())
