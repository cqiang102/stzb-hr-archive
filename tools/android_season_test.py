"""Android 模拟器实测：赛季备注 / 删除赛季 / 删除团 / 手机端赛季卡操作常显。

前提：模拟器在线；APK 已构建（client/android/app/build/outputs/apk/debug/app-debug.apk）。
运行: python3 tools/android_season_test.py
"""
from __future__ import annotations

import os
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


def tap_lowest(nodes, needle):
    """同文案多个节点（页面按钮 + 弹窗确认按钮）时，优先精确文本、再取最下面那个（居中弹窗按钮 y 更大）。"""
    hs = [x for x in nodes if (x["text"] or "") == needle]
    if not hs:
        hs = [x for x in nodes if needle in text_of(x)]
    if not hs:
        return False
    hs.sort(key=lambda x: x["cy"])
    sm.tap(hs[-1])
    return True


def finish():
    print(f"\n==== Android 赛季/团管理实测: PASS {ok_n} / FAIL {fail_n} ====")
    return 0 if fail_n == 0 else 1


def main():
    r = sm.adb("install", "-r", sm.APK, timeout=180)
    print("install:", "Success" in r)
    sm.adb("shell", "am", "force-stop", sm.PKG)
    sm.adb("shell", "pm", "clear", sm.PKG)
    time.sleep(1)
    sm.adb("shell", "am", "start", "-n", sm.ACT)
    time.sleep(5)

    # 1) 欢迎页开团 SQA
    n, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="开团"), timeout=25)
    assert n, "欢迎页未就绪"
    edit = sm.find(nodes, cls="android.widget.EditText")
    sm.tap(edit)
    sm.type_text("SQA")
    sm.adb("shell", "input", "keyevent", "111")
    time.sleep(0.5)
    n2, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="开团"), timeout=10)
    sm.tap(n2)
    sm.wait_node(lambda ns: sm.find(ns, contains="添加赛季"), timeout=15)
    print("  PASS  开团 SQA")

    # 2) 添加赛季 S1 → 赛季列表：赛季页入口 + 卡片操作常显
    n, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="添加赛季"), timeout=10)
    sm.tap(n)
    edit, nodes = sm.wait_node(lambda ns: sm.find(ns, cls="android.widget.EditText"), timeout=10)
    sm.tap(edit)
    sm.type_text("S1")
    ok_btn, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="添加"), timeout=10)
    sm.tap(ok_btn)
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="未建档"), timeout=12)
    t = dump_text(nodes)
    check(ok is not None, "添加赛季 S1（未建档）")
    check("删除此团" in t and "修改团名" in t, "赛季页有「修改团名」「删除此团」入口")
    ops = [x for x in nodes if (x["text"] in ("✎", "✕")) or ("删除" in (x["desc"] or "") and "删除此团" not in (x["desc"] or ""))]
    check(len(ops) >= 1, "手机端赛季卡操作（✎ / ✕）直接可见（不再藏 hover）", t[:200])
    time.sleep(0.3)
    sm.shot("a13_android_seasons_list.png")

    # 3) 进赛季（未建档 → 导入页）：手动加 Alpha 建档 → 赛季详情
    card, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="S1"), timeout=8)
    sm.tap(card)
    sm.wait_node(lambda ns: sm.find(ns, contains="校对名单"), timeout=12)
    edit, nodes = sm.wait_node(lambda ns: sm.find(ns, cls="android.widget.EditText"), timeout=10)
    sm.tap(edit)
    sm.type_text("Alpha")
    sm.adb("shell", "input", "keyevent", "66")
    time.sleep(0.8)
    btn, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="确认建档（1 人）"), timeout=15)
    check(btn is not None, "导入页：手动加 Alpha 后可确认建档")
    if btn is None:
        return finish()
    sm.tap(btn)
    sm.wait_node(lambda ns: sm.find(ns, contains="本季在团"), timeout=15)

    # 4) 赛季详情：备注卡片 → 编辑 → 输入 → 保存
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="赛季备注"), timeout=10)
    check(ok is not None, "赛季详情页有「赛季备注」卡片")
    btn, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="编辑"), timeout=8)
    if btn is None:
        check(False, "找到备注卡片的「编辑」按钮")
        return finish()
    sm.tap(btn)
    edit, nodes = sm.wait_node(lambda ns: sm.find(ns, cls="android.widget.EditText"), timeout=10)
    check(edit is not None and sm.find(nodes, contains="保存备注") is not None, "打开赛季备注编辑弹窗")
    if edit is None:
        return finish()
    sm.tap(edit)
    sm.type_text("note1")
    ok_btn, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="保存备注"), timeout=8)
    sm.tap(ok_btn)
    ok, nodes = sm.wait_node(lambda ns: "note1" in dump_text(ns) and sm.find(ns, contains="保存备注") is None, timeout=12)
    check(ok is not None, "赛季备注保存后显示在详情页（note1）")
    time.sleep(0.3)
    sm.shot("a13b_android_season_note.png")

    # 5) 赛季详情 → 删除赛季 → 二次确认 → 回赛季列表（空）
    btn, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="删除赛季"), timeout=8)
    check(btn is not None, "赛季详情页有「删除赛季」按钮")
    if btn is None:
        return finish()
    sm.tap(btn)
    ok, nodes = sm.wait_node(lambda ns: "删除赛季「S1」？" in dump_text(ns), timeout=10)
    check(ok is not None, "删除赛季二次确认弹窗出现（含赛季名 S1）")
    if ok is None:
        return finish()
    time.sleep(0.3)
    sm.shot("a13c_android_delete_season_confirm.png")
    if not tap_lowest(nodes, "删除赛季"):
        check(False, "点弹窗确认按钮")
        return finish()
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="还没有赛季") is not None, timeout=12)
    check(ok is not None, "确认删除后回到赛季列表（空：还没有赛季）")

    # 6) 删除此团 → 二次确认（含团名）→ 无团回欢迎页
    btn, nodes = sm.wait_node(lambda ns: sm.find(ns, exact="删除此团"), timeout=8)
    if btn is None:
        check(False, "找到「删除此团」按钮")
        return finish()
    sm.tap(btn)
    ok, nodes = sm.wait_node(lambda ns: "删除团「SQA」？" in dump_text(ns), timeout=10)
    check(ok is not None, "删除团二次确认弹窗出现（含团名 SQA）")
    if ok is None:
        return finish()
    time.sleep(0.3)
    sm.shot("a13d_android_delete_group_confirm.png")
    if not tap_lowest(nodes, "删除此团"):
        check(False, "点弹窗确认按钮")
        return finish()
    ok, nodes = sm.wait_node(lambda ns: sm.find(ns, contains="开团") is not None and sm.find(ns, contains="删除此团") is None, timeout=15)
    check(ok is not None, "删除唯一团后回到欢迎页（开团）")
    time.sleep(0.3)
    sm.shot("a13e_android_after_delete_group.png")
    return finish()


if __name__ == "__main__":
    sys.exit(main())
