"""Android 系统返回键/返回手势实测（模拟器 adb）：名册 → 档案 → BACK → 应回名册 → BACK → 应回赛季详情。

前提：模拟器在线；APK 已构建（client/android/app/build/outputs/apk/debug/app-debug.apk）。
运行: python3 tools/android_back_test.py
"""
from __future__ import annotations

import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import android_smoke as sm  # noqa: E402


def dump_text(nodes) -> str:
    return " ".join(((x["text"] or "") + " " + (x["desc"] or "")) for x in nodes)


def in_app() -> bool:
    out = sm.adb("shell", "dumpsys activity activities | grep -E 'ResumedActivity' | head -1")
    return sm.PKG in out


def press_back():
    sm.adb("shell", "input", "keyevent", "4")
    time.sleep(1.2)


def main():
    r = sm.adb("install", "-r", sm.APK, timeout=180)
    print("install:", "Success" in r)
    sm.adb("shell", "am", "force-stop", sm.PKG)
    sm.adb("shell", "pm", "clear", sm.PKG)
    time.sleep(1)
    sm.adb("shell", "am", "start", "-n", sm.ACT)
    time.sleep(5)

    # 1) 开团
    n, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="开团"), timeout=25)
    assert n, "欢迎页未就绪"
    edit = sm.find(nodes, cls="android.widget.EditText")
    sm.tap(edit)
    sm.type_text("BackQA")
    sm.adb("shell", "input", "keyevent", "111")
    time.sleep(0.5)
    n2, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="开团"), timeout=10)
    sm.tap(n2)
    sm.wait_node(lambda ns: sm.find(ns, contains="添加赛季"), timeout=15)

    # 2) 建赛季 S1 → 进赛季卡（进导入页）
    n, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="添加赛季"), timeout=10)
    sm.tap(n)
    edit, nodes = sm.wait_node(lambda ns: sm.find(ns, cls="android.widget.EditText"), timeout=10)
    sm.tap(edit)
    sm.type_text("S1")
    okbtn, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="添加"), timeout=10)
    sm.tap(okbtn)
    sm.wait_node(lambda ns: sm.find(ns, contains="未建档"), timeout=12)
    card, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="S1"), timeout=8)
    sm.tap(card)
    sm.wait_node(lambda ns: sm.find(ns, contains="校对名单"), timeout=12)

    # 3) 手动加一个名字 Alpha → 确认建档
    edit, nodes = sm.wait_node(lambda ns: sm.find(ns, cls="android.widget.EditText"), timeout=10)
    sm.tap(edit)
    sm.type_text("Alpha")
    sm.adb("shell", "input", "keyevent", "66")  # ENTER
    time.sleep(0.8)
    btn, nodes = sm.wait_node(
        lambda ns: next((x for x in ns if ("确认建档（" in ((x["text"] or "") + (x["desc"] or ""))) and "0 人" not in ((x["text"] or "") + (x["desc"] or ""))), None),
        timeout=15,
    )
    assert btn, "确认建档按钮未启用"
    sm.tap(btn)
    sm.wait_node(lambda ns: sm.find(ns, contains="本季在团"), timeout=15)
    print("  PASS  建档完成（1 人）")

    # 4) 进成员名册 → 进档案
    nav, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="成员名册") or sm.find(ns, contains="成员名册"), timeout=10)
    sm.tap(nav)
    row, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="Alpha"), timeout=12)
    assert row, "名册里没找到 Alpha 行"
    sm.tap(row)
    back_btn, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="返回成员名册"), timeout=12)
    check1 = back_btn is not None
    print(("  PASS" if check1 else "  FAIL") + "  进入成员档案页（出现「返回成员名册」）")

    # 5) BACK → 应回到名册（App 不退出）
    press_back()
    nodes = sm.dump_nodes()
    t = dump_text(nodes)
    on_roster = ("返回成员名册" not in t) and ("成员名册" in t) and ("Alpha" in t)
    print(("  PASS" if on_roster else "  FAIL") + "  系统返回后回到成员名册，App 未退出", "" if on_roster else t[:160])
    print(("  PASS" if in_app() else "  FAIL") + "  返回后前台仍是 App")

    # 6) 再 BACK → 应回到赛季详情（导入页/名单页）
    press_back()
    nodes = sm.dump_nodes()
    t = dump_text(nodes)
    on_season = ("本季在团" in t) or ("本季名单" in t) or ("校对名单" in t)
    print(("  PASS" if on_season else "  FAIL") + "  再返回回到赛季页（赛季详情/导入页）", "" if on_season else t[:160])
    print(("  PASS" if in_app() else "  FAIL") + "  前台仍是 App")
    sm.shot("a10_back_test.png")


if __name__ == "__main__":
    main()
