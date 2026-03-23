#!/usr/bin/env python3
"""
诊断扫描卡在哪一步：逐步执行并打印耗时
用法: python scripts/test-scan-steps.py [YYYYMMDD]
"""
import os
import sys
import time

# 加载 .env
_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_env = os.path.join(_root, ".env")
if os.path.isfile(_env):
    with open(_env, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

# 强制直连
for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
    os.environ.pop(k, None)
os.environ.setdefault("NO_PROXY", "*")

sys.path.insert(0, os.path.join(_root, "server", "scanner"))
os.chdir(os.path.join(_root, "server", "scanner"))

def step(name, fn, *args, **kwargs):
    print(f"\n>>> {name} ...")
    t0 = time.time()
    try:
        r = fn(*args, **kwargs)
        elapsed = time.time() - t0
        print(f"    OK in {elapsed:.1f}s")
        return r
    except Exception as e:
        elapsed = time.time() - t0
        print(f"    FAIL after {elapsed:.1f}s: {e}")
        raise

def main():
    scan_date = sys.argv[1] if len(sys.argv) > 1 else "20260320"
    print(f"Scan date: {scan_date}")
    print("=" * 50)

    # Step 1: 股票列表
    from scanner import get_stock_list, fetch_industry_map, fetch_market_cap_map, get_or_update_klines, get_db_conn
    from indicators import scan_stock
    import pandas as pd

    stock_list = step("1. get_stock_list", get_stock_list)
    if stock_list is None or len(stock_list) == 0:
        print("No stocks, abort.")
        return 1

    # 只测前 3 只
    stock_list = stock_list.head(3)
    all_codes = stock_list["code"].tolist()
    print(f"   Testing {len(all_codes)} stocks: {all_codes}")

    # Step 2: 行业
    step("2. fetch_industry_map", fetch_industry_map, all_codes)

    # Step 3: 市值
    step("4. fetch_market_cap_map", fetch_market_cap_map, all_codes)

    # Step 4: 单股 K 线 + 信号
    conn = step("5. get_db_conn", get_db_conn)
    try:
        for _, row in stock_list.iterrows():
            code, name = row["code"], row["name"]
            print(f"\n>>> 6. get_or_update_klines({code} {name}) ...")
            t0 = time.time()
            df = get_or_update_klines(conn, code, scan_date)
            print(f"    OK in {time.time()-t0:.1f}s, rows={len(df) if df is not None else 0}")

            if df is not None and len(df) >= 60:
                df = df.copy()
                df["date"] = pd.to_datetime(df["date"], format="%Y%m%d")
                sigs = scan_stock(df, code, name, "A" if code.startswith(("6","9")) else "A", scan_date=scan_date)
                print(f"    scan_stock: {len(sigs)} signals")
    finally:
        conn.close()

    print("\n" + "=" * 50)
    print("All steps OK.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
