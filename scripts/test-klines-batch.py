#!/usr/bin/env python3
"""批量测试 K 线拉取，找出失败原因"""
import sys
import os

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
import pandas as pd

scan_date = sys.argv[1] if len(sys.argv) > 1 else "20260316"
n_test = int(sys.argv[2]) if len(sys.argv) > 2 else 100

print(f"测试 {n_test} 只股票 K 线拉取 (end_date={scan_date})")
print("-" * 60)

# 获取股票列表
df_list = ak.stock_info_a_code_name()
df_list = df_list[df_list['code'].astype(str).str.match(r'^[0369]', na=False)]
df_list['code'] = df_list['code'].astype(str).str.replace(r'\.[A-Z]+$', '', regex=True).str.zfill(6)
codes = df_list['code'].head(n_test).tolist()

ok, fail_empty, fail_err = 0, 0, 0
err_samples = []

for i, code in enumerate(codes):
    try:
        symbol = f"sh{code}" if code.startswith(("6", "9")) else f"sz{code}"
        df = ak.stock_zh_a_daily(symbol=symbol, adjust="qfq", start_date="20260301", end_date=scan_date)
        if df is not None and len(df) > 0:
            date_col = "date" if "date" in df.columns else "日期"
            last = str(df.iloc[-1][date_col]).replace("-", "")
            if last == scan_date:
                ok += 1
            else:
                fail_empty += 1
                if len(err_samples) < 5:
                    err_samples.append((code, "无当天数据", f"最新={last}"))
        else:
            fail_empty += 1
            if len(err_samples) < 10:
                err_samples.append((code, "空数据", ""))
    except Exception as e:
        fail_err += 1
        if len(err_samples) < 10:
            err_samples.append((code, type(e).__name__, str(e)[:80]))

    if (i + 1) % 20 == 0:
        print(f"  已测 {i+1}/{n_test}, OK={ok}, 空/无当天={fail_empty}, 异常={fail_err}")

print("-" * 60)
print(f"结果: OK={ok}, 空/无当天={fail_empty}, 异常={fail_err}")
print("\n失败样本:")
for code, typ, msg in err_samples:
    print(f"  {code}: {typ} {msg}")
