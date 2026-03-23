"""
Python 指标计算引擎单元测试
验证 SuperTrend Bull/Bear 和 ZJXC_DMI 多空信号计算逻辑的正确性
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np
import pandas as pd
import pytest
from indicators import calc_atr, calc_supertrend_signals, calc_zjxc_dmi_signals, calc_trend_start_signal, scan_stock


def make_df(n=200, seed=42):
    """生成模拟日线数据"""
    rng = np.random.default_rng(seed)
    close = 100.0 + np.cumsum(rng.normal(0, 1, n))
    close = np.maximum(close, 1.0)
    high = close * (1 + rng.uniform(0, 0.03, n))
    low = close * (1 - rng.uniform(0, 0.03, n))
    volume = rng.integers(100000, 5000000, n)
    dates = pd.date_range("2025-01-01", periods=n, freq="B")
    return pd.DataFrame({
        "date": dates,
        "open": close * (1 + rng.uniform(-0.01, 0.01, n)),
        "high": high,
        "low": low,
        "close": close,
        "volume": volume,
    })


class TestATR:
    def test_atr_length(self):
        df = make_df(100)
        atr = calc_atr(df["high"], df["low"], df["close"], period=13)
        assert len(atr) == 100

    def test_atr_positive(self):
        df = make_df(100)
        atr = calc_atr(df["high"], df["low"], df["close"], period=13)
        valid = atr.dropna()
        assert (valid > 0).all(), "ATR should be positive"

    def test_atr_period_14(self):
        """验证 ATR 在足够数据后不为 NaN"""
        df = make_df(200)
        atr = calc_atr(df["high"], df["low"], df["close"], period=13)
        assert not np.isnan(atr.iloc[50])


class TestSuperTrend:
    def test_returns_four_series(self):
        df = make_df(200)
        result = calc_supertrend_signals(df, atr_len=13, mult=3.0)
        assert len(result) == 4

    def test_bull_bear_exclusive(self):
        """同一根 K 线不能同时出现 bull 和 bear 信号"""
        df = make_df(200)
        bull, bear, _, _ = calc_supertrend_signals(df)
        assert not (bull & bear).any(), "Bull and Bear signals should not occur on same bar"

    def test_trend_values(self):
        """趋势值只能是 1 或 -1"""
        df = make_df(200)
        _, _, _, trend = calc_supertrend_signals(df)
        unique_trends = set(trend.dropna().unique())
        assert unique_trends.issubset({1, -1}), f"Trend should only be 1 or -1, got {unique_trends}"

    def test_bull_signal_trend_change(self):
        """Bull 信号必须发生在趋势从 -1 变为 1 的位置"""
        df = make_df(300)
        bull, bear, _, trend = calc_supertrend_signals(df)
        bull_indices = bull[bull].index
        for idx in bull_indices:
            pos = df.index.get_loc(idx)
            if pos > 0:
                prev_idx = df.index[pos - 1]
                assert trend[idx] == 1, "Trend at bull signal should be 1"
                assert trend[prev_idx] == -1, "Previous trend at bull signal should be -1"

    def test_bear_signal_trend_change(self):
        """Bear 信号必须发生在趋势从 1 变为 -1 的位置"""
        df = make_df(300)
        bull, bear, _, trend = calc_supertrend_signals(df)
        bear_indices = bear[bear].index
        for idx in bear_indices:
            pos = df.index.get_loc(idx)
            if pos > 0:
                prev_idx = df.index[pos - 1]
                assert trend[idx] == -1, "Trend at bear signal should be -1"
                assert trend[prev_idx] == 1, "Previous trend at bear signal should be 1"

    def test_st_band_not_all_nan(self):
        """SuperTrend 轨道值不应全为 NaN"""
        df = make_df(200)
        _, _, st_band, _ = calc_supertrend_signals(df)
        assert st_band.notna().sum() > 100


class TestZJXCDMI:
    def test_returns_five_series(self):
        df = make_df(200)
        result = calc_zjxc_dmi_signals(df)
        assert len(result) == 5

    def test_di_values_non_negative(self):
        """DI+ 和 DI- 应为非负数"""
        df = make_df(200)
        _, _, di_plus, di_minus, adx = calc_zjxc_dmi_signals(df)
        assert (di_plus.dropna() >= 0).all(), "DI+ should be non-negative"
        assert (di_minus.dropna() >= 0).all(), "DI- should be non-negative"

    def test_adx_range(self):
        """ADX 应在 0-100 范围内"""
        df = make_df(200)
        _, _, _, _, adx = calc_zjxc_dmi_signals(df)
        valid_adx = adx.dropna()
        assert (valid_adx >= 0).all(), "ADX should be >= 0"
        assert (valid_adx <= 100).all(), "ADX should be <= 100"

    def test_long_short_exclusive(self):
        """同一根 K 线不能同时出现多头和空头信号"""
        df = make_df(300)
        zjxc_long, zjxc_short, _, _, _ = calc_zjxc_dmi_signals(df)
        assert not (zjxc_long & zjxc_short).any(), "Long and Short signals should not occur on same bar"

    def test_returns_boolean_series(self):
        """多空信号应为布尔型 Series"""
        df = make_df(200)
        zjxc_long, zjxc_short, _, _, _ = calc_zjxc_dmi_signals(df)
        assert zjxc_long.dtype == bool, "zjxc_long should be boolean"
        assert zjxc_short.dtype == bool, "zjxc_short should be boolean"

    def test_signal_count_reasonable(self):
        """200 根K线中信号数量应在合理范围内（不应全部触发）"""
        df = make_df(300)
        zjxc_long, zjxc_short, _, _, _ = calc_zjxc_dmi_signals(df)
        total_signals = zjxc_long.sum() + zjxc_short.sum()
        assert total_signals < 50, f"Too many signals: {total_signals}, likely a logic error"


class TestScanStock:
    def test_returns_list(self):
        df = make_df(200)
        result = scan_stock(df, "000001", "平安銀行", "SZ")
        assert isinstance(result, list)

    def test_insufficient_data_returns_empty(self):
        """数据不足 60 根时返回空列表"""
        df = make_df(30)
        result = scan_stock(df, "000001", "平安銀行", "SZ")
        assert result == []

    def test_scan_date_not_in_data_returns_empty(self):
        """指定的 scan_date 在数据中不存在（停牌）时返回空列表"""
        df = make_df(200)  # 日期从 2025-01-01 开始
        result = scan_stock(df, "000001", "平安銀行", "SZ", scan_date="20240101")
        assert result == [], "Should return empty when scan_date not in data"

    def test_scan_date_matches_correct_bar(self):
        """指定 scan_date 时，信号日期应与 scan_date 一致"""
        df = make_df(300)
        mid_date = str(df['date'].iloc[150])[:10].replace('-', '')
        result = scan_stock(df, "000001", "平安銀行", "SZ", scan_date=mid_date)
        for signal in result:
            assert signal["signalDate"] == mid_date, \
                f"Signal date {signal['signalDate']} should match scan_date {mid_date}"

    def test_scan_date_last_bar(self):
        """指定 scan_date 为最后一天，结果与不指定时一致"""
        df = make_df(300)
        last_date = str(df['date'].iloc[-1])[:10].replace('-', '')
        result_with_date = scan_stock(df, "000001", "平安銀行", "SZ", scan_date=last_date)
        result_no_date = scan_stock(df, "000001", "平安銀行", "SZ")
        assert len(result_with_date) == len(result_no_date)

    def test_trend_start_signal_returns_boolean(self):
        """趋势起点信号返回布尔序列"""
        df = make_df(200)
        qsdd = calc_trend_start_signal(df, "000001")
        assert len(qsdd) == len(df)
        assert qsdd.dtype == bool

    def test_trend_start_limit_pct_by_market(self):
        """不同市场涨停幅度正确：主板10%，创业板20%，北交所30%"""
        from indicators import _get_limit_pct
        assert _get_limit_pct("600000") == 0.1
        assert _get_limit_pct("000001") == 0.1
        assert _get_limit_pct("300001") == 0.2
        assert _get_limit_pct("688001") == 0.2
        assert _get_limit_pct("430001") == 0.3
        assert _get_limit_pct("830001") == 0.3

    def test_signal_structure(self):
        """信号数据结构正确，signalType 为五种之一"""
        df = make_df(300)
        result = scan_stock(df, "000001", "平安銀行", "SZ")
        for signal in result:
            assert "stockCode" in signal
            assert "stockName" in signal
            assert "signalType" in signal
            assert "signalDate" in signal
            assert "closePrice" in signal
            assert "changePercent" in signal
            assert signal["signalType"] in ("bull", "bear", "zjxc_long", "zjxc_short", "qsdd"), \
                f"Unknown signalType: {signal['signalType']}"
            assert signal["stockCode"] == "000001"
            assert signal["stockName"] == "平安銀行"
            assert signal["market"] == "SZ"

    def test_signal_date_format(self):
        """信号日期格式为 YYYYMMDD"""
        df = make_df(300)
        result = scan_stock(df, "000001", "平安銀行", "SZ")
        for signal in result:
            assert len(signal["signalDate"]) == 8, f"Date format error: {signal['signalDate']}"
            assert signal["signalDate"].isdigit(), f"Date should be digits: {signal['signalDate']}"


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
