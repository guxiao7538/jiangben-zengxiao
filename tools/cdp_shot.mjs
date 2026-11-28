/**
 * 真实视口截图 + 溢出探测：用 CDP 模拟 390px 手机视口，而不是靠 --window-size 猜。
 * 用法：node tools/cdp_shot.mjs <html> <宽> <高> <输出png>
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const [, , target, W, H, outFile] = process.argv;
const width = Number(W || 1440), height = Number(H || 900);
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

const PORT = 9411 + Math.floor(Math.random() * 300);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-cdp-'));
const url = REMOTE_WIN ? winFileUrl(path.resolve(target)) : 'file:///' + path.resolve(target).replace(/\\/g, '/');

const proc = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${REMOTE_WIN ? winUncPath(profile) : profile}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let version;
for (let i = 0; i < 120; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
    if (r.ok) { version = await r.json(); break; }
  } catch { /* not ready */ }
  await sleep(120);
}
if (!version) { proc.kill(); throw new Error('DevTools 未就绪'); }

const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
  }
};
function send(method, params = {}, sessionId) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = sessionId;

await send('Page.enable', {}, S);
await send('Runtime.enable', {}, S);
await send('Emulation.setDeviceMetricsOverride', {
  width, height, deviceScaleFactor: 1, mobile: width < 700,
}, S);
await send('Page.navigate', { url }, S);
await sleep(1200);

const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, S);
  return r.result.value;
};

const metrics = await evalJs(`(() => {
  const vw = document.documentElement.clientWidth;
  const bad = [];
  document.querySelectorAll('*').forEach(e => {
    const r = e.getBoundingClientRect();
    if (r.width > vw + 1 || r.right > vw + 1) {
      bad.push(e.tagName + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '') + ' w=' + Math.round(r.width) + ' right=' + Math.round(r.right));
    }
  });
  return { vw, docScrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, overflow: bad.slice(0, 12) };
})()`);

const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, S);
fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'));

console.log(JSON.stringify({ width, ...metrics, outFile }, null, 2));
ws.close();
proc.kill();
await sleep(300);
