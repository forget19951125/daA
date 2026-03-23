"""
A股技术指标计算引擎
实现 Evasive SuperTrend 和 ZJXC_DMI 指标，严格对应 Pine Script 逻辑

信号类型：
  bull       - SuperTrend 趋势转为多头（trend: -1 → 1）
  bear       - SuperTrend 趋势转为空头（trend: 1 → -1）
  zjxc_long  - ZJXC_DMI 多信号（mairu_fast）
  zjxc_short - ZJXC_DMI 空信号（maichu_fast）
  qsdd       - 趋势起点：庄家上穿散户 + 40天内连板<4（排除妖股）
"""
import numpy as np
import pandas as pd
from typing import Tuple


# ─── ATR（Wilder's RMA）────────────────────────────────────────────────────────
def calc_atr(high: pd.Series, low: pd.Series, close: pd.Series, period: int = 13) -> pd.Series:
    """
    ATR，使用 RMA (Wilder's Moving Average) = EMA with alpha=1/period
    与 Pine Script ta.atr() 完全一致
    """
    tr = pd.concat([
        high - low,
        (high - close.shift(1)).abs(),
        (low - close.shift(1)).abs()
    ], axis=1).max(axis=1)
    atr = tr.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    return atr


# ─── Evasive SuperTrend [LuxAlgo] ─────────────────────────────────────────────
def calc_supertrend_signals(
    df: pd.DataFrame,
    atr_len: int = 13,
    mult: float = 3.0,
    threshold: float = 1.0,
    alpha: float = 0.5
) -> Tuple[pd.Series, pd.Series, pd.Series, pd.Series]:
    """
    Evasive SuperTrend 指标计算（对应 Pine Script ATR=13, mult=3.0）

    返回:
        (bull_signal, bear_signal, st_band, trend)
        bull_signal: trend 从 -1 变为 1 的那根K线
        bear_signal: trend 从  1 变为-1 的那根K线
    """
    n = len(df)
    atr = calc_atr(df['high'], df['low'], df['close'], atr_len)
    hl2 = (df['high'] + df['low']) / 2.0

    upper_base = hl2 + mult * atr
    lower_base = hl2 - mult * atr

    trend = np.ones(n, dtype=int)
    st_band = np.full(n, np.nan)

    close_arr = df['close'].values
    atr_arr = atr.values
    upper_arr = upper_base.values
    lower_arr = lower_base.values

    st_band[0] = lower_arr[0]
    trend[0] = 1

    for i in range(1, n):
        prev_band = st_band[i - 1]
        prev_trend = trend[i - 1]

        if np.isnan(prev_band):
            prev_band = lower_arr[i] if prev_trend == 1 else upper_arr[i]

        atr_i = atr_arr[i]
        if np.isnan(atr_i):
            st_band[i] = prev_band
            trend[i] = prev_trend
            continue

        is_noisy = abs(close_arr[i] - prev_band) < (atr_i * threshold)

        if prev_trend == 1:
            if is_noisy:
                band = prev_band - atr_i * alpha
            else:
                band = max(lower_arr[i], prev_band)

            if close_arr[i] < band:
                trend[i] = -1
                st_band[i] = upper_arr[i]
            else:
                trend[i] = 1
                st_band[i] = band
        else:
            if is_noisy:
                band = prev_band + atr_i * alpha
            else:
                band = min(upper_arr[i], prev_band)

            if close_arr[i] > band:
                trend[i] = 1
                st_band[i] = lower_arr[i]
            else:
                trend[i] = -1
                st_band[i] = band

    trend_series = pd.Series(trend, index=df.index)
    st_band_series = pd.Series(st_band, index=df.index)

    bull_signal = (trend_series == 1) & (trend_series.shift(1) == -1)
    bear_signal = (trend_series == -1) & (trend_series.shift(1) == 1)

    return bull_signal, bear_signal, st_band_series, trend_series


# ─── ZJXC_DMI 多空信号 ─────────────────────────────────────────────────────────
def calc_zjxc_dmi_signals(
    df: pd.DataFrame,
    dmi_len: int = 8,
    m_adx_thresh: float = 30.0,
    di_threshold_n: float = 5.0,
    buy_accel_threshold: float = 5.0,
    sell_accel_threshold: float = -6.0,
    diff_threshold_long: float = 1.0,
    diff_threshold_short: float = 7.0,
) -> Tuple[pd.Series, pd.Series, pd.Series, pd.Series, pd.Series]:
    """
    ZJXC_DMI 多空信号计算，严格对应 Pine Script 逻辑（日线参数）。

    Pine Script 日线参数（else if tf == "D"）：
      m_thresh_val = 30, len_val = 8, di_p_spread_val = 0, di_m_spread_val = 0
      di_threshold_n = tpAdx_val==0 ? 5 : tpAdx_val = 5

    核心指标：
      sanhu    = 100 * (HHV(high,55) - close) / (HHV(high,55) - LLV(low,55))
      zhuangjia = EMA(3*K - 2*D, 6)，其中 K/D 基于 34 日 RSV 的 SMA

    多信号 (zjxc_long / mairu_fast)：
      mairu_normal = afterCrossover AND (zhuangjia - sanhu > diff_threshold_long)
                     AND zj_change > buy_accel_threshold AND last_signal != "long"
      dmi_long_filter = plusDI > m_adx_thresh AND adxValue > di_threshold_n
                      = plusDI > 30 AND adxValue > 5
      mairu_fast = mairu_normal AND dmi_long_filter

    空信号 (zjxc_short / maichu_fast)：
      maichu_normal = afterCrossunder AND (sanhu - zhuangjia > diff_threshold_short)
                      AND zj_change < sell_accel_threshold AND last_signal != "short"
      dmi_short_filter = minusDI > m_adx_thresh AND adxValue > di_threshold_n
                       = minusDI > 30 AND adxValue > 5
      maichu_fast = maichu_normal AND dmi_short_filter

    返回:
        (zjxc_long, zjxc_short, di_plus, di_minus, adx)
    """
    high = df['high']
    low = df['low']
    close = df['close']
    n = len(df)

    # ── 1. sanhu（散户指标）──────────────────────────────────────────────────
    M = 55
    hhv_high = high.rolling(M, min_periods=1).max()
    llv_low = low.rolling(M, min_periods=1).min()
    denom = (hhv_high - llv_low).replace(0, np.nan)
    sanhu = 100.0 * (hhv_high - close) / denom
    sanhu = sanhu.fillna(50.0)

    # ── 2. zhuangjia（庄家指标）─────────────────────────────────────────────
    # RSV = (close - LLV(low,34)) / (HHV(high,34) - LLV(low,34)) * 100
    N = 34
    hhv34 = high.rolling(N, min_periods=1).max()
    llv34 = low.rolling(N, min_periods=1).min()
    denom34 = (hhv34 - llv34).replace(0, np.nan)
    rsv = (close - llv34) / denom34 * 100.0
    rsv = rsv.fillna(50.0)

    k = rsv.rolling(3, min_periods=1).mean()   # SMA(rsv, 3)
    d = k.rolling(3, min_periods=1).mean()     # SMA(k, 3)
    j = 3.0 * k - 2.0 * d
    # Pine Script ta.ema(src, length): alpha = 2/(length+1)
    zhuangjia = j.ewm(alpha=2.0 / (6 + 1), min_periods=1, adjust=False).mean()

    # ── 3. DMI（Wilder's RMA，len=8）────────────────────────────────────────
    tr = pd.concat([
        high - low,
        (high - close.shift(1)).abs(),
        (low - close.shift(1)).abs()
    ], axis=1).max(axis=1)

    up_move = high.diff()
    down_move = -low.diff()

    plus_dm = np.where((up_move > down_move) & (up_move > 0), up_move, 0.0)
    minus_dm = np.where((down_move > up_move) & (down_move > 0), down_move, 0.0)

    rma_alpha = 1.0 / dmi_len
    atr_s = tr.ewm(alpha=rma_alpha, min_periods=dmi_len, adjust=False).mean()
    plus_dm_s = pd.Series(plus_dm, index=df.index).ewm(alpha=rma_alpha, min_periods=dmi_len, adjust=False).mean()
    minus_dm_s = pd.Series(minus_dm, index=df.index).ewm(alpha=rma_alpha, min_periods=dmi_len, adjust=False).mean()

    di_plus = 100.0 * plus_dm_s / atr_s
    di_minus = 100.0 * minus_dm_s / atr_s

    dx = 100.0 * (di_plus - di_minus).abs() / (di_plus + di_minus).replace(0, np.nan)
    adx = dx.ewm(alpha=rma_alpha, min_periods=dmi_len, adjust=False).mean()

    # ── 4. 庄家变化率 ────────────────────────────────────────────────────────
    zj_change = zhuangjia.diff()

    # ── 5. 交叉状态（模拟 Pine Script var bool）──────────────────────────────
    # 庄家上穿散户：crossover(zhuangjia, sanhu)
    crossover = (zhuangjia > sanhu) & (zhuangjia.shift(1) <= sanhu.shift(1))
    # 庄家下穿散户：crossunder(zhuangjia, sanhu)
    crossunder = (zhuangjia < sanhu) & (zhuangjia.shift(1) >= sanhu.shift(1))

    # ── 6. 逐行模拟状态机 ────────────────────────────────────────────────────
    sanhu_arr = sanhu.values
    zhuangjia_arr = zhuangjia.values
    zj_change_arr = zj_change.values
    di_plus_arr = di_plus.values
    di_minus_arr = di_minus.values
    adx_arr = adx.values
    crossover_arr = crossover.values
    crossunder_arr = crossunder.values

    zjxc_long_arr = np.zeros(n, dtype=bool)
    zjxc_short_arr = np.zeros(n, dtype=bool)

    after_crossover = False
    after_crossunder = False
    last_signal = "none"

    for i in range(n):
        # 更新交叉状态
        # 注意：Pine Script 原始逻辑中，crossover/crossunder 不重置 last_signal
        # last_signal 只由 mairu_fast/maichu_fast 更新
        # 这确保了多信号触发后，必须等到空信号才能再次触发多信号
        if crossover_arr[i]:
            after_crossover = True
            after_crossunder = False
        if crossunder_arr[i]:
            after_crossunder = True
            after_crossover = False

        adx_i = adx_arr[i]
        di_p = di_plus_arr[i]
        di_m = di_minus_arr[i]
        zj_ch = zj_change_arr[i]
        diff_long = zhuangjia_arr[i] - sanhu_arr[i]
        diff_short = sanhu_arr[i] - zhuangjia_arr[i]

        if np.isnan(adx_i) or np.isnan(di_p) or np.isnan(di_m):
            continue

        # Pine Script 真实条件（对应源码第 306-309 行）：
        # dmi_long_filter  = plusDI > m_adx_thresh AND adxValue > di_threshold_n
        # dmi_short_filter = minusDI > m_adx_thresh AND adxValue > di_threshold_n
        dmi_long_filter = (di_p > m_adx_thresh) and (adx_i > di_threshold_n)
        dmi_short_filter = (di_m > m_adx_thresh) and (adx_i > di_threshold_n)

        # 多信号：afterCrossover + 开口 + 加速 + DMI + 未触发过
        mairu_normal = (after_crossover
                        and diff_long > diff_threshold_long
                        and (not np.isnan(zj_ch)) and zj_ch > buy_accel_threshold
                        and last_signal != "long")
        mairu_fast = mairu_normal and dmi_long_filter

        # 空信号：afterCrossunder + 开口 + 加速 + DMI + 未触发过
        maichu_normal = (after_crossunder
                         and diff_short > diff_threshold_short
                         and (not np.isnan(zj_ch)) and zj_ch < sell_accel_threshold
                         and last_signal != "short")
        maichu_fast = maichu_normal and dmi_short_filter

        if mairu_fast:
            zjxc_long_arr[i] = True
            last_signal = "long"

        if maichu_fast:
            zjxc_short_arr[i] = True
            last_signal = "short"

    zjxc_long = pd.Series(zjxc_long_arr, index=df.index)
    zjxc_short = pd.Series(zjxc_short_arr, index=df.index)

    return zjxc_long, zjxc_short, di_plus, di_minus, adx


# ─── 趋势起点信号（通达信公式）──────────────────────────────────────────────────
def _get_limit_pct(stock_code: str) -> float:
    """根据股票代码返回涨停幅度：沪/深主板10%，创业板/科创板20%，北交所30%"""
    code = str(stock_code).zfill(6)
    if code.startswith(('4', '8')):
        return 0.3  # 北交所
    if code.startswith(('30', '68')):
        return 0.2  # 创业板、科创板
    return 0.1  # 沪深主板 60/00/90


def calc_trend_start_signal(
    df: pd.DataFrame,
    stock_code: str,
    M: int = 55,
    N: int = 34,
    lbts_window: int = 40,
    lbts_max: int = 4,
) -> pd.Series:
    """
    趋势起点信号，对应通达信公式：
      XG := CROSS(庄家,散户) AND HHV(LBTS,40)<4

    核心逻辑：
      - 散户 = 100*(HHV(HIGH,M)-CLOSE)/(HHV(HIGH,M)-LLV(LOW,M))
      - 庄家 = EMA(J,6)，J=3*K-2*D，K/D 来自 34 日 RSV 的 SMA(3)
      - 涨停 = C=H AND C>=REF(C,1)*(1+涨跌幅)
      - LBTS = 连续涨停天数（BARSLASTCOUNT）
      - 信号 = 庄家上穿散户 AND 40天内最大连板<4（排除妖股）
    """
    high = df['high']
    low = df['low']
    close = df['close']
    n = len(df)

    # 1. 散户、庄家（与 ZJXC 公式一致）
    hhv_high = high.rolling(M, min_periods=1).max()
    llv_low = low.rolling(M, min_periods=1).min()
    denom = (hhv_high - llv_low).replace(0, np.nan)
    sanhu = 100.0 * (hhv_high - close) / denom
    sanhu = sanhu.fillna(50.0)

    hhv34 = high.rolling(N, min_periods=1).max()
    llv34 = low.rolling(N, min_periods=1).min()
    denom34 = (hhv34 - llv34).replace(0, np.nan)
    rsv = (close - llv34) / denom34 * 100.0
    rsv = rsv.fillna(50.0)

    k = rsv.rolling(3, min_periods=1).mean()
    d = k.rolling(3, min_periods=1).mean()
    j = 3.0 * k - 2.0 * d
    zhuangjia = j.ewm(alpha=2.0 / (6 + 1), min_periods=1, adjust=False).mean()

    # 2. 庄家上穿散户
    crossover = (zhuangjia > sanhu) & (zhuangjia.shift(1) <= sanhu.shift(1))

    # 3. 涨停判断：C=H AND C>=REF(C,1)*(1+涨跌幅)
    limit_pct = _get_limit_pct(stock_code)
    ref_close = close.shift(1)
    zt_price = ref_close * (1.0 + limit_pct)
    zt = (
        (close >= high - 1e-6)  # C=H（允许浮点误差）
        & (close >= zt_price - 1e-6)
        & ref_close.notna()
    )

    # 4. LBTS：连续涨停天数（BARSLASTCOUNT）
    lbts = np.zeros(n)
    for i in range(n):
        if zt.iloc[i]:
            lbts[i] = 1 if i == 0 else (lbts[i - 1] + 1)
        else:
            lbts[i] = 0
    lbts_series = pd.Series(lbts, index=df.index)

    # 5. HHV(LBTS, 40)：40天内最大连板数
    max_lbts = lbts_series.rolling(lbts_window, min_periods=1).max()

    # 6. 信号：CROSS(庄家,散户) AND HHV(LBTS,40)<4
    qsdd_signal = crossover & (max_lbts < lbts_max)

    return qsdd_signal


# ─── 单股扫描入口 ──────────────────────────────────────────────────────────────
def scan_stock(df: pd.DataFrame, stock_code: str, stock_name: str, market: str,
               scan_date: str = None) -> list:
    """
    扫描单只股票，返回指定日期触发的信号列表。

    参数:
        df: 日线数据 DataFrame，包含 date, open, high, low, close, volume 列
        stock_code: 股票代码
        stock_name: 股票名称
        market: 市场 (SH/SZ)
        scan_date: 目标扫描日期 YYYYMMDD，若为 None 则取最后一根K线

    返回:
        信号列表，每个信号为 dict（只有 scan_date 当天触发的信号才会返回）
    """
    if df is None or len(df) < 60:
        return []

    df = df.copy()
    df = df.sort_values('date').reset_index(drop=True)

    # 将日期列统一为 YYYYMMDD 字符串
    df['date_str'] = df['date'].apply(lambda d: str(d)[:10].replace('-', ''))

    if scan_date:
        matched = df[df['date_str'] == scan_date]
        if matched.empty:
            return []
        today_idx = matched.index[0]
    else:
        today_idx = len(df) - 1

    today_date = df['date_str'].iloc[today_idx]

    signals = []

    try:
        # SuperTrend Bull/Bear
        bull_sig, bear_sig, st_band, trend = calc_supertrend_signals(df)
        # ZJXC_DMI 多空
        zjxc_long, zjxc_short, di_plus, di_minus, adx = calc_zjxc_dmi_signals(df)
        # 趋势起点
        qsdd_signal = calc_trend_start_signal(df, stock_code)
        # ATR
        atr = calc_atr(df['high'], df['low'], df['close'])

        close_price = float(df['close'].iloc[today_idx])
        prev_close = float(df['close'].iloc[today_idx - 1]) if today_idx > 0 else close_price
        change_pct = (close_price - prev_close) / prev_close * 100 if prev_close != 0 else 0.0
        volume = int(df['volume'].iloc[today_idx])
        # 成交额估算：volume(手) × 100(股/手) × close_price(元/股)
        amount = int(volume * 100 * close_price)
        atr_val = float(atr.iloc[today_idx]) if not np.isnan(atr.iloc[today_idx]) else None
        st_val = float(st_band.iloc[today_idx]) if not np.isnan(st_band.iloc[today_idx]) else None
        di_plus_val = float(di_plus.iloc[today_idx]) if not np.isnan(di_plus.iloc[today_idx]) else None
        di_minus_val = float(di_minus.iloc[today_idx]) if not np.isnan(di_minus.iloc[today_idx]) else None
        adx_val = float(adx.iloc[today_idx]) if not np.isnan(adx.iloc[today_idx]) else None

        base_signal = {
            'stockCode': stock_code,
            'stockName': stock_name,
            'signalDate': today_date,
            'closePrice': round(close_price, 3),
            'changePercent': round(change_pct, 3),
            'volume': volume,
            'amount': amount,
            'atrValue': round(atr_val, 4) if atr_val is not None else None,
            'stBand': round(st_val, 3) if st_val is not None else None,
            'diPlus': round(di_plus_val, 4) if di_plus_val is not None else None,
            'diMinus': round(di_minus_val, 4) if di_minus_val is not None else None,
            'adxValue': round(adx_val, 4) if adx_val is not None else None,
            'market': market,
        }

        if bull_sig.iloc[today_idx]:
            signals.append({**base_signal, 'signalType': 'bull'})

        if bear_sig.iloc[today_idx]:
            signals.append({**base_signal, 'signalType': 'bear'})

        if zjxc_long.iloc[today_idx]:
            signals.append({**base_signal, 'signalType': 'zjxc_long'})

        if zjxc_short.iloc[today_idx]:
            signals.append({**base_signal, 'signalType': 'zjxc_short'})

        if qsdd_signal.iloc[today_idx]:
            signals.append({**base_signal, 'signalType': 'qsdd'})

    except Exception as e:
        import traceback
        print(f"[Scanner] Error processing {stock_code} {stock_name}: {e}\n{traceback.format_exc()}")

    return signals
