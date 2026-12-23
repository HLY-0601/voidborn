// me-view.js — 个人页（我）：登录状态、持有统计、云同步/迁移/设置入口
import { getCategoryState, isCountableItem } from '../../js/state.js';
import { CATEGORY_REGISTRY } from '../item/data/categories.js';
import { cloudConfigured } from '../data-transfer/cloud-config.js';
import {
  cloudSyncHtml, wireCloudSync, getCloudSession, signInCloud, signOutCloud, getLastSyncAt,
} from '../data-transfer/cloud-sync-section.js';

const GRID_CATEGORIES = CATEGORY_REGISTRY.filter(c => c.section === 'grid');
let containerEl = null;
let mountToken = 0;

async function ownedStats() {
  const lists = await Promise.all(GRID_CATEGORIES.map(async cat => {
    try {
      const mod = await import(`../item/data/items/${cat.key}.js`);
      return (Array.isArray(mod.ITEMS) ? mod.ITEMS : []).map(item => ({ ...item, catKey: cat.key }));
    } catch { return []; }
  }));
  const countable = lists.flat().filter(isCountableItem);
  const states = {};
  const owned = countable.filter(it => {
    const s = states[it.catKey] || (states[it.catKey] = getCategoryState(it.catKey));
    return !!s.owned[it.id];
  }).length;
  return { owned, total: countable.length };
}

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function fmtSync(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export async function mount(container) {
  const myToken = ++mountToken;
  containerEl = container;
  const session = getCloudSession();
  const configured = cloudConfigured();
  container.innerHTML = `
  <style>
    .me-wrap{max-width:640px;margin:0 auto;padding:12px;display:flex;flex-direction:column;gap:12px}
    .me-card{border-radius:20px;padding:20px}
    .me-head{display:flex;align-items:center;gap:16px}
    .me-avatar{width:72px;height:72px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff;background:linear-gradient(135deg,#a8c8ec,#c9a8e8)}
    .me-avatar img{width:100%;height:100%;border-radius:50%;object-fit:cover}
    .me-name{font-size:22px;font-weight:700}
    .me-sub{opacity:.65;font-size:13px;margin-top:2px}
    .me-login{width:100%;padding:14px;border-radius:14px;font-size:16px;font-weight:600;cursor:pointer}
    .me-stats{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}
    .me-stat{border-radius:16px;padding:16px 8px;text-align:center}
    .me-stat b{display:block;font-size:20px}
    .me-stat span{opacity:.65;font-size:12px}
    .me-list{display:flex;flex-direction:column}
    .me-row{display:flex;align-items:center;gap:12px;padding:16px 4px;text-decoration:none;color:inherit;border-bottom:1px solid rgba(128,128,128,.18)}
    .me-row:last-child{border-bottom:none}
    .me-row .me-row-sub{margin-left:auto;opacity:.6;font-size:13px}
    .me-cloud[hidden]{display:none}
  </style>
  <div class="me-wrap">
    <div class="me-card card">
      <div class="me-head">
        <div class="me-avatar">${session?.picture ? `<img src="${esc(session.picture)}" alt="">` : '✦'}</div>
        <div>
          <div class="me-name">${session ? esc(session.name || '已登录') : '未登录'}</div>
          <div class="me-sub">${session ? esc(session.email || '') : '登录后跨设备同步你的记录'}</div>
        </div>
      </div>
      <div style="height:16px"></div>
      ${configured
        ? (session
          ? '<button type="button" class="me-login action-btn secondary" id="meAuthBtn">已登录 · 退出</button>'
          : '<button type="button" class="me-login action-btn primary" id="meAuthBtn">G&nbsp; 使用 Google 登录</button>')
        : '<div class="hint">云同步尚未开通：站点还没填 Google Client ID。</div>'}
      <div id="meAuthStatus" class="status-msg"></div>
    </div>
    <div class="me-stats">
      <div class="me-stat card"><b id="meOwned">…</b><span>物品持有</span></div>
      <div class="me-stat card"><b>${fmtSync(getLastSyncAt())}</b><span>上次同步</span></div>
      <div class="me-stat card"><b>${session ? '云端' : '本地'}</b><span>数据状态</span></div>
    </div>
    <div class="me-card card me-list">
      <a class="me-row" href="#" id="meCloudRow"><span>☁ 云同步（合言葉加密）</span><span class="me-row-sub">${session ? '上传 / 恢复 ›' : '登录后可用 ›'}</span></a>
      <div class="me-cloud" id="meCloudBox" hidden>${cloudSyncHtml()}</div>
      <a class="me-row" href="#/data-transfer"><span>⇅ 数据引継ぎ / 文件迁移</span><span class="me-row-sub">›</span></a>
      <a class="me-row" href="#/tai-info"><span>◎ 主题与设置</span><span class="me-row-sub">›</span></a>
    </div>
  </div>`;

  wireCloudSync(container);
  container.querySelector('#meCloudRow')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    const box = container.querySelector('#meCloudBox');
    if (box) box.hidden = !box.hidden;
  });
  container.querySelector('#meAuthBtn')?.addEventListener('click', async () => {
    const status = container.querySelector('#meAuthStatus');
    try {
      if (getCloudSession()) { signOutCloud(); }
      else { if (status) status.textContent = '登录 Google 中…'; await signInCloud(); }
      if (myToken === mountToken) mount(container);
    } catch (e) { if (status) status.textContent = '登录失败：' + e.message; }
  });

  const { owned, total } = await ownedStats();
  if (myToken !== mountToken) return;
  const el = container.querySelector('#meOwned');
  if (el) el.textContent = `${owned}/${total}`;
}
export function unmount() { mountToken++; containerEl = null; }
