/* 名字归一化与相似度（对应原 Python 版 app/names.py）
   OCR 对游戏名里的装饰符号常有形近误识别（丶↔、，丨↔｜/1，全角↔半角）。
   匹配时使用归一化键，显示保留原始名字。 */
(function (root) {
  'use strict';

  // 形近符号 → 标准形（仅用于匹配键）
  var CONFUSE = {
    '｜': '丨', '|': '丨', '│': '丨', '┃': '丨', '︱': '丨',
    '、': '丶', '．': '丶', '•': '丶', '·': '丶',
    '＋': '+', '「': '丨'
  };

  // 常用繁→简（仅用于匹配键与候选筛选判断；显示保留原文）。
  // ML Kit 等 OCR 常把简体字认成繁体（滿/賽/勢/員…），不归一会导致同名匹配失败。
  var T2S = {
    '賽': '赛', '滿': '满', '勢': '势', '員': '员', '個': '个', '帥': '帅', '將': '将', '軍': '军',
    '風': '风', '雲': '云', '龍': '龙', '劍': '剑', '戰': '战', '無': '无', '極': '极', '義': '义',
    '漢': '汉', '華': '华', '東': '东', '陽': '阳', '陰': '阴', '夢': '梦', '煙': '烟', '楓': '枫',
    '葉': '叶', '蘭': '兰', '場': '场', '長': '长', '門': '门', '馬': '马', '騎': '骑', '時': '时',
    '間': '间', '開': '开', '關': '关', '國': '国', '學': '学', '會': '会', '來': '来', '這': '这',
    '對': '对', '與': '与', '為': '为', '從': '从', '愛': '爱', '樂': '乐', '書': '书', '畫': '画',
    '淚': '泪', '蒼': '苍', '鷹': '鹰', '飛': '飞', '俠': '侠', '靈': '灵', '殺': '杀', '氣': '气',
    '滅': '灭', '絕': '绝', '萬': '万', '歸': '归', '頂': '顶', '聖': '圣', '鄉': '乡', '莊': '庄',
    '園': '园', '島': '岛', '嶺': '岭', '廟': '庙', '館': '馆', '閣': '阁', '記': '记', '錄': '录',
    '鐵': '铁', '銀': '银', '鋼': '钢', '鋒': '锋', '錦': '锦', '紅': '红', '綠': '绿', '藍': '蓝',
    '烏': '乌', '鶴': '鹤', '鳳': '凤', '傑': '杰', '偉': '伟', '營': '营', '壘': '垒', '點': '点',
    '練': '练', '級': '级', '陣': '阵', '鬥': '斗', '爭': '争', '亂': '乱', '濤': '涛', '霧': '雾',
    '電': '电', '輝': '辉', '燦': '灿', '爛': '烂', '燒': '烧', '塵': '尘', '銅': '铜', '樓': '楼',
    '臺': '台', '灣': '湾', '縣': '县', '鎮': '镇', '聽': '听', '讀': '读', '語': '语', '詞': '词',
    '詩': '诗', '錢': '钱', '銳': '锐', '條': '条', '總': '总', '結': '结', '給': '给', '經': '经',
    '護': '护', '衛': '卫', '單': '单', '雙': '双', '難': '难', '題': '题', '實': '实', '寶': '宝'
  };

  function toSimplified(s) {
    if (!s) return '';
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      out += (T2S[ch] !== undefined ? T2S[ch] : ch);
    }
    return out;
  }

  function normalizeName(name) {
    if (!name) return '';
    var s = String(name);
    try { s = s.normalize('NFKC'); } catch (e) { /* 老引擎无 normalize */ }
    s = toSimplified(s);
    // 竖线类分隔符不参与匹配：不同 OCR 有的保留、有的认成 1/I、有的直接丢失（PP-OCR 村头丨龙陵 → 村头龙陵）
    s = s.replace(/([\u4e00-\u9fff])[1I](?=[\u4e00-\u9fff])/g, '$1');
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      out += (CONFUSE[ch] !== undefined ? CONFUSE[ch] : ch);
    }
    return out.replace(/[丨｜|│┃︱]/g, '').replace(/\s+/g, '').toLowerCase();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    var A = Array.from(a), B = Array.from(b);
    if (!A.length) return B.length;
    if (!B.length) return A.length;
    var prev = [];
    for (var j = 0; j <= B.length; j++) prev[j] = j;
    for (var i = 1; i <= A.length; i++) {
      var cur = [i];
      for (var k = 1; k <= B.length; k++) {
        cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + (A[i - 1] === B[k - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[B.length];
  }

  function nameSimilarity(a, b) {
    var na = normalizeName(a), nb = normalizeName(b);
    if (!na || !nb) return 0;
    var m = Math.max(na.length, nb.length);
    return Math.round((1 - levenshtein(na, nb) / m) * 1000) / 1000;
  }

  root.TuanNames = { normalizeName: normalizeName, nameSimilarity: nameSimilarity, levenshtein: levenshtein, toSimplified: toSimplified };
})(typeof window !== 'undefined' ? window : globalThis);
