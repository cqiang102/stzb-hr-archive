"""纯客户端版 UI 端到端测试（playwright + 系统 Chrome 无头）。

用 /opt/anaconda3/bin/python 运行（需 playwright + 系统 Chrome）。前提：./start.sh 在跑（127.0.0.1:8016 提供 client/www）。
A. Android 模拟（手机视口 412x915 + 注入 Capacitor mock OCR，文本块用 data/mock/blocks_*.json）
   欢迎页开团 → 建 S1 → 上传截图 → OCR 候选 → 校对 → 建档 → 建 S2 → 对比 → 一键改名
   → 名册搜索 → 档案改名 → 刷新验证 IndexedDB 持久化 → 导出备份 → 删光数据 → 欢迎页导入恢复
B. 电脑浏览器（无 Capacitor）
   顶栏 OCR 未就绪 → 上传图片失败提示 → 批量粘贴名单 → 建档
"""
from __future__ import annotations

import json
import os
import sys

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOCK = os.path.join(ROOT, "data", "mock")
SHOTS = os.path.join(ROOT, "data", "shots")
BASE = "http://127.0.0.1:8016"

MOCK_JS = """
window.__TUANBU_DISABLE_PPOCR = true;  // A 流程模拟 Android 原生环境：强制走 ML Kit mock 桥
window.__ocrQueue = [];
window.Capacitor = {
  PluginHeaders: [{ name: 'MlkitOcr' }],
  nativePromise: function (plugin, method, opts) {
    if (plugin === 'MlkitOcr' && method === 'recognize') {
      var blocks = window.__ocrQueue.shift() || [];
      return new Promise(function (res) { setTimeout(function () { res({ blocks: blocks }); }, 30); });
    }
    return Promise.reject(new Error('unknown plugin'));
  }
};
"""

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


def shot(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, f"{name}.png"))


def load_blocks(season):
    with open(os.path.join(MOCK, f"blocks_{season}.json"), encoding="utf-8") as f:
        return json.load(f)["blocks"]


def push_blocks(page, season):
    page.evaluate("b => { window.__ocrQueue.push(b); }", load_blocks(season))


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True, args=["--no-sandbox", "--disable-gpu"])

        # ================= A. Android 模拟 =================
        print("\n[A1] 手机视口 + Capacitor mock：欢迎页开团 / 建赛季")
        ctx = browser.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, locale="zh-CN", has_touch=True)
        ctx.add_init_script(MOCK_JS)
        page = ctx.new_page()
        page.set_default_timeout(25000)
        errors, bad = [], []
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
        page.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 else None)

        page.goto(BASE + "/#/seasons", wait_until="networkidle")
        page.wait_for_selector(".welcome")
        check(page.locator(".welcome h1").inner_text().strip() == "率土人事档案" and page.locator(".w-seal").inner_text().strip() == "率", "空库首次打开：欢迎页（新名 率土人事档案 + 新 logo「率」）")
        shot(page, "c01_welcome_mobile")

        page.fill("#welcome-group-name", "手机测试团")
        page.click('[data-act="create-group-first"]')
        page.wait_for_function("() => document.querySelector('.side-group-name')?.textContent.includes('手机测试团')")
        check("还没有赛季" in page.locator(".empty .em-title").inner_text(), "开团成功 → 赛季空态")

        page.click('[data-act="open-add-season"]')
        page.wait_for_selector("#sf-name")
        page.fill("#sf-name", "S1")
        page.fill("#sf-start", "2026-01-01")
        page.fill("#sf-end", "2026-03-31")
        page.click("#sf-ok")
        page.wait_for_selector(".season-card")
        check(page.locator(".season-card").count() == 1 and "未建档" in page.locator(".season-card").first.inner_text(), "添加赛季 S1（未建档）")
        shot(page, "c02_seasons_mobile")

        print("\n[A2] S1：上传截图 → mock 原生 OCR → 校对 → 建档")
        page.click(".season-card")
        page.wait_for_selector("#dropzone")
        check("离线 OCR 就绪" in (page.locator(".engine-state").text_content() or ""), "顶栏：离线 OCR 就绪（检测到 MlkitOcr 插件）")
        check(page.locator(".import-note").count() == 0, "有 OCR 时无「无引擎」提示条")

        push_blocks(page, "S1")
        page.set_input_files("#file-input", os.path.join(MOCK, "S1.png"))
        page.wait_for_function("() => document.querySelectorAll('#name-chips .chip').length >= 5", timeout=30000)
        names = page.eval_on_selector_all("#name-chips .chip-name", "els => els.map(e => e.textContent)")
        print("      OCR 候选:", names)
        check(len(names) == 5 and "小满" in names, "mock 原生 OCR 返回 5 个候选", str(names))
        check(page.locator(".ocr-file-row .ocr-file-meta").inner_text().find("5 个") >= 0, "文件行显示识别到 5 个候选")
        shot(page, "c03_import_mobile")

        if names[0] != "丶山河故人":
            page.click("#name-chips .chip-name >> nth=0")
            page.wait_for_selector(".modal input")
            page.fill(".modal input", "丶山河故人")
            page.click(".modal .btn-primary")
            page.wait_for_function("() => document.querySelector('#name-chips .chip-name')?.textContent === '丶山河故人'")
            check(True, "校对：点击候选名字修改为 丶山河故人")

        page.click('[data-act="confirm-snapshot"]')
        page.wait_for_selector(".stat-strip")
        s0 = page.locator(".stat-strip .stat b").first.inner_text().strip()
        check(s0 == "5", f"S1 建档后显示在团 5 人（实际 {s0}）")
        check(page.locator(".pair-box").count() == 0 and page.locator(".cmp-cols").count() == 0, "首次导入无对比块")

        print("\n[A3] S2：上传 → 对比（竖线直接匹配）")
        page.click('a[href="#/seasons"]')
        page.wait_for_selector(".season-card")
        page.click('[data-act="open-add-season"]')
        page.wait_for_selector("#sf-name")
        page.fill("#sf-name", "S2")
        page.click("#sf-ok")
        page.wait_for_function("() => document.querySelectorAll('.season-card').length === 2")
        page.click(".season-card >> nth=1")
        page.wait_for_selector("#dropzone")
        push_blocks(page, "S2")
        page.set_input_files("#file-input", os.path.join(MOCK, "S2.png"))
        page.wait_for_function("() => document.querySelectorAll('#name-chips .chip').length >= 5", timeout=30000)
        page.click('[data-act="confirm-snapshot"]')
        page.wait_for_selector(".stat-strip")
        check(page.locator(".pair-box").count() == 0, "S2 竖线差异（北凉｜铁骑）直接匹配：无配对卡")
        miss_text = page.locator(".cmp-col").first.inner_text()
        check("小满" in miss_text and "北凉" not in miss_text, "消失列仅小满（北凉｜铁骑 同键匹配）", miss_text.replace("\n", " ")[:60])
        shot(page, "c04_compare_mobile")

        print("\n[A3b] 重导 S2 改一个名字 → 疑似同一成员配对 → 关联")
        page.click('[data-act="reimport-season"]')
        page.wait_for_selector("#name-chips .chip")
        page.locator("#name-chips .chip-name", has_text="北凉").first.click()
        page.wait_for_selector(".modal input")
        page.fill(".modal input", "北凉铁骑营")
        page.click(".modal .btn-primary")
        page.wait_for_function("() => Array.from(document.querySelectorAll('#name-chips .chip-name')).some(e => e.textContent === '北凉铁骑营')")
        page.click('[data-act="confirm-snapshot"]')
        page.wait_for_selector(".pair-box")
        pair_text = page.locator(".pair-box .pair-names").first.inner_text()
        check("北凉铁骑" in pair_text and "北凉铁骑营" in pair_text, "配对卡：北凉铁骑 → 北凉铁骑营", pair_text.replace("\n", " "))
        shot(page, "c04b_pair_mobile")
        # 手动关联：两个下拉已换成自定义选择器（底部抽屉）
        if page.locator("#pair-old-btn").count():
            page.click("#pair-old-btn")
            page.wait_for_selector(".picker-sheet")
            n_old = page.locator(".pk-item").count()
            check(n_old == 3 and page.locator(".pk-item.active").count() == 0, "手动关联：自定义选择器列出 2 个消失成员 + 请选择（无预选）", str(n_old))
            page.wait_for_timeout(380)
            shot(page, "c04c_manual_pair_picker_mobile")
            page.locator(".pk-item", has_text="小满").first.click()
            page.wait_for_function("() => document.querySelector('#pair-old')?.value !== '' && !document.querySelector('.picker-sheet')")
            check("小满" in page.locator("#pair-old-btn").inner_text(), "选中后触发按钮显示所选成员「小满」")
            page.click("#pair-new-btn")
            page.wait_for_selector(".picker-sheet")
            n_new = page.locator(".pk-item").count()
            check(n_new >= 2, f"手动关联：新出现名字选择器列出 {n_new - 1} 个 + 请选择", str(n_new))
            page.locator(".pk-item", has_text="北凉铁骑营").first.click()
            page.wait_for_function("() => document.querySelector('#pair-new')?.value !== '' && !document.querySelector('.picker-sheet')")
            check("北凉铁骑营" in page.locator("#pair-new-btn").inner_text(), "选中后触发按钮显示「北凉铁骑营」")
        else:
            check(False, "手动关联：未找到自定义选择器 #pair-old-btn")
        page.click(".pair-box .btn-primary")
        page.wait_for_function("() => !document.querySelector('.pair-box')", timeout=15000)
        check(True, "关联为同一成员后配对卡消失")
        miss_text = page.locator(".cmp-col").first.inner_text()
        check("小满" in miss_text and "北凉" not in miss_text, "关联后消失列仅剩小满", miss_text.replace("\n", " ")[:60])

        print("\n[A4] 名册 / 搜索 / 关联同一成员 / 备注")
        page.click('a[href="#/roster"]')
        page.wait_for_selector("#roster-body tr")
        n = page.locator("#roster-body tr").count()
        check(n == 6, f"名册 6 人（实际 {n}）")
        legend = page.locator(".track-legend").inner_text()
        check("断档" not in legend and "回归" not in legend, "名册图例无断档/回归（只有 在团/缺席/无记录）", legend.replace("\n", " "))
        shot(page, "c05_roster_mobile")
        page.fill("#roster-search", "北凉")
        page.wait_for_function("() => document.querySelectorAll('#roster-body tr').length === 1")
        check("曾用名" in page.locator("#roster-body tr").inner_text(), "搜索过滤 + 曾用名展示")
        page.click("#roster-body tr")
        page.wait_for_selector(".ph-name")
        check("北凉" in page.locator(".ph-name").inner_text(), "点击进入成员档案")
        check("北凉铁骑" in page.locator(".ph-former").inner_text(), "曾用名显示 北凉铁骑")
        check(page.locator(".chip-static").count() == 2, "用过的名字 2 个（北凉铁骑 / 北凉铁骑营）")
        check(page.locator(".back-btn").count() == 1, "档案页有「← 返回成员名册」按钮")
        # 修改名字（OCR 纠错）
        page.click('[data-act="open-rename-display"]')
        page.wait_for_selector("#rd-input")
        check(page.input_value("#rd-input") == "北凉铁骑营", "修改名字弹窗自动带入当前名（可直接在原名上改）", page.input_value("#rd-input"))
        page.fill("#rd-input", "北凉铁骑营长")
        page.click("#rd-ok")
        page.wait_for_function("() => document.querySelector('.ph-name')?.textContent === '北凉铁骑营长'", timeout=15000)
        check(page.locator(".chip-static").count() == 2 and "北凉铁骑" in page.locator(".ph-former").inner_text(), "修改名字：当前名更新，旧名不留曾用名（曾用名 北凉铁骑 保留）")
        # 按季改名（时间线 S1 的 ✎）
        page.click(".tl-edit >> nth=0")
        page.wait_for_selector(".modal input")
        page.fill(".modal input", "北凉铁骑队")
        page.click(".modal .btn-primary")
        page.wait_for_function("() => document.querySelector('.timeline')?.textContent.includes('北凉铁骑队')", timeout=15000)
        check("北凉铁骑队" in page.locator(".timeline").inner_text() and "北凉铁骑营长" in page.locator(".ph-name").inner_text(), "按季改名：S1 显示名改 北凉铁骑队，当前名不变")
        # 档案内：关联同一成员弹窗（输入别名）
        page.click('[data-act="open-link"]')
        page.wait_for_selector("#link-name")
        check(page.locator("#link-member").count() == 1 and page.locator("select").count() == 0, "关联弹窗：原生 select 已换成自定义选择器")
        page.click("#link-member-btn")
        page.wait_for_selector(".picker-sheet")
        n_lm = page.locator(".pk-item").count()
        check(n_lm >= 6, f"关联弹窗选择器列出本团其他成员（{n_lm - 1} 人 + 不选）", str(n_lm))
        page.wait_for_timeout(380)
        shot(page, "c06a_link_member_picker_mobile")
        page.click(".picker-x")
        page.wait_for_function("() => !document.querySelector('.picker-sheet')")
        check(page.input_value("#link-member") == "" and "不选成员" in page.locator("#link-member-btn").inner_text(), "关闭选择器：取值不变（不选成员）")
        page.fill("#link-name", "北凉大号")
        page.click("#link-ok")
        page.wait_for_function("() => document.querySelectorAll('.chip-static').length === 3", timeout=15000)
        check(True, "关联同一成员：输入别名 北凉大号 → 名字历史 3 个")
        # 备注编辑
        page.click('[data-act="edit-note"]')
        page.wait_for_selector("#note-input")
        page.fill("#note-input", "S2 改了名，老队友")
        page.click("#note-ok")
        page.wait_for_function("() => document.querySelector('.note-body')?.textContent.includes('老队友')", timeout=15000)
        check(True, "备注编辑保存成功")
        shot(page, "c06_member_mobile")

        print("\n[A5] 刷新持久化 / 导出备份 / 删光后导入恢复")
        page.click('a[href="#/roster"]')
        page.wait_for_selector("#roster-body tr")
        page.reload(wait_until="networkidle")
        page.wait_for_function("() => document.querySelectorAll('#roster-body tr').length === 6", timeout=15000)
        check(True, "刷新页面后数据仍在（IndexedDB 持久化）：名册 6 人")
        check(page.locator(".group-switch select").count() == 0 and page.locator(".group-pick-btn .pick-label").inner_text() == "手机测试团", "刷新后顶栏显示当前团（自定义按钮，无原生 select）")

        page.click('a[href="#/seasons"]')
        page.wait_for_selector(".season-card")
        page.click('[data-act="open-backup"]')
        page.wait_for_selector(".modal")
        page.click('.modal [data-act="export-data"]')
        page.wait_for_selector("#bk-text")
        backup_text = page.locator("#bk-text").input_value()
        check("手机测试团" in backup_text and '"members"' in backup_text, f"导出备份：含团名与成员数据（{len(backup_text)} 字符）")
        page.click('[data-act="close-modal"]')

        page.evaluate(
            """async () => {
              const gs = await TuanStore.localApi('/api/groups');
              for (const g of gs) await TuanStore.localApi('/api/groups/' + g.id, 'DELETE');
              localStorage.removeItem('tuanbu_group');
            }"""
        )
        page.goto(BASE + "/#/seasons")
        page.reload(wait_until="networkidle")
        page.wait_for_selector(".welcome")
        check(True, "删光数据刷新后回到欢迎页")
        page.click('[data-act="import-data"]')
        page.wait_for_selector("#bk-in")
        page.fill("#bk-in", backup_text)
        page.click("#bk-do")
        page.wait_for_selector(".season-card", timeout=15000)
        check(page.locator(".season-card").count() == 2, "导入备份恢复：2 个赛季卡片")
        page.click('a[href="#/roster"]')
        page.wait_for_function("() => document.querySelectorAll('#roster-body tr').length === 6", timeout=15000)
        check(True, "导入备份恢复：名册 6 人")
        # 合并关联 / 别名 / 备注也应完好
        page.fill("#roster-search", "北凉")
        page.wait_for_function("() => document.querySelectorAll('#roster-body tr').length === 1")
        page.click("#roster-body tr")
        page.wait_for_selector(".ph-name")
        check(page.locator(".chip-static").count() == 3, "导入备份恢复：名字历史完好（3 个名字）")
        check("老队友" in page.locator(".note-body").inner_text(), "导入备份恢复：备注完好")

        print("\n[A6] 多团切换 / 编辑档案：自定义选择器（不再有原生 select）")
        check(page.locator("select").count() == 0, "页面已无原生 <select>")
        page.click('[data-act="create-group"]')
        page.wait_for_selector(".modal input")
        page.fill(".modal input", "第二团")
        page.click(".modal .btn-primary")
        page.wait_for_function("() => document.querySelector('.side-group-name')?.textContent.includes('第二团')", timeout=15000)
        page.click(".group-pick-btn")
        page.wait_for_selector(".picker-sheet")
        n_g = page.locator(".pk-item").count()
        act_g = page.locator(".pk-item.active").inner_text()
        check(n_g == 2 and "第二团" in act_g, "切换团：底部抽屉列出 2 个团，当前团带勾", f"n={n_g} active={act_g!r}")
        page.wait_for_timeout(380)
        shot(page, "c09_group_picker_mobile")
        page.locator(".pk-item", has_text="手机测试团").first.click()
        page.wait_for_function("() => document.querySelector('.side-group-name')?.textContent.includes('手机测试团')", timeout=15000)
        page.wait_for_selector(".season-card")
        check(
            page.locator(".season-card").count() == 2 and page.locator(".group-pick-btn .pick-label").inner_text() == "手机测试团",
            "选中后切回手机测试团：赛季 2 个、顶栏文案更新",
        )
        page.click('a[href="#/roster"]')
        page.wait_for_selector("#roster-body tr")
        page.locator("#roster-body tr").first.click()
        page.wait_for_selector(".ph-name")
        page.click('[data-act="open-edit-member"]')
        page.wait_for_selector("#em-season-btn")
        page.click("#em-season-btn")
        page.wait_for_selector(".picker-sheet")
        n_s = page.locator(".pk-item").count()
        check(n_s == 3, "编辑档案：加入赛季选择器列出 未指定 + 2 个赛季", str(n_s))
        page.wait_for_timeout(380)
        shot(page, "c10_em_season_picker_mobile")
        page.locator(".pk-item", has_text="S2").first.click()
        page.wait_for_function("() => document.querySelector('#em-season')?.value !== '' && !document.querySelector('.picker-sheet')")
        check("S2" in page.locator("#em-season-btn .pick-label").inner_text(), "选中 S2 后按钮文案更新为 S2")
        page.click("#em-ok")
        page.wait_for_function("() => !document.querySelector('.modal')", timeout=15000)
        check(True, "编辑档案保存成功（加入赛季选择器取值正常）")

        print("\n[A7] 赛季备注 / 删除赛季 / 删除团")
        page.click('a[href="#/seasons"]')
        page.wait_for_selector(".season-card")
        check(
            page.locator('.page-head [data-act="delete-group"]').count() == 1 and page.locator('.page-head [data-act="rename-group"]').count() == 1,
            "赛季页有「修改团名」「删除此团」入口",
        )
        check(
            page.locator(".season-card .sc-ops").first.evaluate("el => getComputedStyle(el).opacity") == "1",
            "手机上赛季卡操作（✎ / ✕）常显（不依赖 hover）",
        )
        page.locator(".season-card", has_text="S1").first.click()
        page.wait_for_selector(".stat-strip")
        check(page.locator('[data-act="edit-season-note"]').count() == 1, "赛季详情页有「赛季备注」卡片")
        page.wait_for_timeout(250)
        shot(page, "c12b_season_detail_note_mobile")
        page.click('[data-act="edit-season-note"]')
        page.wait_for_selector("#sn-input")
        page.fill("#sn-input", "S1 征服赛季 · 合盟")
        page.click("#sn-ok")
        page.wait_for_function("() => document.querySelector('.note-body')?.textContent.includes('合盟')", timeout=15000)
        check(True, "赛季备注保存后显示在详情页")
        page.click('a[href="#/seasons"]')
        page.wait_for_selector(".season-card")
        check("合盟" in page.locator(".season-card", has_text="S1").first.inner_text(), "赛季卡片显示备注预览")
        shot(page, "c12_season_cards_note_mobile")
        page.locator(".season-card", has_text="S2").first.click()
        page.wait_for_selector(".stat-strip")
        check(page.locator('.page-head [data-act="del-season"]').count() == 1, "赛季详情页有「删除赛季」按钮")
        page.click('.page-head [data-act="del-season"]')
        page.wait_for_selector(".modal")
        check("删除赛季" in page.locator(".modal").inner_text() and "S2" in page.locator(".modal").inner_text(), "删除赛季二次确认弹窗")
        page.wait_for_timeout(300)
        shot(page, "c13b_delete_season_confirm_mobile")
        page.click(".modal .btn-danger")
        page.wait_for_function("() => location.hash === '#/seasons' && document.querySelectorAll('.season-card').length === 1", timeout=15000)
        check(True, "删除赛季 S2 后回到赛季列表，剩 1 个赛季（S1）")
        page.click('[data-act="delete-group"]')
        page.wait_for_selector(".modal")
        check("手机测试团" in page.locator(".modal").inner_text(), "删除团二次确认弹窗含团名")
        page.wait_for_timeout(300)
        shot(page, "c13_delete_group_confirm_mobile")
        page.click(".modal .btn-danger")
        page.wait_for_function("() => document.querySelector('.group-pick-btn .pick-label')?.textContent === '第二团'", timeout=15000)
        page.wait_for_selector(".empty .em-title")
        check(page.locator(".season-card").count() == 0, "删除手机测试团后自动切到剩下的团「第二团」（无赛季）")

        print("\n[A8] 检查更新（GitHub Releases API mock，网页版路径）")
        API_GL = "https://api.github.com/repos/cqiang102/stzb-hr-archive/releases/latest"
        rel_new = {
            "tag_name": "v9.9.9",
            "name": "v9.9.9",
            "body": "- 新增：多团切换\n- 修复：赛季备注偶发丢失",
            "assets": [
                {
                    "name": "stzb-hr-archive-v9.9.9.apk",
                    "size": 34000000,
                    "browser_download_url": "https://github.com/cqiang102/stzb-hr-archive/releases/download/v9.9.9/stzb-hr-archive-v9.9.9.apk",
                    "url": "https://api.github.com/repos/cqiang102/stzb-hr-archive/releases/assets/933192960",
                }
            ],
        }
        foot = page.locator(".app-foot").inner_text()
        check("v1.1.0" in foot and "检查更新" in foot, "赛季页底部显示版本号与「检查更新」入口", foot)
        page.route(API_GL, lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(rel_new)))
        page.click('[data-act="check-update"]')
        page.wait_for_function("() => document.querySelector('.modal')?.textContent.includes('发现新版本 v9.9.9')", timeout=15000)
        mt = page.locator(".modal").inner_text()
        check("多团切换" in mt and "前往下载" in mt, "检查更新：发现新版本，展示更新说明与「前往下载」（网页版）", mt.replace("\n", " ")[:90])
        check(page.locator('.modal a[href*="/releases/latest"]').count() == 1, "网页版：前往下载链接指向 GitHub Releases")
        page.wait_for_timeout(250)
        shot(page, "c14_update_available_mobile")
        page.click(".modal .btn-ghost")
        page.unroute(API_GL)
        page.route(API_GL, lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"tag_name": "v1.1.0", "assets": []})))
        page.click('[data-act="check-update"]')
        page.wait_for_function("() => document.querySelector('.modal')?.textContent.includes('已是最新版本')", timeout=15000)
        check(True, "检查更新：当前已是最新版本 v1.1.0")
        page.click(".modal .btn-primary")
        page.unroute(API_GL)
        page.route(API_GL, lambda route: route.abort())
        page.click('[data-act="check-update"]')
        page.wait_for_function("() => document.querySelector('.modal')?.textContent.includes('检查失败')", timeout=15000)
        check(page.locator('.modal a[href*="/releases/latest"]').count() == 1, "检查更新失败：提示 + 打开发布页兜底")
        page.click(".modal .btn-ghost")
        page.unroute(API_GL)
        # 上面故意 route.abort() 模拟断网，浏览器会打一条 net::ERR_FAILED 的 console 错误，不算 JS 报错
        errors[:] = [e for e in errors if "net::ERR_FAILED" not in e]

        check(len(errors) == 0, f"A 流程全程无 JS 报错（{len(errors)} 条）", " | ".join(errors[:3]))
        check(len(bad) == 0, f"A 流程无 4xx/5xx 请求（{len(bad)} 条）", " | ".join(bad[:3]))
        ctx.close()

        # ================= C. 应用内更新（Android 原生 Updater 插件 mock） =================
        print("\n[C1] 应用内更新（Android 原生桥 mock：进度轮询 + 调起安装）")
        UPD_JS = """
window.__TUANBU_DISABLE_PPOCR = true;
window.__upd = { pct: 50, installing: false, calls: [], installUrl: '', installOpts: null };
window.Capacitor = {
  PluginHeaders: [{ name: 'MlkitOcr' }, { name: 'Updater' }],
  nativePromise: function (plugin, method, opts) {
    window.__upd.calls.push(plugin + '.' + method);
    if (plugin === 'Updater' && method === 'progress') {
      return Promise.resolve({ state: window.__upd.installing ? 'downloading' : 'idle', percent: window.__upd.pct, received: 17000000, total: 34000000 });
    }
    if (plugin === 'Updater' && method === 'install') {
      window.__upd.installUrl = opts && opts.url;
      window.__upd.installOpts = opts || {};
      window.__upd.installing = true;
      return new Promise(function (resolve) {
        window.__upd.pct = 75;
        setTimeout(function () { window.__upd.pct = 100; window.__upd.installing = false; resolve({ ok: true, size: 34000000 }); }, 1100);
      });
    }
    return Promise.reject(new Error('unknown plugin'));
  }
};
"""
        ctx3 = browser.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, locale="zh-CN", has_touch=True)
        ctx3.add_init_script(UPD_JS)
        page3 = ctx3.new_page()
        page3.set_default_timeout(25000)
        errs3 = []
        page3.on("pageerror", lambda e: errs3.append(str(e)))
        page3.route(API_GL, lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(rel_new)))
        page3.goto(BASE + "/#/seasons", wait_until="networkidle")
        page3.wait_for_selector(".welcome")
        check("检查更新" in page3.locator(".app-foot").inner_text() and "v1.1.0" in page3.locator(".app-foot").inner_text(), "欢迎页底部也有版本号与「检查更新」")
        page3.click('[data-act="check-update"]')
        page3.wait_for_function("() => document.querySelector('.modal')?.textContent.includes('发现新版本 v9.9.9')", timeout=15000)
        check(page3.locator("#upd-go").count() == 1, "Android 原生环境：显示「下载并安装」按钮（非跳转链接）")
        page3.click("#upd-go")
        page3.wait_for_function("() => document.querySelector('#upd-pct')?.textContent.includes('下载中')", timeout=10000)
        check(page3.locator(".upd-bar").count() == 1, "下载进度模态框出现（进度条 + 百分比）")
        page3.wait_for_timeout(500)
        page3.screenshot(path=os.path.join(SHOTS, "c15_update_progress_mobile.png"))
        page3.wait_for_function("() => document.querySelector('#toast-wrap')?.textContent.includes('更新包已下载') && !document.querySelector('.modal')", timeout=15000)
        check(
            page3.evaluate("() => window.__upd.installUrl") == "https://github.com/cqiang102/stzb-hr-archive/releases/download/v9.9.9/stzb-hr-archive-v9.9.9.apk",
            "调起原生 Updater.install，URL 为 Release APK 地址",
        )
        check(
            page3.evaluate("() => window.__upd.installOpts && window.__upd.installOpts.fallbackUrl") == "https://api.github.com/repos/cqiang102/stzb-hr-archive/releases/assets/933192960",
            "同时传备用下载地址（api.github.com release asset，主地址被拦时自动重试）",
        )
        check(page3.evaluate("() => window.__upd.calls.filter((c) => c === 'Updater.progress').length") >= 1, "JS 轮询原生 progress 更新进度")
        check(True, "下载完成：关闭进度框并提示到系统界面安装")
        check(len(errs3) == 0, f"C 流程无 JS 报错（{len(errs3)} 条）", " | ".join(errs3[:2]))
        ctx3.close()

        # ================= B. 桌面浏览器（无 Capacitor，PP-OCR Web 引擎） =================
        print("\n[B1] 桌面浏览器：PP-OCR 浏览器端识别 → 建档")
        ctx2 = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN")
        page2 = ctx2.new_page()
        page2.set_default_timeout(30000)
        errors2 = []
        page2.on("pageerror", lambda e: errors2.append(str(e)))
        page2.on("console", lambda m: errors2.append("console: " + m.text) if m.type == "error" else None)

        page2.goto(BASE + "/#/seasons", wait_until="networkidle")
        page2.wait_for_selector(".welcome")
        page2.fill("#welcome-group-name", "桌面测试团")
        page2.click('[data-act="create-group-first"]')
        page2.wait_for_selector(".topbar")
        check("PP-OCR" in (page2.locator(".engine-state").text_content() or ""), "桌面浏览器：顶栏显示 离线 OCR 就绪（PP-OCR）")
        page2.wait_for_selector(".empty .em-title")
        page2.click('[data-act="open-add-season"]')
        page2.wait_for_selector("#sf-name")
        page2.fill("#sf-name", "S1")
        page2.click("#sf-ok")
        page2.wait_for_selector(".season-card")
        page2.click(".season-card")
        page2.wait_for_selector("#dropzone")
        check(page2.locator("#dropzone").count() == 1, "有 PP-OCR：显示上传截图区（不再提示无 OCR）")
        shot(page2, "c07_desktop_import_ppocr")
        page2.set_input_files("#file-input", os.path.join(MOCK, "S1.png"))
        page2.wait_for_function("() => document.querySelectorAll('#name-chips .chip').length >= 5", timeout=90000)
        names_b = page2.eval_on_selector_all("#name-chips .chip-name", "els => els.map(e => e.textContent)")
        print("      PP-OCR 候选:", names_b)
        check(len(names_b) == 5 and any("山河故人" in n for n in names_b), "PP-OCR 浏览器端识别出 5 个候选", str(names_b))
        shot(page2, "c08_desktop_ppocr_done")
        page2.click('[data-act="confirm-snapshot"]')
        page2.wait_for_selector(".stat-strip")
        check(page2.locator(".stat-strip .stat b").first.inner_text().strip() == "5", "PP-OCR 识别结果建档 5 人")
        check(len(errors2) == 0, f"B 流程无 JS 报错（{len(errors2)} 条）", " | ".join(errors2[:3]))
        ctx2.close()
        browser.close()

    print(f"\n==== 客户端 UI E2E 结果: PASS {ok_n} / FAIL {fail_n} ====")
    sys.exit(0 if fail_n == 0 else 1)


if __name__ == "__main__":
    main()
