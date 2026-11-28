/**
 * 引擎校验 v2：从交付 HTML 里抽出真正运行的引擎代码来跑。
 * 1) 固定用例（期望值来自 tools/ref_model.py，页面自检同源）
 * 2) 与 Python 参考实现逐字段对拍 700 组随机参数（JS 用分段解析解，Python 用扩展区间二分法）
 * 3) 恒等式：成本守恒、Δ=E¹−E⁰、现金恒等式、综合所得两条等价路径、损失分解
 * 4) 个税税率表定点核对
 * 5) 回归：公积金比例方向、负解不破坏守恒、长期≤当年
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HTML = path.join(HERE, '..', '降本增笑计算器.html');
const REF = path.join(HERE, 'ref_cases.json');

const html = fs.readFileSync(HTML, 'utf8');
const START = '/* ENGINE-START */';
const END = '/* ENGINE-END */';
const i0 = html.indexOf(START);
const i1 = html.indexOf(END);
if (i0 < 0 || i1 < 0 || i1 <= i0) throw new Error('引擎标记缺失或被改动');
const engineSrc = html.slice(i0 + START.length, i1);
const engine = new Function(engineSrc + '\nreturn globalThis.__ENGINE__;')();
const { compute } = engine;

const ref = JSON.parse(fs.readFileSync(REF, 'utf8'));
let failures = 0;
const fail = (msg) => { failures++; console.log('  ✗ ' + msg); };
const ok = (msg) => console.log('  ✓ ' + msg);
const TOL = 1e-6;
const close = (a, b, tol = TOL) => Math.abs(a - b) <= tol;

/* ---------- 1. 固定用例 ---------- */
console.log('\n[1] 固定用例（页面自检同源）');
const st = engine.selfTest();
if (st.passed !== st.total) {
  for (const it of st.items) if (!it.ok) fail(it.name + ' → ' + it.bad.join('; '));
} else {
  ok(`${st.passed}/${st.total} 通过（最大偏差 ${Math.max(...st.items.map((x) => x.maxDiff)).toExponential(2)}）`);
}
for (const f of ref.fixtures) {
  const r = compute(f.params);
  const bad = [];
  for (const [k, v] of Object.entries(f.expected)) {
    if (!close(r[k], v)) bad.push(`${k}: 期望 ${v} 实得 ${r[k]}`);
  }
  if (bad.length) fail(`${f.name}：${bad.join('；')}`);
  else ok(`${f.name}（Δ=${r.delta.toFixed(2)}，综合所得损失=${r.lossComp.toFixed(2)}）`);
}

/* ---------- 2. 随机对拍 ---------- */
console.log('\n[2] 随机对拍 Python 参考实现');
let maxDiff = 0, maxField = '', mismatch = 0;
for (const c of ref.random) {
  const r = compute(c.params);
  for (const [k, v] of Object.entries(c.expected)) {
    const d = Math.abs(r[k] - v);
    if (d > maxDiff) { maxDiff = d; maxField = k; }
    if (!close(r[k], v)) mismatch++;
  }
}
if (mismatch) fail(`${mismatch} 个字段超出 ${TOL}（最大 ${maxDiff.toExponential(2)} @ ${maxField}）`);
else ok(`${ref.random.length} 组 × ${ref.fields.length} 字段全部一致，最大偏差 ${maxDiff.toExponential(2)}（${maxField}）`);

/* ---------- 3. 恒等式 ---------- */
console.log('\n[3] 恒等式（对随机用例逐条验算）');
const bad = { cost: 0, delta: 0, comp: 0, comp2: 0, cash: 0, split: 0, cashSplit: 0, nan: 0, range: 0 };
for (const c of ref.random) {
  const r = compute(c.params);
  for (const v of Object.values(r)) if (typeof v === 'number' && !Number.isFinite(v)) bad.nan++;
  if (Math.abs(r.cost1 - r.cost0) > 1e-5) bad.cost++;
  if (Math.abs(r.delta - r.deltaE) > 1e-5) bad.delta++;
  if (Math.abs(r.comp1 - (r.cash1 + r.pHf1 + r.eHf1)) > 1e-5) bad.comp++;
  if (Math.abs(r.comp1 - (r.s1 - r.pSi1 - r.tax1 + r.eHf1)) > 1e-5) bad.comp2++;
  if (Math.abs(r.cash1 - (r.s1 - r.pSi1 - r.pHf1 - r.tax1)) > 1e-5) bad.cash++;
  if (Math.abs(r.lossComp - (r.lossCash - r.hfGain)) > 1e-5) bad.split++;
  if (Math.abs(r.lossCash - (r.delta + r.deltaP - r.taxSaving)) > 1e-5) bad.cashSplit++;
  if (r.bSi1 < r.limits.siFloor - 1e-6 || r.bSi1 > r.limits.siCap + 1e-6) bad.range++;
  if (r.bHf1 < r.limits.hfFloor - 1e-6 || r.bHf1 > r.limits.hfCap + 1e-6) bad.range++;
}
if (bad.nan) fail(`${bad.nan} 个数值出现 NaN/Infinity`); else ok('无 NaN / Infinity');
if (bad.cost) fail(`${bad.cost} 组成本不守恒`); else ok('C¹ = C⁰');
if (bad.delta) fail(`${bad.delta} 组 Δ ≠ ΔE`); else ok('Δ = E¹ − E⁰');
if (bad.cash) fail(`${bad.cash} 组现金恒等式不成立`); else ok('税后现金 = S¹ − P − T¹');
if (bad.comp) fail(`${bad.comp} 组综合所得（路径一）不成立`); else ok('综合所得 = 税后现金 + 双边公积金');
if (bad.comp2) fail(`${bad.comp2} 组综合所得（路径二）不成立`); else ok('综合所得 = 税前 − 个人社保 − 个税 + 单位公积金');
if (bad.split) fail(`${bad.split} 组损失分解不成立`); else ok('综合损失 = 现金损失 − 双边公积金增加');
if (bad.cashSplit) fail(`${bad.cashSplit} 组现金损失分解不成立`); else ok('现金损失 = 降薪 + 个人多缴 − 节税');
if (bad.range) fail(`${bad.range} 组基数越界`); else ok('合规后基数始终落在 [下限, 上限]');

/* ---------- 4. 个税税率表 ---------- */
console.log('\n[4] 个税税率表定点核对');
const taxCases = [[0, 0], [3000, 90], [3001, 90.1], [12000, 990], [25000, 3590], [35000, 6090], [55000, 12090], [80000, 20840], [100000, 29840]];
let taxBad = 0;
for (const [t, want] of taxCases) {
  const got = engine.taxOf(t);
  if (Math.abs(got - want) > 1e-9) { taxBad++; fail(`taxOf(${t}) = ${got}，期望 ${want}`); }
}
if (!taxBad) ok(`${taxCases.length} 个税率档位边界全部正确`);
let monoBad = 0;
for (let t = 0; t < 120000; t += 137) {
  if (engine.taxOf(t + 1) + 1e-9 < engine.taxOf(t)) monoBad++;
}
if (monoBad) fail(`个税在 ${monoBad} 个点非单调`); else ok('个税税额随应纳税所得额单调不减');

/* ---------- 5. 回归测试 ---------- */
console.log('\n[5] 回归测试（本轮修复的问题）');
const base = {
  salary: 10000, siBaseBefore: 5510, hfBaseBefore: 6000,
  pSiRate: 10.5, eSiRate: 23.7, pHfRate: 12, eHfRate: 5, eHfRateAfter: 5,
  siFloor: 5510, siCap: 27549, hfFloor: 2300, hfCap: 41538, deduction: 0
};

/* 5.1 双边公积金：提高单位比例，现金降、综合所得不降 */
let dirBad = 0;
for (const linked of [false, true]) {
  const a = compute({ ...base, linked, eHfRateAfter: 5 });
  const b = compute({ ...base, linked, eHfRateAfter: 12 });
  if (!(b.comp1 >= a.comp1 - 1e-6)) dirBad++;
  if (!(b.cash1 < a.cash1)) dirBad++;
  if (!(b.delta > a.delta)) dirBad++;
}
if (dirBad) fail(`${dirBad} 项公积金方向性断言失败`);
else ok('5%→12%：降薪额上升、现金下降、综合所得不降（两种口径均成立）');

/* 5.2 负解：高下限 + 低薪，必须报不可行且守恒 */
const neg = compute({ salary: 1000, siBaseBefore: 1000, hfBaseBefore: 1000, pSiRate: 10.5, eSiRate: 23.7, pHfRate: 12, eHfRate: 5, eHfRateAfter: 5, siFloor: 20000, siCap: 40000, hfFloor: 0, hfCap: 0, linked: true, deduction: 0 });
if (!(neg.s1 < 0)) fail(`负解用例 s1=${neg.s1}，期望 < 0`);
else if (neg.feasible !== false) fail('负解用例未标记为不可行');
else if (Math.abs(neg.cost1 - neg.cost0) > 1e-6) fail(`负解用例成本不守恒：${neg.cost1} vs ${neg.cost0}`);
else ok(`负解用例：S¹=${neg.s1.toFixed(2)}，feasible=false，成本仍守恒`);

/* 5.3 降薪场景下：长期口径 ≤ 当年口径（加薪场景下不等号方向相反，不适用） */
let modeBad = 0, modeCases = 0;
for (const c of ref.random) {
  const L = compute({ ...c.params, linked: true });
  const Y = compute({ ...c.params, linked: false });
  if (L.delta > 0 && Y.delta > 0) {
    modeCases++;
    if (L.delta > Y.delta + 1e-6) modeBad++;
  }
}
if (modeBad) fail(`${modeBad}/${modeCases} 组降薪场景下长期口径大于当年口径`);
else ok(`${modeCases} 组降薪场景：长期 Δ ≤ 当年 Δ（其余为加薪/零降薪，不适用）`);

/* 5.4 解析解残差 */
let resBad = 0;
for (const c of ref.random) {
  const r = compute({ ...c.params, linked: true });
  if (Math.abs(r.residual) > 1e-6) resBad++;
}
if (resBad) fail(`${resBad} 组解析解残差超限`);
else ok('分段解析解残差 < 1e-6');

/* 5.5 边界参数 */
const edge = [
  ['社保个人比例 0', { ...base, pSiRate: 0 }, (r) => r.pSi0 === 0 && Number.isFinite(r.delta)],
  ['上限填 0 = 不封顶', { ...base, siCap: 0, hfCap: 0 }, (r) => r.bSi1 === 10000 && r.bHf1 === 10000],
  ['下限 > 上限', { ...base, siFloor: 20000, siCap: 10000 }, (r) => r.bSi1 === 20000 && Number.isFinite(r.delta)],
  ['月薪 0', { ...base, salary: 0 }, (r) => Number.isFinite(r.s1) && Number.isFinite(r.comp1)],
  ['合规后单位公积金 12%', { ...base, eHfRateAfter: 12 }, (r) => Math.abs(r.eHf1 - 1200) < 1e-6],
  ['专项附加扣除高到免征', { ...base, deduction: 20000 }, (r) => r.tax0 === 0 && r.tax1 === 0],
];
for (const [name, p, test] of edge) {
  const r = compute(p);
  const finite = Object.values(r).every((v) => typeof v !== 'number' || Number.isFinite(v));
  if (!finite) fail(name + ' → NaN/Infinity');
  else if (!test(r)) fail(name + ' → 断言未通过');
  else ok(`${name}（Δ=${r.delta.toFixed(2)}）`);
}
const zero = compute({ salary: 0, siBaseBefore: 0, hfBaseBefore: 0, pSiRate: 0, eSiRate: 0, pHfRate: 0, eHfRate: 0, eHfRateAfter: 0, siFloor: 0, siCap: 0, hfFloor: 0, hfCap: 0, linked: true, deduction: 0 });
if (Object.values(zero).some((v) => typeof v === 'number' && !Number.isFinite(v))) fail('全 0 参数出现 NaN');
else ok('全 0 参数不产生 NaN');

console.log('\n' + (failures === 0 ? '全部通过 ✓' : failures + ' 项失败 ✗'));
process.exit(failures === 0 ? 0 : 1);
