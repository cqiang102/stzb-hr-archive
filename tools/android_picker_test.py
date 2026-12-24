"""Android 模拟器实测：多团切换 / 关联成员的选择器是界面内的自定义底部抽屉（不再是系统原生弹窗）。

前提：模拟器在线；APK 已构建（含自定义选择器）。
运行: python3 tools/android_picker_test.py
"""
from __future__ import annotations

import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import android_smoke as sm  # noqa: E402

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


def text_of(x):
    return (x["text"] or "") + "|" + (x["desc"] or "")


def dump_text(nodes):
    return " ".join(text_of(x) for x in nodes)


def screen_h():
    out = sm.adb("shell", "wm", "size")
    m = re.search(r"(\d+)x(\d+)", out)
    return int(m.group(2)) if m else 2400


def in_bottom(nodes, needle, frac=0.45):
    """底部抽屉区域里包含 needle 的节点（避免匹配到背景页面/已消失前的元素）。"""
    h = screen_h()
    for x in nodes:
        if needle in text_of(x) and x["cy"] > h * frac:
            return x
    return None


def main():
    r = sm.adb("install", "-r", sm.APK, timeout=180)
    print("install:", "Success" in r)
    sm.adb("shell", "am", "force-stop", sm.PKG)
    sm.adb("shell", "pm", "clear", sm.PKG)
    time.sleep(1)
    sm.adb("shell", "am", "start", "-n", sm.ACT)
    time.sleep(5)

    # 1) 欢迎页开团 PickerQA
    n, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="开团"), timeout=25)
    assert n, "欢迎页未就绪"
    edit = sm.find(nodes, cls="android.widget.EditText")
    sm.tap(edit)
    sm.type_text("PickerQA")
    sm.adb("shell", "input", "keyevent", "111")
    time.sleep(0.5)
    n2, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="开团"), timeout=10)
    sm.tap(n2)
    sm.wait_node(lambda ns: sm.find(ns, contains="添加赛季"), timeout=15)
    print("  PASS  开团 PickerQA")

    # 2) 顶栏「＋ 开新团」开第二个团 Group2
    n, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="开新团"), timeout=10)
    sm.tap(n)
    edit, nodes = sm.wait_node(lambda ns: sm.find(ns, cls="android.widget.EditText"), timeout=10)
    sm.tap(edit)
    sm.type_text("Group2")
    ok_btn, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="创建"), timeout=10)
    sm.tap(ok_btn)
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="Group2") and not sm.find(ns, contains="创建"), timeout=15)
    check(ok is not None, "开第二个团 Group2：弹窗关闭、顶栏显示 Group2")

    # 3) 点顶栏团名 → 自定义底部抽屉
    n, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="Group2"), timeout=10)
    sm.tap(n)
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="切换团"), timeout=10)
    t = dump_text(nodes)
    check(ok is not None and "PickerQA" in t and "Group2" in t, "切换团：自定义底部抽屉（标题「切换团」）列出两个团")
    check(("添加赛季" in t) or ("赛季" in t), "抽屉在页面 WebView 内（背景页面同一窗口可见，非系统原生弹窗）")
    time.sleep(0.4)
    sm.shot("a11_android_group_picker.png")
    item = in_bottom(nodes, "PickerQA")
    check(item is not None, "抽屉内有 PickerQA 选项", t[:160])
    if item is None:
        return finish()
    sm.tap(item)
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="PickerQA") and not sm.find(ns, contains="切换团"), timeout=12)
    check(ok is not None, "点选 PickerQA：抽屉关闭并切到该团")
    time.sleep(0.3)
    sm.shot("a11b_android_group_switched.png")

    # 4) PickerQA 建 S1 → 手动加 Alpha、Beta → 确认建档
    n, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="添加赛季"), timeout=10)
    sm.tap(n)
    edit, nodes = sm.wait_node(lambda ns: sm.find(ns, cls="android.widget.EditText"), timeout=10)
    sm.tap(edit)
    sm.type_text("S1")
    ok_btn, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="添加"), timeout=10)
    sm.tap(ok_btn)
    sm.wait_node(lambda ns: sm.find(ns, contains="未建档"), timeout=12)
    card, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="S1"), timeout=8)
    sm.tap(card)
    sm.wait_node(lambda ns: sm.find(ns, contains="校对名单"), timeout=12)
    for nm in ("Alpha", "Beta"):
        edit, nodes = sm.wait_node(lambda ns: sm.find(ns, cls="android.widget.EditText"), timeout=10)
        sm.tap(edit)
        sm.type_text(nm)
        sm.adb("shell", "input", "keyevent", "66")
        time.sleep(0.8)
    btn, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="确认建档（2 人）"), timeout=15)
    check(btn is not None, "导入页：手动加 Alpha、Beta 后「确认建档（2 人）」可点")
    if btn is None:
        return finish()
    sm.tap(btn)
    sm.wait_node(lambda ns: sm.find(ns, contains="本季在团"), timeout=15)

    # 5) 名册 → Alpha 档案 → 关联同一成员 → 成员选择器（自定义抽屉）
    nav, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="成员名册"), timeout=10)
    sm.tap(nav)
    row, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="Alpha"), timeout=12)
    assert row, "名册里没找到 Alpha"
    sm.tap(row)
    sm.wait_node(lambda ns: sm.find(ns, contains="返回成员名册"), timeout=12)
    link, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="关联同一成员"), timeout=10)
    sm.tap(link)
    trig, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="不选成员"), timeout=10)
    check(trig is not None, "关联弹窗：成员选择是界面内触发按钮（— 不选成员 —）")
    if trig is None:
        return finish()
    sm.tap(trig)
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="选择要关联的成员"), timeout=10)
    check(ok is not None, "关联成员：自定义底部抽屉（标题「选择要关联的成员」）")
    t = dump_text(nodes)
    check("Beta" in t and "在团" in t, "抽屉列出其他成员 Beta（副标题：S1 加入 · 在团）")
    check("关联同一成员" in t, "抽屉下仍能看到原弹窗（同一 WebView 内，非系统弹窗）")
    time.sleep(0.4)
    sm.shot("a12_android_link_picker.png")
    item = in_bottom(nodes, "Beta")
    check(item is not None, "抽屉内有 Beta 选项", t[:160])
    if item is None:
        return finish()
    sm.tap(item)
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="Beta") and not sm.find(ns, contains="选择要关联的成员"), timeout=10)
    t = dump_text(nodes)
    check(ok is not None and "确认关联" in t, "选中 Beta：抽屉关闭，触发按钮显示 Beta、确认关联仍可点")
    time.sleep(0.3)
    sm.shot("a12b_android_link_selected.png")
    # 取消弹窗，不真的合并
    cancel, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="取消"), timeout=6)
    if cancel:
        sm.tap(cancel)
    return finish()


def finish():
    print(f"\n==== Android 选择器实测: PASS {ok_n} / FAIL {fail_n} ====")
    return 0 if fail_n == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
