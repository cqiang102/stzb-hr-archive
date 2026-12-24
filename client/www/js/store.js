/* 纯客户端数据层：内存数据库 + IndexedDB 持久化 + localApi 路由。
   localApi(path, method, body) 的接口形状对齐 REST（GET/POST/PATCH/DELETE），
   因此 app.js 只需把 api() 改成本地调用即可；换存储只改这一层。 */
(function (root) {
  'use strict';
  var N = root.TuanNames;

  function EMPTY() {
    return {
      seq: { groups: 1, seasons: 1, members: 1, member_names: 1, attendances: 1, renames: 1, snapshots: 1 },
      groups: [], seasons: [], members: [], member_names: [], attendances: [], renames: [], snapshots: []
    };
  }
  var db = EMPTY();
  var storage = null;
  var ready = Promise.resolve();

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function nextId(table) { return db.seq[table]++; }
  function cmpStr(a, b) { a = a == null ? '' : String(a); b = b == null ? '' : String(b); return a < b ? -1 : (a > b ? 1 : 0); }
  function copy(o) { var r = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; return r; }
  function has(obj, k) { return Object.prototype.hasOwnProperty.call(obj, k); }

  /* ---------------- 持久化（IndexedDB，回退 localStorage） ---------------- */
  function localFallback() {
    return {
      load: function () {
        try { return Promise.resolve(root.localStorage ? root.localStorage.getItem('tuanbu_db') : null); }
        catch (e) { return Promise.resolve(null); }
      },
      save: function (str) {
        try { if (root.localStorage) root.localStorage.setItem('tuanbu_db', str); } catch (e) { /* ignore */ }
        return Promise.resolve();
      }
    };
  }
  function openStorage() {
    return new Promise(function (resolve) {
      try {
        if (!root.indexedDB) { resolve(localFallback()); return; }
        var req = root.indexedDB.open('tuanbu', 1);
        req.onupgradeneeded = function () {
          if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
        };
        req.onsuccess = function () {
          var idb = req.result;
          resolve({
            load: function () {
              return new Promise(function (res) {
                try {
                  var g = idb.transaction('kv', 'readonly').objectStore('kv').get('db');
                  g.onsuccess = function () { res(g.result || null); };
                  g.onerror = function () { res(null); };
                } catch (e) { res(null); }
              });
            },
            save: function (str) {
              return new Promise(function (res) {
                try {
                  var tx = idb.transaction('kv', 'readwrite');
                  tx.objectStore('kv').put(str, 'db');
                  tx.oncomplete = function () { res(); };
                  tx.onerror = function () { res(); };
                  tx.onabort = function () { res(); };
                } catch (e) { res(); }
              });
            }
          });
        };
        req.onerror = function () { resolve(localFallback()); };
        req.onblocked = function () { resolve(localFallback()); };
      } catch (e) { resolve(localFallback()); }
    });
  }
  function fixSeq() {
    var tables = ['groups', 'seasons', 'members', 'member_names', 'attendances', 'renames', 'snapshots'];
    tables.forEach(function (t) {
      var mx = 0;
      db[t].forEach(function (r) { if (r.id > mx) mx = r.id; });
      if (!db.seq[t] || db.seq[t] <= mx) db.seq[t] = mx + 1;
    });
  }
  function load() {
    var p = openStorage().then(function (st) {
      storage = st;
      return st.load();
    }).then(function (raw) {
      if (raw) {
        try {
          var parsed = JSON.parse(raw);
          db = EMPTY();
          ['groups', 'seasons', 'members', 'member_names', 'attendances', 'renames', 'snapshots'].forEach(function (k) {
            if (Array.isArray(parsed[k])) db[k] = parsed[k];
          });
          if (parsed.seq) for (var s in parsed.seq) if (typeof parsed.seq[s] === 'number') db.seq[s] = parsed.seq[s];
          fixSeq();
        } catch (e) {
          console.error('本地数据解析失败，使用空库', e);
          db = EMPTY();
        }
      } else {
        db = EMPTY();
      }
      return db;
    });
    ready = p.catch(function () { db = EMPTY(); });
    return p;
  }
  function persist() {
    if (!storage) return Promise.resolve();
    var payload;
    try { payload = JSON.stringify(db); } catch (e) { return Promise.resolve(); }
    return storage.save(payload);
  }

  /* ---------------- 团 ---------------- */
  function listGroups() {
    return db.groups.slice().sort(function (a, b) { return a.id - b.id; }).map(function (g) {
      var mc = 0, sc = 0;
      db.members.forEach(function (m) { if (m.group_id === g.id && m.merged_into == null) mc++; });
      db.seasons.forEach(function (s) { if (s.group_id === g.id) sc++; });
      var r = copy(g); r.member_count = mc; r.season_count = sc;
      return r;
    });
  }
  function createGroup(name) {
    name = String(name || '').trim();
    if (!name) throw new Error('团名称不能为空');
    var g = { id: nextId('groups'), name: name, created_at: nowStr() };
    db.groups.push(g);
    return copy(g);
  }
  function updateGroup(gid, name) {
    name = String(name || '').trim();
    if (!name) throw new Error('团名称不能为空');
    var g = db.groups.find(function (x) { return x.id === gid; });
    if (!g) throw new Error('团不存在');
    g.name = name;
    return copy(g);
  }
  function deleteGroup(gid) {
    var mids = {}, sids = {};
    db.members.forEach(function (m) { if (m.group_id === gid) mids[m.id] = 1; });
    db.seasons.forEach(function (s) { if (s.group_id === gid) sids[s.id] = 1; });
    db.groups = db.groups.filter(function (g) { return g.id !== gid; });
    db.seasons = db.seasons.filter(function (s) { return !sids[s.id]; });
    db.members = db.members.filter(function (m) { return !mids[m.id]; });
    db.member_names = db.member_names.filter(function (n) { return !mids[n.member_id]; });
    db.attendances = db.attendances.filter(function (a) { return !mids[a.member_id] && !sids[a.season_id]; });
    db.renames = db.renames.filter(function (r) { return !mids[r.member_id]; });
    db.snapshots = db.snapshots.filter(function (s) { return !sids[s.season_id]; });
  }

  /* ---------------- 赛季 ---------------- */
  function hasSnapshot(seasonId) {
    return db.snapshots.some(function (s) { return s.season_id === seasonId; });
  }
  function seasonsOf(gid) {
    return db.seasons.filter(function (s) { return s.group_id === gid; })
      .sort(function (a, b) { return (a.sort_order - b.sort_order) || (a.id - b.id); })
      .map(function (s) {
        var r = copy(s);
        r.has_snapshot = hasSnapshot(s.id);
        r.member_count = db.attendances.filter(function (a) {
          if (a.season_id !== s.id) return false;
          var m = db.members.find(function (x) { return x.id === a.member_id; });
          return !!(m && m.merged_into == null);
        }).length;
        return r;
      });
  }
  function createSeason(gid, name, start_date, end_date, sort_order) {
    name = String(name || '').trim();
    if (!name) throw new Error('赛季名称不能为空');
    if (!db.groups.some(function (g) { return g.id === gid; })) throw new Error('团不存在');
    var order;
    if (sort_order === undefined || sort_order === null || sort_order === '' || isNaN(Number(sort_order))) {
      var mx = 0;
      db.seasons.forEach(function (s) { if (s.group_id === gid && s.sort_order > mx) mx = s.sort_order; });
      order = mx + 10;
    } else {
      order = Number(sort_order);
    }
    var s = {
      id: nextId('seasons'), group_id: gid, name: name,
      start_date: String(start_date || '').trim(), end_date: String(end_date || '').trim(),
      sort_order: order, note: '', created_at: nowStr()
    };
    db.seasons.push(s);
    return copy(s);
  }
  function updateSeason(sid, fields) {
    var s = db.seasons.find(function (x) { return x.id === sid; });
    if (!s) throw new Error('赛季不存在');
    fields = fields || {};
    var touched = false;
    if (fields.name !== undefined && fields.name !== null) {
      var nm = String(fields.name).trim();
      if (!nm) throw new Error('赛季名称不能为空');
      s.name = nm; touched = true;
    }
    if (fields.start_date !== undefined && fields.start_date !== null) { s.start_date = String(fields.start_date).trim(); touched = true; }
    if (fields.end_date !== undefined && fields.end_date !== null) { s.end_date = String(fields.end_date).trim(); touched = true; }
    if (fields.sort_order !== undefined && fields.sort_order !== null) { s.sort_order = Number(fields.sort_order) || 0; touched = true; }
    if (fields.note !== undefined) { s.note = fields.note == null ? '' : String(fields.note); touched = true; }
    if (!touched) throw new Error('没有可更新的字段');
    return copy(s);
  }
  function deleteSeason(sid) {
    db.seasons = db.seasons.filter(function (s) { return s.id !== sid; });
    db.attendances = db.attendances.filter(function (a) { return a.season_id !== sid; });
    db.snapshots = db.snapshots.filter(function (s) { return s.season_id !== sid; });
  }

  /* ---------------- 快照 ---------------- */
  function findMemberByKey(gid, key) {
    var best = null;
    db.member_names.forEach(function (mn) {
      if (mn.name_key !== key) return;
      var m = db.members.find(function (x) { return x.id === mn.member_id; });
      if (!m || m.group_id !== gid || m.merged_into != null) return;
      if (!best || (mn.is_current - best.is_current) > 0 || ((mn.is_current === best.is_current) && m.id < best.m.id)) {
        best = { m: m, is_current: mn.is_current || 0 };
      }
    });
    return best ? best.m.id : null;
  }

  function confirmSnapshot(seasonId, names, images, note) {
    var season = db.seasons.find(function (x) { return x.id === seasonId; });
    if (!season) throw new Error('赛季不存在');
    var gid = season.group_id;
    var ts = nowStr();
    var cleaned = [], seen = {};
    for (var i = 0; i < (names || []).length; i++) {
      var item = names[i];
      var nm = '', power = null, role = '';
      if (typeof item === 'string') {
        nm = item.trim();
      } else if (item && typeof item === 'object') {
        nm = String(item.name == null ? '' : item.name).trim();
        power = item.power;
        role = String(item.role == null ? '' : item.role).trim();
      } else { continue; }
      if (!nm) continue;
      var key = N.normalizeName(nm);
      if (!key || seen[key]) continue;
      seen[key] = 1;
      if (power !== null && power !== undefined && power !== '') {
        var p = parseInt(power, 10);
        power = isNaN(p) ? null : p;
      } else { power = null; }
      cleaned.push({ name: nm, key: key, power: power, role: role });
    }
    if (!cleaned.length) throw new Error('名单为空，无法确认');

    // 覆盖式：清掉本季旧在团记录与旧快照（成员实体与历史不动）
    db.attendances = db.attendances.filter(function (a) { return a.season_id !== seasonId; });
    db.snapshots = db.snapshots.filter(function (s) { return s.season_id !== seasonId; });

    cleaned.forEach(function (c) {
      var mid = findMemberByKey(gid, c.key);
      if (mid == null) {
        mid = nextId('members');
        db.members.push({
          id: mid, group_id: gid, current_name: c.name, name_key: c.key,
          joined_season_id: seasonId, joined_at: ts, note: '', merged_into: null, created_at: ts
        });
        db.member_names.push({ id: nextId('member_names'), member_id: mid, name: c.name, name_key: c.key, is_current: 1, created_at: ts });
      }
      db.attendances.push({
        id: nextId('attendances'), member_id: mid, season_id: seasonId,
        display_name: c.name, present: 1, power: c.power, role: c.role, note: '', created_at: ts
      });
    });
    db.snapshots.push({
      id: nextId('snapshots'), season_id: seasonId, member_count: cleaned.length,
      source_images: (images || []).slice(), note: note || '', created_at: ts
    });
    return { ok: true, count: cleaned.length, compare: compareSeason(seasonId) };
  }

  function getSnapshot(seasonId) {
    var s = db.seasons.find(function (x) { return x.id === seasonId; });
    if (!s) throw new Error('赛季不存在');
    var snaps = db.snapshots.filter(function (x) { return x.season_id === seasonId; }).sort(function (a, b) { return b.id - a.id; });
    var snap = snaps.length ? snaps[0] : null;
    var entries = db.attendances.filter(function (a) { return a.season_id === seasonId; }).map(function (a) {
      var m = db.members.find(function (x) { return x.id === a.member_id; });
      if (!m || m.merged_into != null) return null;
      return { member_id: a.member_id, display_name: a.display_name, power: a.power, role: a.role, current_name: m.current_name };
    }).filter(Boolean);
    return {
      season: copy(s),
      snapshot: snap ? copy(snap) : null,
      source_images: snap && Array.isArray(snap.source_images) ? snap.source_images.slice() : [],
      entries: entries
    };
  }
  function deleteSnapshot(seasonId) {
    db.attendances = db.attendances.filter(function (a) { return a.season_id !== seasonId; });
    db.snapshots = db.snapshots.filter(function (s) { return s.season_id !== seasonId; });
  }

  /* ---------------- 赛季对比 ---------------- */
  function suggestPairs(newList, missingList) {
    var cands = [];
    newList.forEach(function (n) {
      var nn = n.display_name || n.name || '';
      missingList.forEach(function (m) {
        var mm = m.display_name || m.name || '';
        var sc = N.nameSimilarity(nn, mm);
        if (sc >= 0.45) cands.push({ sc: sc, n: n, m: m });
      });
    });
    cands.sort(function (a, b) { return b.sc - a.sc; });
    var usedN = {}, usedM = {}, pairs = [];
    cands.forEach(function (c) {
      if (usedN[c.n.member_id] || usedM[c.m.member_id]) return;
      usedN[c.n.member_id] = 1; usedM[c.m.member_id] = 1;
      pairs.push({
        new_member_id: c.n.member_id, new_name: c.n.display_name || c.n.name,
        old_member_id: c.m.member_id, old_name: c.m.display_name || c.m.name,
        score: c.sc
      });
    });
    return pairs;
  }

  function compareSeason(seasonId) {
    var s = db.seasons.find(function (x) { return x.id === seasonId; });
    if (!s) throw new Error('赛季不存在');
    var gid = s.group_id;
    var seasons = seasonsOf(gid);
    var idx = -1;
    for (var i = 0; i < seasons.length; i++) if (seasons[i].id === seasonId) { idx = i; break; }
    if (idx < 0) throw new Error('赛季不存在');
    var curS = seasons[idx];
    var prev = null;
    for (var j = idx - 1; j >= 0; j--) { if (seasons[j].has_snapshot) { prev = seasons[j]; break; } }
    var nameMap = {};
    seasons.forEach(function (x) { nameMap[x.id] = x.name; });

    function seasonRows(sid) {
      return db.attendances.filter(function (a) { return a.season_id === sid; }).map(function (a) {
        var m = db.members.find(function (x) { return x.id === a.member_id; });
        if (!m || m.merged_into != null) return null;
        return {
          member_id: a.member_id, display_name: a.display_name, power: a.power, role: a.role,
          current_name: m.current_name, joined_season_id: m.joined_season_id
        };
      }).filter(Boolean);
    }
    function enrich(item, r) {
      item.joined_season_id = r.joined_season_id == null ? null : r.joined_season_id;
      item.joined_season_name = nameMap[r.joined_season_id] || '';
      return item;
    }

    var cur = seasonRows(seasonId);
    var res = { season: curS, prev_season: prev, has_snapshot: curS.has_snapshot };
    if (!prev) {
      var firstList = cur.map(function (r) {
        return enrich({ member_id: r.member_id, name: r.current_name, display_name: r.display_name, power: r.power, role: r.role }, r);
      });
      firstList.sort(function (a, b) { return cmpStr(a.display_name, b.display_name); });
      res.is_first = true;
      res.counts = { current: cur.length, prev: 0, continued: 0, 'new': cur.length, missing: 0 };
      res.continued = [];
      res['new'] = firstList;
      res.missing = [];
      res.rename_pairs = [];
      return res;
    }

    var prevRows = seasonRows(prev.id);
    var prevIds = {};
    prevRows.forEach(function (r) { prevIds[r.member_id] = 1; });
    var earlierIds = {};
    seasons.slice(0, idx).forEach(function (x) { earlierIds[x.id] = 1; });
    var continued = [], newList = [], missing = [];
    cur.forEach(function (r) {
      var item = enrich({ member_id: r.member_id, name: r.current_name, display_name: r.display_name, power: r.power, role: r.role }, r);
      if (prevIds[r.member_id]) {
        continued.push(item);
      } else {
        var cnt = db.attendances.filter(function (a) { return a.member_id === r.member_id && earlierIds[a.season_id]; }).length;
        item.earlier_attended = cnt;
        item.is_returning = cnt > 0;
        newList.push(item);
      }
    });
    var curIds = {};
    cur.forEach(function (r) { curIds[r.member_id] = 1; });
    prevRows.forEach(function (r) {
      if (!curIds[r.member_id]) missing.push(enrich({ member_id: r.member_id, name: r.current_name, display_name: r.display_name }, r));
    });
    var byDisplay = function (a, b) { return cmpStr(a.display_name, b.display_name); };
    continued.sort(byDisplay); newList.sort(byDisplay); missing.sort(byDisplay);
    res.is_first = false;
    res.counts = { current: cur.length, prev: prevRows.length, continued: continued.length, 'new': newList.length, missing: missing.length };
    res.continued = continued;
    res['new'] = newList;
    res.missing = missing;
    res.rename_pairs = suggestPairs(newList, missing);
    return res;
  }

  /* ---------------- 关联同一成员（合并档案 / 别名） ---------------- */
  function seasonSortOrder(sid) {
    if (sid == null) return 1e15;
    var s = db.seasons.find(function (x) { return x.id === sid; });
    return s ? s.sort_order : 1e15;
  }

  // 把 other 合并进 keep：各赛季的在团名字保持当季原样；「当前名」取最近赛季用过的名字
  function mergeMembers(keepId, otherId) {
    var keep = db.members.find(function (x) { return x.id === keepId && x.merged_into == null; });
    var other = db.members.find(function (x) { return x.id === otherId && x.merged_into == null; });
    if (!keep || !other || other.id === keep.id || other.group_id !== keep.group_id) throw new Error('无法合并这两个成员');
    // 在团记录：keep 没有的赛季 → 迁移（保留当季名字）；同季重复 → 去掉 other 的
    db.attendances.filter(function (a) { return a.member_id === other.id; }).forEach(function (a) {
      var mine = db.attendances.find(function (x) { return x.member_id === keep.id && x.season_id === a.season_id; });
      if (mine) {
        if (mine.power == null) mine.power = a.power;
        if (!mine.role) mine.role = a.role;
        db.attendances = db.attendances.filter(function (x) { return x.id !== a.id; });
      } else {
        a.member_id = keep.id;
      }
    });
    // 名字历史：迁移并去重（归一化键相同只留一条）
    db.member_names.filter(function (n) { return n.member_id === other.id; }).forEach(function (n) {
      var dup = db.member_names.find(function (x) { return x.member_id === keep.id && x.name_key === n.name_key; });
      if (dup) {
        db.member_names = db.member_names.filter(function (x) { return x.id !== n.id; });
      } else {
        n.member_id = keep.id;
        n.is_current = 0;
      }
    });
    db.renames.forEach(function (r) { if (r.member_id === other.id) r.member_id = keep.id; });
    if (other.joined_season_id != null && (keep.joined_season_id == null || seasonSortOrder(other.joined_season_id) < seasonSortOrder(keep.joined_season_id))) {
      keep.joined_season_id = other.joined_season_id;
      keep.joined_at = other.joined_at;
    }
    other.merged_into = keep.id;

    // 当前名 = 合并后「最近赛季在团记录」里用的名字
    var latest = null;
    db.attendances.forEach(function (a) {
      if (a.member_id !== keep.id) return;
      var s = db.seasons.find(function (x) { return x.id === a.season_id; });
      var ord = s ? Number(s.sort_order) || 0 : 0;
      if (!latest || ord > latest.ord || (ord === latest.ord && a.id > latest.a.id)) latest = { ord: ord, a: a };
    });
    if (latest && latest.a.display_name) {
      var nm = latest.a.display_name;
      var key = N.normalizeName(nm);
      if (key) {
        keep.current_name = nm;
        keep.name_key = key;
        var curRow = null;
        db.member_names.forEach(function (n) {
          if (n.member_id !== keep.id) return;
          if (n.name_key === key) { n.is_current = 1; curRow = n; }
          else n.is_current = 0;
        });
        if (!curRow) {
          db.member_names.push({ id: nextId('member_names'), member_id: keep.id, name: nm, name_key: key, is_current: 1, created_at: nowStr() });
        }
      }
    }
    return true;
  }

  // 关联同一成员：传 other_member_id（合并本团另一成员）或 new_name（命中他人则合并，否则记为别名）
  function linkMember(memberId, payload) {
    payload = payload || {};
    var m = db.members.find(function (x) { return x.id === memberId && x.merged_into == null; });
    if (!m) throw new Error('成员不存在');
    var gid = m.group_id;
    var otherId = payload.other_member_id != null && payload.other_member_id !== '' ? Number(payload.other_member_id) : null;
    var newName = String(payload.new_name == null ? '' : payload.new_name).trim();
    if (!otherId && !newName) throw new Error('请选择要关联的成员，或输入名字');
    if (otherId) {
      if (otherId === memberId) throw new Error('不能关联自己');
      var other = db.members.find(function (x) { return x.id === otherId && x.merged_into == null && x.group_id === gid; });
      if (!other) throw new Error('要关联的成员不存在');
      mergeMembers(memberId, otherId);
      return { ok: true, merged: true, member_id: memberId, merged_member_id: otherId };
    }
    // 只给了名字：命中本团其他成员 → 合并；否则记为别名（之后赛季识别到这个名会自动归到本档案）
    var key = N.normalizeName(newName);
    if (!key) throw new Error('名字无效');
    var hit = db.members.find(function (o) {
      return o.id !== memberId && o.group_id === gid && o.merged_into == null &&
        db.member_names.some(function (mn) { return mn.member_id === o.id && mn.name_key === key; });
    });
    if (hit) {
      mergeMembers(memberId, hit.id);
      return { ok: true, merged: true, member_id: memberId, merged_member_id: hit.id };
    }
    if (!db.member_names.some(function (n) { return n.member_id === memberId && n.name_key === key; })) {
      db.member_names.push({ id: nextId('member_names'), member_id: memberId, name: newName, name_key: key, is_current: 0, created_at: nowStr() });
    }
    return { ok: true, merged: false, alias: true, member_id: memberId };
  }

  // 修改成员当前名（OCR 纠错）：旧错字不保留为曾用名；各季显示名等于旧名的一并修正
  function renameDisplay(memberId, newName) {
    newName = String(newName == null ? '' : newName).trim();
    if (!newName) throw new Error('名字不能为空');
    var key = N.normalizeName(newName);
    if (!key) throw new Error('名字无效');
    var m = db.members.find(function (x) { return x.id === memberId && x.merged_into == null; });
    if (!m) throw new Error('成员不存在');
    var gid = m.group_id;
    var other = db.members.find(function (o) {
      return o.id !== memberId && o.group_id === gid && o.merged_into == null &&
        db.member_names.some(function (mn) { return mn.member_id === o.id && mn.name_key === key; });
    });
    if (other) throw new Error('新名字与成员「' + other.current_name + '」重名：可用「关联同一成员」合并，或换一个名字');
    var oldName = m.current_name;
    if (oldName === newName) return { ok: true, changed: false };
    var ts = nowStr();
    var cur = db.member_names.find(function (n) { return n.member_id === memberId && n.is_current; });
    if (cur) {
      db.member_names = db.member_names.filter(function (n) { return !(n.member_id === memberId && n.name_key === key && n.id !== cur.id); });
      cur.name = newName;
      cur.name_key = key;
    } else {
      db.member_names.push({ id: nextId('member_names'), member_id: memberId, name: newName, name_key: key, is_current: 1, created_at: ts });
    }
    m.current_name = newName;
    m.name_key = key;
    db.attendances.forEach(function (a) { if (a.member_id === memberId && a.display_name === oldName) a.display_name = newName; });
    return { ok: true, changed: true };
  }

  // 修改某成员在某一赛季的显示名（按季 OCR 纠错，不动当前名）
  function editSeasonName(memberId, seasonId, displayName) {
    displayName = String(displayName == null ? '' : displayName).trim();
    if (!displayName) throw new Error('名字不能为空');
    var m = db.members.find(function (x) { return x.id === memberId && x.merged_into == null; });
    if (!m) throw new Error('成员不存在');
    var att = db.attendances.find(function (a) { return a.member_id === memberId && a.season_id === Number(seasonId); });
    if (!att) throw new Error('该赛季没有在团记录');
    att.display_name = displayName;
    return { ok: true };
  }

  function updateMember(memberId, fields) {
    var m = db.members.find(function (x) { return x.id === memberId && x.merged_into == null; });
    if (!m) throw new Error('成员不存在');
    fields = fields || {};
    if (has(fields, 'note')) m.note = fields.note == null ? '' : String(fields.note);
    if (has(fields, 'joined_season_id')) {
      m.joined_season_id = (fields.joined_season_id === null || fields.joined_season_id === '') ? null : Number(fields.joined_season_id);
    }
    if (has(fields, 'joined_at')) m.joined_at = fields.joined_at == null ? '' : String(fields.joined_at);
    return copy(m);
  }
  function deleteMember(memberId) {
    db.members = db.members.filter(function (m) { return m.id !== memberId; });
    db.member_names = db.member_names.filter(function (n) { return n.member_id !== memberId; });
    db.attendances = db.attendances.filter(function (a) { return a.member_id !== memberId; });
    db.renames = db.renames.filter(function (r) { return r.member_id !== memberId; });
  }

  /* ---------------- 时间线 / 断档计算 ---------------- */
  function buildTimeline(seasons, attMap) {
    var items = seasons.map(function (s) {
      var att = attMap[s.id];
      var state = 'unknown';
      if (att) state = 'attended';
      else if (s.has_snapshot) state = 'absent';
      return {
        season_id: s.id, season_name: s.name, start_date: s.start_date || '', end_date: s.end_date || '',
        state: state, display_name: att ? att.display_name : '', role: att ? (att.role || '') : '',
        power: att ? att.power : null, gap: false, returned: false
      };
    });
    var attIdx = [];
    items.forEach(function (it, i) { if (it.state === 'attended') attIdx.push(i); });
    var gapSegments = 0;
    for (var k = 0; k + 1 < attIdx.length; k++) {
      var a = attIdx[k], b = attIdx[k + 1];
      var hasAbsent = false;
      for (var i = a + 1; i < b; i++) if (items[i].state === 'absent') { hasAbsent = true; break; }
      if (hasAbsent) {
        gapSegments++;
        for (var q = a + 1; q < b; q++) if (items[q].state === 'absent') items[q].gap = true;
        items[b].returned = true;
      }
    }
    var returnedCount = 0;
    items.forEach(function (it) { if (it.returned) returnedCount++; });
    var stats = {
      attended_count: attIdx.length,
      gap_segments: gapSegments,
      returned_count: returnedCount,
      first_attended_season_id: attIdx.length ? seasons[attIdx[0]].id : null,
      first_attended_season_name: attIdx.length ? seasons[attIdx[0]].name : '',
      last_attended_season_id: attIdx.length ? seasons[attIdx[attIdx.length - 1]].id : null,
      last_attended_season_name: attIdx.length ? seasons[attIdx[attIdx.length - 1]].name : '',
      current_status: 'never',
      absent_streak: 0
    };
    if (attIdx.length) {
      var lastI = attIdx[attIdx.length - 1];
      var streak = 0;
      for (var t = lastI + 1; t < items.length; t++) if (items[t].state === 'absent') streak++;
      stats.current_status = streak > 0 ? 'absent' : 'active';
      stats.absent_streak = streak;
    }
    return { items: items, stats: stats };
  }

  function roster(gid) {
    var g = db.groups.find(function (x) { return x.id === gid; });
    if (!g) throw new Error('团不存在');
    var seasons = seasonsOf(gid);
    var nameMap = {};
    seasons.forEach(function (s) { nameMap[s.id] = s.name; });
    var members = db.members.filter(function (m) { return m.group_id === gid && m.merged_into == null; })
      .sort(function (a, b) { return a.id - b.id; });
    var out = members.map(function (m) {
      var attMap = {};
      db.attendances.forEach(function (a) { if (a.member_id === m.id) attMap[a.season_id] = a; });
      var tl = buildTimeline(seasons, attMap);
      var former = db.member_names.filter(function (n) { return n.member_id === m.id && !n.is_current; })
        .sort(function (a, b) { return a.id - b.id; }).map(function (n) { return n.name; });
      var joinedId = m.joined_season_id != null ? m.joined_season_id : tl.stats.first_attended_season_id;
      return {
        id: m.id, current_name: m.current_name, former_names: former,
        joined_season_id: joinedId, joined_season_name: nameMap[joinedId] || '',
        joined_at: m.joined_at, note: m.note, stats: tl.stats,
        states: tl.items.map(function (it) { return { state: it.state, gap: it.gap, returned: it.returned }; })
      };
    });
    var order = { active: 0, absent: 1, never: 2 };
    out.sort(function (a, b) {
      var oa = order[a.stats.current_status] == null ? 9 : order[a.stats.current_status];
      var ob = order[b.stats.current_status] == null ? 9 : order[b.stats.current_status];
      if (oa !== ob) return oa - ob;
      var ra = b.stats.returned_count > 0 ? 1 : 0, rb = a.stats.returned_count > 0 ? 1 : 0;
      if (ra !== rb) return ra - rb;
      return a.id - b.id;
    });
    var gm = copy(g);
    gm.member_count = out.length;
    return { group: gm, seasons: seasons, members: out };
  }

  function memberProfile(memberId) {
    var m = db.members.find(function (x) { return x.id === memberId && x.merged_into == null; });
    if (!m) throw new Error('成员不存在');
    var gid = m.group_id;
    var seasons = seasonsOf(gid);
    var attMap = {};
    db.attendances.forEach(function (a) { if (a.member_id === memberId) attMap[a.season_id] = a; });
    var tl = buildTimeline(seasons, attMap);
    var names = db.member_names.filter(function (n) { return n.member_id === memberId; })
      .sort(function (a, b) { return ((b.is_current ? 1 : 0) - (a.is_current ? 1 : 0)) || (a.id - b.id); })
      .map(function (n) { return copy(n); });
    var nameMap = {};
    seasons.forEach(function (s) { nameMap[s.id] = s.name; });
    var renames = db.renames.filter(function (r) { return r.member_id === memberId; })
      .sort(function (a, b) { return a.id - b.id; })
      .map(function (r) { var c = copy(r); c.season_name = nameMap[r.season_id] || null; return c; });
    var joinedId = m.joined_season_id != null ? m.joined_season_id : tl.stats.first_attended_season_id;
    var mm = copy(m);
    mm.joined_season_id = joinedId;
    mm.joined_season_name = nameMap[joinedId] || '';
    return { member: mm, timeline: tl.items, stats: tl.stats, names: names, renames: renames, seasons: seasons };
  }

  /* ---------------- 本地 API 路由（REST 形状） ---------------- */
  async function localApi(path, method, body) {
    await ready;
    method = String(method || 'GET').toUpperCase();
    var seg = String(path || '').split('?')[0].split('/').filter(Boolean);
    if (seg[0] === 'api') seg = seg.slice(1);
    var r0 = seg[0], r1 = seg[1], r2 = seg[2];
    var res;
    if (r0 === 'health' && seg.length === 1) {
      res = { ok: true, ocr_engine: root.TuanOcr ? root.TuanOcr.engineName() : 'none' };
    } else if (r0 === 'groups') {
      if (seg.length === 1 && method === 'GET') res = listGroups();
      else if (seg.length === 1 && method === 'POST') res = createGroup(body && body.name);
      else if (seg.length === 2 && method === 'PATCH') res = updateGroup(Number(r1), body && body.name);
      else if (seg.length === 2 && method === 'DELETE') { deleteGroup(Number(r1)); res = { ok: true }; }
      else if (seg.length === 3 && r2 === 'seasons' && method === 'GET') res = seasonsOf(Number(r1));
      else if (seg.length === 3 && r2 === 'seasons' && method === 'POST') res = createSeason(Number(r1), body && body.name, body && body.start_date, body && body.end_date, body && body.sort_order);
      else if (seg.length === 3 && r2 === 'roster' && method === 'GET') res = roster(Number(r1));
      else throw new Error('未知接口: ' + method + ' ' + path);
    } else if (r0 === 'seasons') {
      var sid = Number(r1);
      if (seg.length === 2 && method === 'PATCH') res = updateSeason(sid, body || {});
      else if (seg.length === 2 && method === 'DELETE') { deleteSeason(sid); res = { ok: true }; }
      else if (seg.length === 3 && r2 === 'summary' && method === 'GET') res = { snapshot: getSnapshot(sid), compare: compareSeason(sid) };
      else if (seg.length === 3 && r2 === 'snapshot' && method === 'POST') res = confirmSnapshot(sid, (body && body.names) || [], (body && body.images) || [], (body && body.note) || '');
      else if (seg.length === 3 && r2 === 'snapshot' && method === 'DELETE') { deleteSnapshot(sid); res = { ok: true }; }
      else if (seg.length === 3 && r2 === 'compare' && method === 'GET') res = compareSeason(sid);
      else throw new Error('未知接口: ' + method + ' ' + path);
    } else if (r0 === 'members') {
      var mid = Number(r1);
      if (seg.length === 2 && method === 'GET') res = memberProfile(mid);
      else if (seg.length === 2 && method === 'PATCH') res = updateMember(mid, body || {});
      else if (seg.length === 2 && method === 'DELETE') { deleteMember(mid); res = { ok: true }; }
      else if (seg.length === 3 && r2 === 'link' && method === 'POST') res = linkMember(mid, body || {});
      else if (seg.length === 3 && r2 === 'rename-display' && method === 'POST') res = renameDisplay(mid, body && body.new_name);
      else if (seg.length === 3 && r2 === 'season-name' && method === 'POST') res = editSeasonName(mid, body && body.season_id, body && body.display_name);
      else throw new Error('未知接口: ' + method + ' ' + path);
    } else {
      throw new Error('未知接口: ' + method + ' ' + path);
    }
    if (method !== 'GET') await persist();
    return res === undefined ? null : res;
  }

  /* ---------------- 备份导出 / 导入 ---------------- */
  function exportJson() {
    return JSON.stringify(db, null, 1);
  }
  async function importJson(text) {
    await ready;
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { throw new Error('不是有效的 JSON'); }
    if (!parsed || !Array.isArray(parsed.groups) || !Array.isArray(parsed.members)) {
      throw new Error('备份格式不正确（缺少 groups / members）');
    }
    db = EMPTY();
    ['groups', 'seasons', 'members', 'member_names', 'attendances', 'renames', 'snapshots'].forEach(function (k) {
      if (Array.isArray(parsed[k])) db[k] = parsed[k];
    });
    if (parsed.seq) for (var s in parsed.seq) if (typeof parsed.seq[s] === 'number') db.seq[s] = parsed.seq[s];
    fixSeq();
    await persist();
    return { groups: db.groups.length, members: db.members.filter(function (m) { return m.merged_into == null; }).length };
  }

  root.TuanStore = {
    load: load,
    localApi: localApi,
    exportJson: exportJson,
    importJson: importJson,
    _reset: function () { db = EMPTY(); storage = null; ready = Promise.resolve(); },
    _db: function () { return db; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
