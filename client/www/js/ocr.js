/* OCR 适配层：
   - extractNameCandidates: 从识别文本块中筛出「玩家名字」候选（规则见 README「技术要点」）
   - 引擎优先级：ppocr（浏览器端 PP-OCRv6，js/ppocr.js）> native（可选：Capacitor 原生桥插件）> none
   - 都没有时界面引导「批量粘贴名单」手动建档 */
(function (root) {
  'use strict';

  /* ---------------- 名字候选筛选 ---------------- */
  var UI_WORDS = new Set([
    '成员', '申请', '同盟', '势力', '贡献', '官职', '团长', '副团长', '副盟主',
    '盟主', '官员', '本日', '本周', '总势力', '排名', '搜索', '退出',
    '返回', '详情', '更多', '管理', '分组', '在线', '离线', '最近', '筛选',
    '全部', '申请列表', '同盟成员', '成员列表', '尚书', '都督', '太守', '丞相',
    '大将军', '大司马', '太尉', '司徒', '司空', '成员管理', '操作', '确认',
    '取消', '历史', '友盟', '敌对', '情报', '排行', '统计', '聊天', '邮件',
    '战报', '设置', '任务', '地图', '武将', '战法', '内政', '外交', '国家',
    '赛季', '主线', '活动', '福利', '商城', '包裹', '名字', '备注', '分组',
    '名称', '加入时间', '角色', '服', '区服', '服务器', '编号', '等级', '势力值',
    'ID', '玩家', '昵称', '主公', '同盟成员列表', '列表', '成员信息', '个人',
    '本赛季在团', '在团', '未在团', '本赛季', '成员数', '申请加入',
    '分组成员', '我的', '分组管理者', '身份', '所在州', '坐标', '本周武勋', '总量', '沦陷'
  ]);
  var ROLE_WORDS = [
    '盟主', '副盟主', '团长', '副团长', '官员', '成员', '尚书', '都督',
    '太守', '丞相', '大将军', '大司马', '太尉', '司徒', '司空', '组长', '队长',
    '管理', '考勤', '副团', '团员', '新人', '主力', '分团'
  ];
  var CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
  var CJK_ANY_RE = /[\u4e00-\u9fffA-Za-z]/;
  var EDGE_CHARS = '：:·•‧・.,，。;；!！?？()（）[]【】<>《》"\'“”‘’';
  var CORE_CHARS = '·•、，。.,；;：:!！?？|丨|~～-—_ ↓↑→←';
  // 表头行特征词（率土分组/成员界面）：表头行及其上方（标题/分组名/按钮）不算名字
  var HEADER_WORDS = ['贡献', '本周武勋', '势力值', '所在州', '坐标', '身份'];
  // 率土州名（"所在州"列取值）
  var STATE_NAMES = new Set(['荆州', '扬州', '益州', '凉州', '冀州', '幽州', '并州', '徐州', '青州', '豫州', '司隶']);
  var LATIN_I_RE = /([A-Za-z]{2,})I(?=[\u4e00-\u9fff])/;
  function fixLatinI(tok) { return tok.replace(LATIN_I_RE, '$1丨'); }
  // ML Kit 会把「KFC丨天下」切成「KFC」「I天下」两个 token：拉丁串 + (I|1|丨)开头且含中文 → 合并
  function mergeSplitTokens(tokens) {
    var out = [];
    var i = 0;
    while (i < tokens.length) {
      var t = tokens[i];
      if (i + 1 < tokens.length && /^[A-Za-z]{2,6}$/.test(t)) {
        var nxt = tokens[i + 1];
        var m = /^[I1丨｜|](.+)$/.exec(nxt);
        if (m && /[\u4e00-\u9fff]/.test(m[1])) {
          out.push(t + '丨' + m[1]);
          i += 2;
          continue;
        }
      }
      out.push(t);
      i += 1;
    }
    return out;
  }
  // 强 UI 子串（OCR 错字容错：如「咸员列表」含「列表」仍应过滤）
  var STRONG_UI = ['列表', '成员', '势力', '贡献', '官职', '盟主', '赛季', '申请', '同盟'];

  // 筛选用归一视图：繁→简 + OCR 形近（カ→力）
  function simp(s) {
    var TN = root.TuanNames;
    var t = TN && TN.toSimplified ? TN.toSimplified(s || '') : String(s || '');
    return t.replace(/カ/g, '力');
  }

  function stripChars(s, chars) {
    var i = 0, j = s.length;
    while (i < j && chars.indexOf(s[i]) >= 0) i++;
    while (j > i && chars.indexOf(s[j - 1]) >= 0) j--;
    return s.slice(i, j);
  }
  function cleanToken(t) {
    return stripChars(String(t == null ? '' : t).trim(), EDGE_CHARS);
  }
  function editDistanceLe1(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    if (a.length === b.length) {
      var diff = 0;
      for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) { diff++; if (diff > 1) return false; }
      return diff <= 1;
    }
    if (a.length < b.length) { var t = a; a = b; b = t; }
    var i2 = 0, j2 = 0, skipped = false;
    while (i2 < a.length && j2 < b.length) {
      if (a[i2] === b[j2]) { i2++; j2++; }
      else if (skipped) return false;
      else { skipped = true; i2++; }
    }
    return true;
  }
  function looksLikeRoleWord(tok) {
    if (!CJK_RE.test(tok) || tok.length > 5) return false;
    for (var i = 0; i < ROLE_WORDS.length; i++) if (editDistanceLe1(tok, ROLE_WORDS[i])) return true;
    return false;
  }
  function looksLikeName(tok) {
    if (!tok || tok.length < 2 || tok.length > 14) return false;
    var core = stripChars(tok, CORE_CHARS);
    if (!core) return false;
    var norm = simp(tok), coreNorm = simp(core);
    if (UI_WORDS.has(tok) || UI_WORDS.has(core) || UI_WORDS.has(norm) || UI_WORDS.has(coreNorm)) return false;
    // UI 标签前缀粘连（如「同盟成员•$2」）：以 UI 词开头且剩余部分不含中文
    for (var w of UI_WORDS) {
      if (w.length >= 2 && coreNorm.indexOf(w) === 0) {
        var rest = coreNorm.slice(w.length);
        if (!CJK_RE.test(rest)) return false;
      }
    }
    // 强 UI 子串容错（如「咸员列表」含「列表」）
    if (tok.length >= 4) {
      for (var sw = 0; sw < STRONG_UI.length; sw++) {
        if (coreNorm.indexOf(STRONG_UI[sw]) >= 0) return false;
      }
    }
    // 率土州名（所在州列）
    if (STATE_NAMES.has(core) || STATE_NAMES.has(coreNorm)) return false;
    // 数值块（如「总量79万」「本周13.6万」「10万」）
    if (/\d/.test(tok) && /[万亿]/.test(tok)) return false;
    // 乱码残字（截断行如「T付ULIUU」「当是NEOT」）：拉丁字母多且多于中文字数
    var latinN = (tok.match(/[A-Za-z]/g) || []).length;
    var cjkN = (tok.replace(/丨/g, '').match(/[\u4e00-\u9fff]/g) || []).length; // 丨 是分隔符，不算内容中文
    var digitsN = (tok.match(/\d/g) || []).length;
    if (latinN >= 4 && latinN > cjkN) return false;
    // 无中文但含数字的残块（如「丨4」「A123」）
    if (digitsN >= 1 && cjkN === 0) return false;
    // 数值/残字块（如「尚是050T」）：含数字且 数字+字母 多于中文字数
    if (digitsN >= 2 && (digitsN + latinN) >= cjkN) return false;
    if (/^[0-9\s.\-+/%]+$/.test(tok)) return false;
    if (!CJK_ANY_RE.test(tok)) return false;
    if (core.length <= 3 && /^[A-Za-z]{1,2}\d{1,2}$/.test(core)) return false;
    if (looksLikeRoleWord(coreNorm)) return false;
    var digits = (tok.match(/\d/g) || []).length;
    if (digits >= 1 && digits >= tok.length * 0.6) return false;
    if (/^\d{4}[-\/年]/.test(tok) || /^\d{1,2}[:：]\d{2}$/.test(tok)) return false;
    if (tok.indexOf('：') >= 0 || tok.indexOf(':') >= 0) return false;
    return true;
  }

  // 官职前缀粘连拆分：如 ML Kit 把徽章和名字识别成一个块「|副团长北凉铁骑」→「北凉铁骑」
  function stripRolePrefix(tok) {
    var core = stripChars(tok, CORE_CHARS);
    if (!core) return null;
    var t = simp(core);
    var best = null;
    for (var i = 0; i < ROLE_WORDS.length; i++) {
      var w = ROLE_WORDS[i];
      if (w.length >= 2 && t.indexOf(w) === 0 && t.length > w.length) {
        if (best === null || w.length > best.w.length) best = { w: w, rest: core.slice(w.length) };
      }
    }
    if (!best) return null;
    var rest = cleanToken(best.rest);
    if (rest.length >= 2 && CJK_RE.test(rest)) return rest;
    return null;
  }

  function extractNameCandidates(blocks) {
    if (!blocks || !blocks.length) return [];
    // 相对高度过滤：明显矮于正常行的块是滚动截断的残行（如「杜1四之」）
    var hs = blocks.map(function (b) { return Number(b.h) || 0; }).sort(function (a, b) { return a - b; });
    var medianH = hs[Math.floor(hs.length / 2)] || 0;
    if (medianH > 0) blocks = blocks.filter(function (b) { return (Number(b.h) || 0) >= 0.7 * medianH; });
    if (!blocks.length) return [];
    // 表头行 y：只把表头行以下（+1.2% 容差）的块当作名字来源
    var headerY = null;
    blocks.forEach(function (b) {
      var t = String(b.text || '');
      if ((Number(b.x) || 0) < 0.6) {
        for (var i = 0; i < HEADER_WORDS.length; i++) {
          if (t.indexOf(HEADER_WORDS[i]) >= 0) {
            var y = Number(b.y) || 0;
            if (headerY === null || y < headerY) headerY = y;
            break;
          }
        }
      }
    });
    var sorted = blocks.slice().filter(function (b) {
      return headerY === null || (Number(b.y) || 0) > headerY + 0.012;
    }).sort(function (a, b) {
      var ya = Math.round((Number(a.y) || 0) * 100) / 100, yb = Math.round((Number(b.y) || 0) * 100) / 100;
      return (ya - yb) || ((Number(a.x) || 0) - (Number(b.x) || 0));
    });
    var lines = [];
    sorted.forEach(function (b) {
      var by = Number(b.y) || 0, bh = Number(b.h) || 0;
      var placed = false;
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var ly = Number(line[0].y) || 0, lh = Number(line[0].h) || 0;
        if (Math.abs(by - ly) < Math.max(0.012, lh * 0.55)) { line.push(b); placed = true; break; }
      }
      if (!placed) lines.push([b]);
    });
    // 行内拆框合并：同一行相邻 block 间隙 < 0.8×字高 → 视为同一个名字被检测框拆开（如「村头」+「罡子」）
    lines.forEach(function (line) {
      line.sort(function (a, b) { return (Number(a.x) || 0) - (Number(b.x) || 0); });
      var mergedLine = [];
      line.forEach(function (b) {
        if (mergedLine.length) {
          var prev = mergedLine[mergedLine.length - 1];
          var gap = (Number(b.x) || 0) - ((Number(prev.x) || 0) + (Number(prev.w) || 0));
          var hmin = Math.min(Number(prev.h) || 0, Number(b.h) || 0);
          if (gap < 0.8 * Math.max(hmin, 0.01)) {
            var nb = {};
            for (var k in prev) nb[k] = prev[k];
            nb.text = String(prev.text || '') + String(b.text || '');
            nb.w = (Number(b.x) || 0) + (Number(b.w) || 0) - (Number(prev.x) || 0);
            mergedLine[mergedLine.length - 1] = nb;
            return;
          }
        }
        mergedLine.push(b);
      });
      line.length = 0;
      mergedLine.forEach(function (x) { line.push(x); });
    });
    var seen = {}, cands = [];
    lines.forEach(function (line) {
      line.forEach(function (b) {
        var raw = String(b.text || '').trim();
        var rawTokens = [];
        raw.split(/\s+/).forEach(function (x) {
          var c = cleanToken(x);
          if (c) rawTokens.push(c);
        });
        var tokens = mergeSplitTokens(rawTokens);
        tokens.forEach(function (tok) {
          if (!tok) return;
          tok = fixLatinI(tok);
          // 显示规范：竖线形字符统一为「丨」（| ｜ Ⅰ；中文间的 1/I 是竖线误认）
          tok = tok.replace(/[|｜Ⅰ]/g, '丨').replace(/([\u4e00-\u9fff])[1I](?=[\u4e00-\u9fff])/g, '$1丨');
          // 数值块整串丢弃（如「忌量68.2万」），避免被段提取拆出「忌量68」这种残片
          if (/\d/.test(tok) && /[万亿]/.test(tok)) return;
          if (/^[0-9\s.\-+/%]+$/.test(tok)) return;
          var name = null;
          var stripped = stripRolePrefix(tok);
          if (stripped && looksLikeName(stripped)) {
            name = stripped;
          }
          if (!name && looksLikeName(tok)) {
            name = tok;
          }
          if (!name) {
            var segs = tok.match(/[\u4e00-\u9fffA-Za-z丨丶丿艹灬彡][\u4e00-\u9fffA-Za-z0-9丨丶丿艹灬彡·]*/g) || [];
            for (var k = 0; k < segs.length; k++) {
              var s = cleanToken(segs[k]);
              if (looksLikeName(s)) { name = s; break; }
            }
          }
          if (!name || seen[name]) return;
          seen[name] = 1;
          cands.push({ name: name, x: Number(b.x) || 0, y: Number(b.y) || 0, conf: b.conf == null ? 0 : b.conf });
        });
      });
    });
    return cands;
  }

  /* ---------------- 原生 OCR 桥（Android ML Kit） ---------------- */
  function nativeBridge() {
    var C = root.Capacitor;
    if (!C) return null;
    if (typeof C.nativePromise === 'function') {
      if (Array.isArray(C.PluginHeaders)) {
        var ok = C.PluginHeaders.some(function (h) { return h && h.name === 'MlkitOcr'; });
        if (!ok) return null;
      }
      return function (dataUrl) { return C.nativePromise('MlkitOcr', 'recognize', { image: dataUrl }); };
    }
    if (C.Plugins && C.Plugins.MlkitOcr && typeof C.Plugins.MlkitOcr.recognize === 'function') {
      return function (dataUrl) { return C.Plugins.MlkitOcr.recognize({ image: dataUrl }); };
    }
    return null;
  }
  function webPpocr() {
    try {
      if (root.__TUANBU_DISABLE_PPOCR) return false; // 测试/调试开关：强制走原生 ML Kit
      return !!(root.TuanPpocr && root.TuanPpocr.supported && root.TuanPpocr.supported());
    } catch (e) { return false; }
  }
  function engineName() {
    try {
      if (webPpocr()) return 'ppocr';          // 浏览器端 PP-OCRv6（WASM，离线）优先：准确率最高，三端同一套模型
      return nativeBridge() ? 'native' : 'none';
    } catch (e) { return 'none'; }
  }

  function readAsDataUrl(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(fr.result); };
      fr.onerror = function () { rej(new Error('读取图片失败')); };
      fr.readAsDataURL(file);
    });
  }

  // 图片缩放策略（实测）：小图放大到长边 2000（提升小字识别率）；超大图缩到长边 2400（控制桥传输量）；
  // 其余保持原尺寸重编码。坐标归一化（0~1）不受缩放影响。
  async function fileToScaledDataUrl(file) {
    var dataUrl = await readAsDataUrl(file);
    try {
      var img = await new Promise(function (res, rej) {
        var im = new Image();
        im.onload = function () { res(im); };
        im.onerror = function () { rej(new Error('图片解码失败')); };
        im.src = dataUrl;
      });
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      var longSide = Math.max(w, h);
      var scale = 1;
      if (longSide < 1200) scale = 2000 / longSide;
      else if (longSide > 2800) scale = 2800 / longSide;
      if (scale === 1 && dataUrl.length <= 1500000) return dataUrl;
      var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
      var canvas = document.createElement('canvas');
      canvas.width = cw; canvas.height = ch;
      var ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, cw, ch);
      return canvas.toDataURL('image/jpeg', 0.92);
    } catch (e) {
      return dataUrl;
    }
  }

  async function recognizeFile(file) {
    // 1) 浏览器端 PP-OCRv6（onnxruntime-web WASM）：8017 网页 / APK WebView 都可用
    if (webPpocr()) {
      try {
        var pblocks = await root.TuanPpocr.recognizeFile(file);
        if (pblocks && pblocks.length) return pblocks;
      } catch (e) {
        if (root.console) root.console.warn('PP-OCR 失败，回退其它引擎', e);
      }
    }
    // 2) 原生 ML Kit（APK 内置，PP-OCR 不可用时的兜底）
    var bridge = nativeBridge();
    if (!bridge) throw new Error('当前环境没有 OCR 引擎，请用「手动添加 / 批量粘贴」名单');
    var dataUrl = await fileToScaledDataUrl(file);
    var res = await bridge(dataUrl);
    var blocks = res && res.blocks ? res.blocks : [];
    if (!Array.isArray(blocks)) blocks = [];
    blocks = blocks.map(function (b) {
      return {
        text: String(b.text == null ? '' : b.text),
        x: Number(b.x) || 0, y: Number(b.y) || 0,
        w: Number(b.w) || 0, h: Number(b.h) || 0,
        conf: b.conf == null ? 1 : Number(b.conf)
      };
    }).filter(function (b) { return b.text.trim(); });
    // 调试日志（adb logcat -s Capacitor 可见），便于排查 OCR 识别问题
    try { if (root.console) root.console.log('TUANBU_OCR_BLOCKS ' + JSON.stringify(blocks)); } catch (e) { /* ignore */ }
    return blocks;
  }

  root.TuanOcr = {
    engineName: engineName,
    recognizeFile: recognizeFile,
    extractNameCandidates: extractNameCandidates
  };
})(typeof window !== 'undefined' ? window : globalThis);
