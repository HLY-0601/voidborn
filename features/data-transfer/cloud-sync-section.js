// cloud-sync-section.js — Google 登录 + Drive appDataFolder 加密包同步（自研）
// 方案：GIS OAuth 拿 access_token（drive.appdata 权限）→ 同步包存用户自己
// 云盘的 appDataFolder（应用专属隐藏目录），无第三方后端。
// 加密自研：cloud-crypto.js（WebCrypto AES-GCM-256 + PBKDF2 合言葉派生），
// 本地导出/导入与云同步共用同一加密层，云端只见密文。
// 配置未填（cloud-config.js 的 GOOGLE_CLIENT_ID）时云端按钮不显示，
// 加密包导出/导入可离线使用。
import { GOOGLE_CLIENT_ID, cloudConfigured } from './cloud-config.js';
import { encryptPack, decryptPack } from './cloud-crypto.js';

const FILE_NAME = 'voidborn-sync-pack.json';
let accessToken = null;
let accessTokenExpiresAt = 0;
let cloudSession = null; // {name,email,picture} 登录后填充，仅内存，不落盘
const LAST_SYNC_KEY = 'voidborn_cloud_last_sync_at';
// 登录态判定：只有持有未过期 access token 才算已登录。
// 头像/昵称/上次同步记录都不算登录凭证；新浏览器/刷新后一律未登录，
// 必须点登录走 Google 账号选择。过期即清 token 与会话，回未登录态。
function clearSession() { accessToken = null; accessTokenExpiresAt = 0; cloudSession = null; }
function hasValidToken() {
  if (accessToken && Date.now() < accessTokenExpiresAt) return true;
  if (accessToken || cloudSession) clearSession();
  return false;
}
export function getCloudSession() { return hasValidToken() ? cloudSession : null; }
export function getLastSyncAt() { try { return Number(localStorage.getItem(LAST_SYNC_KEY)) || null; } catch { return null; } }
function markSynced() { try { localStorage.setItem(LAST_SYNC_KEY, String(Date.now())); } catch {} }
export function signOutCloud() {
  if (accessToken && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(accessToken, () => {});
  clearSession();
}
async function fetchSession() {
  cloudSession = { name: '', email: '', picture: '' };
  try {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: driveHeaders() });
    if (r.status === 401) { clearSession(); throw new Error('登录已过期，请重新登录'); }
    if (r.ok) { const u = await r.json(); cloudSession = { name: u.name || '', email: u.email || '', picture: u.picture || '' }; }
  } catch (e) { if (!hasValidToken()) throw e; }
  return cloudSession;
}
export async function signInCloud() {
  await signIn();
  return fetchSession();
}
// 上传/恢复前确保 token 有效；过期/无 token 时重新走登录并填充会话，
// 保证个人页与数据引継ぎ页的登录态一致。
async function ensureSignedIn() {
  if (!hasValidToken()) { await signIn(); await fetchSession(); }
}

function snapshotAll() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    data[k] = localStorage.getItem(k);
  }
  return JSON.stringify({ app: 'voidborn', exportedAt: new Date().toISOString(), data });
}
function restoreAll(json) {
  const pack = JSON.parse(json);
  if (pack.app !== 'voidborn' || !pack.data) throw new Error('not a voidborn pack');
  for (const [k, v] of Object.entries(pack.data)) localStorage.setItem(k, v);
  return Object.keys(pack.data).length;
}

function loadGis() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = resolve; s.onerror = reject;
    document.head.appendChild(s);
  });
}
async function signIn() {
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: 'openid email profile https://www.googleapis.com/auth/drive.appdata',
      callback: (resp) => {
        if (resp.error) return reject(new Error(resp.error));
        accessToken = resp.access_token;
        // expires_in 单位秒；留 30 秒余量，过期即视为未登录（0 也是过期，不能当缺省）
        const expSec = Number(resp.expires_in);
        accessTokenExpiresAt = Date.now() + Math.max(0, (Number.isFinite(expSec) ? expSec : 3600) - 30) * 1000;
        resolve(accessToken);
      },
    });
    // 强制弹 Google 账号选择/登录页：默认 prompt='' 时，已授权且浏览器
    // 已登录 Google 会静默发 token，用户看不到登录页就直接变已登录。
    client.requestAccessToken({ prompt: 'select_account' });
  });
}
const driveHeaders = () => ({ Authorization: `Bearer ${accessToken}` });
async function findPackFile() {
  const q = encodeURIComponent(`name='${FILE_NAME}'`);
  const r = await fetch(
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`,
    { headers: driveHeaders() });
  if (r.status === 401) { clearSession(); throw new Error('登录已过期，请重新登录'); }
  if (!r.ok) throw new Error('drive list failed: ' + r.status);
  const j = await r.json();
  return j.files?.[0] || null;
}
async function cloudUpload(cipherPack) {
  await ensureSignedIn();
  const existing = await findPackFile();
  const metadata = { name: FILE_NAME, ...(existing ? {} : { parents: ['appDataFolder'] }) };
  const boundary = 'voidborn-' + Math.random().toString(36).slice(2);
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify(metadata) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
    cipherPack + `\r\n--${boundary}--`;
  const url = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=multipart`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
  const r = await fetch(url, {
    method: existing ? 'PATCH' : 'POST',
    headers: { ...driveHeaders(), 'Content-Type': `multipart/related; boundary=${boundary}` },
    body });
  if (r.status === 401) { clearSession(); throw new Error('登录已过期，请重新登录'); }
  if (!r.ok) throw new Error('upload failed: ' + r.status);
}
async function cloudDownload() {
  await ensureSignedIn();
  const existing = await findPackFile();
  if (!existing) throw new Error('云端还没有同步包');
  const r = await fetch(
    `https://www.googleapis.com/drive/v3/files/${existing.id}?alt=media`,
    { headers: driveHeaders() });
  if (r.status === 401) { clearSession(); throw new Error('登录已过期，请重新登录'); }
  if (!r.ok) throw new Error('download failed: ' + r.status);
  return r.text();
}

export function cloudSyncHtml() {
  const configured = cloudConfigured();
  return `
  <p class="sec-label">云同步（Google 登录 · 合言葉加密）</p>
  <div class="card" id="dtCloudCard">
    <div class="hint">记录先在本机用合言葉加密，同步包存在你自己 Google 云盘的应用专属目录里，别人看不到内容。合言葉忘了无法恢复。</div>
    ${configured ? '<div class="hint">同意屏幕目前为测试状态，仅测试用户可登录；应用正式发布后所有人可用。</div>' : '<div class="hint" style="color:#c98a2d">云同步尚未开通：站点还没填 Google Client ID。下面加密包导出/导入可离线使用。</div>'}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">
      <input type="password" id="dtCloudPass" placeholder="同步合言葉" autocomplete="off"
        style="flex:1;min-width:160px;padding:10px;border-radius:8px">
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button type="button" class="action-btn secondary" id="dtCloudExport">导出加密包</button>
      <button type="button" class="action-btn secondary" id="dtCloudImport">导入加密包</button>
      <input type="file" id="dtCloudFile" accept=".json,.txt" style="display:none">
      ${configured ? `<button type="button" class="action-btn primary" id="dtCloudUp">上传到云端</button>
      <button type="button" class="action-btn secondary" id="dtCloudDown">从云端恢复</button>` : ''}
    </div>
    <div id="dtCloudStatus" class="status-msg"></div>
  </div>`;
}

export function wireCloudSync(root) {
  const q = (id) => root.querySelector('#' + id);
  const status = (msg) => { const el = q('dtCloudStatus'); if (el) el.textContent = msg; };
  const pass = () => q('dtCloudPass').value;
  const needPass = () => { if (!pass()) { status('先填合言葉'); return false; } return true; };

  q('dtCloudExport')?.addEventListener('click', async () => {
    if (!needPass()) return;
    try {
      const pack = await encryptPack(snapshotAll(), pass());
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([pack], { type: 'application/json' }));
      a.download = 'voidborn-encrypted-backup.json'; a.click();
      URL.revokeObjectURL(a.href);
      status('加密包已导出');
    } catch (e) { status('导出失败：' + e.message); }
  });
  q('dtCloudImport')?.addEventListener('click', () => q('dtCloudFile').click());
  q('dtCloudFile')?.addEventListener('change', async (ev) => {
    if (!needPass()) return;
    try {
      const text = await ev.target.files[0].text();
      const n = restoreAll(await decryptPack(text, pass()));
      status(`已恢复 ${n} 项记录，刷新页面生效`);
    } catch { status('导入失败：合言葉不对或文件损坏'); }
  });
  q('dtCloudUp')?.addEventListener('click', async () => {
    if (!needPass()) return;
    try { status('登录 Google 并上传中…');
      await cloudUpload(await encryptPack(snapshotAll(), pass()));
      markSynced(); status('已上传密文包到你的云盘');
    } catch (e) { status('上传失败：' + e.message); }
  });
  q('dtCloudDown')?.addEventListener('click', async () => {
    if (!needPass()) return;
    try { status('登录 Google 并下载中…');
      const n = restoreAll(await decryptPack(await cloudDownload(), pass()));
      markSynced(); status(`已从云端恢复 ${n} 项记录，刷新页面生效`);
    } catch (e) { status('恢复失败：' + e.message); }
  });
}
