/**
 * DOM 接线测试：在真实浏览器里加载交付文件，模拟滑块 / 数字框 / 口径切换，
 * 断言页面显示与独立计算的期望值一致。用本机 Chrome 的 --dump-dom 读结果，零依赖。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', '降本增笑计算器.html');
const SCRATCH = path.join(HERE, '_scratch');
fs.mkdirSync(SCRATCH, { recursive: true });
const TMP = path.join(SCRATCH, '_dom_test.html');

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN, process.env.CHROME_PATH,
    // WSL/Linux 本地浏览器优先；Windows 侧浏览器只作 WSL interop 兜底
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/google/chrome/chrome',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
    '/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  const hit = candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } });
  if (hit) return hit;
  const finder = process.platform === 'win32' ? 'where' : 'which';
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    try {
      const p = execFileSync(finder, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .trim().split(/\r?\n/)[0];
      if (p && fs.existsSync(p)) return p;
    } catch { /* not on PATH */ }
  }
  throw new Error('找不到 Chrome/Chromium，请设置 CHROME_BIN=/path/to/chrome');
}
const CHROME = findChrome();

// 从 WSL 调用 Windows 侧浏览器（/mnt/*.exe）时，Linux 路径须换成 wsl.localhost 形式
const DISTRO = process.env.WSL_DISTRO_NAME || 'Ubuntu';
const REMOTE_WIN = CHROME.startsWith('/mnt/');
const winFileUrl = (p) => 'file://wsl.localhost/' + DISTRO + p;
const winUncPath = (p) => '\\\\wsl.localhost\\' + DISTRO + '\\' + p.replace(/^\//, '');

const html = fs.readFileSync(SRC, 'utf8');

const harness = `
<script>
(function () {
  var log = [], errs = [], started = false;
  window.addEventListener('error', function (e) { errs.push(String(e.message)); });
  function check(name, cond, extra) {
    log.push((cond ? 'PASS' : 'FAIL') + ' :: ' + name + (extra !== undefined ? ' :: ' + extra : ''));
  }
  function $(id) { return document.getElementById(id); }
  function txt(id) { return ($(id) ? $(id).textContent : '').replace(/[,\\s¥]/g, ''); }
  function dispatch(id, val, type) {
    var e = $(id);
    if (type === 'click') { e.click(); return; }
    if (type === 'check') { e.checked = val; e.dispatchEvent(new Event('change', { bubbles: true })); }
    else { e.value = val; e.dispatchEvent(new Event('input', { bubbles: true })); }
  }
  function num(id) { return parseFloat(txt(id)); }
  function run() {
    if (started) return; started = true;
    try {
      var E = globalThis.__ENGINE__;
      check('引擎已挂载', !!E);

      /* 1. 初始：长期口径 */
      check('长期口径降薪额 = 982.23', Math.abs(num('out-delta') - 982.23) < 0.02, txt('out-delta'));
      check('长期口径降薪后月薪 = 9017.77', Math.abs(num('out-s1') - 9017.77) < 0.02, txt('out-s1'));
      check('税后现金减少 = 1612.20', Math.abs(num('out-cashloss') - 1612.20) < 0.02, txt('out-cashloss'));
      check('综合所得减少 = 1099.18（不是 1612）', Math.abs(num('out-comploss') - 1099.18) < 0.02, txt('out-comploss'));
      check('降幅显示 9.82%', $('out-delta-sub').textContent.indexOf('9.82%') >= 0, $('out-delta-sub').textContent);
      check('企业侧 4 行', document.querySelectorAll('#out-cmp-co tr').length === 4, document.querySelectorAll('#out-cmp-co tr').length);
      check('员工侧 7 行', document.querySelectorAll('#out-cmp-ee tr').length === 7, document.querySelectorAll('#out-cmp-ee tr').length);
      check('员工侧含个税行', $('out-cmp-ee').textContent.indexOf('个税') >= 0);
      check('员工侧含综合所得行', $('out-cmp-ee').textContent.indexOf('综合所得') >= 0);
      check('结论句含双边公积金', $('out-punch').textContent.indexOf('双边公积金') >= 0);
      check('自检徽标 6/6', document.querySelector('.selftest .badge').textContent === '6/6', document.querySelector('.selftest .badge').textContent);

      /* 2. 切到当年口径 */
      dispatch('seg-year', null, 'click');
      check('当年口径降薪额 = 1264.13', Math.abs(num('out-delta') - 1264.13) < 0.02, txt('out-delta'));
      check('当年口径综合所得减少 = 1420.01', Math.abs(num('out-comploss') - 1420.01) < 0.02, txt('out-comploss'));
      check('另一口径提示显示 982.23', $('out-other').textContent.indexOf('982.23') >= 0, $('out-other').textContent);
      check('口径说明提到「当年基数已核定」', $('out-mode-note').textContent.indexOf('当年基数已核定') >= 0);

      /* 3. 切回长期 */
      dispatch('seg-long', null, 'click');
      check('切回长期口径数值复原', Math.abs(num('out-delta') - 982.23) < 0.02, txt('out-delta'));

      /* 4. 公积金比例对比表 */
      check('公积金表 3 行（5/8/12）', document.querySelectorAll('#out-hf-body tr').length === 3, document.querySelectorAll('#out-hf-body tr').length);
      check('当前行标记 5.0%', $('out-hf-body').textContent.indexOf('5.0%') >= 0 && $('out-hf-body').textContent.indexOf('当前') >= 0);
      var note = $('out-hf-note').textContent;
      check('对比结论含综合所得增加', note.indexOf('综合所得') >= 0 && note.indexOf('+21.00') >= 0, note);
      check('对比结论提醒只看现金会反向', note.indexOf('反向') >= 0, note);

      /* 5. 金额锚点：先填金额再改费率，金额不能被悄悄改掉 */
      dispatch('in-siAmount', 616.68);
      var base1 = parseFloat($('in-siBase').value);
      check('金额 616.68 反推基数 ≈ 5873.14', Math.abs(base1 - 5873.142857) < 0.01, base1);
      dispatch('in-pSiRate', 10.2);
      var amt2 = parseFloat($('in-siAmount').value);
      var base2 = parseFloat($('in-siBase').value);
      check('改费率后金额仍为 616.68', Math.abs(amt2 - 616.68) < 0.01, amt2);
      check('改费率后基数重算为 6045.88', Math.abs(base2 - 6045.882353) < 0.01, base2);

      /* 6. 改基数则金额跟随 */
      dispatch('in-pSiRate', 10.5);
      dispatch('in-hfBase', 8000);
      check('公积金基数 8000 → 个人缴 960', Math.abs(parseFloat($('in-hfAmount').value) - 960) < 0.01, $('in-hfAmount').value);

      /* 7. 个税字段可编辑并影响结果：扣除高到免征时个税应为 0 */
      dispatch('in-deduction', 20000);
      var taxCells = document.querySelectorAll('#out-cmp-ee tr')[3].querySelectorAll('td.money');
      check('专项附加扣除高到免征 → 个税前后均为 0',
        taxCells[0].textContent.indexOf('0.00') >= 0 && taxCells[1].textContent.indexOf('0.00') >= 0,
        taxCells[0].textContent + ' / ' + taxCells[1].textContent);
      dispatch('in-deduction', 0);

      /* 8. HR 对比 */
      dispatch('in-hrCut', 2200);
      check('HR 诊断 >= 4 行', document.querySelectorAll('#out-hr-diag tr').length >= 4, document.querySelectorAll('#out-hr-diag tr').length);
      check('HR 判定含「多降」', $('out-hr-verdict').textContent.indexOf('多降') >= 0, $('out-hr-verdict').textContent.slice(0, 40));

      /* 9. 校验区全绿 */
      var marks = document.querySelectorAll('#out-checks .mark');
      var okCount = 0;
      marks.forEach(function (m) { if (m.textContent === '\\u2713') okCount++; });
      check('实时校验全部通过', okCount === marks.length && marks.length >= 9, okCount + '/' + marks.length);
      check('复核步骤 9 条', document.querySelectorAll('#out-steps li').length === 9, document.querySelectorAll('#out-steps li').length);

      /* 10. 极端参数不炸 */
      dispatch('in-siFloor', 40000);
      dispatch('in-siCap', 10000);
      dispatch('in-salary', 3000);
      check('下限>上限 / 低月薪不产生 NaN', ['out-delta', 'out-s1', 'out-cashloss', 'out-comploss'].every(function (id) {
        return txt(id).indexOf('NaN') < 0;
      }), txt('out-delta') + ' | ' + txt('out-s1'));
    } catch (e) {
      log.push('FAIL :: 抛出异常 :: ' + (e && e.stack ? e.stack.split('\\n')[0] : e));
    }
    var pre = document.createElement('pre');
    pre.id = 'domtest';
    pre.textContent = '\\n===DOMTEST===\\n' + log.join('\\n') + (errs.length ? '\\nJSERR :: ' + errs.join(' ; ') : '\\nJSERR :: none') + '\\n===END===';
    document.body.appendChild(pre);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
  setTimeout(run, 60);
})();
</script>
`;

fs.writeFileSync(TMP, html.replace('</body>', harness + '</body>'), 'utf8');

const profileDir = path.join(os.tmpdir(), 'wb-domtest-profile');
const args = [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--virtual-time-budget=5000', '--dump-dom',
  '--user-data-dir=' + (REMOTE_WIN ? winUncPath(profileDir) : profileDir),
  REMOTE_WIN ? winFileUrl(TMP) : 'file:///' + TMP.replace(/\\/g, '/'),
];

let out = '';
try {
  out = execFileSync(CHROME, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
} catch (e) {
  out = (e.stdout || '') + '';
}

const m = out.match(/<pre id="domtest">([\s\S]*?)<\/pre>/);
if (!m) {
  console.log('未取到测试结果。浏览器输出片段：\n' + out.slice(0, 500));
  process.exit(1);
}
const body = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
console.log(body);

const fails = body.split('\n').filter((l) => l.startsWith('FAIL'));
const jsErr = body.match(/JSERR :: (?!none)(.+)/);
if (jsErr) console.log('\n页面 JS 错误：' + jsErr[1]);
console.log('\n' + (fails.length === 0 && !jsErr ? 'DOM 测试全部通过 ✓' : fails.length + ' 项失败 ✗'));
process.exit(fails.length === 0 && !jsErr ? 0 : 1);
