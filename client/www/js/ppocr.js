/* 浏览器端 PP-OCRv6 引擎（onnxruntime-web / WASM，完全离线）：
   - 懒加载：首次识别时加载 vendor/ort/ort.min.js + models/ppocr_det.onnx + ppocr_rec.onnx + ppocr_dict.json
   - det：长边 <= 1280 自适应缩放 → 概率图 → 水平膨胀 + 连通域 → 文本行外接框
   - rec：按框从原图裁剪 → 高 48 → CTC 解码
   - 输出与其它引擎一致：blocks = [{text,x,y,w,h,conf}]（归一化 0~1，左上原点）
   对应 Python 侧 rapidocr（PP-OCRv6 small）模型，三端（8017 网页 / APK WebView / 8016 服务）同一套字库。 */
(function (root) {
  'use strict';

  var DET_URL = 'models/ppocr_det.onnx';
  var REC_URL = 'models/ppocr_rec.onnx';
  var DICT_URL = 'models/ppocr_dict.json';
  var ORT_JS = 'vendor/ort/ort.wasm.min.js'; // wasm-only 构建（14MB，比默认 jsep 构建 28MB 小一半）
  var ORT_DIR = 'vendor/ort/';
  var DET_MAX_SIDE = 1280; // det 输入长边上限（检测框精度足够，WASM 推理更快）
  var DET_TH = 0.3;        // 概率图二值化阈值
  var BOX_TH = 0.5;        // 框平均置信度阈值
  var DET_DILATE = 3;      // 水平膨胀半径（det 尺度像素），把一行文字连成一个域
  var REC_MIN_CONF = 0.5;

  var st = { loading: null, det: null, rec: null, dict: null, outDet: null, outRec: null };

  function supported() {
    try {
      if (typeof WebAssembly !== 'object') return false;
      var c = document.createElement('canvas');
      return !!(c && c.getContext && c.getContext('2d'));
    } catch (e) {
      return false;
    }
  }

  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('加载失败: ' + src)); };
      document.head.appendChild(s);
    });
  }

  function ensure() {
    if (st.det && st.rec && st.dict) return Promise.resolve();
    if (st.loading) return st.loading;
    st.loading = (function () {
      return (async function () {
        if (!root.ort) await loadScript(ORT_JS);
        var ort = root.ort;
        ort.env.wasm.wasmPaths = new URL(ORT_DIR, root.location.href).href; // 绝对 URL（wasm 胶水以 ES module 方式加载）
        ort.env.wasm.numThreads = 1; // 不依赖 SharedArrayBuffer / COOP-COEP，WebView 也可用
        var opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
        var bufs = await Promise.all([
          fetch(DET_URL).then(function (r) { if (!r.ok) throw new Error('模型加载失败 det'); return r.arrayBuffer(); }),
          fetch(REC_URL).then(function (r) { if (!r.ok) throw new Error('模型加载失败 rec'); return r.arrayBuffer(); }),
          fetch(DICT_URL).then(function (r) { if (!r.ok) throw new Error('字典加载失败'); return r.json(); }),
        ]);
        st.det = await ort.InferenceSession.create(bufs[0], opts);
        st.rec = await ort.InferenceSession.create(bufs[1], opts);
        st.dict = bufs[2];
        st.outDet = (st.det.outputNames && st.det.outputNames[0]) || 'fetch_name_0';
        st.outRec = (st.rec.outputNames && st.rec.outputNames[0]) || 'fetch_name_0';
      })();
    })();
    return st.loading.then(function () { st.loading = null; }, function (e) { st.loading = null; throw e; });
  }

  /* ---------------- det 预处理 / 后处理 ---------------- */
  function prepDet(img, W, H) {
    var scale = Math.min(1, DET_MAX_SIDE / Math.max(W, H));
    var rh = Math.max(32, Math.round((H * scale) / 32) * 32);
    var rw = Math.max(32, Math.round((W * scale) / 32) * 32);
    var c = document.createElement('canvas');
    c.width = rw; c.height = rh;
    var ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, W, H, 0, 0, rw, rh);
    var data = ctx.getImageData(0, 0, rw, rh).data;
    var n = rw * rh;
    var f = new Float32Array(3 * n);
    var mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    for (var i = 0; i < n; i++) {
      var p = i * 4;
      f[i] = (data[p] / 255 - mean[0]) / std[0];
      f[n + i] = (data[p + 1] / 255 - mean[1]) / std[1];
      f[2 * n + i] = (data[p + 2] / 255 - mean[2]) / std[2];
    }
    return { tensor: new root.ort.Tensor('float32', f, [1, 3, rh, rw]), rw: rw, rh: rh };
  }

  function detPostprocess(prob, rw, rh, W, H) {
    var total = rw * rh;
    var mask = new Uint8Array(total);
    for (var i = 0; i < total; i++) mask[i] = prob[i] > DET_TH ? 1 : 0;
    // 水平膨胀：把同一行里相邻的字连成一个连通域（不竖向膨胀，避免行间粘连）
    var R = DET_DILATE;
    var dil = new Uint8Array(total);
    for (var y = 0; y < rh; y++) {
      var row = y * rw;
      for (var x = 0; x < rw; x++) {
        if (!mask[row + x]) continue;
        var x0 = x - R < 0 ? 0 : x - R;
        var x1 = x + R >= rw ? rw - 1 : x + R;
        for (var xx = x0; xx <= x1; xx++) dil[row + xx] = 1;
      }
    }
    // 连通域（BFS 4 邻域）
    var seen = new Uint8Array(total);
    var stack = new Int32Array(total);
    var boxes = [];
    var sx = W / rw, sy = H / rh;
    for (var p0 = 0; p0 < total; p0++) {
      if (!dil[p0] || seen[p0]) continue;
      var sp = 0;
      stack[sp++] = p0;
      seen[p0] = 1;
      var minx = rw, maxx = 0, miny = rh, maxy = 0, cnt = 0, psum = 0;
      while (sp > 0) {
        var p = stack[--sp];
        var py = (p / rw) | 0, px = p - py * rw;
        cnt++;
        psum += prob[p];
        if (px < minx) minx = px;
        if (px > maxx) maxx = px;
        if (py < miny) miny = py;
        if (py > maxy) maxy = py;
        if (px > 0 && dil[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
        if (px < rw - 1 && dil[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
        if (py > 0 && dil[p - rw] && !seen[p - rw]) { seen[p - rw] = 1; stack[sp++] = p - rw; }
        if (py < rh - 1 && dil[p + rw] && !seen[p + rw]) { seen[p + rw] = 1; stack[sp++] = p + rw; }
      }
      if (cnt < 10) continue;
      if (psum / cnt < BOX_TH) continue;
      // 收回膨胀多出来的左右 R 像素
      minx += R; maxx -= R;
      if (maxx - minx < 3 || maxy - miny < 2) continue;
      var bx0 = Math.max(0, Math.floor(minx * sx) - 3);
      var by0 = Math.max(0, Math.floor(miny * sy) - 3);
      var bx1 = Math.min(W, Math.ceil((maxx + 1) * sx) + 3);
      var by1 = Math.min(H, Math.ceil((maxy + 1) * sy) + 3);
      if (bx1 - bx0 < 6 || by1 - by0 < 6) continue;
      boxes.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
    }
    boxes.sort(function (a, b) { return (a.y0 - b.y0) || (a.x0 - b.x0); });
    return boxes;
  }

  /* ---------------- rec 预处理（批量） / CTC 解码 ---------------- */
  function prepRecBatch(img, batchBoxes) {
    var rh = 48;
    var items = batchBoxes.map(function (b) {
      var cw = b.x1 - b.x0, ch = b.y1 - b.y0;
      var rw = Math.max(16, Math.round(rh * cw / ch));
      rw = Math.ceil(rw / 8) * 8;
      if (rw > 1280) rw = 1280;
      return { b: b, rw: rw };
    });
    var wmax = 0;
    items.forEach(function (it) { if (it.rw > wmax) wmax = it.rw; });
    wmax = Math.ceil(wmax / 8) * 8;
    var B = items.length;
    var f = new Float32Array(B * 3 * rh * wmax); // 0 填充（归一化后 0 = 灰 128，作为 padding）
    var c = document.createElement('canvas');
    var ctx = c.getContext('2d');
    for (var bi = 0; bi < B; bi++) {
      var it = items[bi];
      c.width = it.rw; c.height = rh;
      ctx.drawImage(img, it.b.x0, it.b.y0, it.b.x1 - it.b.x0, it.b.y1 - it.b.y0, 0, 0, it.rw, rh);
      var data = ctx.getImageData(0, 0, it.rw, rh).data;
      var base = bi * 3 * rh * wmax;
      for (var y = 0; y < rh; y++) {
        for (var x = 0; x < it.rw; x++) {
          var p = (y * it.rw + x) * 4;
          var o = base + y * wmax + x;
          f[o] = (data[p] / 255 - 0.5) / 0.5;
          f[o + rh * wmax] = (data[p + 1] / 255 - 0.5) / 0.5;
          f[o + 2 * rh * wmax] = (data[p + 2] / 255 - 0.5) / 0.5;
        }
      }
    }
    return { tensor: new root.ort.Tensor('float32', f, [B, 3, rh, wmax]), items: items };
  }

  // CTC 解码：PP-OCRv6 字典里没有「丨」(U+4E28)，竖线在特征轴上常表现为一段长空白（正常字距约 0.5×每字步数，
  // 丢竖线处约 1.35~1.5×）或形近字符 | ｜ Ⅰ。这里把竖线形字符规范为「丨」，并在相对长空白处补回「丨」。
  // 注意阈值必须相对：不同检测框高度不同 → rec 放大比例不同 → 每字占的步数差异很大（5~14 步）。
  var REC_GAP_RATIO = 1.2;
  var REC_VERT_CHARS = '丨|｜Ⅰ';

  function ctcDecode(probs, T, C, dict, rw) {
    var items = []; // 非 blank 字符（相邻重复合并）：{ ch, t, p }
    for (var t = 0; t < T; t++) {
      var off = t * C, best = 0, bv = -1e9;
      for (var c = 0; c < C; c++) {
        var v = probs[off + c];
        if (v > bv) { bv = v; best = c; }
      }
      if (best === 0) continue;
      var ch = dict[best] || '';
      // 仅合并「连续帧」的相同字符（CTC 规则）；中间隔 blank 的同字是叠字（白鹤鹤 / 岁岁）
      if (items.length && items[items.length - 1].ch === ch && items[items.length - 1].t === t - 1) continue;
      items.push({ ch: ch, t: t, p: bv });
    }
    if (!items.length) return { text: '', conf: 0 };
    for (var i = 0; i < items.length; i++) {
      if (REC_VERT_CHARS.indexOf(items[i].ch) >= 0) items[i].ch = '丨';
    }
    // 每字步数 = (rw / 8) / 识别字数（rw 为该框输入 rec 时的宽度像素；模型时间维下采样 8 倍）
    var stepsPerChar = Math.max(1, (rw / 8) / Math.max(1, items.length));
    var thr = REC_GAP_RATIO * stepsPerChar;
    var out = items[0].ch, confSum = items[0].p, cnt = 1;
    for (var j = 1; j < items.length; j++) {
      var gap = items[j].t - items[j - 1].t - 1;
      if (gap >= thr && items[j].ch !== '丨' && items[j - 1].ch !== '丨') out += '丨';
      out += items[j].ch;
      confSum += items[j].p;
      cnt++;
    }
    return { text: out, conf: cnt ? confSum / cnt : 0 };
  }

  /* ---------------- 识别主流程 ---------------- */
  async function recognizeImage(img, W, H) {
    await ensure();
    W = W || img.naturalWidth || img.width;
    H = H || img.naturalHeight || img.height;
    var dp = prepDet(img, W, H);
    var dres = await st.det.run({ x: dp.tensor });
    var dout = dres[st.outDet] || dres[Object.keys(dres)[0]];
    var boxes = detPostprocess(dout.data, dp.rw, dp.rh, W, H);
    if (!boxes.length) return [];
    // rec 批量推理：按宽高比排序分批（同批宽度接近，减少 padding），每批最多 6 个框
    var order = boxes.map(function (b) { return { b: b, ratio: (b.x1 - b.x0) / Math.max(1, b.y1 - b.y0) }; });
    order.sort(function (a, b2) { return a.ratio - b2.ratio; });
    var BATCH = 6;
    var blocks = [];
    for (var s0 = 0; s0 < order.length; s0 += BATCH) {
      var chunk = order.slice(s0, s0 + BATCH).map(function (o) { return o.b; });
      var pb = prepRecBatch(img, chunk);
      var rres = await st.rec.run({ x: pb.tensor });
      var ro = rres[st.outRec] || rres[Object.keys(rres)[0]];
      var dims = ro.dims; // [B, T, C]
      var T = dims[1], C = dims[2];
      for (var bi = 0; bi < pb.items.length; bi++) {
        var b = pb.items[bi].b;
        var off = bi * T * C;
        var dec = ctcDecode(ro.data.subarray(off, off + T * C), T, C, st.dict, pb.items[bi].rw);
        if (!dec.text || dec.conf < REC_MIN_CONF) continue;
        blocks.push({
          text: dec.text,
          x: Math.round((b.x0 / W) * 10000) / 10000,
          y: Math.round((b.y0 / H) * 10000) / 10000,
          w: Math.round(((b.x1 - b.x0) / W) * 10000) / 10000,
          h: Math.round(((b.y1 - b.y0) / H) * 10000) / 10000,
          conf: Math.round(dec.conf * 1000) / 1000,
        });
      }
    }
    blocks.sort(function (a, b2) { return (Math.round(a.y * 100) - Math.round(b2.y * 100)) || (a.x - b2.x); });
    return blocks;
  }

  async function recognizeFile(file) {
    var url = URL.createObjectURL(file);
    try {
      var img = await new Promise(function (res, rej) {
        var im = new Image();
        im.onload = function () { res(im); };
        im.onerror = function () { rej(new Error('图片解码失败')); };
        im.src = url;
      });
      return await recognizeImage(img, img.naturalWidth, img.naturalHeight);
    } finally {
      try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
    }
  }

  root.TuanPpocr = {
    supported: supported,
    ready: ensure,
    recognizeFile: recognizeFile,
    recognizeImage: recognizeImage,
    _internals: { st: st, prepDet: prepDet, detPostprocess: detPostprocess, prepRecBatch: prepRecBatch, ctcDecode: ctcDecode }, // 调试用
  };
})(typeof window !== 'undefined' ? window : globalThis);
