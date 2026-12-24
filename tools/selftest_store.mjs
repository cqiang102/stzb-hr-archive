/* 纯客户端数据层自测（node 直接跑，内存模式不落盘）
   1) OCR 候选筛选：JS 版输出 vs data/mock/blocks_*.json 里预存的期望候选（含 ML Kit 噪声场景）
   2) 业务逻辑 95+ 项断言：团/赛季/成员/关联/别名/备注/纠错/备份导入导出/删除
   运行: node tools/selftest_store.mjs
*/
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WWW = path.join(ROOT, 'client', 'www', 'js');
const MOCK = path.join(ROOT, 'data', 'mock');

const sandbox = { console, setTimeout, clearTimeout, setInterval, clearInterval };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const f of ['names.js', 'ocr.js', 'store.js']) {
  vm.runInContext(fs.readFileSync(path.join(WWW, f), 'utf8'), sandbox, { filename: f });
}
const { TuanStore, TuanOcr, TuanNames } = sandbox;

let okN = 0, failN = 0;
function check(cond, label, detail = '') {
  if (cond) { okN++; console.log('  PASS  ' + label); }
  else { failN++; console.log('  FAIL  ' + label + '  ' + detail); }
}
const api = (p, m = 'GET', b) => TuanStore.localApi(p, m, b);

async function expectReject(fn, label) {
  try { await fn(); check(false, label, '未抛错'); }
  catch (e) { check(true, label); }
}

async function main() {
  /* ================= 版本号一致性（发版前防漂移） ================= */
  console.log('\n[版本] app.js / package.json / build.gradle 版本号一致');
  {
    const appSrc = fs.readFileSync(path.join(WWW, 'app.js'), 'utf8');
    const pkgVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'client', 'package.json'), 'utf8')).version;
    const gradleSrc = fs.readFileSync(path.join(ROOT, 'client', 'android', 'app', 'build.gradle'), 'utf8');
    const va = (appSrc.match(/const APP_VERSION = '([^']+)'/) || [])[1];
    const vg = (gradleSrc.match(/versionName\s+"([^"]+)"/) || [])[1];
    check(!!va && va === pkgVer && vg === pkgVer, 'APP_VERSION / package.json / build.gradle versionName 三处一致', `${va} / ${pkgVer} / ${vg}`);
    check(/versionCode\s+\d+/.test(gradleSrc), 'build.gradle 有 versionCode', '');
  }

  /* ================= 0. OCR 候选筛选一致性 ================= */
  console.log('\n[0] OCR 候选筛选：JS 输出 vs 期望候选（data/mock/blocks_*.json）');
  for (const s of ['S1', 'S2', 'S3', 'S4']) {
    const d = JSON.parse(fs.readFileSync(path.join(MOCK, `blocks_${s}.json`), 'utf8'));
    const jsCands = TuanOcr.extractNameCandidates(d.blocks).map((c) => c.name);
    check(JSON.stringify(jsCands) === JSON.stringify(d.py_candidates),
      `OCR 候选 ${s}：筛选结果与期望一致`, `js=${JSON.stringify(jsCands)} expect=${JSON.stringify(d.py_candidates)}`);
  }
  check(TuanNames.normalizeName('北凉｜铁骑') === TuanNames.normalizeName('北凉丨铁骑'), '归一化：｜ 与 丨 同键');
  check(TuanNames.normalizeName('、山河故人') === TuanNames.normalizeName('丶山河故人'), '归一化：、 与 丶 同键');
  check(TuanNames.normalizeName('小滿') === TuanNames.normalizeName('小满'), '归一化：繁简 小滿 = 小满');
  check(TuanNames.normalizeName('本賽季在团') === '本赛季在团', '归一化：繁简 本賽季在团 → 本赛季在团');
  check(TuanNames.normalizeName('长安1月') === TuanNames.normalizeName('长安丨月'), '归一化：中文间的 1 视为 丨（长安1月 = 长安丨月，OCR 竖线误认）');
  check(TuanNames.normalizeName('长安1月') === TuanNames.normalizeName('长安月'), '归一化：竖线不入匹配键（长安1月 = 长安月，1 视为竖线）');
  check(TuanNames.normalizeName('村头丨龙陵') === TuanNames.normalizeName('村头龙陵'), '归一化：竖线丢失也能对上（PP-OCR 村头龙陵 = 村头丨龙陵）');

  // 噪声场景（Android 模拟器真实输出：繁体误认 小滿/本賽季在团/勢カ值、官职粘连 |副团长北凉铁骑、UI 错字 咸员列表）
  const mk = JSON.parse(fs.readFileSync(path.join(MOCK, 'blocks_mlkit_S1.json'), 'utf8'));
  const mkCands = TuanOcr.extractNameCandidates(mk.blocks).map((c) => c.name);
  check(JSON.stringify(mkCands) === JSON.stringify(['、山河故人', '北凉铁骑', '小滿', '阿九', '断刃']),
    'ML Kit 噪声场景：候选恰好 5 个（官职粘连拆分/繁体/UI 错字过滤）', JSON.stringify(mkCands));

  /* ================= 1. 团 + 赛季 ================= */
  console.log('\n[1] 建团 + 4 个赛季');
  const g = await api('/api/groups', 'POST', { name: '青州丨山河' });
  const gid = g.id;
  const seasons = {};
  for (const [nm, a, b] of [['S1', '2025-01-01', '2025-03-31'], ['S2', '2025-04-01', '2025-06-30'], ['S3', '2025-07-01', '2025-09-30'], ['S4', '2025-10-01', '2025-12-31']]) {
    seasons[nm] = await api(`/api/groups/${gid}/seasons`, 'POST', { name: nm, start_date: a, end_date: b });
  }
  check((await api(`/api/groups/${gid}/seasons`)).length === 4, '4 个赛季创建成功');
  check(seasons.S1.sort_order === 10 && seasons.S2.sort_order === 20, '赛季排序自动递增 (10,20,...)', `${seasons.S1.sort_order},${seasons.S2.sort_order}`);

  /* ================= 2. S1 ================= */
  console.log('\n[2] S1 首次导入');
  let res = await api(`/api/seasons/${seasons.S1.id}/snapshot`, 'POST', { names: ['丶山河故人', '北凉铁骑', '小满', '阿九', '断刃'] });
  check(res.count === 5, 'S1 建档 5 人');
  check(res.compare.is_first === true, '首次导入 is_first');
  check(res.compare.counts.new === 5, '5 人全部为新增');

  /* ================= 3. S2 ================= */
  console.log('\n[3] S2 导入：竖线差异（北凉丨铁骑）直接匹配 + 新增 + 消失');
  res = await api(`/api/seasons/${seasons.S2.id}/snapshot`, 'POST', { names: ['丶山河故人', '北凉丨铁骑', '阿九', '断刃', '夜航船'] });
  let cmp = res.compare;
  let newNames = cmp.new.map((x) => x.display_name).sort();
  let missNames = cmp.missing.map((x) => x.display_name).sort();
  check(JSON.stringify(newNames) === JSON.stringify(['夜航船']), 'S2 新增 = 夜航船', JSON.stringify(newNames));
  check(JSON.stringify(missNames) === JSON.stringify(['小满']), 'S2 消失 = 小满', JSON.stringify(missNames));
  check(cmp.counts.continued === 4, 'S2 连续 4 人（北凉丨铁骑 与 北凉铁骑 同键：竖线不参与匹配）', JSON.stringify(cmp.counts));
  check(cmp.rename_pairs.length === 0, '竖线差异不再触发配对', JSON.stringify(cmp.rename_pairs));
  let roster = await api(`/api/groups/${gid}/roster`);
  let names = roster.members.map((m) => m.current_name);
  check(names.includes('北凉铁骑') && !names.includes('北凉丨铁骑'), '北凉 仍为同一成员（不新建）', JSON.stringify(names));
  let prof, tl;

  /* ================= 4. S3 ================= */
  console.log('\n[5] S3 导入（含 OCR 变体名 北凉｜铁骑，应自动匹配）');
  res = await api(`/api/seasons/${seasons.S3.id}/snapshot`, 'POST', { names: ['丶山河故人', '北凉｜铁骑', '断刃', '夜航船', '长安月', '青山客'] });
  cmp = res.compare;
  check(JSON.stringify(cmp.new.map((x) => x.display_name).sort()) === JSON.stringify(['长安月', '青山客']), 'S3 新增 = 长安月、青山客', JSON.stringify(cmp.new.map((x) => x.display_name)));
  check(JSON.stringify(cmp.missing.map((x) => x.display_name)) === JSON.stringify(['阿九']), 'S3 消失 = 阿九', JSON.stringify(cmp.missing.map((x) => x.display_name)));
  check(cmp.counts.continued === 4, 'S3 连续 4 人（北凉｜铁骑 归一化匹配成功）');
  roster = await api(`/api/groups/${gid}/roster`);
  const bn = roster.members.find((m) => m.current_name === '北凉铁骑');
  check(bn && bn.stats.attended_count === 3, '北凉累计在团 3 季');

  /* ================= 5. S4 ================= */
  console.log('\n[6] S4 导入：小满回归 + 长安1月（竖线误认）直接匹配');
  res = await api(`/api/seasons/${seasons.S4.id}/snapshot`, 'POST', { names: ['丶山河故人', '北凉丨铁骑', '小满', '断刃', '夜航船', '长安1月'] });
  cmp = res.compare;
  const newMap = Object.fromEntries(cmp.new.map((x) => [x.display_name, x]));
  check(newMap['小满'] && newMap['小满'].is_returning === true, '小满 标记为回归(is_returning)', JSON.stringify(newMap['小满']));
  check(JSON.stringify(cmp.missing.map((x) => x.display_name)) === JSON.stringify(['青山客']), 'S4 消失 = 青山客', JSON.stringify(cmp.missing.map((x) => x.display_name)));
  check(cmp.rename_pairs.length === 0, '长安1月 与 长安月 同键 → 直接匹配，无配对', JSON.stringify(cmp.rename_pairs));
  check(cmp.counts.continued === 5, 'S4 连续 5 人（含长安）', JSON.stringify(cmp.counts));
  roster = await api(`/api/groups/${gid}/roster`);
  const oldCy = roster.members.find((m) => m.current_name === '长安月');
  prof = await api(`/api/members/${oldCy.id}`);
  tl = Object.fromEntries(prof.timeline.map((it) => [it.season_name, it]));
  check(tl.S3.display_name === '长安月' && tl.S4.display_name === '长安1月', '时间线：S3 长安月、S4 长安1月（按当季名字显示）');
  check(prof.stats.attended_count === 2, '长安在团 2 季（未重复建档）');

  console.log('\n[6b] 真改名场景：重导 S4 把 断刃 写成 断刃重铸 → 配对建议 → 关联同一成员');
  res = await api(`/api/seasons/${seasons.S4.id}/snapshot`, 'POST', { names: ['丶山河故人', '北凉丨铁骑', '小满', '断刃重铸', '夜航船', '长安1月'] });
  cmp = res.compare;
  check(JSON.stringify(cmp.missing.map((x) => x.display_name)) === JSON.stringify(['断刃', '青山客']), '重导后消失 = 断刃 + 青山客', JSON.stringify(cmp.missing.map((x) => x.display_name)));
  check(cmp.new.some((x) => x.display_name === '断刃重铸'), '重导后新增 = 断刃重铸', JSON.stringify(cmp.new.map((x) => x.display_name)));
  check(cmp.rename_pairs.some((p) => p.old_name === '断刃' && p.new_name === '断刃重铸'), '自动建议：断刃 ↔ 断刃重铸', JSON.stringify(cmp.rename_pairs));
  roster = await api(`/api/groups/${gid}/roster`);
  const drOld = roster.members.find((m) => m.current_name === '断刃');
  const drNew = roster.members.find((m) => m.current_name === '断刃重铸');
  let rres = await api(`/api/members/${drOld.id}/link`, 'POST', { other_member_id: drNew.id });
  check(rres.merged === true, 'link 合并：断刃 ↔ 断刃重铸 关联为同一成员');
  roster = await api(`/api/groups/${gid}/roster`);
  names = roster.members.map((m) => m.current_name);
  check(!names.includes('断刃') && names.includes('断刃重铸'), '合并后仅保留一份档案，当前名=断刃重铸（最近赛季名）', JSON.stringify(names));
  prof = await api(`/api/members/${drOld.id}`);
  check(prof.member.current_name === '断刃重铸', '档案当前名 = 断刃重铸');
  check(prof.renames.length === 0, '不写单独的改名记录');
  check(JSON.stringify(prof.names.map((n) => n.name).sort()) === JSON.stringify(['断刃', '断刃重铸'].sort()), '名字历史含两个名字', JSON.stringify(prof.names.map((n) => n.name)));
  tl = Object.fromEntries(prof.timeline.map((it) => [it.season_name, it]));
  check(tl.S1.display_name === '断刃' && tl.S3.display_name === '断刃' && tl.S4.display_name === '断刃重铸', '时间线：S1-S3 断刃、S4 断刃重铸（各季按当季名字）');
  check(prof.stats.attended_count === 4 && prof.stats.gap_segments === 0, '关联后 4 季全勤');

  /* ================= 6. 断档 ================= */
  console.log('\n[7] 小满断档回归时间线');
  roster = await api(`/api/groups/${gid}/roster`);
  let xm = roster.members.find((m) => m.current_name === '小满');
  prof = await api(`/api/members/${xm.id}`);
  tl = Object.fromEntries(prof.timeline.map((it) => [it.season_name, it]));
  check(tl.S1.state === 'attended', '小满 S1 在团');
  check(tl.S2.state === 'absent' && tl.S2.gap === true, '小满 S2 缺席且标记断档');
  check(tl.S3.state === 'absent' && tl.S3.gap === true, '小满 S3 缺席且标记断档');
  check(tl.S4.state === 'attended' && tl.S4.returned === true, '小满 S4 回归（returned）');
  check(prof.stats.gap_segments === 1 && prof.stats.returned_count === 1, '断档段 1 次、回归 1 次', JSON.stringify(prof.stats));
  check(prof.stats.current_status === 'active', '小满当前在团');
  check(prof.member.joined_season_name === 'S1', '小满加入赛季 = S1');

  console.log('\n[8] 阿九：离团缺席');
  const aj = roster.members.find((m) => m.current_name === '阿九');
  prof = await api(`/api/members/${aj.id}`);
  check(prof.stats.current_status === 'absent' && prof.stats.absent_streak === 2, '阿九当前缺席，已缺席 2 季', JSON.stringify(prof.stats));
  check(prof.stats.gap_segments === 0, '阿九无断档段（消失后未回归）');

  console.log('\n[9] 青山客：S3 加入、S4 缺席');
  const qs = roster.members.find((m) => m.current_name === '青山客');
  prof = await api(`/api/members/${qs.id}`);
  check(prof.stats.attended_count === 1 && prof.stats.absent_streak === 1, '青山客在团 1 季、缺席 1 季', JSON.stringify(prof.stats));
  check(prof.member.joined_season_name === 'S3', '青山客加入赛季 = S3');

  console.log('\n[10] 名册汇总');
  roster = await api(`/api/groups/${gid}/roster`);
  names = roster.members.map((m) => m.current_name).sort();
  check(JSON.stringify(names) === JSON.stringify(['丶山河故人', '北凉铁骑', '小满', '阿九', '断刃重铸', '夜航船', '长安月', '青山客'].sort()), '名册 8 人（无重复）', JSON.stringify(names));
  const active = roster.members.filter((m) => m.stats.current_status === 'active').map((m) => m.current_name).sort();
  const absent = roster.members.filter((m) => m.stats.current_status === 'absent').map((m) => m.current_name).sort();
  check(JSON.stringify(active) === JSON.stringify(['丶山河故人', '北凉铁骑', '小满', '断刃重铸', '夜航船', '长安月'].sort()), '在团 6 人', JSON.stringify(active));
  check(JSON.stringify(absent) === JSON.stringify(['阿九', '青山客'].sort()), '缺席 2 人', JSON.stringify(absent));
  const dr2 = roster.members.find((m) => m.current_name === '断刃重铸');
  check(JSON.stringify(dr2.former_names) === JSON.stringify(['断刃']), '断刃重铸 曾用名 = 断刃', JSON.stringify(dr2.former_names));

  console.log('\n[11] 重新导入快照（覆盖幂等）');
  res = await api(`/api/seasons/${seasons.S4.id}/snapshot`, 'POST', { names: ['丶山河故人', '北凉丨铁骑', '小满', '断刃', '夜航船', '长安1月'] });
  check(res.count === 6, 'S4 重导 6 人（名单用曾用名 断刃）');
  roster = await api(`/api/groups/${gid}/roster`);
  check(roster.members.length === 8, '重导后名册仍 8 人（曾用名匹配，无重复建档）', String(roster.members.length));
  check(roster.members.find((m) => m.current_name === '北凉铁骑').stats.attended_count === 4, '重导后北凉仍 4 季全勤');

  console.log('\n[12] 别名（不在册的名字）→ 以后赛季自动归到同档案');
  const dr = roster.members.find((m) => m.current_name === '断刃重铸');
  rres = await api(`/api/members/${dr.id}/link`, 'POST', { new_name: '断刃小号' });
  check(rres.merged === false && rres.alias === true, 'link 输入新名字 → 记为别名');
  prof = await api(`/api/members/${dr.id}`);
  check(prof.names.some((n) => n.name === '断刃小号'), '名字历史含别名 断刃小号');
  check(prof.member.current_name === '断刃重铸', '加别名不改当前名');
  // 重导 S4 名单：把 断刃 换成别名 断刃小号 → 应自动归到同一档案
  res = await api(`/api/seasons/${seasons.S4.id}/snapshot`, 'POST', { names: ['丶山河故人', '北凉丨铁骑', '小满', '断刃小号', '夜航船', '长安1月'] });
  prof = await api(`/api/members/${dr.id}`);
  tl = Object.fromEntries(prof.timeline.map((it) => [it.season_name, it]));
  check(tl.S4.state === 'attended' && tl.S4.display_name === '断刃小号', 'S4 名单出现别名 → 自动归到同一档案', JSON.stringify(tl.S4));
  check(prof.stats.attended_count === 4, '别名匹配后在团仍 4 季（无重复建档）');
  roster = await api(`/api/groups/${gid}/roster`);
  check(roster.members.length === 8, '名册仍 8 人（别名未新建成员）', String(roster.members.length));

  console.log('\n[13] 编辑 / 异常 / 赛季操作');
  await api(`/api/members/${xm.id}`, 'PATCH', { note: '回归老将', joined_at: '2025-01-05' });
  prof = await api(`/api/members/${xm.id}`);
  check(prof.member.note === '回归老将' && prof.member.joined_at === '2025-01-05', 'PATCH 备注/加入时间生效');
  await expectReject(() => api(`/api/seasons/${seasons.S1.id}/snapshot`, 'POST', { names: [] }), '空名单抛错');
  await expectReject(() => api('/api/members/999999/link', 'POST', { new_name: 'x' }), '不存在的成员 link 抛错');
  await expectReject(() => api(`/api/members/${xm.id}/link`, 'POST', { other_member_id: xm.id }), '关联自己抛错');
  await expectReject(() => api(`/api/members/${xm.id}/link`, 'POST', {}), 'link 空参数抛错');
  await expectReject(() => api('/api/groups', 'POST', { name: '  ' }), '空团名抛错');
  const upd = await api(`/api/seasons/${seasons.S1.id}`, 'PATCH', { name: 'S1 · 征服' });
  check(upd.name === 'S1 · 征服', 'PATCH 赛季名');
  await api(`/api/seasons/${seasons.S1.id}`, 'PATCH', { name: 'S1' });
  const updNote = await api(`/api/seasons/${seasons.S1.id}`, 'PATCH', { note: '征服赛季 · 合盟后补截图' });
  check(updNote.note === '征服赛季 · 合盟后补截图', 'PATCH 赛季备注');
  const sListN = await api(`/api/groups/${gid}/seasons`);
  check(sListN.find((s) => s.id === seasons.S1.id).note === '征服赛季 · 合盟后补截图', '赛季列表返回 note 字段');
  const sumN = await api(`/api/seasons/${seasons.S1.id}/summary`);
  check(sumN.snapshot.season.note === '征服赛季 · 合盟后补截图', '赛季详情 summary.snapshot.season.note');
  const updNote2 = await api(`/api/seasons/${seasons.S1.id}`, 'PATCH', { note: '' });
  check(updNote2.note === '', '赛季备注可清空为空串');
  await api(`/api/seasons/${seasons.S1.id}`, 'PATCH', { note: 'S1 备注（备份额外验证）' });

  console.log('\n[13b] 修改名字（OCR 纠错）/ 按季改名');
  roster = await api(`/api/groups/${gid}/roster`);
  const xmR = roster.members.find((m) => m.current_name === '小满');
  rres = await api(`/api/members/${xmR.id}/rename-display`, 'POST', { new_name: '小满丶' });
  check(rres.changed === true, '修改名字成功');
  prof = await api(`/api/members/${xmR.id}`);
  check(prof.member.current_name === '小满丶', '当前名变为 小满丶');
  check(prof.names.length === 1 && prof.names[0].name === '小满丶', '旧错字不保留为曾用名（名字历史 1 条）', JSON.stringify(prof.names.map((n) => n.name)));
  tl = Object.fromEntries(prof.timeline.map((it) => [it.season_name, it]));
  check(tl.S1.display_name === '小满丶' && tl.S4.display_name === '小满丶', '各季同旧名的显示名一并修正', JSON.stringify([tl.S1.display_name, tl.S4.display_name]));
  await expectReject(() => api(`/api/members/${xmR.id}/rename-display`, 'POST', { new_name: '阿九' }), '改为其他成员名 → 抛错（提示关联同一成员）');
  await api(`/api/members/${xmR.id}/season-name`, 'POST', { season_id: seasons.S1.id, display_name: '小满旧' });
  prof = await api(`/api/members/${xmR.id}`);
  tl = Object.fromEntries(prof.timeline.map((it) => [it.season_name, it]));
  check(tl.S1.display_name === '小满旧' && tl.S4.display_name === '小满丶', '按季修改显示名（S1→小满旧，S4 不变）');
  check(prof.member.current_name === '小满丶', '按季改名不动当前名');
  await api(`/api/members/${xmR.id}/rename-display`, 'POST', { new_name: '小满' });
  await api(`/api/members/${xmR.id}/season-name`, 'POST', { season_id: seasons.S1.id, display_name: '小满' });

  console.log('\n[14] 备份导出 / 导入');
  const dump = TuanStore.exportJson();
  check(dump.includes('青州丨山河'), '导出备份包含团名');
  TuanStore._reset();
  check((await api('/api/groups')).length === 0, '重置后为空库');
  const impRes = await TuanStore.importJson(dump);
  check(impRes.groups === 1 && impRes.members === 8, '导入备份：1 团 8 人', JSON.stringify(impRes));
  roster = await api(`/api/groups/${gid}/roster`);
  check(roster.members.length === 8 && roster.members.find((m) => m.current_name === '小满').stats.gap_segments === 1, '导入后名册与断档数据完好');
  const sRestored = (await api(`/api/groups/${gid}/seasons`)).find((s) => s.name === 'S1');
  check(sRestored && sRestored.note === 'S1 备注（备份额外验证）', '导入备份后赛季备注保留', sRestored ? sRestored.note : 'no S1');
  await expectReject(() => TuanStore.importJson('{"foo": 1}'), '非法备份格式抛错');
  await expectReject(() => TuanStore.importJson('not json'), '非 JSON 文本抛错');

  console.log('\n[15] 删除操作');
  await api(`/api/seasons/${seasons.S4.id}/snapshot`, 'DELETE');
  roster = await api(`/api/groups/${gid}/roster`);
  const xm2 = roster.members.find((m) => m.current_name === '小满');
  check(xm2.stats.current_status === 'absent' && xm2.stats.absent_streak === 2, '删 S4 快照后小满：缺席中 2 季', JSON.stringify(xm2.stats));
  const seasonList = await api(`/api/groups/${gid}/seasons`);
  check(seasonList.find((s) => s.name === 'S4').has_snapshot === false, 'S4 回到未建档');
  await api(`/api/seasons/${seasons.S4.id}`, 'DELETE');
  check((await api(`/api/groups/${gid}/seasons`)).length === 3, '删赛季 S4 后剩 3 个');
  const del = roster.members.find((m) => m.current_name === '青山客');
  await api(`/api/members/${del.id}`, 'DELETE');
  check((await api(`/api/groups/${gid}/roster`)).members.length === 7, '删成员后名册 7 人');
  const ng = await api('/api/groups', 'POST', { name: '临时团' });
  const ngS = await api(`/api/groups/${ng.id}/seasons`, 'POST', { name: 'X1' });
  check(ngS.note === '', '新建赛季默认 note 为空串');
  await api(`/api/groups/${ng.id}`, 'DELETE');
  check((await api('/api/groups')).length === 1, '删团级联清理');

  console.log(`\n==== STORE 自测结果: PASS ${okN} / FAIL ${failN} ====`);
  process.exit(failN === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
