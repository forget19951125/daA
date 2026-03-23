#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
获取单只或多只股票的详情：名称、十大流通股东、机构持仓标记
供 Node 服务器 spawn 调用，用于盘中选股弹窗补充数据

用法: python scripts/fetch_stock_detail.py 001287 600000
输出: JSON 到 stdout
"""
import os
import sys
import json

for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
    os.environ.pop(k, None)
os.environ.setdefault("NO_PROXY", "*")

try:
    import akshare as ak
except ImportError:
    print(json.dumps({"error": "akshare not installed"}))
    sys.exit(1)


def get_name(code: str) -> str:
    """从 akshare 获取股票名称"""
    try:
        df = ak.stock_info_a_code_name()
        if df is None or len(df) == 0:
            return code
        df["code"] = df["code"].astype(str).str.replace(r"\.[A-Z]+$", "", regex=True).str.zfill(6)
        row = df[df["code"] == code]
        if len(row) > 0:
            return str(row.iloc[0]["name"]) if "name" in row.columns else code
    except Exception:
        pass
    return code


def get_holders_and_flags(code: str) -> tuple[str, dict]:
    """获取十大流通股东和机构标记，返回 (holders_str, flags_dict)"""
    SHEBAO_KEYWORDS = ["社保基金", "全国社保", "社保组合"]
    MINGXING_KEYWORDS = [
        "易方达", "张坤", "董承非", "谢治宇", "葛兰", "富国基金", "兴证全球",
        "景顺长城", "广发基金", "华夏基金", "汇添富", "鹏华基金", "中欧基金",
    ]
    GUOQI_KEYWORDS = ["国投", "中证", "中央汇金", "中国人寿", "国家队", "国资委"]
    WAIZI_KEYWORDS = ["QFII", "香港中央结算", "香港结算", "贝莱德", "摩根大通"]

    try:
        # akshare 接受 6 位代码
        df = ak.stock_circulate_stock_holder(symbol=code)
        if df is None or len(df) == 0:
            return "", {"shebao": False, "mingxing": False, "guoqi": False, "waizi": False}
        col_date = "截止日期" if "截止日期" in df.columns else df.columns[0]
        latest_date = str(df.iloc[0][col_date])
        latest_df = df[df[col_date].astype(str) == latest_date].head(10)
        col_name = "股东名称" if "股东名称" in df.columns else "股东"
        col_ratio = "占流通股比例" if "占流通股比例" in df.columns else "持股比例"
        holders = []
        all_names = []
        for _, row in latest_df.iterrows():
            name = _ensure_utf8(str(row.get(col_name, row.get("股东", ""))))
            ratio = str(row.get(col_ratio, row.get("持股比例", "")))
            holders.append(f"{name}({ratio}%)")
            all_names.append(name)
        holders_str = "、".join(holders)
        txt = " ".join(all_names)
        flags = {
            "shebao": any(k in txt for k in SHEBAO_KEYWORDS),
            "mingxing": any(k in txt for k in MINGXING_KEYWORDS),
            "guoqi": any(k in txt for k in GUOQI_KEYWORDS),
            "waizi": any(k in txt for k in WAIZI_KEYWORDS),
        }
        return holders_str, flags
    except Exception:
        return "", {"shebao": False, "mingxing": False, "guoqi": False, "waizi": False}


def _ensure_utf8(s: str) -> str:
    """尝试修复乱码：GBK/UTF-8 被误解析为 Latin-1 时"""
    if not s or not isinstance(s, str):
        return s or ""
    try:
        return s.encode("latin-1").decode("gbk")  # GBK 误作 Latin-1
    except (UnicodeDecodeError, UnicodeEncodeError):
        pass
    try:
        return s.encode("latin-1").decode("utf-8")  # UTF-8 误作 Latin-1
    except (UnicodeDecodeError, UnicodeEncodeError):
        pass
    return s


def main():
    sys.stdout.reconfigure(encoding="utf-8")  # 强制输出 UTF-8
    codes = [c.strip() for c in sys.argv[1:] if c.strip() and c.strip().isdigit()]
    if not codes:
        print(json.dumps({"error": "no codes provided"}))
        sys.exit(1)

    result = {}
    for code in codes:
        code = str(code).zfill(6)
        name = _ensure_utf8(get_name(code))
        holders_str, flags = get_holders_and_flags(code)
        result[code] = {
            "name": name,
            "holdersStr": holders_str,
            "institutionFlags": flags,
        }

    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
