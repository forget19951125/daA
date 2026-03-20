#!/usr/bin/env python3
"""
在服务器上测试各行业数据源是否可用（海外环境）
运行: python3 scripts/test-industry-sources.py
"""
import os
import sys

# 清除代理（与 scanner 一致）
for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
    os.environ.pop(k, None)
os.environ.setdefault("NO_PROXY", "*")
os.environ.setdefault("no_proxy", "*")

import requests
_orig = requests.Session.request
def _no_proxy(self, *args, **kwargs):
    kwargs.setdefault("proxies", {"http": None, "https": None})
    return _orig(self, *args, **kwargs)
requests.Session.request = _no_proxy

import akshare as ak

def test(name, fn):
    try:
        result = fn()
        print(f"  [OK] {name}: {result}")
        return True
    except Exception as e:
        print(f"  [FAIL] {name}: {type(e).__name__}: {str(e)[:120]}")
        return False

print("=== 行业数据源测试（海外服务器） ===\n")

# 1. 新浪申万行业
print("1. 新浪 stock_classify_sina(申万行业)")
def sina():
    df = ak.stock_classify_sina(symbol="申万行业")
    if df is None or len(df) == 0:
        raise ValueError("empty")
    n = len(df)
    codes = set(str(r.get("code", "")).zfill(6) for _, r in df.iterrows() if r.get("code"))
    return f"{n} rows, {len(codes)} unique codes"
test("Sina", sina)

# 2. 东方财富 push2
print("\n2. 东方财富 push2.eastmoney.com 批量")
def eastmoney():
    url = "https://push2.eastmoney.com/api/qt/ulist.np/get"
    params = {"fltt": "2", "invt": "2", "fields": "f12,f14,f100", "secids": "1.600000,0.000001", "ut": "b2884a393a59ad64002292a3e90d46a5"}
    r = requests.get(url, params=params, timeout=15)
    r.raise_for_status()
    d = r.json()
    diff = d.get("data", {}).get("diff") or []
    return f"{len(diff)} stocks"
test("Eastmoney", eastmoney)

# 3. 新浪 stock_sector_spot (新浪行业)
print("\n3. 新浪 stock_sector_spot(新浪行业)")
def sina_sector():
    df = ak.stock_sector_spot(indicator="新浪行业")
    if df is None or len(df) == 0:
        raise ValueError("empty")
    return f"{len(df)} sectors"
test("Sina sector", sina_sector)

# 4. 巨潮 cninfo
print("\n4. 巨潮 stock_industry_category_cninfo")
def cninfo():
    df = ak.stock_industry_category_cninfo()
    if df is None or len(df) == 0:
        raise ValueError("empty")
    return f"{len(df)} rows (category tree, not stock map)"
test("CNINFO", cninfo)

# 5. 腾讯 proxy.finance.qq.com (K线用，测连通性)
print("\n5. 腾讯 proxy.finance.qq.com 连通性")
def tencent():
    r = requests.get("https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get?param=sh600519,day,,,10,qfq", timeout=10)
    r.raise_for_status()
    return "OK"
test("Tencent proxy", tencent)

print("\n=== 测试完成 ===")
print("若 Sina OK，则当前优先新浪的策略应有效；若全 FAIL，需考虑代理或其它数据源。")
