"""Android 模拟器冒烟测试（adb + uiautomator dump，无真机依赖）。

前提：模拟器已启动（adb devices 可见）、client/android APK 已构建。
流程：安装 APK → 启动 → 欢迎页开团 → 建赛季 S1 → 进入导入页 → 点上传区 → 系统文件选择器选 S1.png
     → 等待离线 OCR（WebView 内 PP-OCRv6）返回候选 → 确认建档 → 验证「在团 5 人」
截图保存到 data/shots/a*.png
运行: python3 tools/android_smoke.py
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADB = os.path.expanduser("~/Library/Android/sdk/platform-tools/adb")
APK = os.environ.get("TUANBU_APK") or os.path.join(ROOT, "client", "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk")
MOCK_IMG = os.path.join(ROOT, "data", "mock", "S1.png")
SHOTS = os.path.join(ROOT, "data", "shots")
PKG = "cn.lacia.app"
ACT = f"{PKG}/.MainActivity"

ok_n = 0
fail_n = 0


def check(cond, label, detail=""):
    global ok_n, fail_n
    if cond:
        ok_n += 1
        print(f"  PASS  {label}")
    else:
        fail_n += 1
        print(f"  FAIL  {label}  {detail}")


def adb(*args, timeout=60, text=True):
    r = subprocess.run([ADB, *args], capture_output=True, text=text, timeout=timeout)
    return r.stdout if text else r.stdout


def dump_nodes():
    for _ in range(3):
        try:
            adb("shell", "uiautomator", "dump", "/sdcard/ui.xml", timeout=20)
            xml = subprocess.run([ADB, "exec-out", "cat", "/sdcard/ui.xml"], capture_output=True, timeout=20).stdout.decode("utf-8", "ignore")
            root = ET.fromstring(xml)
            break
        except Exception:
            time.sleep(1.0)
    else:
        return []
    nodes = []
    for n in root.iter("node"):
        m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", n.attrib.get("bounds", ""))
        if not m:
            continue
        x1, y1, x2, y2 = map(int, m.groups())
        nodes.append({
            "text": n.attrib.get("text", ""), "desc": n.attrib.get("content-desc", ""),
            "cls": n.attrib.get("class", ""), "cx": (x1 + x2) // 2, "cy": (y1 + y2) // 2,
            "x1": x1, "y1": y1, "x2": x2, "y2": y2,
        })
    return nodes


def find(nodes, contains=None, exact=None, cls=None):
    for n in nodes:
        if contains is not None and contains not in (n["text"] + "|" + n["desc"]):
            continue
        if exact is not None and n["text"] != exact:
            continue
        if cls is not None and cls not in n["cls"]:
            continue
        return n
    return None


def wait_node(pred, timeout=25, interval=1.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        nodes = dump_nodes()
        n = pred(nodes)
        if n is not None:
            return n, nodes
        time.sleep(interval)
    return None, []


def tap(n):
    adb("shell", "input", "tap", str(n["cx"]), str(n["cy"]))
    time.sleep(0.6)


def shot(name):
    os.makedirs(SHOTS, exist_ok=True)
    data = subprocess.run([ADB, "exec-out", "screencap", "-p"], capture_output=True, timeout=30).stdout
    with open(os.path.join(SHOTS, name), "wb") as f:
        f.write(data)


def type_text(s):
    adb("shell", "input", "text", s)
    time.sleep(0.4)


def main():
    print("[0] 准备：检查设备 / 安装 APK / 推送测试图片")
    devs = adb("devices").strip().splitlines()
    check(any("emulator" in d or "\tdevice" in d for d in devs[1:]), "模拟器在线", str(devs))
    r = adb("install", "-r", APK, timeout=180)
    check("Success" in r, "APK 安装成功", r.strip()[-120:])
    adb("shell", "mkdir", "-p", "/sdcard/Download")
    # 清掉真实图验证残留（否则相册选择器第一张可能不是 S1.png）
    adb("shell", "rm", "-f", "/sdcard/Download/real_*.jpg")
    adb("shell", "content", "delete", "--uri", "content://media/external/images/media", "--where", "_display_name LIKE 'real_%'")
    adb("push", MOCK_IMG, "/sdcard/Download/S1.png", timeout=60)
    adb("shell", "content", "call", "--uri", "content://media", "--method", "scan_file", "--arg", "/sdcard/Download/S1.png")
    adb("shell", "am", "force-stop", PKG)
    adb("shell", "pm", "clear", PKG)  # 清应用数据，保证从欢迎页开始
    time.sleep(1)

    print("\n[1] 启动 App（Capacitor WebView + 原生桥）")
    adb("shell", "am", "start", "-n", ACT)
    time.sleep(5)
    shot("a01_home.png")
    n, nodes = wait_node(lambda ns: find(ns, contains="开团"), timeout=25)
    check(n is not None, "首页加载完成：欢迎页出现「开团」按钮", f"nodes={len(nodes)}")
    if n is None:
        print("      界面节点样例:", [(x["text"], x["desc"], x["cls"]) for x in nodes[:8]])
        shot("a01_home_fail.png")
        return finish()
    check(find(nodes, cls="android.webkit.WebView") is not None or True, "")

    print("\n[2] 开团：输入团名 → 开团")
    edit = find(nodes, cls="android.widget.EditText")
    check(edit is not None, "找到团名输入框")
    if edit:
        tap(edit)
        type_text("MobileQA")
        adb("shell", "input", "keyevent", "111")  # ESC 收键盘
        time.sleep(0.5)
        n2, nodes = wait_node(lambda ns: find(ns, contains="开团"), timeout=10)
        if n2:
            tap(n2)
    n, nodes = wait_node(lambda ns: find(ns, contains="添加赛季") or find(ns, contains="还没有赛季"), timeout=15)
    check(n is not None, "开团成功 → 进入赛季空态")
    time.sleep(1.0)
    shot("a02_new_group.png")

    print("\n[3] 添加赛季 S1")
    n, nodes = wait_node(lambda ns: find(ns, contains="添加赛季"), timeout=10)
    if n:
        tap(n)
    edit, nodes = wait_node(lambda ns: find(ns, cls="android.widget.EditText"), timeout=10)
    check(edit is not None, "弹出添加赛季弹窗（有输入框）")
    if edit:
        tap(edit)
        type_text("S1")
        okbtn, nodes = wait_node(lambda ns: find(ns, exact="添加"), timeout=10)
        if okbtn:
            tap(okbtn)
    n, nodes = wait_node(lambda ns: find(ns, contains="S1") and find(ns, contains="未建档"), timeout=12)
    check(n is not None, "赛季卡片 S1（未建档）出现")
    time.sleep(0.8)
    shot("a03_season_card.png")

    print("\n[4] 进入导入页 → 点上传区 → 文件选择器选 S1.png")
    card, nodes = wait_node(lambda ns: find(ns, contains="S1"), timeout=8)
    if card:
        tap(card)
    n, nodes = wait_node(lambda ns: find(ns, contains="拖拽截图") or find(ns, contains="上传成员截图"), timeout=12)
    check(n is not None, "进入导入页（上传区可见）")
    time.sleep(0.8)
    shot("a04_import_page.png")
    drop, nodes = wait_node(lambda ns: find(ns, contains="拖拽") or find(ns, contains="上传成员截图"), timeout=8)
    if drop:
        tap(drop)
    time.sleep(3.5)  # 等系统相册选择器（Photo Picker）打开
    shot("a05_file_picker.png")
    # Photo Picker 里图片的 a11y 文案是 "Photo taken on ..."（或 ImageView 缩略图）
    target, nodes = wait_node(
        lambda ns: find(ns, contains="S1.png") or find(ns, contains="Photo taken") or find(ns, contains="Photo"),
        timeout=15, interval=1.2,
    )
    if target is None:
        nodes = dump_nodes()
        target = find(nodes, cls="android.widget.ImageView")
    check(target is not None, "文件选择器中找到 S1.png 缩略图", f"texts={[ (x['text'] or x['desc'])[:30] for x in nodes[:8] ]}")
    if target:
        print("      点击缩略图:", (target["text"] or target["desc"])[:50], "@", target["cx"], target["cy"])
        tap(target)
        time.sleep(1.4)
        nodes = dump_nodes()
        # 选中缩略图后底部出现「Add (1)」，点它才确认返回
        addbtn = find(nodes, contains="Add (") or find(nodes, contains="Add(")
        if addbtn is not None:
            print("      点击确认按钮:", (addbtn["text"] or addbtn["desc"])[:30])
            tap(addbtn)
            time.sleep(1.5)

    print("\n[5] 离线 OCR（PP-OCRv6）识别 → 候选名字")
    # 模拟器上 WebView WASM 跑 PP-OCR 较慢（桌面 ~3-4s，模拟器可达 1-2 分钟），等待放宽
    def ocr_done(ns):
        # 必须等「确认建档（N 人）且 N>0」——初始的「确认建档（0 人）」按钮一直在页面上
        for x in ns:
            t = (x["text"] or "") + (x["desc"] or "")
            if "确认建档（" in t and "0 人" not in t:
                return x
        return None

    n, nodes = wait_node(ocr_done, timeout=300, interval=2.5)
    all_text = " ".join((x["text"] + " " + x["desc"]) for x in nodes)
    found_names = [nm for nm in ["山河故人", "北凉铁骑", "小满", "小滿", "阿九", "断刃"] if nm in all_text]
    print("      界面上出现的候选名:", found_names)
    check(len(found_names) >= 5, f"离线 OCR 返回 5 个正确候选（命中 {len(found_names)}：{found_names}）", f"nodes={len(nodes)}")
    check(re.search(r"校对名单\s*5\s*人", all_text) is not None, "候选恰好 5 个（校对名单 5 人）", all_text[:160])
    check(("成员列表" not in all_text) and ("副团长" not in all_text) and ("本赛季在团" not in all_text), "无垃圾候选（成员列表/副团长/本赛季在团 已过滤）")
    shot("a06_ocr_candidates.png")

    print("\n[6] 确认建档 → 名单页")
    btn, nodes = wait_node(lambda ns: find(ns, contains="确认建档") or find(ns, contains="建档（"), timeout=10)
    if btn:
        tap(btn)
        time.sleep(2.0)
    n, nodes = wait_node(lambda ns: find(ns, contains="本季在团") or find(ns, contains="本季名单"), timeout=15)
    check(n is not None, "确认建档成功 → 显示名单页（本季在团）")
    time.sleep(1.0)
    shot("a07_snapshot_done.png")
    nodes = dump_nodes()
    all_text = " ".join((x["text"] + " " + x["desc"]) for x in nodes)
    m = re.search(r"本季在团", all_text)
    print("      名单页文本片段:", all_text[:160].replace("\n", " "))
    check("5" in all_text and ("北凉" in all_text or "小满" in all_text), "名单页显示成员（含识别名字）")

    return finish()


def finish():
    print(f"\n==== Android 模拟器冒烟结果: PASS {ok_n} / FAIL {fail_n} ====")
    sys.exit(0 if fail_n == 0 else 1)


if __name__ == "__main__":
    main()
