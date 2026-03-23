"""
A股全市场信号扫描脚本
使用 akshare 获取数据，调用 indicators.py 计算信号，写入数据库

架构说明：
  - stock_klines 表缓存每只股票的完整历史日线数据
  - 首次扫描：获取全量历史K线（上市以来所有数据）存入数据库
  - 后续扫描：只增量追加新K线（比数据库最新日期更新的数据）
  - 信号计算：基于完整历史K线，确保状态机（last_signal）正确
  - 信号只在状态首次切换当天记录（不重复）
  - 行业信息：扫描开始时批量获取所有股票的行业分类，写入信号记录
"""
import os
# 强制直连东方财富，避免系统代理导致 ProxyError（需在 import akshare 之前）
for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
    os.environ.pop(k, None)
os.environ.setdefault("NO_PROXY", "*")
os.environ.setdefault("no_proxy", "*")
import sys
import json
import time
import argparse
import traceback
import requests
# 强制 requests 不使用代理（东方财富直连）
_orig_request = requests.Session.request
def _no_proxy_request(self, *args, **kwargs):
    kwargs.setdefault("proxies", {"http": None, "https": None})
    return _orig_request(self, *args, **kwargs)
requests.Session.request = _no_proxy_request
from datetime import datetime, date
from concurrent.futures import ThreadPoolExecutor, as_completed
import threading
import mysql.connector
import pandas as pd
import akshare as ak

# 将当前目录加入路径
sys.path.insert(0, os.path.dirname(__file__))
from indicators import scan_stock

# ─── 数据库连接 ────────────────────────────────────────────────────────────────────────────────
def get_db_conn(max_retries: int = 3):
    db_url = os.environ.get("DATABASE_URL", "")
    # 解析 mysql://user:pass@host:port/db 或 mysql://user@host:port/db（无密码）
    if db_url.startswith("mysql://") or db_url.startswith("mysql2://"):
        db_url_parsed = db_url.split("://", 1)[1]
        user_pass, rest = db_url_parsed.split("@", 1)
        parts = user_pass.split(":", 1)
        user = parts[0]
        password = parts[1] if len(parts) > 1 else ""
        host_port, db_name = rest.split("/", 1)
        if "?" in db_name:
            db_name = db_name.split("?")[0]
        if ":" in host_port:
            host, port = host_port.split(":", 1)
            port = int(port)
        else:
            host = host_port
            port = 3306
        last_err = None
        for attempt in range(1, max_retries + 1):
            try:
                return mysql.connector.connect(
                    host=host, port=port, user=user, password=password,
                    database=db_name, charset="utf8mb4", autocommit=False,
                    connection_timeout=30
                )
            except Exception as e:
                last_err = e
                if attempt < max_retries:
                    time.sleep(2 ** attempt)  # 指数退避重试
        raise last_err
    raise ValueError(f"Invalid DATABASE_URL: {db_url}")


# ─── 市値批量获取 ────────────────────────────────────────────────────────────────────────────────
def fetch_market_cap_map(stock_codes: list, max_retries: int = 3) -> dict:
    """
    批量获取股票市值信息，返回 {code: {total_mv: int, circ_mv: int}} 字典
    使用东方财富批量行情接口，f116=总市值，f117=流通市值
    """
    mv_map = {}
    batch_size = 100

    def _fetch_batch(codes_batch):
        secids = []
        for code in codes_batch:
            if code.startswith(('6', '9')):
                secids.append(f"1.{code}")
            else:
                secids.append(f"0.{code}")
        secid_str = ",".join(secids)
        url = "https://push2.eastmoney.com/api/qt/ulist.np/get"
        params = {
            "fltt": "2", "invt": "2",
            "fields": "f12,f116,f117",  # f12=代码, f116=总市值, f117=流通市值
            "secids": secid_str,
            "ut": "b2884a393a59ad64002292a3e90d46a5",
        }
        resp = requests.get(url, params=params, timeout=15)
        resp.raise_for_status()
        data = resp.json()
        result = {}
        def _safe_int(v):
            if v is None or v == "" or v == "-":
                return 0
            try:
                return int(float(v))
            except (ValueError, TypeError):
                return 0

        if data.get("data") and data["data"].get("diff"):
            for item in data["data"]["diff"]:
                code = str(item.get("f12", "")).zfill(6)
                total_mv = _safe_int(item.get("f116"))
                circ_mv = _safe_int(item.get("f117"))
                if code and total_mv > 0:
                    result[code] = {"total_mv": total_mv, "circ_mv": circ_mv}
        return result

    batches = [stock_codes[i:i+batch_size] for i in range(0, len(stock_codes), batch_size)]
    print(f"[Scanner] Fetching market cap for {len(stock_codes)} stocks in {len(batches)} batches...")

    def _fetch_with_retry(batch, idx):
        for attempt in range(1, max_retries + 1):
            try:
                return _fetch_batch(batch)
            except Exception as e:
                if attempt >= max_retries:
                    print(f"[Scanner] Market cap batch {idx+1} failed: {e}")
                    return {}
                time.sleep(1)
        return {}

    # 单线程避免 py_mini_racer/V8 多线程崩溃（Python 3.13 + Windows）
    for idx, batch in enumerate(batches):
        r = _fetch_with_retry(batch, idx)
        mv_map.update(r)

    print(f"[Scanner] Got market cap for {len(mv_map)}/{len(stock_codes)} stocks")
    return mv_map


# ─── 行业信息批量获取 ──────────────────────────────────────────────────────────
def _fetch_industry_map_sina_fallback(stock_codes: list) -> dict:
    """
    新浪申万行业备用（东方财富海外失败时使用）
    返回 {code: industry} 字典，列：code(6位)、class(行业名)
    """
    try:
        df = ak.stock_classify_sina(symbol="申万行业")
        if df is None or len(df) == 0:
            return {}
        result = {}
        for _, row in df.iterrows():
            code = str(row.get("code", "")).zfill(6)
            industry = row.get("class", "") or ""
            if code and industry:
                result[code] = industry
        return result
    except Exception as e:
        print(f"[Scanner] Industry Sina fallback failed: {e}")
        return {}


def fetch_industry_map(stock_codes: list, max_retries: int = 3) -> dict:
    """
    批量获取股票行业信息，返回 {code: industry} 字典
    海外优先新浪申万行业（东方财富常失败），国内优先东方财富
    """
    # 海外场景：东方财富 push2.eastmoney.com 常失败，先试新浪（单次拉全量，更快）
    print(f"[Scanner] Fetching industry info for {len(stock_codes)} stocks...")
    sina_map = _fetch_industry_map_sina_fallback(stock_codes)
    if len(sina_map) >= len(stock_codes) * 0.3:  # 新浪覆盖 30%+ 即用
        print(f"[Scanner] Industry from Sina: {len(sina_map)}/{len(stock_codes)}")
        return sina_map

    # 东方财富（国内或新浪失败时）
    industry_map = {}
    batch_size = 100

    def _fetch_batch(codes_batch):
        secids = []
        for code in codes_batch:
            if code.startswith(('6', '9')):
                secids.append(f"1.{code}")
            else:
                secids.append(f"0.{code}")
        secid_str = ",".join(secids)
        url = "https://push2.eastmoney.com/api/qt/ulist.np/get"
        params = {
            "fltt": "2", "invt": "2",
            "fields": "f12,f14,f100",
            "secids": secid_str,
            "ut": "b2884a393a59ad64002292a3e90d46a5",
        }
        resp = requests.get(url, params=params, timeout=15)
        resp.raise_for_status()
        data = resp.json()
        result = {}
        if data.get("data") and data["data"].get("diff"):
            for item in data["data"]["diff"]:
                code = str(item.get("f12", "")).zfill(6)
                industry = item.get("f100", "")
                if code and industry and industry != "-":
                    result[code] = industry
        return result

    batches = [stock_codes[i:i+batch_size] for i in range(0, len(stock_codes), batch_size)]
    print(f"[Scanner] Trying Eastmoney ({len(batches)} batches)...")

    def _fetch_with_retry(batch, idx):
        for attempt in range(1, max_retries + 1):
            try:
                return _fetch_batch(batch)
            except Exception as e:
                if attempt >= max_retries:
                    print(f"[Scanner] Industry batch {idx+1} failed: {e}")
                    return {}
                time.sleep(1)
        return {}

    # 单线程避免 py_mini_racer/V8 多线程崩溃（Python 3.13 + Windows）
    for idx, batch in enumerate(batches):
        r = _fetch_with_retry(batch, idx)
        industry_map.update(r)

    # 东方财富不足时合并新浪
    if len(industry_map) < len(stock_codes) * 0.5 and sina_map:
        industry_map.update(sina_map)
        print(f"[Scanner] Merged Sina fallback, total {len(industry_map)}/{len(stock_codes)}")

    print(f"[Scanner] Got industry info for {len(industry_map)}/{len(stock_codes)} stocks")
    return industry_map


# ─── 股票列表获取 ────────────────────────────────────────────────────────────────────────────────
def _fetch_sina_szse() -> "pd.DataFrame":
    """
    新浪财经接口获取深交所全部 A 股（主板+创业板）
    该接口稳定可靠，不依赖深交所官网 SSL
    """
    import requests as _req, json as _json
    url = 'http://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData'
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
    all_stocks = []
    page = 1
    while True:
        try:
            params = {'page': page, 'num': 80, 'sort': 'symbol', 'asc': 1, 'node': 'sz_a', 'symbol': ''}
            r = _req.get(url, params=params, timeout=15, headers=headers)
            data = _json.loads(r.text)
            if not data:
                break
            all_stocks.extend(data)
            if len(data) < 80:
                break
            page += 1
            time.sleep(0.1)
        except Exception as e:
            print(f"[Scanner] Sina SZSE page {page} failed: {e}")
            break
    if not all_stocks:
        raise RuntimeError("Sina SZSE returned no data")
    df = pd.DataFrame(all_stocks)[['code', 'name']].copy()
    df['code'] = df['code'].astype(str).str.zfill(6)
    print(f"[Scanner] Sina SZSE OK: {len(df)} stocks")
    return df


def get_stock_list() -> pd.DataFrame:
    """
    获取 A 股全部股票列表（沪深两市）
    - 优先：akshare stock_info_a_code_name() 一次性获取全 A 股（约 5000+，更稳定）
    - 备用：上交所 + 深交所 分源获取
    """
    print("[Scanner] Fetching stock list...")
    frames = []

    # ① 优先：一次性获取全 A 股（东方财富/同花顺数据源，稳定且覆盖全）
    try:
        df = ak.stock_info_a_code_name()
        if df is not None and len(df) >= 3500:  # 全市场约 5000，至少需 3500 才认为有效
            # 列名通常为 code/name，code 可能为 000001.SZ 或 600000.SH 格式
            if 'code' not in df.columns and '代码' in df.columns:
                df = df.rename(columns={'代码': 'code', '名称': 'name'})
            elif 'code' not in df.columns:
                df = df.rename(columns={df.columns[0]: 'code', df.columns[1]: 'name'})
            # 提取 6 位代码（兼容 000001.SZ 或 000001 格式）
            df['code'] = df['code'].astype(str).str.replace(r'\.[A-Z]+$', '', regex=True).str.zfill(6)
            df = df[df['code'].str.match(r'^\d{6}$', na=False)].copy()
            df = df[['code', 'name']].drop_duplicates(subset='code')
            frames.append(df)
            print(f"[Scanner] stock_info_a_code_name OK: {len(df)} stocks")
    except Exception as e:
        print(f"[Scanner] stock_info_a_code_name failed: {e}, trying SSE+SZSE...")

    # ② 备用：上交所 + 深交所 分源
    if not frames:
        for sym in ['主板A股', '科创板']:
            try:
                df = ak.stock_info_sh_name_code(symbol=sym)
                df = df[df['证券代码'].str.match(r'^\d{6}$', na=False)].copy()
                df = df.rename(columns={'证券代码': 'code', '证券简称': 'name'})
                frames.append(df[['code', 'name']])
                print(f"[Scanner] SSE {sym}: {len(df)} stocks")
            except Exception as e:
                print(f"[Scanner] SSE {sym} failed: {e}")

        szse_ok = False
        try:
            szse_df = _fetch_sina_szse()
            frames.append(szse_df)
            szse_ok = True
        except Exception as e:
            print(f"[Scanner] Sina SZSE failed: {e}, trying fallbacks...")
            for fallback_name, fallback_fn in [
                ("SZSE official", lambda: _fetch_szse_official()),
                ("Eastmoney spot", lambda: _fetch_szse_eastmoney()),
            ]:
                try:
                    df = fallback_fn()
                    if df is not None and len(df) > 0:
                        frames.append(df)
                        szse_ok = True
                        print(f"[Scanner] {fallback_name} OK: {len(df)} stocks")
                        break
                except Exception as e2:
                    print(f"[Scanner] {fallback_name} failed: {e2}")

    if not frames:
        print("[Scanner] WARNING: No stock data from any source!")
        return pd.DataFrame(columns=['code', 'name'])

    result = pd.concat(frames, ignore_index=True).drop_duplicates(subset='code')
    # 过滤 ST、退市股票
    result = result[
        ~result['name'].str.match(r'^\*?ST', na=False) &
        ~result['name'].str.contains('退', na=False)
    ]
    # 只保留沪深主板、中小板、创业板、科创板（代码前缀 0/3/6/9）
    result = result[result['code'].str.match(r'^[0369]', na=False)]
    print(f"[Scanner] Got {len(result)} stocks")
    return result.reset_index(drop=True)


def _fetch_szse_official() -> pd.DataFrame:
    """深交所官网 akshare 接口"""
    df = ak.stock_info_sz_name_code(symbol='A股列表')
    if 'A股代码' in df.columns:
        col_code, col_name = 'A股代码', 'A股简称'
    elif '证券代码' in df.columns:
        col_code, col_name = '证券代码', '证券简称'
    else:
        col_code, col_name = df.columns[1], df.columns[2]
    df = df[df[col_code].astype(str).str.match(r'^\d{6}$', na=False)].copy()
    df = df.rename(columns={col_code: 'code', col_name: 'name'})
    return df[['code', 'name']]


def _fetch_szse_eastmoney() -> pd.DataFrame:
    """东方财富 spot 接口，取深交所 0/3 开头"""
    df = ak.stock_zh_a_spot_em()
    result = df[df['代码'].astype(str).str.match(r'^[03]', na=False)][['代码', '名称']].copy()
    result.columns = ['code', 'name']
    result['code'] = result['code'].astype(str).str.zfill(6)
    return result

# ─── K线数据获取（网络）──────────────────────────────────────────────────────────
_klines_fail_lock = threading.Lock()
_klines_fail_count = 0
_klines_fail_max_log = 30  # 前 N 个失败打印完整错误，之后每 50 个打印一次汇总

# akshare 请求超时，避免无限挂起
_KLINES_REQUEST_TIMEOUT = 20


def _code_to_symbol(code: str) -> str:
    """将 6 位股票代码转为 akshare symbol：sh600000 / sz000001"""
    return f"sh{code}" if code.startswith(("6", "9")) else f"sz{code}"


def _fetch_klines_tencent(code: str, start_date: str, end_date: str) -> pd.DataFrame:
    """
    腾讯数据源（proxy.finance.qq.com），海外访问更稳定
    返回格式与 _fetch_klines_impl 一致: date(str), open, high, low, close, volume
    """
    symbol = _code_to_symbol(code)
    df = ak.stock_zh_a_hist_tx(
        symbol=symbol,
        start_date=start_date,
        end_date=end_date,
        adjust="qfq",
        timeout=_KLINES_REQUEST_TIMEOUT,
    )
    if df is None or len(df) == 0:
        return None
    # 腾讯返回: date, open, close, high, low, amount(成交额)，需换算 volume
    df = df.rename(columns={"date": "date"})
    df["date"] = pd.to_datetime(df["date"]).dt.strftime("%Y%m%d")
    # 成交额(元) / (收盘价*100) ≈ 成交量(手)，避免除零
    df["volume"] = (df["amount"] / (df["close"] * 100 + 1e-8)).astype(int)
    df = df[["date", "open", "high", "low", "close", "volume"]].copy()
    df = df.sort_values("date").reset_index(drop=True)
    return df


def _fetch_klines_impl(code: str, start_date: str, end_date: str, max_retries: int) -> pd.DataFrame:
    """内部实现：优先 stock_zh_a_daily（新浪/实时日 K），失败则回退腾讯（海外友好）"""
    global _klines_fail_count
    symbol = _code_to_symbol(code)

    def _try_daily() -> pd.DataFrame:
        """AkShare stock_zh_a_daily：新浪数据源，实时日 K，延迟约 1–3 分钟"""
        df = ak.stock_zh_a_daily(
            symbol=symbol,
            adjust="qfq",
            start_date=start_date,
            end_date=end_date,
        )
        if df is None or len(df) == 0:
            return None
        # 兼容中英文列名（不同 akshare 版本可能不同）
        col_map = {
            "日期": "date", "开盘": "open", "最高": "high",
            "最低": "low", "收盘": "close", "成交量": "volume",
        }
        df = df.rename(columns={k: v for k, v in col_map.items() if k in df.columns})
        df = df[["date", "open", "high", "low", "close", "volume"]].copy()
        df["date"] = pd.to_datetime(df["date"]).dt.strftime("%Y%m%d")
        df = df.sort_values("date").reset_index(drop=True)
        return df

    for attempt in range(1, max_retries + 1):
        # 1. 尝试 stock_zh_a_daily（新浪实时日 K）
        try:
            df = _try_daily()
            if df is not None:
                return df
        except Exception:
            pass

        # 2. 失败则回退腾讯（海外用户）
        try:
            df = _fetch_klines_tencent(code, start_date, end_date)
            if df is not None and len(df) > 0:
                return df
        except Exception:
            pass

        if attempt < max_retries:
            time.sleep(1)

    with _klines_fail_lock:
        _klines_fail_count += 1
        n = _klines_fail_count
    if n <= _klines_fail_max_log:
        print(f"[Scanner] K线拉取失败: {code} (stock_zh_a_daily+腾讯均失败)")
    elif n % 50 == 1:
        print(f"[Scanner] K线拉取失败累计 {n} 只")
    return None


def fetch_klines_from_network(code: str, start_date: str = None, end_date: str = None,
                               max_retries: int = 2) -> pd.DataFrame:
    """
    从网络获取单只股票日线数据（akshare stock_zh_a_daily，新浪数据源，实时日 K）
    start_date/end_date: YYYYMMDD 格式
    返回 DataFrame: date(str YYYYMMDD), open, high, low, close, volume
    """
    if end_date is None:
        end_date = datetime.now().strftime("%Y%m%d")
    if start_date is None:
        start_date = "19900101"  # 从上市以来全量获取
    return _fetch_klines_impl(code, start_date, end_date, max_retries)


# ─── K线数据库操作 ─────────────────────────────────────────────────────────────
def get_klines_from_db(conn, code: str) -> pd.DataFrame:
    """
    从数据库读取指定股票的全部历史K线
    返回 DataFrame: date(str YYYYMMDD), open, high, low, close, volume
    """
    cur = conn.cursor(dictionary=True)
    cur.execute(
        "SELECT tradeDate as date, open, high, low, close, volume "
        "FROM stock_klines WHERE stockCode=%s ORDER BY tradeDate ASC",
        (code,)
    )
    rows = cur.fetchall()
    cur.close()
    if not rows:
        return pd.DataFrame(columns=['date', 'open', 'high', 'low', 'close', 'volume'])
    df = pd.DataFrame(rows)
    for col in ['open', 'high', 'low', 'close']:
        df[col] = df[col].astype(float)
    df['volume'] = df['volume'].astype(int)
    return df


def get_latest_kline_date(conn, code: str) -> str:
    """
    获取数据库中指定股票的最新K线日期（YYYYMMDD），若无则返回 None
    """
    cur = conn.cursor()
    cur.execute(
        "SELECT MAX(tradeDate) FROM stock_klines WHERE stockCode=%s", (code,)
    )
    row = cur.fetchone()
    cur.close()
    if row and row[0]:
        return str(row[0])
    return None


def upsert_klines_to_db(conn, code: str, df: pd.DataFrame):
    """
    将K线数据批量写入数据库（INSERT IGNORE 避免重复）
    df: date(str YYYYMMDD), open, high, low, close, volume
    """
    if df is None or len(df) == 0:
        return
    cur = conn.cursor()
    sql = """
        INSERT IGNORE INTO stock_klines (stockCode, tradeDate, open, high, low, close, volume)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
    """
    rows = [
        (code, row['date'], float(row['open']), float(row['high']),
         float(row['low']), float(row['close']), int(row['volume']))
        for _, row in df.iterrows()
    ]
    cur.executemany(sql, rows)
    conn.commit()
    cur.close()


def get_or_update_klines(conn, code: str, scan_date: str) -> pd.DataFrame:
    """
    获取股票的完整历史K线（含 scan_date 当天）：
    1. 从数据库读取已有K线
    2. 检查是否需要增量更新（数据库最新日期 < scan_date）
    3. 若需要，从网络获取新K线并写入数据库
    4. 返回完整历史K线（date 为 YYYYMMDD 字符串）
    """
    latest_in_db = get_latest_kline_date(conn, code)

    if latest_in_db is None:
        # 首次：获取全量历史数据
        df_new = fetch_klines_from_network(code, start_date=None, end_date=scan_date)
        if df_new is not None and len(df_new) > 0:
            upsert_klines_to_db(conn, code, df_new)
            return df_new
        return None
    elif latest_in_db < scan_date:
        # 增量更新：只获取比数据库最新日期更新的数据
        from datetime import timedelta
        next_day = (datetime.strptime(latest_in_db, "%Y%m%d") + timedelta(days=1)).strftime("%Y%m%d")
        df_new = fetch_klines_from_network(code, start_date=next_day, end_date=scan_date)
        if df_new is not None and len(df_new) > 0:
            upsert_klines_to_db(conn, code, df_new)
        # 从数据库读取完整历史
        return get_klines_from_db(conn, code)
    else:
        # 数据库已是最新，直接返回
        return get_klines_from_db(conn, code)


# ─── 数据库操作（扫描任务）────────────────────────────────────────────────────────
def update_job_status(job_id: int, status: str, processed: int = None,
                      signals: int = None, error: str = None):
    """每次操作使用新连接，避免长时间运行导致连接超时"""
    conn = get_db_conn()
    try:
        cur = conn.cursor()
        if status == "running":
            cur.execute(
                "UPDATE scan_jobs SET status=%s, startedAt=NOW() WHERE id=%s",
                (status, job_id)
            )
        elif status == "completed":
            cur.execute(
                "UPDATE scan_jobs SET status=%s, processedStocks=%s, signalsFound=%s, completedAt=NOW() WHERE id=%s",
                (status, processed, signals, job_id)
            )
        elif status == "failed":
            cur.execute(
                "UPDATE scan_jobs SET status=%s, errorMsg=%s, completedAt=NOW() WHERE id=%s",
                (status, error[:2000] if error else "", job_id)
            )
        conn.commit()
        cur.close()
    finally:
        conn.close()


def update_job_progress(job_id: int, processed: int, signals: int):
    """每次操作使用新连接，避免长时间运行导致连接超时；异常不崩溃扫描主流程"""
    try:
        conn = get_db_conn()
        try:
            cur = conn.cursor()
            cur.execute(
                "UPDATE scan_jobs SET processedStocks=%s, signalsFound=%s WHERE id=%s",
                (processed, signals, job_id)
            )
            conn.commit()
            cur.close()
        finally:
            conn.close()
    except Exception as e:
        print(f"[Scanner] update_job_progress failed (non-fatal): {e}")


def insert_signals(conn, signals: list, scan_date: str):
    """
    批量写入信号。新记录插入，已存在则更新 industry/市值 等（解决历史信号缺行业的问题）
    唯一索引：(stockCode, signalType, signalDate)
    """
    if not signals:
        return
    cur = conn.cursor()
    sql = """
        INSERT INTO stock_signals
        (stockCode, stockName, signalType, signalDate, closePrice, changePercent,
         volume, amount, atrValue, stBand, diPlus, diMinus, adxValue, market, industry,
         totalMarketCap, circMarketCap)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
         stockName=VALUES(stockName), closePrice=VALUES(closePrice), changePercent=VALUES(changePercent),
         volume=VALUES(volume), amount=VALUES(amount), atrValue=VALUES(atrValue),
         stBand=VALUES(stBand), diPlus=VALUES(diPlus), diMinus=VALUES(diMinus),
         adxValue=VALUES(adxValue), market=VALUES(market), industry=VALUES(industry),
         totalMarketCap=VALUES(totalMarketCap), circMarketCap=VALUES(circMarketCap)
    """
    rows = [(
        s['stockCode'], s['stockName'], s['signalType'], s['signalDate'],
        s.get('closePrice'), s.get('changePercent'), s.get('volume'), s.get('amount'),
        s.get('atrValue'), s.get('stBand'), s.get('diPlus'),
        s.get('diMinus'), s.get('adxValue'), s.get('market'),
        s.get('industry', ''),
        s.get('totalMarketCap'), s.get('circMarketCap')
    ) for s in signals]
    cur.executemany(sql, rows)
    conn.commit()
    cur.close()


def get_market(code: str) -> str:
    if code.startswith('6') or code.startswith('9'):
        return 'SH'
    elif code.startswith(('0', '3')):
        return 'SZ'
    return 'OTHER'


# ─── DeepSeek 自动分析 ────────────────────────────────────────────────────────────────
def fetch_holder_info(code: str) -> str:
    """
    获取股票的十大流通股东信息，返回格式化字符串
    """
    try:
        import akshare as ak
        df = ak.stock_circulate_stock_holder(symbol=code)
        if df is None or len(df) == 0:
            return ""
        # 只取最新一期的数据（第一行是最新期）
        latest_date = df.iloc[0]['截止日期'] if '截止日期' in df.columns else ''
        latest_df = df[df['截止日期'] == latest_date] if latest_date else df.head(10)
        holders = []
        for _, row in latest_df.iterrows():
            name = str(row.get('股东名称', ''))
            ratio = str(row.get('占流通股比例', ''))
            holders.append(f"{name}({ratio}%)")
        return "、".join(holders[:10])
    except Exception:
        return ""


def fetch_holder_info_with_flags(code: str) -> tuple:
    """
    获取十大流通股东信息，并识别机构持仓标记
    返回 (holders_str, flags_dict)
    flags_dict: {shebao, mingxing, guoqi, waizi}
    """
    # 社保基金关键词
    SHEBAO_KEYWORDS = ['社保基金', '全国社保', '社保组合']
    # 明星基金经理关键词（知名基金公司和经理名字）
    MINGXING_KEYWORDS = [
        '易方达', '易方达基金', '张坤', '董承非', '谢治宇', '葛兰', '刘彤春',
        '富国基金', '山上基金', '兴证全球', '景顺长城', '中欧瑞富',
        '广发基金', '华夏基金', '汇添忌强', '鹏华基金', '中欧基金',
        '工银瑞信', '工银基金', '华安基金', '南方基金', '广发小盘',
        '董承非', '谢治宇', '张坤', '葛兰', '刘彤春', '刘彤春', '刘彤春',
        '中欧瑞富', '景顺长城', '兴证全球', '汇添忌强',
        '富国天惠', '富国基金', '山上基金', '富国越势'
    ]
    # 国企关键词
    GUOQI_KEYWORDS = [
        '国投', '中证', '中金', '中信', '中建投', '中建信托',
        '中国人寿', '中国人寿保险', '平安保险', '中国人寿资产',
        '国家队', '全国社保基金', '中央汇金', '广州国资',
        '国开投资', '国开证券', '国开基金', '中国证券',
        '中国平安', '平安资产', '广州国资', '国资委'
    ]
    # 外资/北向资金关键词
    WAIZI_KEYWORDS = [
        'QFII', 'qfii', '香港中央结算', '香港结算', '汇丰天下',
        '汇丰天下安全', '贝莱德', '黑石', '金瑞基金', '贝莱德基金',
        '贝莱德', '黑石基金', '先锋新兴', '先锋新兴基金',
        '岛山基金', '马来西亚', '威尔逢', '摩根大通',
        'Vanguard', 'BlackRock', 'Fidelity', 'HSBC', 'UBS', 'JPMorgan',
        '安信证券', '安信金融', '安信资产'
    ]

    try:
        import akshare as ak
        df = ak.stock_circulate_stock_holder(symbol=code)
        if df is None or len(df) == 0:
            return "", {"shebao": False, "mingxing": False, "guoqi": False, "waizi": False}
        latest_date = df.iloc[0]['截止日期'] if '截止日期' in df.columns else ''
        latest_df = df[df['截止日期'] == latest_date] if latest_date else df.head(10)
        holders = []
        holder_names = []
        for _, row in latest_df.iterrows():
            name = str(row.get('股东名称', ''))
            ratio = str(row.get('占流通股比例', ''))
            holders.append(f"{name}({ratio}%)")
            holder_names.append(name)
        holders_str = "、".join(holders[:10])
        all_names = " ".join(holder_names)

        flags = {
            "shebao": any(kw in all_names for kw in SHEBAO_KEYWORDS),
            "mingxing": any(kw in all_names for kw in MINGXING_KEYWORDS),
            "guoqi": any(kw in all_names for kw in GUOQI_KEYWORDS),
            "waizi": any(kw in all_names for kw in WAIZI_KEYWORDS),
        }
        return holders_str, flags
    except Exception:
        return "", {"shebao": False, "mingxing": False, "guoqi": False, "waizi": False}


def extract_ai_score(report_text: str, api_key: str) -> int:
    """
    基于分析报告和信号信息，调用 DeepSeek 生成 AI 买入评分（0-100）
    返回整数评分
    """
    score_prompt = f"""你是一位 A 股量化投资评分师。请根据以下分析报告，给出一个综合买入评分（整数，0-100）。

评分标准：
- 80-100：强烈关注，政策利好显著＋机构重仓＋消息面积极＋情绪处于初期
- 60-79：値得关注，多项指标偷向正面
- 40-59：中性观望，有一定优势但也有明显不确定性
- 20-39：谨慎观望，风险大于机会
- 0-19：回避，基本面差或风险极高

分析报告：
{report_text[:2000]}

请只输出一个整数（不要任何其他文字）："""

    try:
        score_str = call_deepseek(score_prompt, api_key).strip()
        # 提取第一个数字
        import re
        match = re.search(r'\d+', score_str)
        if match:
            score = int(match.group())
            return max(0, min(100, score))
        return 50
    except Exception:
        return 50


def call_deepseek(prompt: str, api_key: str) -> str:
    """
    调用 DeepSeek API 生成分析报告
    """
    import urllib.request, json as json_lib
    payload = json_lib.dumps({
        "model": "deepseek-chat",
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.3,
        "max_tokens": 2000
    }).encode()
    req = urllib.request.Request(
        "https://api.deepseek.com/chat/completions",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}"
        },
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        result = json_lib.loads(resp.read().decode())
        return result["choices"][0]["message"]["content"]


SIGNAL_TYPE_NAMES = {
    'zjxc_long': '多信号（ZJXC DMI主力上穿）',
    'zjxc_short': '空信号（ZJXC DMI主力下空）',
    'bull': 'Bull信号（超级趋势多头）',
    'bear': 'Bear信号（超级趋势空头）',
    'st_bull': 'Bull信号（超级趋势多头）',
    'st_bear': 'Bear信号（超级趋势空头）',
    'qsdd': '趋势起点（庄家上穿散户）',
}


def _analyze_one_signal(sig: dict, api_key: str) -> bool:
    """
    对单条信号执行：补充市值、机构持股、DeepSeek 分析、AI 评分，写入 DB。
    返回 True 表示成功，False 表示跳过或失败。
    """
    code = sig['stockCode']
    name = sig['stockName']
    signal_type = sig['signalType']
    scan_date = sig['signalDate']
    signal_name = SIGNAL_TYPE_NAMES.get(signal_type, signal_type)
    industry = sig.get('industry', '') or ''
    close_price = float(sig.get('closePrice', 0) or 0)
    change_pct = float(sig.get('changePercent', 0) or 0)
    total_mv = int(sig.get('totalMarketCap', 0) or 0)
    circ_mv = int(sig.get('circMarketCap', 0) or 0)

    # 补充市值
    if total_mv == 0 or circ_mv == 0:
        try:
            secid = f"1.{code}" if code.startswith(('6', '9')) else f"0.{code}"
            mv_resp = requests.get(
                'https://push2.eastmoney.com/api/qt/stock/get',
                params={'fltt': '2', 'fields': 'f116,f117', 'secid': secid,
                        'ut': 'b2884a393a59ad64002292a3e90d46a5'},
                timeout=10
            )
            mv_data = mv_resp.json().get('data', {})
            try:
                fetched_total = int(float(mv_data.get('f116') or 0)) if mv_data.get('f116') not in (None, '', '-') else 0
                fetched_circ = int(float(mv_data.get('f117') or 0)) if mv_data.get('f117') not in (None, '', '-') else 0
            except (ValueError, TypeError):
                fetched_total, fetched_circ = 0, 0
            if fetched_total > 0:
                total_mv = int(fetched_total)
                circ_mv = int(fetched_circ) if isinstance(fetched_circ, (int, float)) else total_mv
                _mc = get_db_conn()
                try:
                    _cur = _mc.cursor()
                    _cur.execute(
                        "UPDATE stock_signals SET totalMarketCap=%s, circMarketCap=%s WHERE stockCode=%s AND signalDate=%s",
                        (total_mv, circ_mv, code, scan_date)
                    )
                    _mc.commit()
                    _cur.close()
                finally:
                    _mc.close()
                print(f"[Supplement] {code} market cap: {total_mv/1e8:.1f}亿")
        except Exception as mv_e:
            print(f"[Supplement] {code} market cap failed: {mv_e}")

    # 机构持股
    holders_str, flags = fetch_holder_info_with_flags(code)
    time.sleep(0.5)

    def fmt_mv(v):
        if not v or v == 0:
            return '未知'
        if v >= 1e12:
            return f"{v/1e12:.1f}万亿"
        if v >= 1e8:
            return f"{v/1e8:.1f}亿"
        return f"{v/1e4:.0f}万"

    flags_desc = []
    if flags.get('shebao'): flags_desc.append('社保基金持仓')
    if flags.get('mingxing'): flags_desc.append('明星基金持仓')
    if flags.get('guoqi'): flags_desc.append('国企/国家队持仓')
    if flags.get('waizi'): flags_desc.append('外资/北向资金持仓')
    flags_text = '、'.join(flags_desc) if flags_desc else '暂无机构持仓'
    signal_date_fmt = f"{scan_date[:4]}-{scan_date[4:6]}-{scan_date[6:8]}"

    prompt = f"""你是一位专业的A股市场研究员和基本面分析师。以下股票已由技术指标筛选出来，请完全基于基本面、消息面、政策面、情绪面、机构持仓进行深度分析。

**股票基本信息：**
- 代码/名称：{code} {name}（{industry or '未知行业'}）
- 市值规模：总市值 {fmt_mv(total_mv)}，流通市值 {fmt_mv(circ_mv)}
- 信号日期：{signal_date_fmt}（{signal_name}）
- 信号日收盘价：{close_price:.2f} 元，当日涨跌：{change_pct:+.2f}%
- 机构持仓标记：{flags_text}
- 十大流通股东：{holders_str or '未获取'}

---

**请按以下结构输出分析报告（Markdown 格式，简洁专业，每项不超过200字）：**

## 一、公司基本面

简要介绍公司主营业务、核心产品/服务、在行业内的市场地位和竞争优势。结合市值规模分析是大盘、中盘还是小盘股。

## 二、政策面分析

分析该公司所在行业是否与当前国家政策方向契合（如新质生产力、东数字经济、大规模设备更新、人工智能、新能源、军工等）。列举具体政策文件或专项规划名称（如有）。评估政策对该股的利好程度：强利好 / 中性 / 弱利好。

## 三、消息面 & 关联企业利好

分析以下两点：
1. **近期重要公告**：该公司近期（{signal_date_fmt}前后）是否有重大公告（业绩预告、重大合同、股权激励、回购、并购重组等）。
2. **关联企业利好**：上下游企业、客户、供应商中是否有英伟达、华为、特斯拉、苹果、微软、大众、比亚迪、阿里巴巴、腾讯等工头企业，如有请注明具体合作领域和形式。

## 四、市场情绪面分析

分析以下两点：
1. **行业热度**：该行业近期在市场中的热度和资金关注度如何？是否处于轮动初期、热度顶峰还是冷却期？
2. **股价表现与市场预期**：该股近期走势与同行业对标相比如何？市场对其最新业绩或转型的预期是否已充分反映？

## 五、机构持仓分析

分析以下两点：
1. **机构持仓类型**：根据上述十大流通股东信息，分析是否有社保基金、明星公募基金经理（如张坤、董承非、谢治宇、葡萄城等）、QFII或北向资金持仓。如有，说明这些机构持仓的意义。
2. **机构成本与布局判断**：结合市值规模和行业地位，判断当前价位是否具备机构建仓或加仓的吸引力（即机构成本区间判断）。

## 六、综合评估与风险提示

给出综合评估：
- **基本面评级**：优秀 / 良好 / 一般 / 较差（一句话说明理由）
- **当前时点可关注理由**：结合政策、消息、情绪、机构布局等四个维度给出一句话总结
- **主要风险点**：列举2-3条最关键的风险（如行业竞争加剧、业绩不确定性、政策退潮风险等）

> ℹ️ 注：以下分析仅供参考，不构成投资建议。如无法确认某项具体信息，请标注"需进一步核实"。"""

    try:
        report = call_deepseek(prompt, api_key)
        ai_score = extract_ai_score(report, api_key)
        time.sleep(0.5)

        _conn = get_db_conn()
        try:
            cur = _conn.cursor()
            cur.execute("""
                INSERT INTO llm_reports
                (stockCode, signalType, signalDate, reportContent, createdAt)
                VALUES (%s, %s, %s, %s, NOW())
                ON DUPLICATE KEY UPDATE reportContent=%s, createdAt=NOW()
            """, (code, signal_type, scan_date, report, report))
            flags_json = json.dumps(flags, ensure_ascii=False)
            cur.execute("""
                UPDATE stock_signals
                SET institutionFlags=%s, aiScore=%s, holdersStr=%s
                WHERE stockCode=%s AND signalType=%s AND signalDate=%s
            """, (flags_json, ai_score, holders_str or '', code, signal_type, scan_date))
            _conn.commit()
            cur.close()
            flags_label = ','.join([k for k, v in flags.items() if v]) or 'none'
            print(f"[Supplement] {code} {name} OK | score={ai_score} | flags={flags_label}")
        finally:
            _conn.close()
        return True
    except Exception as e:
        print(f"[Supplement] {code} analysis failed: {e}")
        return False


def auto_analyze_signals(scan_date: str):
    """
    扫描完成后自动对所有新信号进行 DeepSeek 分析，存入 llm_reports 表
    如果该信号已有分析结果，跳过
    """
    import os
    api_key = os.environ.get("DEEPSEEK_API_KEY", "")
    if not api_key:
        print("[AutoAnalysis] DEEPSEEK_API_KEY not set, skipping auto analysis")
        return

    conn = get_db_conn()
    try:
        cur = conn.cursor()
        cur.execute("""
            SELECT ss.id, ss.stockCode, ss.stockName, ss.signalType, ss.signalDate,
                   ss.closePrice, ss.changePercent, ss.industry,
                   ss.totalMarketCap, ss.circMarketCap,
                   ss.diPlus, ss.diMinus, ss.adxValue, ss.atrValue
            FROM stock_signals ss
            LEFT JOIN llm_reports lr ON lr.stockCode = ss.stockCode
                AND lr.signalDate = ss.signalDate AND lr.signalType = ss.signalType
            WHERE ss.signalDate = %s AND lr.id IS NULL
        """, (scan_date,))
        signals = cur.fetchall()
        cols = [d[0] for d in cur.description]
        cur.close()
    finally:
        conn.close()

    if not signals:
        print("[AutoAnalysis] All signals already analyzed")
        return

    print(f"[AutoAnalysis] Analyzing {len(signals)} signals...")
    for row in signals:
        sig = dict(zip(cols, row))
        _analyze_one_signal(sig, api_key)
        time.sleep(1)  # 避免 DeepSeek API 限流

    print(f"[AutoAnalysis] Done. Analyzed {len(signals)} signals.")


def supplement_missing_signal_data():
    """
    启动时补充缺失数据的信号：市值、机构、AI 分析、AI 评分。
    只处理缺失任意一项的信号，已完整的跳过，单个信号不重复执行。
    """
    import os
    api_key = os.environ.get("DEEPSEEK_API_KEY", "")
    if not api_key:
        print("[Supplement] DEEPSEEK_API_KEY not set, skipping")
        return

    conn = get_db_conn()
    try:
        cur = conn.cursor()
        # 筛选：市值缺失 或 机构标记缺失 或 AI 评分缺失 或 无 LLM 报告
        cur.execute("""
            SELECT ss.id, ss.stockCode, ss.stockName, ss.signalType, ss.signalDate,
                   ss.closePrice, ss.changePercent, ss.industry,
                   ss.totalMarketCap, ss.circMarketCap,
                   ss.diPlus, ss.diMinus, ss.adxValue, ss.atrValue
            FROM stock_signals ss
            LEFT JOIN llm_reports lr ON lr.stockCode = ss.stockCode
                AND lr.signalDate = ss.signalDate AND lr.signalType = ss.signalType
            WHERE (ss.totalMarketCap IS NULL OR ss.totalMarketCap = 0 OR ss.circMarketCap IS NULL OR ss.circMarketCap = 0)
               OR ss.institutionFlags IS NULL
               OR ss.aiScore IS NULL
               OR lr.id IS NULL
            ORDER BY ss.signalDate DESC
            LIMIT 200
        """)
        signals = cur.fetchall()
        cols = [d[0] for d in cur.description]
        cur.close()
    finally:
        conn.close()

    if not signals:
        print("[Supplement] No signals need supplement")
        return

    # 去重：同 (stockCode, signalType, signalDate) 只处理一次
    seen = set()
    unique_signals = []
    for row in signals:
        sig = dict(zip(cols, row))
        key = (sig['stockCode'], sig['signalType'], sig['signalDate'])
        if key in seen:
            continue
        seen.add(key)
        unique_signals.append(sig)

    print(f"[Supplement] Processing {len(unique_signals)} signals with missing data...")
    for sig in unique_signals:
        _analyze_one_signal(sig, api_key)
        time.sleep(1)

    print(f"[Supplement] Done. Processed {len(unique_signals)} signals.")


# ─── 主扫描流程 ────────────────────────────────────────────────────────────────
def run_scan(job_id: int, scan_date: str, max_workers: int = 1, limit: int = None, skip_db: bool = False):
    """
    执行全市场扫描
    job_id: scan_jobs 表中的任务 ID
    scan_date: 扫描日期 YYYYMMDD

    核心逻辑：
    1. 扫描开始时批量获取所有股票的行业信息（一次性，速度快）
    2. 对每只股票，从数据库获取完整历史K线（首次全量，后续增量）
    3. 基于完整历史计算信号（确保状态机正确）
    4. 只记录 scan_date 当天触发的信号
    注意：不使用长连接，每次数据库操作都创建独立短连接，避免长时间运行导致连接超时
    """
    if not skip_db:
        update_job_status(job_id, "running")

    global _klines_fail_count
    _klines_fail_count = 0

    all_signals = []
    total_signals = 0
    processed = 0
    errors = 0

    def _log(msg):
        print(msg, flush=True)

    try:
        _log("[Scanner] Step 1/4: Fetching stock list...")
        stock_list = get_stock_list()
        total = len(stock_list)

        # 更新总股票数
        if not skip_db:
            _conn = get_db_conn()
            try:
                cur = _conn.cursor()
                cur.execute("UPDATE scan_jobs SET totalStocks=%s WHERE id=%s", (total, job_id))
                _conn.commit()
                cur.close()
            finally:
                _conn.close()

        if limit:
            stock_list = stock_list.head(limit)
            total = len(stock_list)
            _log(f"[Scanner] (--limit {limit}) Starting scan for {total} stocks on {scan_date}")
        else:
            _log(f"[Scanner] Starting scan for {total} stocks on {scan_date}")

        # 批量获取行业和市值（单线程，避免 py_mini_racer 多线程崩溃）
        all_codes = stock_list['code'].tolist()
        _log("[Scanner] Step 2/4: Fetching industry map...")
        industry_map = fetch_industry_map(all_codes)
        _log("[Scanner] Step 3/4: Fetching market cap...")
        mv_map = fetch_market_cap_map(all_codes)
        _log("[Scanner] Step 4/4: Scanning stocks...")

        # 每只股票需要独立的数据库连接（多线程不能共享连接）
        def process_one(row):
            code = row['code']
            name = row['name']
            market = get_market(code)
            industry = industry_map.get(str(code).zfill(6), industry_map.get(code, ''))
            mv_info = mv_map.get(code, {})
            total_mv = mv_info.get('total_mv')
            circ_mv = mv_info.get('circ_mv')

            # 每个线程独立的数据库连接
            thread_conn = None
            try:
                thread_conn = get_db_conn()
                # 获取完整历史K线（含增量更新）
                df = get_or_update_klines(thread_conn, code, scan_date)
                if df is None or len(df) < 60:
                    return []
                # 将 date 列转为 datetime（scan_stock 需要）
                df = df.copy()
                df['date'] = pd.to_datetime(df['date'], format='%Y%m%d')
                # 基于完整历史计算，只返回 scan_date 当天的信号
                sigs = scan_stock(df, code, name, market, scan_date=scan_date)
                # 为每个信号添加行业和市值信息
                for sig in sigs:
                    sig['industry'] = industry
                    sig['totalMarketCap'] = total_mv
                    sig['circMarketCap'] = circ_mv
                return sigs
            except Exception as e:
                return []
            finally:
                if thread_conn:
                    try:
                        thread_conn.close()
                    except:
                        pass

        stock_rows = stock_list.to_dict('records')

        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            futures = {executor.submit(process_one, row): row for row in stock_rows}
            for future in as_completed(futures):
                processed += 1
                row = futures[future]
                code, name = row.get("code", ""), row.get("name", "")
                try:
                    sigs = future.result(timeout=60)
                    all_signals.extend(sigs)
                    n_sig = len(sigs)
                    print(f"[Scanner] {processed}/{total} {code} {name} {'+' + str(n_sig) if n_sig else ''}")
                except Exception as e:
                    errors += 1
                    print(f"[Scanner] {processed}/{total} {code} {name} err")

                # 每处理 100 只更新数据库进度
                if not skip_db and processed % 100 == 0:
                    current_total = total_signals + len(all_signals)
                    update_job_progress(job_id, processed, current_total)

                # 每 200 只批量写入一次（使用独立短连接）
                if not skip_db and len(all_signals) >= 200:
                    total_signals += len(all_signals)
                    _c = get_db_conn()
                    try:
                        insert_signals(_c, all_signals, scan_date)
                    finally:
                        _c.close()
                    all_signals = []

        # 写入剩余信号
        if all_signals:
            total_signals += len(all_signals)
            if not skip_db:
                _c = get_db_conn()
                try:
                    insert_signals(_c, all_signals, scan_date)
                finally:
                    _c.close()

        if not skip_db:
            update_job_status(job_id, "completed", processed, total_signals)
        print(f"[Scanner] Scan completed: {processed} stocks, signals: {total_signals}, errors: {errors}")
        if _klines_fail_count > 0:
            print(f"[Scanner] K线拉取失败: {_klines_fail_count} 只股票 (详见上方日志)")

        # 扫描完成后自动触发 DeepSeek 分析（异步，不阻塞扫描完成状态）
        if not skip_db and total_signals > 0:
            print(f"[Scanner] Starting auto DeepSeek analysis for {total_signals} signals...")
            try:
                auto_analyze_signals(scan_date)
            except Exception as ae:
                print(f"[Scanner] Auto analysis error (non-fatal): {ae}")

    except Exception as e:
        tb = traceback.format_exc()
        print(f"[Scanner] Fatal error: {e}\n{tb}")
        if not skip_db:
            update_job_status(job_id, "failed", error=str(e))


# ─── 入口 ──────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--supplement", action="store_true", help="启动时补全缺失市值/机构/AI 的信号")
    parser.add_argument("--job-id", type=int)
    parser.add_argument("--scan-date", type=str)
    parser.add_argument("--workers", type=int, default=1,
                        help="并发数，1=单线程(避免 py_mini_racer/V8 崩溃)，可试 2–10")
    parser.add_argument("--limit", type=int, default=None,
                        help="仅扫描前 N 只股票（调试用）")
    parser.add_argument("--test", action="store_true",
                        help="测试模式：不写 DB，仅跑 3 只股票定位卡点")
    args = parser.parse_args()

    if args.supplement:
        supplement_missing_signal_data()
    elif args.test:
        # 测试模式：无 job_id，只跑 3 只，定位卡在哪
        run_scan(0, args.scan_date or "20260320", 1, limit=3, skip_db=True)
    else:
        if args.job_id is None or args.scan_date is None:
            parser.error("--job-id and --scan-date are required when not using --supplement")
        run_scan(args.job_id, args.scan_date, args.workers, limit=args.limit)
