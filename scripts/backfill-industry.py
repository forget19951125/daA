#!/usr/bin/env python3
"""
为已有信号回填行业数据（无需重新扫描）
用法: python3 scripts/backfill-industry.py [signalDate]
  不传 signalDate 则处理最近 7 天内有信号但 industry 为空的记录
"""
import os
import sys

# 加载 .env
_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_env = os.path.join(_root, ".env")
if os.path.exists(_env):
    for line in open(_env):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
    os.environ.pop(k, None)
os.environ.setdefault("NO_PROXY", "*")

sys.path.insert(0, os.path.join(_root, "server", "scanner"))
from scanner import get_db_conn, fetch_industry_map

def main():
    signal_date = (sys.argv[1] if len(sys.argv) > 1 else "").strip()
    conn = get_db_conn()
    try:
        cur = conn.cursor()
        if signal_date:
            cur.execute("""
                SELECT DISTINCT stockCode FROM stock_signals
                WHERE signalDate=%s AND (industry IS NULL OR industry='')
            """, (signal_date,))
        else:
            cur.execute("""
                SELECT DISTINCT stockCode FROM stock_signals
                WHERE signalDate >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 7 DAY), '%%Y%%m%%d')
                  AND (industry IS NULL OR industry='')
            """)
        codes = [r[0] for r in cur.fetchall()]
        cur.close()
    finally:
        conn.close()

    if not codes:
        print("No signals need industry backfill.")
        return

    print(f"Backfilling industry for {len(codes)} stocks...")
    industry_map = fetch_industry_map(codes)
    if not industry_map:
        print("Failed to fetch industry map.")
        return

    conn = get_db_conn()
    try:
        cur = conn.cursor()
        updated = 0
        for code in codes:
            industry = industry_map.get(str(code).zfill(6), industry_map.get(code, ""))
            if not industry:
                continue
            cur.execute(
                "UPDATE stock_signals SET industry=%s WHERE stockCode=%s AND (industry IS NULL OR industry='')",
                (industry, code)
            )
            updated += cur.rowcount
        conn.commit()
        cur.close()
        print(f"Updated {updated} signal records with industry.")
    finally:
        conn.close()

if __name__ == "__main__":
    main()
