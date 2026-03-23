#!/usr/bin/env python3
"""模拟扫描器 10 并发拉取 K 线"""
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
from concurrent.futures import ThreadPoolExecutor, as_completed

scan_date = sys.argv[1] if len(sys.argv) > 1 else "20260316"
n_test = int(sys.argv[2]) if len(sys.argv) > 2 else 100
workers = int(sys.argv[3]) if len(sys.argv) > 3 else 10

print(f"测试 {n_test} 只股票, {workers} 并发 (end_date={scan_date})")

df_list = ak.stock_info_a_code_name()
df_list = df_list[df_list['code'].astype(str).str.match(r'^[0369]', na=False)]
df_list['code'] = df_list['code'].astype(str).str.replace(r'\.[A-Z]+$', '', regex=True).str.zfill(6)
codes = df_list['code'].head(n_test).tolist()

def fetch(code):
    try:
        symbol = f"sh{code}" if code.startswith(("6", "9")) else f"sz{code}"
        df = ak.stock_zh_a_daily(symbol=symbol, adjust="qfq", start_date="20260301", end_date=scan_date)
        if df is not None and len(df) > 0:
            date_col = "date" if "date" in df.columns else "日期"
            last = str(df.iloc[-1][date_col]).replace("-", "")
            return (code, "ok" if last == scan_date else "no_today", None)
        return (code, "empty", None)
    except Exception as e:
        return (code, "err", str(e))

ok, no_today, empty, err = 0, 0, 0, 0
err_samples = []

with ThreadPoolExecutor(max_workers=workers) as ex:
    futures = {ex.submit(fetch, c): c for c in codes}
    for i, f in enumerate(as_completed(futures)):
        code, status, msg = f.result()
        if status == "ok": ok += 1
        elif status == "no_today": no_today += 1
        elif status == "empty": empty += 1
        else:
            err += 1
            if len(err_samples) < 15:
                err_samples.append((code, msg))
        if (i + 1) % 50 == 0:
            print(f"  已测 {i+1}/{n_test}, OK={ok}, 无当天={no_today}, 空={empty}, 异常={err}")

print("-" * 60)
print(f"结果: OK={ok}, 无当天={no_today}, 空={empty}, 异常={err}")
if err_samples:
    print("\n异常样本:")
    for code, msg in err_samples:
        print(f"  {code}: {msg[:100]}")
