/* ================================================================
   event-shop-view.js — 活动与商店（Events & Shops）

   一站式查看历次官方活动的开放记录，以及每次开放里实际卖的东西：
     活动（events）→ 单次开放（event-instances）→ 商店（shops）
       → 内购条目（iaps）→ 具体物品（items，含实机图标）

   数据源：assets/data/event-shops.json（由 SkyGame-Data MIT 数据整理，
   2026-11-30 生成；只保留被商店引用到的 IAP 与物品，约 109KB，懒加载）

   ── 为什么单独做这个工具 ────────────────────────────────
   calendar 只给「事件什么时候开」，不回答「这次开了哪些商店、卖什么、
   多少钱」。这份索引把三层关系摊平成一张可点的表，用来回溯「上次
   花憩节卖的是什么披风」「某个帽子最后一次上架是哪一年」。

   ── 日期口径 ──────────────────────────────────────────
   全部是 Sky 日（America/Los_Angeles 的 YYYY-MM-DD），与 js/sky-data.js
   的 todaySky() 同一口径，所以「进行中 / 即将开始」直接按字符串比大小，
   不做时区换算。
   ================================================================ */

import { escapeHtml } from '../../js/i18n.js';
import { todaySky } from '../../js/sky-data.js';

const DATA_URL = 'assets/data/event-shops.json';
/** 活动代币票券图标（assets/iconpack/tickets/ 下的 18 张 webp + manifest.json） */
const TICKETS_URL = 'assets/iconpack/tickets/manifest.json';
/** 国服官方网页商店在售礼包快照（Xsolla catalog，人民币价） */
const CN_PACKS_URL = 'assets/data/store-packs.json';
/** 合并后的礼包总表：国服图鉴全量 + 国际服独有，同一礼包只出现一次 */
const PACKS_ALL_URL = 'assets/data/packs-all.json';
/** 国际服季节表（含起止日期，用来显示当前季节） */
const SKY_DATA_URL = 'assets/data/sky-data.json';
const TICKET_NAME_ZH = {
  'Anniversary ticket Ray': '周年庆票券',
  'Aurora ticket Ray': '极光票券',
  'Bloom ticket': '花憩节票券',
  'Camping ticket': '露营票券',
  'Cinnamoroll ticket': '玉桂狗票券',
  'Color ticket Ray': '色彩票券',
  'Days of Nature ticket': '自然节票券',
  'Days of Treasure Ticket': '宝藏票券',
  'Feast ticket Ray': '宴会票券',
  'Firework festival ticket Ray': '烟花节票券',
  'Fortune ticket': '福运票券',
  'Love ticket': '爱之票券',
  'Moonlight ticket': '月光票券',
  'music ticket Ray': '音乐票券',
  'SkyFest ticket Ray': '天空节票券',
  'Style ticket Ray': '时尚票券',
  'Sunlight ticket Ray': '阳光票券',
  'Tournament ticket': '锦标赛票券',
};
const WESERV = 'https://images.weserv.nl/?url=';
const ICON_HOST = 'static.wikia.nocookie.net/';

/** 把数据里的相对图标路径拼成走代理的实机图 URL（wikia 直连会被 503） */
function ico(path, width = 96) {
  if (!path) return '';
  return `${WESERV}${ICON_HOST}${path}/revision/latest/scale-to-width-down/${width}`;
}

/** 活动头图统一走代理并缩到卡片尺寸（原图 1920×1080、单张 850KB，直连会拖死首屏） */
function thumbUrl(url) {
  if (!url) return '';
  return `${WESERV}${url.replace(/^https?:\/\//, '')}&w=120&h=120&fit=cover`;
}

let container = null;
let data = null;
let tickets = null;
let seasons = null;
let nextSeason = null;
let cnPacks = null;
let packsAll = null;
let packs = [];
let loadError = false;
let flipTimer = null;
let flipDay = null;
const state = {
  tab: 'now',
  open: new Set(),
};

/* ── 日期工具 ── */
function toUTC(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
function daysBetween(fromIso, toIso) {
  return Math.round((toUTC(toIso) - toUTC(fromIso)) / 86400000);
}
function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${y}.${m}.${d}`;
}

/* ── 数据索引 ── */
async function loadData() {
  const res = await fetch(DATA_URL);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const raw = await res.json();

  const shopByGuid = new Map(raw.shops.map(s => [s.g, s]));
  const iapByGuid = new Map(raw.iaps.map(i => [i.g, i]));
  const itemByGuid = new Map(raw.items.map(i => [i.g, i]));
  const eventByGuid = new Map(raw.events.map(e => [e.g, e]));

  const instances = raw.instances.map(inst => {
    const ev = eventByGuid.get(inst.e) || null;
    const shops = (inst.sh || []).map(g => {
      const s = shopByGuid.get(g);
      if (!s) return null;
      const iaps = (s.i || []).map(ig => {
        const iap = iapByGuid.get(ig);
        if (!iap) return null;
        const items = (iap.i || []).map(itg => itemByGuid.get(itg)).filter(Boolean);
        const named = items.find(it => it.n && it.t !== 'Special') || items[0] || null;
        return {
          name: iap.n,
          price: iap.p,
          items: items.map(it => ({ name: it.n, icon: ico(it.ic) })),
          lead: named ? { name: named.n, icon: ico(named.ic), type: named.t } : null,
        };
      }).filter(Boolean);
      return { type: s.t, name: s.n, iaps };
    }).filter(Boolean);

    return {
      guid: inst.g,
      name: inst.n || (ev ? ev.n : '—'),
      eventGuid: inst.e,
      eventName: ev ? ev.n : '',
      eventImage: ev && ev.img ? ev.img : '',
      start: inst.d,
      end: inst.end,
      cal: inst.cal || '',
      shops,
      entryCount: shops.reduce((n, s) => n + s.iaps.length, 0),
    };
  });

  const events = raw.events.map(ev => ({
    guid: ev.g,
    name: ev.n,
    short: ev.s || '',
    image: ev.img || '',
    recurring: !!ev.r,
    instances: (ev.i || [])
      .map(g => instances.find(i => i.guid === g))
      .filter(Boolean)
      .sort((a, b) => a.start.localeCompare(b.start)),
  }));

  // 礼包索引：从每次开放里的商店 IAP 摊平，同名同价只留最早一次
  const seen = new Set();
  for (const inst of instances) {
    const year = (inst.start || '').slice(0, 4);
    for (const shop of inst.shops) {
      for (const iap of shop.iaps) {
        if (/^(\d+\s*)?(Regular|Season)?\s*Candles?$/i.test(iap.name || '') || /Hearts$/i.test(iap.name || '')) continue; // 纯蜡烛/爱心包不算礼包
        const key = `${iap.name}|${iap.price}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const lead = iap.lead;
        packs.push({
          name: iap.name,
          price: iap.price,
          icon: lead ? lead.icon : '',
          year,
          event: inst.eventName || inst.name,
        });
      }
    }
  }
  packs.sort((a, b) => (b.year - a.year) || a.name.localeCompare(b.name));

  return { events, instances };
}

/* ── 分类 ── */
function classify(today) {
  const now = [];
  const soon = [];
  const past = [];
  for (const inst of data.instances) {
    if (inst.start <= today && inst.end >= today) now.push(inst);
    else if (inst.start > today) soon.push(inst);
    else past.push(inst);
  }
  now.sort((a, b) => a.end.localeCompare(b.end));
  soon.sort((a, b) => a.start.localeCompare(b.start));
  past.sort((a, b) => b.start.localeCompare(a.start));
  return { now, soon, past };
}

/* ── 渲染：一张开放卡 ── */
const SHOP_TYPE_LABEL = { Store: '商店', Object: '陈列人偶', Spirit: '先祖' };
/** 数据源里没有实机图的物品，按品类画线稿 */
const TYPE_ICON = {
  Cape: '<path d="M6 6h12l2.2 12.2a1 1 0 0 1-1 1.2H4.8a1 1 0 0 1-1-1.2L6 6z"/><path d="M9.4 6a2.6 2.6 0 0 1 5.2 0"/>',
  Hair: '<path d="M5 15.5c0-4.6 3.1-8.5 7-8.5s7 3.9 7 8.5"/><path d="M8.6 15.5v3.2"/><path d="M15.4 15.5v3.2"/>',
  Mask: '<path d="M12 4.6c4.1 0 6.2 2.4 6.2 5.7 0 3.8-2.8 6.9-6.2 6.9s-6.2-3.1-6.2-6.9c0-3.3 2.1-5.7 6.2-5.7z"/><circle cx="9.4" cy="10.6" r=".9"/><circle cx="14.6" cy="10.6" r=".9"/>',
  Special: '<path d="M4 9.6h16V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9.6z"/><path d="M3 6.4h18v3.2H3z"/><path d="M12 6.4V20"/>',
};
const FALLBACK_ICON = '<path d="M12 4.6l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.9 7.2 19.5l.9-5.4-3.9-3.8 5.4-.8z"/>';

function typeIcon(type) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${TYPE_ICON[type] || FALLBACK_ICON}</svg>`;
}

function renderCard(inst, today) {
  const isOpen = state.open.has(inst.guid);
  const ongoing = inst.start <= today && inst.end >= today;
  const upcoming = inst.start > today;

  let status = '';
  if (ongoing) status = `还剩 ${daysBetween(today, inst.end)} 天`;
  else if (upcoming) status = `${daysBetween(today, inst.start)} 天后开始`;
  else status = `${inst.start.slice(0, 4)} 年`;

  const thumb = inst.eventImage
    ? `<span class="es-thumb" style="background-image:url('${escapeHtml(thumbUrl(inst.eventImage))}')"></span>`
    : `<span class="es-thumb es-thumb--none">${escapeHtml(inst.name.slice(0, 1))}</span>`;

  const shopsHtml = inst.shops.length
    ? inst.shops.map(shop => {
        const label = SHOP_TYPE_LABEL[shop.type] || shop.type || '商店';
        const head = shop.name
          ? `<div class="es-shop-h">${escapeHtml(label)} · ${escapeHtml(shop.name)}</div>`
          : `<div class="es-shop-h">${escapeHtml(label)}</div>`;
        if (!shop.iaps.length) {
          return `<div class="es-shop">${head}<div class="es-empty es-empty--sm">这里没有内购条目</div></div>`;
        }
        const items = shop.iaps.map(iap => {
          const lead = iap.lead;
          const img = lead && lead.icon
            ? `<img src="${escapeHtml(lead.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
            : `<span class="es-ph">${typeIcon(lead ? lead.type : null)}</span>`;
          const sub = iap.items.length > 1
            ? `<div class="es-item-sub">含 ${iap.items.length} 件</div>`
            : '';
          return `<div class="es-item">
            ${img}
            <div class="es-item-txt">
              <div class="es-item-name">${escapeHtml(iap.name || (lead ? lead.name : '—'))}</div>
              ${sub}
            </div>
            <div class="es-item-price">$${iap.price.toFixed(2)}</div>
          </div>`;
        }).join('');
        return `<div class="es-shop">${head}<div class="es-grid">${items}</div></div>`;
      }).join('')
    : `<div class="es-empty">这次开放没有商店记录</div>`;
  const calHtml = inst.cal
    ? `<div class="es-cal"><a href="${escapeHtml(inst.cal)}" target="_blank" rel="noopener">官方日历 ↗</a></div>`
    : '';

  return `
    <details class="es-card" data-guid="${escapeHtml(inst.guid)}"${isOpen ? ' open' : ''}>
      <summary>
        ${thumb}
        <span class="es-meta">
          <span class="es-name">${escapeHtml(inst.name)}</span>
          <span class="es-date">${fmtDate(inst.start)} – ${fmtDate(inst.end)}</span>
        </span>
        <span class="es-side">
          <span class="es-status">${escapeHtml(status)}</span>
          <span class="es-count">${inst.shops.length} 商店 · ${inst.entryCount} 件</span>
        </span>
        <span class="es-chev" aria-hidden="true"></span>
      </summary>
      <div class="es-body">${calHtml}${shopsHtml}</div>
    </details>`;
}

/* ── 当前季节（国际服季节表） ── */
async function loadSeasons() {
  try {
    const res = await fetch(SKY_DATA_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const raw = await res.json();
    nextSeason = raw.nextSeason || null;
    return raw.seasons || [];
  } catch (e) {
    console.warn('[event-shop] 季节数据加载失败', e);
    return [];
  }
}

/* ── 合并礼包总表 ── */
async function loadPacksAll() {
  try {
    const res = await fetch(PACKS_ALL_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const raw = await res.json();
    return raw.items || [];
  } catch (e) {
    console.warn('[event-shop] 礼包总表加载失败', e);
    return [];
  }
}

/* ── 国服在售礼包快照 ── */
async function loadCnPacks() {
  try {
    const res = await fetch(CN_PACKS_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const raw = await res.json();
    return raw.items || [];
  } catch (e) {
    console.warn('[event-shop] 国服礼包快照加载失败', e);
    return [];
  }
}

/** 今天正在开的季节（没开季节时给最近一次已结束的） */
function seasonNow() {
  if (!seasons || !seasons.length) return null;
  const today = todaySky();
  for (let i = seasons.length - 1; i >= 0; i -= 1) {
    const s = seasons[i];
    if (s.d <= today && (!s.e || s.e >= today)) return { s, ongoing: true };
  }
  const last = seasons[seasons.length - 1];
  return { s: last, ongoing: false };
}

function renderSeasonBanner(nowList) {
  const cur = seasonNow();
  if (!cur) return '';
  const { s, ongoing } = cur;
  const today = todaySky();
  const left = ongoing ? daysBetween(today, s.e) + 1 : daysBetween(today, s.d);
  const seasonLine = ongoing
    ? `${fmtDate(s.d)} – ${fmtDate(s.e)} · 还剩 ${left} 天`
    : `已于 ${fmtDate(s.e)} 结束`;
  const nsLine = nextSeason ? `
      <div class="es-now-line">
        <span class="es-now-k">下一季节</span>
        <span class="es-now-v">${escapeHtml(nextSeason.n)}</span>
        <span class="es-now-d">日期未公布 · 官方还没发</span>
      </div>` : '';
  const events = nowList.length
    ? nowList.map(i => `<span class="es-now-ev">${escapeHtml(i.name)}<i>剩 ${daysBetween(today, i.end)} 天</i></span>`).join('')
    : '<span class="es-now-ev es-now-none">当前没有进行中的活动</span>';
  return `
    <div class="es-now">
      <div class="es-now-line">
        <span class="es-now-k">当前季节</span>
        <span class="es-now-v">${escapeHtml(s.n)}</span>
        <span class="es-now-d">${seasonLine}</span>
      </div>
      <div class="es-now-line">
        <span class="es-now-k">当前活动</span>
        <span class="es-now-evs">${events}</span>
      </div>${nsLine}
    </div>`;
}

/* ── 活动代币票券（assets/iconpack/tickets/ 的 manifest） ── */
async function loadTickets() {
  try {
    const res = await fetch(TICKETS_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const list = await res.json();
    if (!Array.isArray(list)) throw new Error('bad manifest');
    return list
      .filter(t => t && t.file && t.kind === 'currency')
      .map(t => ({
        name: TICKET_NAME_ZH[t.name] || t.name || t.file,
        nameEn: t.name || '',
        src: `assets/iconpack/tickets/${t.file}`,
      }));
  } catch (e) {
    console.warn('[event-shop] 票券图标清单加载失败', e);
    return [];
  }
}

function ticketsHtml() {
  if (!tickets || !tickets.length) return '';
  const cells = tickets.map(t => `
    <figure class="es-ticket" title="${escapeHtml(t.nameEn || t.name)}">
      <img src="${t.src}" alt="" loading="lazy" decoding="async">
      <figcaption>${escapeHtml(t.name)}</figcaption>
    </figure>`).join('');
  return `
    <div class="es-tickets">
      <div class="es-tickets-h">活动代币票券<span class="es-tickets-n">${tickets.length}</span></div>
      <div class="es-tickets-grid">${cells}</div>
    </div>`;
}

/* ── 礼包（国服图鉴 + 国际服独有，同一礼包只列一次） ── */
function fmtCny(v) {
  if (v == null) return '';
  const n = Number(v);
  return '¥' + (n % 1 ? n.toFixed(2) : n);
}
function packsHtml() {
  const list = packsAll || [];
  if (!packsAll) return '<div class="es-empty">礼包载入中…</div>';
  if (!list.length) return '<div class="es-empty">没有礼包数据</div>';
  const cells = list.map(p => {
    const price = [fmtCny(p.cny), p.usd != null ? '$' + p.usd : ''].filter(Boolean).join(' / ') || '—';
    const sub = [p.year, p.event, p.type].filter(Boolean).join(' · ');
    const icon = p.img || p.icon;
    const ph = icon ? `<img src="${icon}" alt="" loading="lazy" decoding="async">` : `<span class="es-pack-ph">🎁</span>`;
    const badge = p.live ? '<span class="es-pack-live">在售</span>' : '';
    return `
      <figure class="es-pack" title="${escapeHtml(p.name)}">
        <div class="es-pack-img">${ph}${badge}</div>
        <figcaption>
          <span class="es-pack-name">${escapeHtml(p.name)}</span>
          <span class="es-pack-sub">${escapeHtml(sub)}</span>
          <span class="es-pack-price">${price}</span>
        </figcaption>
      </figure>`;
  }).join('');
  const liveN = list.filter(p => p.live).length;
  return `
    <div class="es-pack-note">全部付费礼包 ${list.length} 个，同一礼包只列一次：国服 ${list.filter(p => p.src === 'cn').length} 个，国际服独有 ${list.filter(p => p.src === 'global').length} 个。价格统一写成「国服 ￥ / 国际服 $」，按官方档位换算。标「在售」的 ${liveN} 个是官方商店当前在卖。</div>
    <div class="es-pack-grid">${cells}</div>`;
}

/* ── 渲染：整页 ── */
function render() {
  if (!container) return;
  if (loadError) {
    container.innerHTML = `<div class="es-wrap"><h1 class="es-title">活动与商店</h1>
      <div class="es-empty">数据加载失败，请刷新重试。</div></div>`;
    return;
  }
  if (!data) {
    container.innerHTML = `<div class="es-wrap"><h1 class="es-title">活动与商店</h1>
      <div class="es-empty">载入中…</div></div>`;
    return;
  }

  const today = todaySky();
  const { now, soon, past } = classify(today);

  let title;
  let list;
  if (state.tab === 'now') {
    title = now.length ? '进行中' : '今天没有正在开放的活动';
    list = now.map(i => renderCard(i, today)).join('');
  } else if (state.tab === 'soon') {
    title = soon.length ? '即将开始' : '暂未排到后续活动';
    list = soon.map(i => renderCard(i, today)).join('');
  } else if (state.tab === 'packs') {
    title = '付费礼包';
    list = packsHtml();
  } else {
    title = '全部开放记录';
    list = [...now, ...soon, ...past].map(i => renderCard(i, today)).join('');
  }

  const tabs = [
    ['now', '进行中', now.length],
    ['soon', '即将开始', soon.length],
    ['packs', '礼包', (packsAll || []).length],
    ['all', '全部', data.instances.length],
  ].map(([key, label, n]) => `
    <button class="es-seg-btn${state.tab === key ? ' is-on' : ''}" data-tab="${key}" role="tab" aria-selected="${state.tab === key}">
      ${label}<span class="es-seg-n">${n}</span>
    </button>`).join('');

  container.innerHTML = `
    <style>
      .es-wrap { max-width: 760px; margin: 0 auto; padding: 22px 18px 64px; }
      .es-title { font-size: 21px; font-weight: 700; margin: 0 0 4px; letter-spacing: .01em; }
      .es-sub { font-size: 12.5px; color: var(--hub-text-2); margin: 0 0 18px; line-height: 1.6; }

      .es-seg { display: flex; gap: 4px; padding: 3px; border-radius: 11px;
        background: var(--hub-accent-bg); margin-bottom: 16px; }
      .es-seg-btn { flex: 1; appearance: none; border: 0; background: transparent; color: var(--hub-text-2);
        font: inherit; font-size: 13px; padding: 8px 6px; border-radius: 9px; cursor: pointer;
        display: flex; align-items: center; justify-content: center; gap: 5px; }
      .es-seg-btn.is-on { background: var(--hub-card); color: var(--hub-text); font-weight: 600;
        box-shadow: 0 1px 2px rgba(0,0,0,.06); }
      .es-seg-n { font-size: 11px; color: var(--hub-text-3); font-variant-numeric: tabular-nums; }
      .es-seg-btn.is-on .es-seg-n { color: var(--hub-accent-ink); }

      .es-h { font-size: 12.5px; color: var(--hub-text-2); margin: 0 0 8px 2px; }

      .es-card { border: 1px solid var(--hub-sep); border-radius: var(--hub-r);
        background: var(--hub-card); margin-bottom: 8px; overflow: hidden; }
      .es-card summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 12px;
        padding: 11px 14px; }
      .es-card summary::-webkit-details-marker { display: none; }
      .es-thumb { width: 42px; height: 42px; border-radius: 9px; flex: 0 0 auto;
        background: var(--hub-accent-bg) center/cover no-repeat; }
      .es-thumb--none { background-image: none; display: flex; align-items: center;
        justify-content: center; font-size: 15px; color: var(--hub-text-2); font-weight: 600; }
      .es-meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
      .es-name { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .es-date { font-size: 11.5px; color: var(--hub-text-3); font-variant-numeric: tabular-nums; }
      .es-side { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex: 0 0 auto; }
      .es-status { font-size: 12px; color: var(--hub-accent-ink); font-weight: 600; }
      .es-count { font-size: 11px; color: var(--hub-text-3); }
      .es-chev { width: 7px; height: 7px; border-right: 1.6px solid var(--hub-text-3);
        border-bottom: 1.6px solid var(--hub-text-3); transform: rotate(45deg); margin-left: 2px;
        transition: transform .22s cubic-bezier(.22,.9,.34,1); flex: 0 0 auto; }
      .es-card[open] .es-chev { transform: rotate(225deg); }

      .es-body { padding: 2px 14px 14px; border-top: 1px solid var(--hub-sep); }
      .es-card[open] .es-body { animation: es-in .26s cubic-bezier(.22,.9,.34,1) both; }
      @keyframes es-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }

      .es-shop { margin-top: 12px; }
      .es-shop-h { font-size: 11.5px; color: var(--hub-text-2); letter-spacing: .02em; margin-bottom: 7px; }
      .es-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 6px; }
      .es-item { display: flex; align-items: center; gap: 9px; padding: 7px 9px;
        border: 1px solid var(--hub-sep); border-radius: var(--hub-r-sm); }
      .es-item img, .es-ph { width: 30px; height: 30px; border-radius: 6px; flex: 0 0 auto;
        object-fit: contain; background: var(--hub-accent-bg); }
      .es-ph { display: flex; align-items: center; justify-content: center; color: var(--hub-text-3); }
      .es-ph svg { width: 18px; height: 18px; fill: none; stroke: currentColor;
        stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
      .es-item-txt { min-width: 0; flex: 1; }
      .es-item-name { font-size: 12.5px; line-height: 1.35; overflow: hidden;
        display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
      .es-item-sub { font-size: 10.5px; color: var(--hub-text-3); margin-top: 1px; }
      .es-item-price { font-size: 12px; font-weight: 600; color: var(--hub-accent-ink);
        font-variant-numeric: tabular-nums; flex: 0 0 auto; }

      .es-tickets { margin: 0 0 16px; }
      .es-tickets-h { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--hub-text-2); margin: 0 0 8px 2px; }
      .es-tickets-n { font-size: 11px; color: var(--hub-text-3); font-variant-numeric: tabular-nums; }
      .es-tickets-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 6px; }
      .es-ticket { margin: 0; padding: 8px 6px 7px; border: 1px solid var(--hub-sep); border-radius: var(--hub-r-sm);
        background: var(--hub-card); display: flex; flex-direction: column; align-items: center; gap: 5px; }
      .es-ticket img { width: 34px; height: 34px; object-fit: contain; }
      .es-ticket figcaption { font-size: 11px; line-height: 1.3; color: var(--hub-text-2); text-align: center;
        overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
      .es-now { border: 1px solid var(--hub-sep); border-radius: var(--hub-r); background: var(--hub-card);
        padding: 11px 13px; margin: 0 0 14px; display: flex; flex-direction: column; gap: 7px; }
      .es-now-line { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
      .es-now-k { font-size: 11px; color: var(--hub-text-3); flex: 0 0 auto; }
      .es-now-v { font-size: 14px; font-weight: 700; }
      .es-now-d { font-size: 11px; color: var(--hub-text-3); font-variant-numeric: tabular-nums; }
      .es-now-evs { display: flex; flex-wrap: wrap; gap: 6px; }
      .es-now-ev { display: inline-flex; align-items: baseline; gap: 5px; font-size: 12.5px;
        background: var(--hub-accent-bg); color: var(--hub-accent-ink); padding: 3px 8px; border-radius: 8px; }
      .es-now-ev i { font-style: normal; font-size: 10.5px; color: var(--hub-text-3); }
      .es-now-none { background: transparent; color: var(--hub-text-3); padding: 0; }

      .es-sub2 { display: inline-flex; gap: 3px; padding: 3px; border-radius: 10px;
        background: var(--hub-accent-bg); margin: 0 0 10px; }
      .es-sub2-btn { appearance: none; border: 0; background: transparent; color: var(--hub-text-2);
        font: inherit; font-size: 12px; padding: 5px 12px; border-radius: 8px; cursor: pointer; }
      .es-sub2-btn.is-on { background: var(--hub-card); color: var(--hub-text); font-weight: 600; }

      .es-pack-note { font-size: 11.5px; color: var(--hub-text-3); margin: 0 0 9px 2px; line-height: 1.5; }
      .es-pack-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(126px, 1fr)); gap: 8px; }
      .es-pack { margin: 0; border: 1px solid var(--hub-sep); border-radius: var(--hub-r); background: var(--hub-card);
        overflow: hidden; display: flex; flex-direction: column; }
      .es-pack-img { aspect-ratio: 1 / 1; background: var(--hub-accent-bg); display: flex; align-items: center;
        justify-content: center; overflow: hidden; position: relative; }
      .es-pack-img img { width: 84%; height: 84%; object-fit: contain; }
      .es-pack-ph { font-size: 24px; }
      .es-pack-live { position: absolute; top: 5px; right: 5px; font-size: 9.5px; font-weight: 700;
        padding: 2px 6px; border-radius: 999px; background: var(--hub-accent-ink); color: #fff;
        letter-spacing: .02em; }
      .es-pack-cn { position: absolute; top: 5px; left: 5px; font-size: 9.5px; font-weight: 700;
        padding: 2px 6px; border-radius: 999px; background: var(--hub-sep); color: var(--hub-text-2);
        letter-spacing: .02em; }
      .es-pack figcaption { padding: 7px 9px 9px; display: flex; flex-direction: column; gap: 2px; }
      .es-pack-name { font-size: 12px; font-weight: 600; line-height: 1.3; overflow: hidden;
        display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
      .es-pack-sub { font-size: 10px; color: var(--hub-text-3); overflow: hidden; white-space: nowrap;
        text-overflow: ellipsis; }
      .es-pack-price { font-size: 12.5px; font-weight: 700; color: var(--hub-accent-ink); margin-top: 2px;
        font-variant-numeric: tabular-nums; }

      .es-cal { padding: 10px 2px 2px; font-size: 12.5px; }
      .es-cal a { color: var(--hub-accent-ink); font-weight: 600; text-decoration: none; }
      .es-empty { padding: 26px 4px; text-align: center; font-size: 13px; color: var(--hub-text-3); }
      .es-empty--sm { padding: 8px 2px; text-align: left; font-size: 12px; }
      @media (max-width: 480px) {
        .es-grid { grid-template-columns: 1fr; }
        .es-side { display: none; }
      }
    </style>
    <div class="es-wrap">
      <h1 class="es-title">活动与商店</h1>
      <p class="es-sub">历次活动开放记录与商店礼包。价格统一写成「国服 ￥ / 国际服 $」，美元按官方档位换算（0.99↔6、1.99↔12、2.99↔18、3.99↔25、4.99↔30/38、6.99↔45、9.99↔68、11.99↔78、12.99↔85/88、14.99↔98、19.99↔128/148、24.99↔168、29.99↔198）。数据来自 SkyGame-Data（MIT）与 bwiki 礼包图鉴。</p>
      <div class="es-seg" role="tablist">${tabs}</div>
      ${renderSeasonBanner(now)}
      ${ticketsHtml()}
      <div class="es-h">${escapeHtml(title)}</div>
      <div class="es-list">${list}</div>
    </div>`;

  bind();
}

/* ── 事件绑定 ── */
function bind() {
  if (!container) return;

  container.querySelectorAll('.es-seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      if (tab === state.tab) return;
      state.tab = tab;
      render();
    });
  });

  container.querySelectorAll('.es-card').forEach(el => {
    el.addEventListener('toggle', () => {
      const guid = el.dataset.guid;
      if (!guid) return;
      if (el.open) state.open.add(guid); else state.open.delete(guid);
    });
  });
}

/* ── 对外接口 ── */
export function mount(cont) {
  container = cont;
  state.tab = 'now';
  loadError = false;
  // 跨 Sky 日（PT 午夜＝冬令时北京时间 16:00）自动翻「进行中/即将开始」，不用手动刷新。
  // 60 秒查一次日期签名，变了才重渲染，并保持滚动位置。
  flipDay = todaySky();
  if (flipTimer) clearInterval(flipTimer);
  flipTimer = setInterval(() => {
    if (!container) return;
    const day = todaySky();
    if (day === flipDay) return;
    flipDay = day;
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }, 60000);

  if (!tickets) {
    tickets = [];
    loadTickets().then(list => {
      if (!list || !list.length) return;
      tickets = list;
      render();
    });
  }

  if (!seasons) {
    seasons = [];
    loadSeasons().then(list => { seasons = list; if (seasons.length) render(); });
  }
  if (!packsAll) {
    loadPacksAll().then(list => { packsAll = list; render(); });
  }

  if (data) { render(); return; }

  render();
  loadData()
    .then(d => { data = d; render(); })
    .catch(err => {
      console.error('[event-shop] 数据加载失败', err);
      loadError = true;
      render();
    });
}

export function unmount() {
  if (flipTimer) { clearInterval(flipTimer); flipTimer = null; }
  container = null;
}
