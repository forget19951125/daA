#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
通达信条件选股自动化工具

每 5 分钟执行一次：
  1. 确保通达信金融终端窗口在前台
  2. Ctrl+T 打开选股界面
  3. Tab x4 -> 回车
  4. Tab x5 -> 回车
  5. 等待 3 分钟
  6. Ctrl+T 再次 -> Esc
  7. 解析 tjg.blk，去掉首位市场代码，生成股票代码数组 txt

用法:
  pip install -r requirements-tdx-auto.txt
  python scripts/tdx-auto-selector.py              # 每 5 分钟执行
  python scripts/tdx-auto-selector.py --once       # 只执行一次
  python scripts/tdx-auto-selector.py --minutes 3   # 每 3 分钟执行

输出: scripts/tdx_selected_codes.txt（数组格式，每次覆盖）
"""
import argparse
import os
import sys
import time
import schedule

# 配置
TDX_WINDOW_TITLE = "通达信金融终端"
BLK_PATH = r"D:\通达信\T0002\blocknew\tjg.blk"
OUTPUT_TXT = os.path.join(os.path.dirname(__file__), "tdx_selected_codes.txt")
INTERVAL_MINUTES = 5
WAIT_AFTER_ENTER_SECONDS = 180  # 3 分钟
STEP_DELAY = 5
TAB_INTERVAL = 0.25  # 每次 Tab 之间间隔（秒），避免通达信漏键

try:
    import pyautogui
    import pygetwindow as gw
except ImportError:
    print("请先安装依赖: pip install pyautogui pygetwindow schedule")
    sys.exit(1)

pyautogui.FAILSAFE = False
pyautogui.PAUSE = 0.2


def activate_tdx_window() -> bool:
    """激活通达信窗口"""
    wins = gw.getWindowsWithTitle(TDX_WINDOW_TITLE)
    if not wins:
        for w in gw.getAllWindows():
            t = w.title or ""
            if "通达信" in t and ("金融" in t or "终端" in t or "交易" in t or "行情" in t):
                wins = [w]
                break
        if not wins:
            for w in gw.getAllWindows():
                if "通达信" in (w.title or ""):
                    wins = [w]
                    break
    if not wins:
        return False
    w = wins[0]
    try:
        w.activate()
        time.sleep(0.3)
        return True
    except Exception:
        try:
            w.minimize()
            w.restore()
            time.sleep(0.3)
            return True
        except Exception:
            return False


def run_selector_steps() -> None:
    """执行选股操作步骤"""
    if not activate_tdx_window():
        print(f"[!] 未找到窗口「{TDX_WINDOW_TITLE}」，请确保通达信已打开")
        return
    time.sleep(STEP_DELAY)

    # 步骤 2: Ctrl+T
    print("[*] 步骤 2: Ctrl+T")
    pyautogui.hotkey("ctrl", "t")
    time.sleep(STEP_DELAY)

    # 步骤 3-4: Tab x4 + Enter
    print("[*] 步骤 3-4: Tab x4 + Enter")
    for i in range(4):
        pyautogui.press("tab")
        time.sleep(TAB_INTERVAL)
    pyautogui.press("enter")
    time.sleep(STEP_DELAY)

    # 步骤 4.5: 回车
    print("[*] 步骤 4.5: 回车")
    pyautogui.press("enter")
    time.sleep(STEP_DELAY)

    # 步骤 5-6: Tab x5 + Enter（Tab 间隔加长，避免漏键）
    print("[*] 步骤 5-6: Tab x5 + Enter")
    for i in range(5):
        pyautogui.press("tab")
        time.sleep(TAB_INTERVAL)
    pyautogui.press("enter")
    time.sleep(STEP_DELAY)

    # 步骤 7: 等待 3 分钟
    print(f"[*] 步骤 7: 等待 {WAIT_AFTER_ENTER_SECONDS} 秒...")
    time.sleep(WAIT_AFTER_ENTER_SECONDS)
    time.sleep(STEP_DELAY)

    if not activate_tdx_window():
        print("[!] 等待后无法再次激活窗口，继续后续步骤")
    else:
        time.sleep(STEP_DELAY)
        print("[*] 步骤 8-9: Ctrl+T + Esc")
        pyautogui.hotkey("ctrl", "t")
        time.sleep(STEP_DELAY)
        pyautogui.press("esc")
        time.sleep(STEP_DELAY)

    # 步骤 10: 解析 tjg.blk 并生成 txt
    print("[*] 步骤 10: 生成 codes txt")
    generate_codes_txt()


def generate_codes_txt() -> None:
    """解析 tjg.blk，去掉首位，生成数组形式的 txt 文件"""
    if not os.path.isfile(BLK_PATH):
        print(f"[!] 文件不存在: {BLK_PATH}")
        return

    codes = []
    with open(BLK_PATH, "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            line = line.strip()
            if not line or len(line) < 7:
                continue
            code = line[1:7]
            if code.isdigit():
                codes.append(code)

    seen = set()
    unique = []
    for c in codes:
        if c not in seen:
            seen.add(c)
            unique.append(c)
    os.makedirs(os.path.dirname(OUTPUT_TXT) or ".", exist_ok=True)
    with open(OUTPUT_TXT, "w", encoding="utf-8") as f:
        f.write("[" + ", ".join(repr(c) for c in unique) + "]\n")
        f.write("\n# 共 " + str(len(unique)) + " 只\n")
    print(f"[OK] 已生成 {OUTPUT_TXT}，共 {len(unique)} 只股票")


def job() -> None:
    print(f"\n[{time.strftime('%Y-%m-%d %H:%M:%S')}] 开始执行选股流程")
    try:
        run_selector_steps()
    except Exception as e:
        print(f"[!] 执行出错: {e}")
        import traceback
        traceback.print_exc()


def main() -> None:
    parser = argparse.ArgumentParser(description="通达信条件选股自动化")
    parser.add_argument("--once", action="store_true", help="只执行一次，不启用定时")
    parser.add_argument("--minutes", type=int, default=INTERVAL_MINUTES, help="间隔分钟数")
    args = parser.parse_args()

    if args.once:
        job()
        return

    print(f"通达信选股自动化已启动，每 {args.minutes} 分钟执行一次")
    print("按 Ctrl+C 退出")
    schedule.every(args.minutes).minutes.do(job)
    job()
    while True:
        schedule.run_pending()
        time.sleep(30)


if __name__ == "__main__":
    main()
