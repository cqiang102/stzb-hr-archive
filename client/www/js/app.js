/* ============================================================
   率土人事档案  —— 纯客户端单页应用（无服务器、无构建、原生 JS）
   数据层：js/store.js（内存 DB + IndexedDB 持久化）；OCR：js/ppocr.js（浏览器端 PP-OCRv6）+ js/ocr.js（候选筛选/适配）
   ============================================================ */
'use strict';

/* ---------------- 基础工具 ---------------- */
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* 纯客户端：api() 直接走本地数据层（TuanStore.localApi） */
async function api(path, { method = 'GET', body } = {}) {
  return TuanStore.localApi(path, method, body);
}

function toast(msg, type = 'ok') {
  const wrap = document.getElementById('toast-wrap');
  while (wrap.children.length >= 2) wrap.removeChild(wrap.firstChild);
  const el = document.createElement('div');
  el.className = 'toast ' + (type === 'err' ? 'err' : type === 'info' ? 'info' : '');
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .3s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 320);
  }, 2600);
}

function openModal(html, onOpen) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-mask"><div class="modal">${html}</div></div>`;
  const mask = root.querySelector('.modal-mask');
  mask.addEventListener('mousedown', (e) => {
    if (e.target === mask) closeModal();
  });
  if (onOpen) setTimeout(onOpen, 30);
}

function closeModal() {
  document.getElementById('modal-root').innerHTML = '';
}

function confirmModal({ title, text, okText = '确认', danger = false }) {
  return new Promise((resolve) => {
    const id = 'cm' + Date.now();
    openModal(`
      <h3>${esc(title)}</h3>
      <div style="font-size:14px;color:var(--ink-2);line-height:1.7">${text}</div>
      <div class="m-actions">
        <button class="btn btn-ghost" id="${id}no">取消</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="${id}yes">${esc(okText)}</button>
      </div>`);
    document.getElementById(id + 'no').onclick = () => {
      closeModal();
      resolve(false);
    };
    document.getElementById(id + 'yes').onclick = () => {
      closeModal();
      resolve(true);
    };
  });
}

function promptModal({ title, label = '', value = '', placeholder = '', okText = '确定', help = '' }) {
  return new Promise((resolve) => {
    const id = 'pm' + Date.now();
    openModal(
      `
      <h3>${esc(title)}</h3>
      ${label ? `<div class="field"><label>${esc(label)}</label></div>` : ''}
      <input class="input" id="${id}in" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">
      ${help ? `<div class="m-tip">${esc(help)}</div>` : ''}
      <div class="m-actions">
        <button class="btn btn-ghost" id="${id}no">取消</button>
        <button class="btn btn-primary" id="${id}yes">${esc(okText)}</button>
      </div>`,
      () => {
        const inp = document.getElementById(id + 'in');
        inp.focus();
        inp.select();
      }
    );
    const inp = document.getElementById(id + 'in');
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById(id + 'yes').click();
      }
    });
    document.getElementById(id + 'no').onclick = () => {
      closeModal();
      resolve(null);
    };
    document.getElementById(id + 'yes').onclick = () => {
      const v = inp.value.trim();
      closeModal();
      resolve(v);
    };
  });
}

/* ---------------- 自定义选择器（替代原生 <select>：Android WebView 的原生下拉是系统弹窗样式，和界面不搭） ----------------
   openPicker：底部抽屉（手机 ≤640px）/ 居中列表（桌面）；resolve 选中值字符串，取消 resolve(null)
   wirePicker：把「隐藏域 + .select 触发按钮」绑成选择器；隐藏域沿用原 <select> 的 id 与取值方式 */
function openPicker({ title = '', options = [], value = '' } = {}) {
  return new Promise((resolve) => {
    let root = document.getElementById('picker-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'picker-root';
      document.body.appendChild(root);
    }
    const cur = String(value ?? '');
    const items = options
      .map((o) => {
        const v = String(o.value);
        const active = v === cur && cur !== ''; // 空值（未选 / 未指定）不算选中项
        return `<button type="button" class="pk-item${active ? ' active' : ''}" data-pk-value="${esc(v)}">
          <span class="pk-item-main">
            <span class="pk-item-label">${esc(o.label ?? '')}</span>
            ${o.desc ? `<span class="pk-item-desc">${esc(o.desc)}</span>` : ''}
          </span>
          <span class="pk-check" aria-hidden="true">✓</span>
        </button>`;
      })
      .join('');
    root.innerHTML = `<div class="picker-mask">
      <div class="picker-sheet" role="dialog" aria-modal="true">
        <div class="picker-grip"></div>
        <div class="picker-head"><h3>${esc(title)}</h3><button type="button" class="picker-x" aria-label="关闭">✕</button></div>
        <div class="picker-list">${items || '<div class="pk-empty">暂无可选项</div>'}</div>
      </div>
    </div>`;
    const mask = root.querySelector('.picker-mask');
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      root.innerHTML = '';
      document.removeEventListener('keydown', onKey);
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') done(null);
    };
    document.addEventListener('keydown', onKey);
    mask.addEventListener('click', (e) => {
      if (e.target === mask) done(null);
    });
    root.querySelector('.picker-x').addEventListener('click', () => done(null));
    root.querySelectorAll('.pk-item').forEach((b) => b.addEventListener('click', () => done(b.dataset.pkValue)));
    const act = root.querySelector('.pk-item.active');
    if (act && act.scrollIntoView) {
      setTimeout(() => {
        try {
          act.scrollIntoView({ block: 'center' });
        } catch (e) {
          /* ignore */
        }
      }, 30);
    }
  });
}

function wirePicker(trigger, hidden, cfg) {
  const trg = typeof trigger === 'string' ? document.getElementById(trigger) : trigger;
  const hid = typeof hidden === 'string' ? document.getElementById(hidden) : hidden;
  if (!trg || !hid) return;
  const list = () => (typeof cfg.options === 'function' ? cfg.options() : cfg.options) || [];
  const labelOf = (v) => {
    const o = list().find((x) => String(x.value) === String(v));
    return o ? o.label : '';
  };
  const paint = () => {
    const lbl = labelOf(hid.value);
    const el = trg.querySelector('.pick-label');
    if (el) el.textContent = lbl || cfg.placeholder || '';
    trg.classList.toggle('is-empty', !lbl);
  };
  trg.addEventListener('click', async () => {
    const v = await openPicker({ title: cfg.title || '', options: list(), value: hid.value });
    if (v == null) return;
    hid.value = v;
    paint();
    if (cfg.onChange) cfg.onChange(v);
  });
  paint();
}

function dateRange(s) {
  const parts = [s.start_date, s.end_date].filter(Boolean);
  return parts.length ? parts.join(' ~ ') : '未设日期';
}

/* ---------------- 版本与更新（GitHub Releases） ---------------- */
const APP_VERSION = '1.1.0';
const GH_REPO = 'cqiang102/stzb-hr-archive';
const GH_LATEST_API = 'https://api.github.com/repos/' + GH_REPO + '/releases/latest';
const GH_RELEASES_PAGE = 'https://github.com/' + GH_REPO + '/releases/latest';

function cmpVersion(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/* Android App（Capacitor WebView）里有原生 Updater 插件；纯网页没有 → 走发布页下载 */
function updaterBridge() {
  const C = window.Capacitor;
  if (!C || typeof C.nativePromise !== 'function') return null;
  if (Array.isArray(C.PluginHeaders) && !C.PluginHeaders.some((h) => h && h.name === 'Updater')) return null;
  return (method, opts) => C.nativePromise('Updater', method, opts || {});
}

async function fetchLatestRelease() {
  if (typeof fetch !== 'function') throw new Error('当前环境不支持联网检查');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(GH_LATEST_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function versionFooterHtml() {
  return `<div class="app-foot">率土人事档案 v${esc(APP_VERSION)} · <button type="button" class="link-btn" data-act="check-update">检查更新</button></div>`;
}

/* ---------------- 状态 ---------------- */
const state = {
  health: null,
  groups: [],
  groupId: null,
  seasons: [],
  view: { name: 'seasons' },
  seasonSummary: null,
  roster: null,
  rosterFilter: { q: '', f: 'all' },
  member: null,
  imp: null, // 导入草稿 { seasonId, names: [string], files: [{file, filename, preview, error, candidates, loading}] }
};

function currentGroup() {
  return state.groups.find((g) => g.id === state.groupId) || { id: 0, name: '—', member_count: 0 };
}

function currentSeason() {
  return (
    state.seasons.find((s) => s.id === state.view.id) ||
    (state.seasonSummary && state.seasonSummary.snapshot && state.seasonSummary.snapshot.season) || {
      name: '赛季',
      start_date: '',
      end_date: '',
    }
  );
}

/* ---------------- 路由 ---------------- */
async function route() {
  const h = location.hash.replace(/^#\/?/, '') || 'seasons';
  const pathPart = h.split('?')[0];
  const seg = pathPart.split('/').filter(Boolean);
  let view = { name: 'seasons' };
  if (seg[0] === 'season' && seg[1]) view = { name: 'season', id: Number(seg[1]) };
  else if (seg[0] === 'roster') view = { name: 'roster' };
  else if (seg[0] === 'member' && seg[1]) view = { name: 'member', id: Number(seg[1]) };
  state.view = view;

  if (!state.groupId && state.groups.length) state.groupId = state.groups[0].id;

  try {
    if (state.groupId) state.seasons = await api(`/api/groups/${state.groupId}/seasons`);
    if (view.name === 'season') {
      state.seasonSummary = await api(`/api/seasons/${view.id}/summary`);
      const hasSnap = !!(state.seasonSummary.snapshot && state.seasonSummary.snapshot.snapshot);
      if (!hasSnap && !(state.imp && state.imp.seasonId === view.id)) {
        state.imp = { seasonId: view.id, names: [], files: [] };
      }
    } else if (view.name === 'roster') {
      state.roster = await api(`/api/groups/${state.groupId}/roster`);
    } else if (view.name === 'member') {
      state.member = await api(`/api/members/${view.id}`);
    }
  } catch (e) {
    console.error(e);
    toast(e.message, 'err');
  }
  render();
}

async function refresh() {
  await route();
}

/* ---------------- 渲染：外壳 ---------------- */
function render() {
  const app = document.getElementById('app');
  if (!state.groups.length) {
    app.innerHTML = renderWelcome();
    return;
  }
  const activeNav = state.view.name === 'seasons' || state.view.name === 'season' ? 'seasons' : 'roster';
  app.innerHTML = `
    ${renderTopbar()}
    <div class="layout">
      ${renderSide(activeNav)}
      <main class="main">${renderView()}</main>
    </div>`;
  if (state.view.name === 'season' && state.imp) bindImport();
  bindPairPickers();
}

/* 赛季详情里的「手动关联同一成员」两个选择器（元素不在 DOM 时 wirePicker 自动跳过） */
function bindPairPickers() {
  const cmp = state.seasonSummary && state.seasonSummary.compare;
  if (!cmp || state.view.name !== 'season') return;
  const nameOf = (x) => x.display_name || x.name || '';
  wirePicker('pair-old-btn', 'pair-old', {
    title: '选择消失的成员',
    placeholder: '选择消失的成员',
    options: [
      { value: '', label: '— 请选择 —' },
      ...(cmp.missing || []).map((m) => ({ value: String(m.member_id), label: nameOf(m), desc: '上季在团 · 本季未出现' })),
    ],
  });
  wirePicker('pair-new-btn', 'pair-new', {
    title: '选择本季新出现的名字',
    placeholder: '选择本季新出现的名字',
    options: [
      { value: '', label: '— 请选择 —' },
      ...(cmp.new || []).map((n) => ({ value: String(n.member_id), label: nameOf(n), desc: '本季在团 · 上季不在' })),
    ],
  });
}

function renderTopbar() {
  const eng = (state.health && state.health.ocr_engine) || 'none';
  const engLabel = eng === 'ppocr' ? '离线 OCR 就绪（PP-OCR）' : eng === 'native' ? '离线 OCR 就绪（ML Kit）' : 'OCR 未就绪 · 可手动粘贴名单';
  return `<header class="topbar">
    <a class="brand" href="#/seasons">
      <span class="brand-seal">率</span>
      <span class="brand-text"><span class="brand-name">率土人事档案</span></span>
    </a>
    <span class="spacer"></span>
    <div class="group-switch">
      <button type="button" class="select pick-btn group-pick-btn" data-act="open-group-picker" title="切换团">
        <span class="pick-label">${esc(currentGroup().name)}</span>
      </button>
      <button class="btn btn-ghost btn-sm new-group-btn" data-act="create-group">＋ 开新团</button>
    </div>
    <div class="engine-state"><span class="engine-dot ${eng === 'none' ? 'off' : ''}"></span>${engLabel}</div>
  </header>`;
}

function renderSide(active) {
  const g = currentGroup();
  return `<nav class="sidenav">
    <div class="side-group">
      <div class="side-group-label">当前团</div>
      <div class="side-group-name">${esc(g.name)} <button class="edit-mini" data-act="rename-group" title="修改团名">✎</button></div>
    </div>
    <a class="nav-item ${active === 'seasons' ? 'active' : ''}" href="#/seasons">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
      赛季
    </a>
    <a class="nav-item ${active === 'roster' ? 'active' : ''}" href="#/roster">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.4.3 4.3 2 5 4.9"/></svg>
      成员名册
    </a>
    <div class="side-foot">
      ${state.seasons.length} 个赛季 · ${g.member_count ?? 0} 位成员<br>数据存本机 · 离线可用
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="btn btn-ghost btn-sm" data-act="export-data" style="flex:1;padding:4px 6px;font-size:12px">导出备份</button>
        <button class="btn btn-ghost btn-sm" data-act="import-data" style="flex:1;padding:4px 6px;font-size:12px">导入备份</button>
      </div>
    </div>
  </nav>`;
}

function renderView() {
  const v = state.view;
  if (v.name === 'season') {
    if (state.imp && state.imp.seasonId === v.id) return renderImportView();
    return renderSeasonView();
  }
  if (v.name === 'roster') return renderRosterView();
  if (v.name === 'member') return state.member ? renderMemberView() : '<div class="empty">加载中…</div>';
  return renderSeasonsView();
}

/* ---------------- 欢迎页（无团） ---------------- */
function renderWelcome() {
  return `<div class="welcome">
    <div class="w-seal">率</div>
    <h1>率土人事档案</h1>
    <p>率土之滨 · 团人事档案。<br>上传成员截图自动建档，谁在团、何时来走、换过什么名字，一眼看清。</p>
    <div class="w-feats">
      <div class="w-feat"><b>截图建档</b>传同盟成员截图，OCR 自动认名字，校对后一键入档</div>
      <div class="w-feat"><b>赛季轨迹</b>每季谁在团、谁没来，一目了然</div>
      <div class="w-feat"><b>关联同一成员</b>换名、换号也能关联为同一人，档案跨赛季接续</div>
      <div class="w-feat"><b>备注</b>随时记录：现实朋友、换号、待办…</div>
    </div>
    <div class="create-group-form">
      <input class="input" id="welcome-group-name" placeholder="输入你的团名称，如：青州丨山河" maxlength="30" autocomplete="off">
      <button class="btn btn-primary" data-act="create-group-first">开团</button>
    </div>
    <div style="margin-top:12px;color:var(--ink-3);font-size:12px">数据保存在本机 · 离线运行</div>
    <div style="margin-top:14px"><button class="btn btn-ghost btn-sm" data-act="import-data">已有备份？导入恢复</button></div>
    ${versionFooterHtml()}
  </div>`;
}

/* ---------------- 视图：赛季列表 ---------------- */
function renderSeasonsView() {
  const g = currentGroup();
  const list = state.seasons;
  return `
  <div class="page-head">
    <div>
      <h1>赛季</h1>
      <p class="sub">「${esc(g.name)}」的赛季时间线 · 每个赛季导入一次成员截图即可建档</p>
    </div>
    <div class="head-actions">
      <button class="btn btn-ghost" data-act="open-backup">备份</button>
      <button class="btn btn-ghost" data-act="rename-group">修改团名</button>
      <button class="btn btn-danger" data-act="delete-group">删除此团</button>
      <button class="btn btn-primary" data-act="open-add-season">＋ 添加赛季</button>
    </div>
  </div>
  ${
    list.length
      ? `<div class="season-grid">${list.map(seasonCardHtml).join('')}</div>
         <div class="hint" style="margin-top:16px">按时间顺序添加赛季（S1、S2…）。导入某赛季名单后，系统会自动与上一个有名单的赛季对比：消失、本季新出现、疑似同一成员都会标出来。</div>`
      : `<div class="empty">
          <div class="em-ico">📜</div>
          <div class="em-title">还没有赛季</div>
          <div class="em-sub">先添加一个赛季（如 S1），然后导入该赛季的成员截图</div>
          <div style="margin-top:16px"><button class="btn btn-primary" data-act="open-add-season">＋ 添加第一个赛季</button></div>
        </div>`
  }
  ${versionFooterHtml()}`;
}

function seasonCardHtml(s) {
  return `<div class="season-card ${s.has_snapshot ? '' : 'no-snap'}" data-act="goto-season" data-id="${s.id}">
    <div class="sc-top">
      <div class="sc-name">${esc(s.name)}</div>
      ${s.has_snapshot ? `<span class="badge bg-green">已建档 · ${s.member_count} 人</span>` : `<span class="badge bg-gold">未建档</span>`}
    </div>
    <div class="sc-date">${esc(dateRange(s))}</div>
    ${s.note ? `<div class="sc-note" title="${esc(s.note)}">${esc(s.note)}</div>` : ''}
    <div class="sc-foot">${s.has_snapshot ? '查看名单与对比 →' : `<span class="sc-cta">⬆ 上传截图 · OCR 识别</span>`}</div>
    <div class="sc-ops">
      <button data-act="edit-season" data-id="${s.id}" title="编辑">✎</button>
      <button class="del" data-act="del-season" data-id="${s.id}" title="删除">✕</button>
    </div>
  </div>`;
}

/* ---------------- 视图：赛季详情（已建档） ---------------- */
function renderSeasonView() {
  const sum = state.seasonSummary;
  if (!sum) return '<div class="empty">加载中…</div>';
  const snap = sum.snapshot;
  const s = snap.season;
  const cmp = sum.compare;
  const entries = snap.entries;
  const first = cmp.is_first;

  const pairBox =
    cmp.rename_pairs && cmp.rename_pairs.length
      ? `<div class="pair-box">
          <h3>疑似同一成员 · 一键关联</h3>
          ${cmp.rename_pairs
            .map(
              (p) => `<div class="pair-card">
                <div class="pair-names"><span class="old">${esc(p.old_name || '')}</span><span class="arrow">→</span><span class="new">${esc(p.new_name || '')}</span></div>
                <span class="badge bg-gold">名字相似度 ${Math.round(p.score * 100)}%</span>
                <button class="btn btn-sm btn-primary" data-act="confirm-pair" data-old="${p.old_member_id}" data-new-id="${p.new_member_id}">关联为同一成员</button>
              </div>`
            )
            .join('')}
        </div>`
      : '';

  const missingCol = cmp.missing.length
    ? cmp.missing.map((m) => `<div class="cmp-item"><span>${esc(m.display_name || m.name || '')}</span><span class="badge bg-gray">上季在团</span></div>`).join('')
    : `<div class="cmp-empty">没有消失的成员</div>`;

  const newCol = cmp.new.length
    ? cmp.new
        .map((n) => `<div class="cmp-item"><span>${esc(n.display_name || n.name || '')}</span><span class="badge bg-gold">本季新出现</span></div>`)
        .join('')
    : `<div class="cmp-empty">没有新出现的成员</div>`;

  const showManual = cmp.missing.length > 0 && cmp.new.length > 0;

  const compareBlock = first
    ? `<div class="hint">这是第一个有名单的赛季，暂无对比对象。后续赛季导入后会自动与它对比。</div>`
    : `<section class="card">
        <h2>与「${esc(cmp.prev_season.name)}」对比</h2>
        ${pairBox}
        <div class="cmp-cols">
          <div class="cmp-col">
            <h3><span class="dot dot-red"></span>消失 · 上季在团、本季未出现 <small>${cmp.missing.length}</small></h3>
            <div class="cmp-list">${missingCol}</div>
          </div>
          <div class="cmp-col">
            <h3><span class="dot dot-gold"></span>新出现 · 本季在团、上季不在 <small>${cmp.new.length}</small></h3>
            <div class="cmp-list">${newCol}</div>
          </div>
        </div>
        ${
          showManual
            ? `<div class="manual-pair">
                <h3>手动关联同一成员</h3>
                <p class="sub">A 赛季叫张三、B 赛季叫李四？选一个「消失的成员」和一个「本季新出现的名字」，关联为同一人：各赛季仍按当季名字显示，合并为一份档案。</p>
                <div class="pair-form">
                  <input type="hidden" id="pair-old" value="">
                  <button type="button" class="select pick-btn is-empty" id="pair-old-btn"><span class="pick-label">选择消失的成员</span></button>
                  <span class="arrow">→</span>
                  <input type="hidden" id="pair-new" value="">
                  <button type="button" class="select pick-btn is-empty" id="pair-new-btn"><span class="pick-label">选择本季新出现的名字</span></button>
                  <button class="btn btn-primary" data-act="manual-pair">关联为同一成员</button>
                </div>
              </div>`
            : ''
        }
      </section>`;

  return `
  <div class="crumb"><a href="#/seasons">赛季</a> / <span>${esc(s.name)}</span></div>
  <div class="page-head">
    <div>
      <h1>${esc(s.name)} <span class="badge bg-green">已建档</span></h1>
      <p class="sub">${esc(dateRange(s))} · 本季在团 ${entries.length} 人 · 建档于 ${esc((snap.snapshot && snap.snapshot.created_at || '').slice(0, 16))}${snap.source_images && snap.source_images.length ? ` · 来自 ${snap.source_images.length} 张截图` : ''}</p>
    </div>
    <div class="head-actions">
      <button class="btn btn-ghost" data-act="reimport-season">重新导入</button>
      <button class="btn btn-danger" data-act="delete-snapshot">删除本季名单</button>
      <button class="btn btn-danger" data-act="del-season" data-id="${s.id}">删除赛季</button>
    </div>
  </div>

  <div class="stat-strip">
    <div class="stat s-green"><b>${cmp.counts.current}</b><span>本季在团</span></div>
    ${first ? '' : `<div class="stat"><b>${cmp.counts.continued}</b><span>连续在团</span></div>
    <div class="stat s-gold"><b>${cmp.counts.new}</b><span>本季新出现</span></div>
    <div class="stat s-red"><b>${cmp.counts.missing}</b><span>消失</span></div>`}
  </div>

  ${compareBlock}

  <section class="card">
    <h2>赛季备注 <button class="btn btn-ghost btn-sm" data-act="edit-season-note" style="margin-left:auto">编辑</button></h2>
    <div class="note-body${s.note ? '' : ' is-empty'}">${s.note ? esc(s.note) : '暂无备注'}</div>
  </section>

  <section class="card">
    <h2>本季名单 <small>${entries.length} 人 · 点击名字查看档案</small></h2>
    <div class="chips roster-chips">
      ${entries
        .map(
          (e) => `<span class="chip" data-act="goto-member" data-id="${e.member_id}" title="查看成员档案">
            ${esc(e.display_name || e.current_name || '')}${e.display_name && e.current_name && e.display_name !== e.current_name ? `<span class="nm-cur">现名 ${esc(e.current_name)}</span>` : ''}
          </span>`
        )
        .join('')}
    </div>
  </section>`;
}

/* ---------------- 视图：导入（OCR + 校对） ---------------- */
function impChipsHtml() {
  const imp = state.imp;
  if (!imp) return '';
  if (!imp.names.length) {
    return `<div class="cmp-empty" style="padding:8px 2px">还没有名字——上传截图自动识别，或在下方手动添加 / 批量粘贴</div>`;
  }
  return imp.names
    .map(
      (n, i) => `<span class="chip">
        <span class="chip-idx">${i + 1}</span>
        <span class="chip-name" data-act="edit-name" data-idx="${i}">${esc(n)}</span>
        <button class="chip-x" data-act="rm-name" data-idx="${i}" title="移除">×</button>
      </span>`
    )
    .join('');
}

function impFilesHtml() {
  const imp = state.imp;
  if (!imp || !imp.files.length) return '';
  return `<div style="margin-top:14px">${imp.files
    .map(
      (f) => `<div class="ocr-file-row">
        <img class="ocr-thumb" src="${f.preview}" alt="">
        <div style="flex:1;min-width:0">
          <div class="ocr-file-name">${esc(f.filename)}</div>
          <div class="ocr-file-meta ${f.error ? 'err' : ''}">${
            f.loading ? '识别中…' : f.error ? '识别失败：' + esc(f.error) : `识别到 ${f.candidates.length} 个名字候选`
          }</div>
        </div>
        ${f.loading || f.error ? '' : `<span class="badge bg-gray">${f.candidates.length} 个</span>`}
      </div>`
    )
    .join('')}</div>`;
}

function renderImportView() {
  const imp = state.imp;
  const s = currentSeason();
  const hasSnap = !!(state.seasonSummary && state.seasonSummary.snapshot && state.seasonSummary.snapshot.snapshot);
  const eng = (state.health && state.health.ocr_engine) || 'none';
  const canOcr = eng !== 'none';
  return `
  <div class="crumb"><a href="#/seasons">赛季</a> / <a href="#/season/${imp.seasonId}">${esc(s.name)}</a> / <span>${hasSnap ? '重新导入' : '导入建档'}</span></div>
  <div class="page-head">
    <div>
      <h1>${hasSnap ? '重新导入' : '导入'}「${esc(s.name)}」名单</h1>
      <p class="sub">${esc(dateRange(s))} · 上传同盟成员截图，OCR 自动认名字，校对后确认建档</p>
    </div>
    <div class="head-actions">
      ${hasSnap ? `<button class="btn btn-ghost" data-act="cancel-import">取消，返回本赛季</button>` : `<a class="btn btn-ghost" href="#/seasons">返回赛季列表</a>`}
      <button class="btn btn-danger" data-act="del-season" data-id="${imp.seasonId}">删除赛季</button>
    </div>
  </div>
  ${hasSnap ? `<div class="import-note">重新导入会覆盖本季的在团记录（不会删除成员档案与历史）。已预填本季名单，可增删改后重新确认。</div>` : ''}
  <div class="stack">
    <section class="card">
      <h2>① 上传成员截图 <small>${canOcr ? '可多张，OCR 自动认出成员名字' : ''}</small></h2>
      ${
        canOcr
          ? `<div class="dropzone" id="dropzone">
              <div class="dz-title">⬆ 上传成员截图 · OCR 自动识别</div>
              <div class="dz-sub"><b>点击选择图片</b>，或把截图拖拽到此处 · 支持 PNG / JPG / WebP · 可多张</div>
              <input type="file" id="file-input" accept="image/*" multiple hidden>
            </div>
            ${impFilesHtml()}`
          : `<div class="import-note">当前环境没有 OCR 引擎，不能识别截图。<br>要传截图自动认名字：请用支持 WASM 的现代浏览器（Chrome / Edge / Safari）打开，或安装 <b>Android App</b>（都是内置 PP-OCR 离线识别）。<br>这里可以先把手上的名字「批量粘贴」或手动添加。</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
              <button class="btn btn-primary" data-act="paste-names">批量粘贴名单</button>
              <button class="btn btn-ghost" data-act="focus-add-name">手动添加名字</button>
            </div>`
      }
    </section>

    <section class="card">
      <h2>② 校对名单 <small id="name-count">${imp.names.length} 人</small></h2>
      <div class="chips" id="name-chips">${impChipsHtml()}</div>
      <div class="add-name-row">
        <input class="input" id="new-name-input" placeholder="手动补充名字，回车添加" autocomplete="off">
        <button class="btn btn-ghost" data-act="add-name">添加</button>
        <button class="btn btn-ghost" data-act="paste-names">批量粘贴</button>
      </div>
    </section>

    <section class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
        <div class="hint" style="margin:0;flex:1;min-width:220px">确认后，本季名单会自动与上一有名单的赛季对比：消失、本季新出现、疑似同一成员一目了然。</div>
        <button class="btn btn-primary btn-lg" data-act="confirm-snapshot" ${imp.names.length ? '' : 'disabled'}>确认建档（${imp.names.length} 人）</button>
      </div>
    </section>

    <section class="card">
      <h2>赛季备注 <button class="btn btn-ghost btn-sm" data-act="edit-season-note" style="margin-left:auto">编辑</button></h2>
      <div class="note-body${s.note ? '' : ' is-empty'}">${s.note ? esc(s.note) : '暂无备注'}</div>
    </section>
  </div>`;
}

function renderImportChips() {
  if (!state.imp) return;
  const box = document.getElementById('name-chips');
  if (box) box.innerHTML = impChipsHtml();
  const cnt = document.getElementById('name-count');
  if (cnt) cnt.textContent = `${state.imp.names.length} 人`;
  const btn = document.querySelector('[data-act="confirm-snapshot"]');
  if (btn) {
    btn.textContent = `确认建档（${state.imp.names.length} 人）`;
    btn.disabled = !state.imp.names.length;
  }
}

function bindImport() {
  const dz = document.getElementById('dropzone');
  const fi = document.getElementById('file-input');
  if (!dz || !fi) return;
  dz.onclick = () => fi.click();
  fi.onchange = () => {
    if (fi.files && fi.files.length) {
      handleFiles(fi.files);
      fi.value = '';
    }
  };
  ['dragenter', 'dragover'].forEach((ev) =>
    dz.addEventListener(ev, (e) => {
      e.preventDefault();
      dz.classList.add('drag');
    })
  );
  ['dragleave', 'drop'].forEach((ev) =>
    dz.addEventListener(ev, (e) => {
      e.preventDefault();
      dz.classList.remove('drag');
    })
  );
  dz.addEventListener('drop', (e) => {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });
}

function impAddName(raw) {
  const name = String(raw || '').trim();
  if (!name) return false;
  const key = name.toLowerCase().replace(/\s+/g, '');
  if (state.imp.names.some((n) => n.toLowerCase().replace(/\s+/g, '') === key)) return false;
  state.imp.names.push(name);
  return true;
}

async function handleFiles(fileList) {
  const files = Array.from(fileList).filter(
    (f) => (f.type && f.type.startsWith('image/')) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name || '')
  );
  if (!files.length) {
    toast('请选择图片文件', 'info');
    return;
  }
  const imp = state.imp;
  const placeholders = files.map((f) => ({
    file: f.name,
    filename: f.name,
    preview: URL.createObjectURL(f),
    candidates: [],
    error: null,
    loading: true,
  }));
  imp.files.push(...placeholders);
  render();

  let okN = 0;
  for (let i = 0; i < files.length; i++) {
    const ph = placeholders[i];
    try {
      const blocks = await TuanOcr.recognizeFile(files[i]);
      const cands = TuanOcr.extractNameCandidates(blocks).map((c) => c.name);
      ph.candidates = cands;
      ph.file = files[i].name;
      ph.loading = false;
      ph.error = null;
      cands.forEach((nm) => impAddName(nm));
      okN++;
    } catch (e) {
      ph.loading = false;
      ph.error = (e && e.message) || String(e);
    }
    render();
  }
  if (okN > 0) toast(`识别完成：${okN} 张图，累计候选 ${state.imp.names.length} 人`);
  else toast('识别失败：' + ((placeholders[0] && placeholders[0].error) || '未知错误'), 'err');
}

/* ---------------- 视图：成员名册 ---------------- */
function renderRosterView() {
  const r = state.roster;
  if (!r) return '<div class="empty">加载中…</div>';
  const members = r.members;
  const cnt = (fn) => members.filter(fn).length;
  const nAll = members.length;
  const nActive = cnt((m) => m.stats.current_status === 'active');
  const nAbsent = cnt((m) => m.stats.current_status === 'absent');
  const f = state.rosterFilter.f;
  const fchip = (key, label, n) =>
    `<button class="fchip ${f === key ? 'active' : ''}" data-act="filter" data-f="${key}">${label} ${n}</button>`;

  return `
  <div class="page-head">
    <div>
      <h1>成员名册</h1>
      <p class="sub">「${esc(r.group.name)}」共 ${nAll} 人 · 在团 ${nActive} · 缺席中 ${nAbsent}</p>
    </div>
  </div>
  <div class="filter-bar">
    <input class="input" id="roster-search" placeholder="搜索名字 / 曾用名 / 备注…" value="${esc(state.rosterFilter.q)}" autocomplete="off">
    <div class="fchips">
      ${fchip('all', '全部', nAll)}
      ${fchip('active', '在团', nActive)}
      ${fchip('absent', '缺席中', nAbsent)}
    </div>
  </div>
  ${
    r.seasons.length
      ? `<div class="card" style="padding:0;overflow:hidden">
          <div class="table-wrap">
            <table class="table roster-table">
              <thead><tr><th>成员</th><th>加入</th><th>赛季轨迹</th><th>状态</th><th>备注</th><th></th></tr></thead>
              <tbody id="roster-body">${rosterRowsHtml()}</tbody>
            </table>
          </div>
        </div>
        <div class="track-legend">
          <span><i class="mini-track"><i class="mt-att"></i></i> 在团</span>
          <span><i class="mini-track"><i class="mt-abs"></i></i> 缺席</span>
          <span><i class="mini-track"><i class="mt-unk"></i></i> 无记录（该季未导入）</span>
        </div>`
      : `<div class="empty"><div class="em-ico">👥</div><div class="em-title">还没有成员</div><div class="em-sub">先去「赛季」里添加赛季，再点赛季卡上的「上传截图 · OCR 识别」建档</div>
          <div style="margin-top:14px"><a class="btn btn-primary" href="#/seasons">去赛季页</a></div></div>`
  }`;
}

function rosterRowsHtml() {
  const r = state.roster;
  if (!r) return '';
  const q = (state.rosterFilter.q || '').trim().toLowerCase();
  const f = state.rosterFilter.f;
  const list = r.members.filter((m) => {
    if (f === 'active' && m.stats.current_status !== 'active') return false;
    if (f === 'absent' && m.stats.current_status !== 'absent') return false;
    if (q) {
      const hay = [m.current_name, ...(m.former_names || []), m.note || ''].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if (!list.length) {
    return `<tr><td colspan="6"><div class="empty" style="border:0;padding:28px"><div class="em-sub">没有匹配的成员</div></div></td></tr>`;
  }
  return list
    .map(
      (m) => `<tr class="clickable" data-act="goto-member" data-id="${m.id}">
        <td>
          <div class="m-name">${esc(m.current_name)}</div>
          ${m.former_names && m.former_names.length ? `<div class="m-sub">曾用名：${m.former_names.map(esc).join('、')}</div>` : ''}
        </td>
        <td style="font-size:13px">${esc(m.joined_season_name || '—')}</td>
        <td>${miniTrack(m, r.seasons)}</td>
        <td>${statusBadge(m)}</td>
        <td class="td-note" title="${esc(m.note || '')}">${m.note ? esc(m.note) : ''}</td>
        <td class="td-arrow">›</td>
      </tr>`
    )
    .join('');
}

function miniTrack(m, seasons) {
  return `<div class="mini-track">${m.states
    .map((st, i) => {
      const sname = (seasons[i] && seasons[i].name) || '';
      const label = st.state === 'attended' ? '在团' : st.state === 'absent' ? '缺席' : '无记录';
      const cls = st.state === 'attended' ? 'mt-att' : st.state === 'absent' ? 'mt-abs' : 'mt-unk';
      return `<i class="${cls}" title="${esc(sname + ' · ' + label)}"></i>`;
    })
    .join('')}</div>`;
}

function statusBadge(m) {
  if (m.stats.current_status === 'active') return `<span class="badge bg-green">在团</span>`;
  if (m.stats.current_status === 'absent') return `<span class="badge bg-red">缺席 ${m.stats.absent_streak} 季</span>`;
  return `<span class="badge bg-gray">未在团</span>`;
}

function updateRosterTable() {
  const tb = document.getElementById('roster-body');
  if (tb) tb.innerHTML = rosterRowsHtml();
  document.querySelectorAll('.fchip').forEach((b) => b.classList.toggle('active', b.dataset.f === state.rosterFilter.f));
}

/* ---------------- 视图：成员档案 ---------------- */
function tlItemHtml(it, mid) {
  let desc = '';
  if (it.state === 'attended') {
    desc = `在团 · <span class="nm">${esc(it.display_name || '')}</span>${it.role ? `<span class="role">${esc(it.role)}</span>` : ''}`;
  } else if (it.state === 'absent') {
    desc = '缺席 · 本季名单中没有此人';
  } else {
    desc = '无记录 · 该赛季未导入';
  }
  const editBtn =
    it.state === 'attended'
      ? `<button class="tl-edit" data-act="edit-season-name" data-season="${it.season_id}" data-name="${esc(it.display_name || '')}" title="修改这一季的名字">✎</button>`
      : '';
  return `<div class="tl-item st-${it.state}">
    <div class="tl-rail"><span class="tl-dot"></span></div>
    <div class="tl-body">
      <div class="tl-head"><span class="tl-season">${esc(it.season_name)}</span><span class="tl-date">${esc(dateRange(it))}</span>${editBtn}</div>
      <div class="tl-desc">${desc}</div>
    </div>
  </div>`;
}

function renderMemberView() {
  const d = state.member;
  const m = d.member;
  const st = d.stats;
  const former = d.names.filter((n) => !n.is_current).map((n) => n.name);
  const absentCount = d.timeline.filter((t) => t.state === 'absent').length;
  return `
  <div class="crumb" style="display:flex;align-items:center;gap:8px"><a class="btn btn-ghost btn-sm back-btn" href="#/roster">← 返回成员名册</a><span style="color:var(--ink-3)">${esc(m.current_name)}</span></div>
  <div class="card profile-head">
    <div class="ph-main">
      <div class="ph-name">${esc(m.current_name)}</div>
      <div class="ph-former">${former.length ? `曾用名：${former.map(esc).join('、')}` : '无曾用名'}</div>
      <div class="ph-tags">
        ${statusBadge({ stats: st })}
        <span class="badge bg-gray">加入于 ${esc(m.joined_season_name || '—')}${m.joined_at ? ' · ' + esc(String(m.joined_at).slice(0, 10)) : ''}</span>
        ${m.note ? `<span class="badge bg-gold">有备注</span>` : ''}
      </div>
    </div>
    <div class="ph-aside">
      <div class="ph-stats">
        <div class="ph-stat"><b>${st.attended_count}</b><span>在团赛季</span></div>
        <div class="ph-stat"><b>${absentCount}</b><span>缺席赛季</span></div>
        <div class="ph-stat"><b>${d.names.length}</b><span>用过的名字</span></div>
      </div>
      <div class="ph-actions">
        <button class="btn btn-primary" data-act="open-link">关联同一成员</button>
        <button class="btn btn-ghost" data-act="open-rename-display">修改名字</button>
        <button class="btn btn-ghost" data-act="open-edit-member">编辑档案</button>
      </div>
    </div>
  </div>
  <div class="profile-cols">
    <section class="card">
      <h2>赛季轨迹</h2>
      <div class="timeline">${d.timeline.map((it) => tlItemHtml(it, m.id)).join('')}</div>
    </section>
    <div class="stack">
      <section class="card">
        <h2>备注 <button class="btn btn-ghost btn-sm" data-act="edit-note" style="margin-left:auto">编辑</button></h2>
        <div class="note-body${m.note ? '' : ' is-empty'}">${m.note ? esc(m.note) : '暂无备注'}</div>
      </section>
      <section class="card">
        <h2>用过的名字</h2>
        <div class="chips">
          ${d.names.map((n) => `<span class="chip chip-static ${n.is_current ? 'cur' : ''}">${esc(n.name)}${n.is_current ? '<i>当前</i>' : ''}</span>`).join('')}
        </div>
        <div class="hint" style="margin-top:12px">不同赛季用不同名字？点「关联同一成员」，把另一个名字/成员并进这份档案，各赛季按当季名字显示。</div>
        <div style="margin-top:18px;padding-top:14px;border-top:1px dashed var(--line)">
          <button class="btn btn-danger btn-sm" data-act="delete-member">删除此档案</button>
        </div>
      </section>
    </div>
  </div>`;
}

/* ---------------- 业务操作 ---------------- */
async function loadGroups() {
  state.groups = await api('/api/groups');
  const saved = Number(localStorage.getItem('tuanbu_group') || 0);
  if (state.groups.some((g) => g.id === saved)) state.groupId = saved;
  else if (!state.groups.some((g) => g.id === state.groupId)) state.groupId = state.groups.length ? state.groups[0].id : null;
}

async function createGroupAndEnter(name) {
  try {
    const g = await api('/api/groups', { method: 'POST', body: { name } });
    localStorage.setItem('tuanbu_group', String(g.id));
    state.roster = null;
    state.imp = null;
    await loadGroups();
    toast(`已开团「${g.name}」`);
    if (state.view.name !== 'seasons') location.hash = '#/seasons';
    else await route();
  } catch (e) {
    toast(e.message, 'err');
  }
}

async function doLink(memberId, payload) {
  const res = await api(`/api/members/${memberId}/link`, { method: 'POST', body: payload });
  if (res.merged) toast('已关联为同一成员：各赛季按当季名字显示，档案已合并');
  else toast('已把该名字记入这份档案（以后赛季出现会自动归到这里）');
  state.seasonSummary = null;
  state.roster = null;
  await refresh();
}

function seasonModal(season) {
  const isEdit = !!season;
  openModal(
    `
    <h3>${isEdit ? '编辑赛季' : '添加赛季'}</h3>
    <div class="field"><label>赛季名称</label><input class="input" id="sf-name" value="${isEdit ? esc(season.name) : ''}" placeholder="如：S1 ／ 征服赛季 · 2026 春" autocomplete="off"></div>
    <div class="form-row">
      <div class="field"><label>开始日期（可选）</label><input class="input" id="sf-start" value="${isEdit ? esc(season.start_date) : ''}" placeholder="2026-01-01" autocomplete="off"></div>
      <div class="field"><label>结束日期（可选）</label><input class="input" id="sf-end" value="${isEdit ? esc(season.end_date) : ''}" placeholder="2026-03-31" autocomplete="off"></div>
    </div>
    <div class="field"><label>排序（数字越小越早）</label><input class="input" id="sf-order" type="number" value="${isEdit ? season.sort_order : ''}" placeholder="留空自动排到最后"></div>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">取消</button>
      <button class="btn btn-primary" id="sf-ok">${isEdit ? '保存' : '添加'}</button>
    </div>`,
    () => document.getElementById('sf-name').focus()
  );
  document.getElementById('sf-ok').onclick = async () => {
    const name = document.getElementById('sf-name').value.trim();
    if (!name) {
      toast('请输入赛季名称', 'info');
      document.getElementById('sf-name').focus();
      return;
    }
    const body = {
      name,
      start_date: document.getElementById('sf-start').value.trim(),
      end_date: document.getElementById('sf-end').value.trim(),
    };
    const order = document.getElementById('sf-order').value.trim();
    if (order !== '') body.sort_order = Number(order);
    try {
      if (isEdit) await api(`/api/seasons/${season.id}`, { method: 'PATCH', body });
      else await api(`/api/groups/${state.groupId}/seasons`, { method: 'POST', body });
      closeModal();
      state.seasons = await api(`/api/groups/${state.groupId}/seasons`);
      render();
      toast(isEdit ? '赛季已更新' : '赛季已添加');
    } catch (e) {
      toast(e.message, 'err');
    }
  };
}

async function openLinkModal() {
  const d = state.member;
  if (!d) return;
  const m = d.member;
  let others = [];
  try {
    const r = await api(`/api/groups/${m.group_id}/roster`);
    others = (r.members || []).filter((x) => x.id !== m.id);
  } catch (e) {
    /* ignore */
  }
  openModal(
    `
    <h3>关联同一成员</h3>
    <div class="field"><label>当前档案</label><div style="font-weight:600;font-size:15px">${esc(m.current_name)}</div></div>
    <div class="field">
      <label>把本团另一个成员关联进来（合并为同一人）</label>
      <input type="hidden" id="link-member" value="">
      <button type="button" class="select pick-btn is-empty" id="link-member-btn"><span class="pick-label">— 不选成员 —</span></button>
    </div>
    <div class="field">
      <label>或者输入一个名字（不在名册里的别名）</label>
      <input class="input" id="link-name" placeholder="如：张三 / 李四" autocomplete="off">
    </div>
    <div class="m-tip">A 赛季叫张三、B 赛季叫李四？把对方关联进来后合并为同一份档案：各赛季仍按当季名字显示，当前名取最近赛季的名字；只输入名字则记为别名（以后赛季识别到这个名会自动归到这份档案）。</div>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">取消</button>
      <button class="btn btn-primary" id="link-ok">确认关联</button>
    </div>`
  );
  wirePicker('link-member-btn', 'link-member', {
    title: '选择要关联的成员',
    placeholder: '— 不选成员 —',
    options: [
      { value: '', label: '— 不选成员 —' },
      ...others.map((x) => {
        const st = x.stats.current_status === 'active' ? '在团' : x.stats.current_status === 'absent' ? '缺席中' : '未在团';
        return { value: String(x.id), label: x.current_name, desc: `${x.joined_season_name || '—'} 加入 · ${st}` };
      }),
    ],
  });
  document.getElementById('link-ok').onclick = async () => {
    const otherId = document.getElementById('link-member').value;
    const newName = document.getElementById('link-name').value.trim();
    if (!otherId && !newName) {
      toast('请选择一个成员，或输入名字', 'info');
      return;
    }
    const payload = otherId ? { other_member_id: Number(otherId) } : { new_name: newName };
    closeModal();
    try {
      await doLink(m.id, payload);
    } catch (e) {
      toast(e.message, 'err');
    }
  };
}

function openRenameDisplayModal() {
  const d = state.member;
  if (!d) return;
  const m = d.member;
  openModal(
    `
    <h3>修改名字</h3>
    <div class="field"><label>当前名</label><div style="font-weight:600;font-size:15px">${esc(m.current_name)}</div></div>
    <div class="field"><label>改为</label><input class="input" id="rd-input" value="${esc(m.current_name)}" placeholder="输入名字" autocomplete="off"></div>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">取消</button>
      <button class="btn btn-primary" id="rd-ok">保存</button>
    </div>`,
    () => {
      const i = document.getElementById('rd-input');
      i.focus();
      i.select();
    }
  );
  document.getElementById('rd-ok').onclick = async () => {
    const v = document.getElementById('rd-input').value.trim();
    if (!v) {
      toast('请输入名字', 'info');
      document.getElementById('rd-input').focus();
      return;
    }
    if (v === m.current_name) {
      toast('名字没有变化', 'info');
      return;
    }
    try {
      await api(`/api/members/${m.id}/rename-display`, { method: 'POST', body: { new_name: v } });
      closeModal();
      await refresh();
      toast(`已改为「${v}」`);
    } catch (e) {
      toast(e.message, 'err');
    }
  };
}

function openNoteModal() {
  const d = state.member;
  if (!d) return;
  const m = d.member;
  openModal(
    `
    <h3>编辑备注</h3>
    <div class="field"><textarea class="input" id="note-input" rows="5" placeholder="如：现实朋友 / S3 换了号 / 待处理事项…">${esc(m.note || '')}</textarea></div>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">取消</button>
      <button class="btn btn-primary" id="note-ok">保存备注</button>
    </div>`,
    () => document.getElementById('note-input').focus()
  );
  document.getElementById('note-ok').onclick = async () => {
    const note = document.getElementById('note-input').value.trim();
    try {
      await api(`/api/members/${m.id}`, { method: 'PATCH', body: { note } });
      closeModal();
      await refresh();
      toast('备注已保存');
    } catch (e) {
      toast(e.message, 'err');
    }
  };
}

function openSeasonNoteModal() {
  const s = currentSeason();
  const sid = state.view.name === 'season' ? state.view.id : s.id;
  openModal(
    `
    <h3>赛季备注</h3>
    <div class="field"><label>「${esc(s.name)}」的备注</label><textarea class="input" id="sn-input" rows="5" placeholder="如：本季合盟 / 中途换号 / 截图缺失待补…">${esc(s.note || '')}</textarea></div>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">取消</button>
      <button class="btn btn-primary" id="sn-ok">保存备注</button>
    </div>`,
    () => document.getElementById('sn-input').focus()
  );
  document.getElementById('sn-ok').onclick = async () => {
    const note = document.getElementById('sn-input').value.trim();
    try {
      await api(`/api/seasons/${sid}`, { method: 'PATCH', body: { note } });
      closeModal();
      await refresh();
      toast('赛季备注已保存');
    } catch (e) {
      toast(e.message, 'err');
    }
  };
}

function openEditMemberModal() {
  const d = state.member;
  if (!d) return;
  const m = d.member;
  const sel = (d.seasons || []).find((s) => s.id === m.joined_season_id);
  openModal(`
    <h3>编辑档案</h3>
    <div class="field">
      <label>加入赛季</label>
      <input type="hidden" id="em-season" value="${m.joined_season_id ? esc(String(m.joined_season_id)) : ''}">
      <button type="button" class="select pick-btn${sel ? '' : ' is-empty'}" id="em-season-btn"><span class="pick-label">${esc(sel ? sel.name : '未指定')}</span></button>
    </div>
    <div class="field"><label>加入时间</label><input class="input" type="date" id="em-date" value="${esc(String(m.joined_at || '').slice(0, 10))}"></div>
    <div class="m-tip">备注在档案页的「备注」卡片里编辑。</div>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">取消</button>
      <button class="btn btn-primary" id="em-ok">保存</button>
    </div>`);
  wirePicker('em-season-btn', 'em-season', {
    title: '加入赛季',
    placeholder: '未指定',
    options: [{ value: '', label: '未指定' }, ...(d.seasons || []).map((s) => ({ value: String(s.id), label: s.name }))],
  });
  document.getElementById('em-ok').onclick = async () => {
    const body = {
      joined_season_id: document.getElementById('em-season').value || null,
      joined_at: document.getElementById('em-date').value || '',
    };
    try {
      await api(`/api/members/${m.id}`, { method: 'PATCH', body });
      closeModal();
      await refresh();
      toast('档案已更新');
    } catch (e) {
      toast(e.message, 'err');
    }
  };
}

/* ---------------- 事件委托 ---------------- */
const actions = {};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  fn(el, e);
});

document.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'roster-search') {
    state.rosterFilter.q = e.target.value;
    updateRosterTable();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target && e.target.id === 'new-name-input') {
    e.preventDefault();
    if (actions['add-name']) actions['add-name']();
  }
  if (e.key === 'Enter' && e.target && e.target.id === 'welcome-group-name') {
    e.preventDefault();
    if (actions['create-group-first']) actions['create-group-first']();
  }
  if (e.key === 'Escape') closeModal();
});

/* ---------------- 检查更新（GitHub Releases） ---------------- */
actions['check-update'] = async () => {
  openModal(
    `<h3>检查更新</h3>
     <div class="upd-box"><span class="upd-spin"></span><span>正在连接 GitHub 检查更新…</span></div>
     <div class="m-actions"><button class="btn btn-ghost" data-act="close-modal">关闭</button></div>`
  );
  let rel;
  try {
    rel = await fetchLatestRelease();
  } catch (e) {
    const why = e && e.name === 'AbortError' ? '请求超时' : (e && e.message) || String(e);
    openModal(
      `<h3>检查更新</h3>
       <div class="upd-msg">检查失败：连不上 GitHub（${esc(why)}）</div>
       <div class="m-tip">当前版本 v${esc(APP_VERSION)}。可以稍后再试，或直接打开发布页手动下载安装。</div>
       <div class="m-actions">
         <button class="btn btn-ghost" data-act="close-modal">知道了</button>
         <a class="btn btn-primary" href="${GH_RELEASES_PAGE}" target="_blank" rel="noopener">打开发布页</a>
       </div>`
    );
    return;
  }
  const latest = String((rel && rel.tag_name) || '').replace(/^v/i, '');
  if (!latest) {
    toast('检查更新失败：返回数据异常', 'err');
    closeModal();
    return;
  }
  if (cmpVersion(latest, APP_VERSION) <= 0) {
    openModal(
      `<h3>已是最新版本</h3>
       <div class="upd-msg">当前版本 v${esc(APP_VERSION)}，已经是最新的了。</div>
       <div class="m-actions">
         <a class="btn btn-ghost" href="${GH_RELEASES_PAGE}" target="_blank" rel="noopener">打开发布页</a>
         <button class="btn btn-primary" data-act="close-modal">好的</button>
       </div>`
    );
    return;
  }
  const assets = (rel && rel.assets) || [];
  const apk = assets.find((a) => a && /\.apk$/i.test(a.name || ''));
  const bridge = updaterBridge();
  const apkUrl = apk && (apk.browser_download_url || apk.url);
  const canInstall = !!(bridge && apk && apkUrl);
  const sizeMb = apk && apk.size ? (apk.size / 1048576).toFixed(1) + ' MB' : '';
  const notes = String(rel.body || '').trim();
  openModal(
    `<h3>发现新版本 v${esc(latest)}</h3>
     <div class="upd-ver">当前 v${esc(APP_VERSION)} → 最新 v${esc(latest)}</div>
     ${notes ? `<div class="upd-notes">${esc(notes)}</div>` : ''}
     <div class="m-tip">${
       canInstall
         ? `下载约 ${esc(sizeMb || '32 MB')}，完成后按系统提示安装；会保留原有数据。`
         : '网页版：在发布页下载新版 Android 安装包，或重新拉取仓库代码。'
     }</div>
     <div class="m-actions">
       <button class="btn btn-ghost" data-act="close-modal">稍后</button>
       ${
         canInstall
           ? `<button class="btn btn-primary" id="upd-go">下载并安装</button>`
           : `<a class="btn btn-primary" href="${GH_RELEASES_PAGE}" target="_blank" rel="noopener">前往下载</a>`
       }
     </div>`
  );
  const go = document.getElementById('upd-go');
  if (go) go.onclick = () => startUpdate(latest, apk, bridge);
};

function startUpdate(version, apk, bridge) {
  openModal(
    `<h3>正在更新到 v${esc(version)}</h3>
     <div class="upd-bar"><i id="upd-fill"></i></div>
     <div class="upd-pct" id="upd-pct">准备下载…</div>
     <div class="m-tip">下载完成后会弹出系统安装界面，点「更新 / 安装」即可；数据不会丢。</div>
     <div class="m-actions"><button class="btn btn-ghost" data-act="close-modal">隐藏</button></div>`
  );
  const setBar = (p) => {
    const f = document.getElementById('upd-fill');
    if (f) f.style.width = Math.max(0, Math.min(100, p)) + '%';
  };
  const poll = setInterval(async () => {
    try {
      const p = await bridge('progress');
      if (p && p.state === 'downloading') {
        setBar(p.percent || 0);
        const r = document.getElementById('upd-pct');
        if (r) {
          const got = p.total ? `（${(p.received / 1048576).toFixed(1)} / ${(p.total / 1048576).toFixed(1)} MB）` : '';
          r.textContent = `下载中 ${p.percent || 0}%${got}${p.source === 1 ? ' · 备用源' : ''}`;
        }
      }
    } catch (e) {
      /* ignore */
    }
  }, 350);
  const primaryUrl = apk.browser_download_url || apk.url;
  const fallbackUrl = apk.url && apk.url !== primaryUrl ? apk.url : null;
  bridge('install', fallbackUrl ? { url: primaryUrl, fallbackUrl } : { url: primaryUrl })
    .then(() => {
      clearInterval(poll);
      setBar(100);
      const r = document.getElementById('upd-pct');
      if (r) r.textContent = '下载完成，已打开系统安装界面';
      setTimeout(() => {
        if (document.querySelector('.modal .upd-bar')) closeModal();
        toast('更新包已下载，请在系统界面完成安装');
      }, 700);
    })
    .catch((e) => {
      clearInterval(poll);
      const msg = (e && e.message) || String(e);
      openModal(
        `<h3>更新失败</h3>
         <div class="upd-msg">${esc(msg)}</div>
         <div class="m-tip">如果一直下载失败，可以 <a href="${GH_RELEASES_PAGE}" target="_blank" rel="noopener">打开发布页</a> 用浏览器下载安装包。</div>
         <div class="m-actions">
           <button class="btn btn-ghost" data-act="close-modal">关闭</button>
           <button class="btn btn-primary" id="upd-retry">重试</button>
         </div>`
      );
      const r = document.getElementById('upd-retry');
      if (r) r.onclick = () => startUpdate(version, apk, bridge);
    });
}

/* ---------------- actions ---------------- */
actions['close-modal'] = () => closeModal();

actions['focus-add-name'] = () => {
  const i = document.getElementById('new-name-input');
  if (i) {
    try {
      i.scrollIntoView({ block: 'center' });
    } catch (e) { /* ignore */ }
    i.focus();
  }
};

actions['create-group-first'] = async () => {
  const inp = document.getElementById('welcome-group-name');
  if (!inp) return;
  const name = inp.value.trim();
  if (!name) {
    toast('请输入团名称', 'info');
    inp.focus();
    return;
  }
  await createGroupAndEnter(name);
};

actions['create-group'] = async () => {
  const name = await promptModal({ title: '开新团', label: '团名称', placeholder: '如：青州丨山河', okText: '创建' });
  if (!name) return;
  await createGroupAndEnter(name);
};

actions['open-group-picker'] = async () => {
  if (!state.groups.length) return;
  const v = await openPicker({
    title: '切换团',
    value: state.groupId,
    options: state.groups.map((g) => ({ value: String(g.id), label: g.name, desc: `${g.member_count ?? 0} 位成员` })),
  });
  if (v == null) return;
  await switchGroup(Number(v));
};

async function switchGroup(id) {
  if (!id || id === state.groupId) return;
  state.groupId = id;
  localStorage.setItem('tuanbu_group', String(id));
  state.roster = null;
  state.seasonSummary = null;
  state.member = null;
  state.imp = null;
  if (state.view.name !== 'seasons') location.hash = '#/seasons';
  else await route();
}

actions['rename-group'] = async () => {
  const g = currentGroup();
  const name = await promptModal({ title: '修改团名', label: '团名称', value: g.name, okText: '保存' });
  if (!name || name === g.name) return;
  try {
    await api(`/api/groups/${g.id}`, { method: 'PATCH', body: { name } });
    await loadGroups();
    render();
    toast('团名已更新');
  } catch (e) {
    toast(e.message, 'err');
  }
};

actions['open-add-season'] = () => seasonModal(null);

actions['edit-season'] = (el) => {
  const s = state.seasons.find((x) => x.id === Number(el.dataset.id));
  if (s) seasonModal(s);
};

actions['del-season'] = async (el) => {
  const s = state.seasons.find((x) => x.id === Number(el.dataset.id));
  if (!s) return;
  const ok = await confirmModal({
    title: `删除赛季「${s.name}」？`,
    text: '该赛季的名单快照与在团记录会一并删除（成员档案保留）。此操作不可恢复。',
    okText: '删除赛季',
    danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/seasons/${s.id}`, { method: 'DELETE' });
    const onThisSeason = state.view.name === 'season' && state.view.id === s.id;
    state.seasonSummary = null;
    state.imp = null;
    state.roster = null;
    state.seasons = await api(`/api/groups/${state.groupId}/seasons`);
    toast('赛季已删除');
    if (onThisSeason) location.hash = '#/seasons';
    else render();
  } catch (e) {
    toast(e.message, 'err');
  }
};

actions['goto-season'] = (el) => {
  location.hash = '#/season/' + el.dataset.id;
};

actions['goto-member'] = (el) => {
  location.hash = '#/member/' + el.dataset.id;
};

actions['reimport-season'] = () => {
  const sum = state.seasonSummary;
  if (!sum) return;
  state.imp = {
    seasonId: state.view.id,
    names: (sum.snapshot.entries || []).map((e) => e.display_name || e.current_name),
    files: [],
  };
  render();
};

actions['cancel-import'] = () => {
  state.imp = null;
  render();
};

actions['delete-snapshot'] = async () => {
  const ok = await confirmModal({
    title: '删除本季名单？',
    text: '会删除该赛季的名单快照与在团记录（成员档案保留），本季将回到「未建档」状态。',
    okText: '删除名单',
    danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/seasons/${state.view.id}/snapshot`, { method: 'DELETE' });
    state.seasonSummary = null;
    state.imp = null;
    toast('本季名单已删除');
    await refresh();
  } catch (e) {
    toast(e.message, 'err');
  }
};

actions['confirm-pair'] = async (el) => {
  const oldId = Number(el.dataset.old);
  const newId = Number(el.dataset.newId);
  if (!oldId || !newId) return;
  el.disabled = true;
  try {
    await doLink(oldId, { other_member_id: newId });
  } catch (e) {
    toast(e.message, 'err');
    el.disabled = false;
  }
};

actions['manual-pair'] = async () => {
  const oldSel = document.getElementById('pair-old');
  const newSel = document.getElementById('pair-new');
  if (!oldSel || !newSel || !oldSel.value || !newSel.value) {
    toast('请选择消失的成员和本季新出现的名字', 'info');
    return;
  }
  try {
    await doLink(Number(oldSel.value), { other_member_id: Number(newSel.value) });
  } catch (e) {
    toast(e.message, 'err');
  }
};

actions['rm-name'] = (el) => {
  if (!state.imp) return;
  state.imp.names.splice(Number(el.dataset.idx), 1);
  renderImportChips();
};

actions['edit-name'] = async (el) => {
  if (!state.imp) return;
  const idx = Number(el.dataset.idx);
  const v = await promptModal({ title: '修改名字', label: '名字', value: state.imp.names[idx], okText: '保存' });
  if (v) {
    state.imp.names[idx] = v;
    renderImportChips();
  }
};

actions['add-name'] = () => {
  const inp = document.getElementById('new-name-input');
  if (!inp || !state.imp) return;
  const v = inp.value.trim();
  if (!v) {
    inp.focus();
    return;
  }
  if (!impAddName(v)) toast('名单里已有这个名字', 'info');
  renderImportChips();
  const inp2 = document.getElementById('new-name-input');
  if (inp2) {
    inp2.value = '';
    inp2.focus();
  }
};

actions['paste-names'] = () => {
  const id = 'paste' + Date.now();
  openModal(
    `
    <h3>批量粘贴名单</h3>
    <div class="m-tip" style="margin:0 0 10px">每行一个名字（也支持逗号、分号、Tab 分隔）</div>
    <textarea class="input" id="${id}" rows="8" placeholder="山河故人&#10;北凉铁骑&#10;小满"></textarea>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">取消</button>
      <button class="btn btn-primary" id="${id}ok">加入名单</button>
    </div>`,
    () => document.getElementById(id).focus()
  );
  document.getElementById(id + 'ok').onclick = () => {
    const parts = document
      .getElementById(id)
      .value.split(/[\n\r,，;；\t]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    let added = 0;
    parts.forEach((p) => {
      if (impAddName(p)) added++;
    });
    closeModal();
    renderImportChips();
    toast(added ? `已加入 ${added} 个名字` : '没有新的名字可加入', added ? 'ok' : 'info');
  };
};

actions['confirm-snapshot'] = async () => {
  const imp = state.imp;
  if (!imp || !imp.names.length) {
    toast('名单为空', 'info');
    return;
  }
  try {
    const res = await api(`/api/seasons/${imp.seasonId}/snapshot`, {
      method: 'POST',
      body: {
        names: imp.names.slice(),
        images: imp.files.filter((f) => f.file).map((f) => f.file),
        note: '',
      },
    });
    state.imp = null;
    state.seasonSummary = null;
    toast(`建档成功：${res.count} 人`);
    await refresh();
  } catch (e) {
    toast(e.message, 'err');
  }
};

actions['filter'] = (el) => {
  state.rosterFilter.f = el.dataset.f;
  updateRosterTable();
};

actions['open-link'] = () => openLinkModal();
actions['open-rename-display'] = () => openRenameDisplayModal();
actions['edit-season-name'] = async (el) => {
  const d = state.member;
  if (!d) return;
  const sid = Number(el.dataset.season);
  const cur = el.dataset.name || '';
  const v = await promptModal({ title: '修改这一季的名字', label: '该季显示名', value: cur, okText: '保存' });
  if (v == null || v === cur) return;
  if (!v.trim()) {
    toast('名字不能为空', 'info');
    return;
  }
  try {
    await api(`/api/members/${d.member.id}/season-name`, { method: 'POST', body: { season_id: sid, display_name: v.trim() } });
    await refresh();
    toast('该季显示名已更新');
  } catch (e) {
    toast(e.message, 'err');
  }
};
actions['open-edit-member'] = () => openEditMemberModal();
actions['edit-note'] = () => openNoteModal();
actions['edit-season-note'] = () => openSeasonNoteModal();

actions['delete-group'] = async () => {
  const g = currentGroup();
  if (!g || !g.id) return;
  const sc = g.season_count ?? state.seasons.length;
  const mc = g.member_count ?? 0;
  const ok = await confirmModal({
    title: `删除团「${esc(g.name)}」？`,
    text: `该团的 ${sc} 个赛季、${mc} 位成员档案及全部名单记录都会删除，不可恢复。<br>担心误删的话，可先在赛季页点「备份」导出。`,
    okText: '删除此团',
    danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/groups/${g.id}`, { method: 'DELETE' });
    state.groupId = null;
    state.seasons = [];
    state.roster = null;
    state.seasonSummary = null;
    state.member = null;
    state.imp = null;
    try {
      localStorage.removeItem('tuanbu_group');
    } catch (e) {
      /* ignore */
    }
    await loadGroups();
    if (state.groupId) {
      try {
        localStorage.setItem('tuanbu_group', String(state.groupId));
      } catch (e) {
        /* ignore */
      }
    }
    toast(`已删除团「${g.name}」`);
    if (location.hash && location.hash !== '#/seasons') location.hash = '#/seasons';
    else await route();
  } catch (e) {
    toast(e.message, 'err');
  }
};

actions['delete-member'] = async () => {
  const d = state.member;
  if (!d) return;
  const ok = await confirmModal({
    title: `删除成员「${d.member.current_name}」？`,
    text: '该成员的全部赛季记录、名字历史、改名记录都会删除，不可恢复。',
    okText: '删除档案',
    danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/members/${d.member.id}`, { method: 'DELETE' });
    state.member = null;
    toast('已删除档案');
    location.hash = '#/roster';
  } catch (e) {
    toast(e.message, 'err');
  }
};

/* ---------------- 备份导出 / 导入 ---------------- */
actions['open-backup'] = () => {
  openModal(
    `
    <h3>备份与恢复</h3>
    <div class="m-tip" style="margin:0 0 14px">数据只存在本机——换手机、清应用数据前记得先导出备份。</div>
    <div style="display:flex;flex-direction:column;gap:10px">
      <button class="btn btn-primary" data-act="export-data">导出备份（复制 JSON）</button>
      <button class="btn btn-ghost" data-act="import-data">导入备份（粘贴 JSON）</button>
    </div>
    <div class="m-actions"><button class="btn btn-ghost" data-act="close-modal">关闭</button></div>`
  );
};

actions['export-data'] = () => {
  const json = TuanStore.exportJson();
  openModal(
    `
    <h3>导出备份</h3>
    <div class="m-tip" style="margin:0 0 10px">复制以下内容保存起来（换机 / 备份用）；在新设备的「导入备份」里粘贴即可恢复。</div>
    <textarea class="input" id="bk-text" rows="9" readonly style="font-size:12px;line-height:1.5;word-break:break-all">${esc(json)}</textarea>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">关闭</button>
      <button class="btn btn-primary" id="bk-copy">复制备份</button>
    </div>`
  );
  document.getElementById('bk-copy').onclick = async () => {
    const ta = document.getElementById('bk-text');
    ta.focus();
    ta.select();
    let ok = false;
    try {
      await navigator.clipboard.writeText(json);
      ok = true;
    } catch (e) {
      /* fallthrough */
    }
    if (!ok) {
      try {
        ok = document.execCommand('copy');
      } catch (e) {
        /* ignore */
      }
    }
    toast(ok ? '备份内容已复制到剪贴板' : '复制失败，请长按文本框手动全选复制', ok ? 'ok' : 'info');
  };
};

actions['import-data'] = () => {
  openModal(
    `
    <h3>导入备份</h3>
    <div class="m-tip" style="margin:0 0 10px">粘贴之前导出的备份内容。<b>导入会覆盖本机当前全部数据</b>。</div>
    <textarea class="input" id="bk-in" rows="9" placeholder="粘贴备份 JSON…" style="font-size:12px;line-height:1.5"></textarea>
    <div class="m-actions">
      <button class="btn btn-ghost" data-act="close-modal">取消</button>
      <button class="btn btn-primary" id="bk-do">确认导入</button>
    </div>`
  );
  document.getElementById('bk-do').onclick = async () => {
    const txt = document.getElementById('bk-in').value.trim();
    if (!txt) {
      toast('请先粘贴备份内容', 'info');
      return;
    }
    try {
      const r = await TuanStore.importJson(txt);
      closeModal();
      state.groups = [];
      state.groupId = null;
      state.seasons = [];
      state.roster = null;
      state.seasonSummary = null;
      state.member = null;
      state.imp = null;
      try {
        localStorage.removeItem('tuanbu_group');
      } catch (e) {
        /* ignore */
      }
      await loadGroups();
      toast(`已导入：${r.groups} 个团 · ${r.members} 位成员`);
      if (location.hash && location.hash !== '#/seasons') location.hash = '#/seasons';
      else await route();
    } catch (e) {
      toast('导入失败：' + e.message, 'err');
    }
  };
};

/* ---------------- 启动 ---------------- */
async function boot() {
  try {
    await TuanStore.load();
  } catch (e) {
    console.error(e);
  }
  state.health = { ok: true, ocr_engine: TuanOcr.engineName() };
  try {
    await loadGroups();
  } catch (e) {
    toast('加载失败：' + e.message, 'err');
  }
  window.addEventListener('hashchange', () => {
    state.imp = null;
    route();
  });
  await route();
}

boot();
