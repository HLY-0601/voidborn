/* ================================================================
   🧭 「関連ツール」一覧（「他のツール」引き出し）。
   一覧の元データは js/site-links-data.js（tai-hubが唯一の編集元）。以前は
   https://taipak5000.github.io/tai-item/site-links.json を起動のたびに取得していたが、
   独立サイトを閉じても動くよう同梱データに切り替えた（取得失敗で一覧が空になることが無い）。
   ※ルート名(#/<id>)はデータの id と一致させてある。ROUTESに無いidは旧サイトのURLへ
     フォールバックする。
   ================================================================ */
import { ROUTES } from './router-registry.js';
import { SITE_LINK_TOOLS } from './site-links-data.js';

// 一覧データ(site-links-data.js。独立サイドバーと共有)には載せていない、tai-hub内でだけ使うツール。
// afterId の直後に差し込む。
const HUB_ONLY_TOOLS = [
  { id: 'tai-nomacan-pro', afterId: 'tai-nomacan', icon: 'i-compass', ja: 'ノマキャン計算機プロ', en: 'Candle Calculator Pro', zh: '蜡烛计算器Pro' },
  { id: 'friends', afterId: 'tai-card', icon: 'i-heart', ja: 'フレンド記念日', en: 'Friend Anniversaries', zh: '好友纪念日', child: true },
  { id: 'recap', afterId: 'friends', icon: 'i-calendar', ja: 'ふりかえり', en: 'Recap', zh: '年度回顾', child: true },
  { id: 'titles', afterId: 'recap', icon: 'i-trophy', ja: '称号一覧', en: 'Titles', zh: '称号一览', child: true },
  { id: 'coord-diary', afterId: 'item', icon: 'i-hanger', ja: 'コーデ日記', en: 'Outfit Diary', zh: '穿搭日记', child: true },
  { id: 'wish-plan', afterId: 'coord-diary', icon: 'i-cart', ja: 'ほしいもの計画', en: 'Wishlist Plan', zh: '愿望清单', child: true },
  { id: 'unlock-goals', afterId: 'wish-plan', icon: 'i-check', ja: '解放目標計算機', en: 'Unlock Goal Calculator', zh: '解锁目标计算器', child: true },
  { id: 'wing-checklist', afterId: 'unlock-goals', icon: 'i-wing', ja: '永久翼・光の子チェックリスト', en: 'Wing Buff & Winged Light Checklist', zh: '永久翼 / 光翼清单', child: true },
  { id: 'closet', afterId: 'wing-checklist', icon: 'i-hanger', ja: 'クローゼット', en: 'Closet', zh: '衣橱拼搭', child: true },
  { id: 'item-source', afterId: 'closet', icon: 'i-search', ja: 'アイテムの出どころ', en: 'Item Source', zh: '物品出处溯源', child: true },
  { id: 'shards', afterId: 'event-shop', icon: 'i-compass', ja: '隕石予測', en: 'Shard Schedule', zh: '落石时间表' },
  { id: 'dye-calc', afterId: 'star-candle', icon: 'i-palette', ja: '染料計算機', en: 'Dye Calculator', zh: '染料计算器' },
  { id: 'price-compare', afterId: 'season-calc', icon: 'i-cart', ja: 'ショップ価格比較', en: 'Shop Price Compare', zh: '商城定价对照' },
  { id: 'account', afterId: 'data-transfer', icon: 'i-person', ja: 'ローカルアカウント', en: 'Local Account', zh: '本地账号', child: true },
  { id: 'me', afterId: 'account', icon: 'i-person', ja: 'マイページ', en: 'My Page', zh: '我', child: true },
  { id: 'profile', afterId: 'tai-info', icon: 'i-person', ja: '作者プロフィール', en: 'Creator Profile', zh: '作者简介' },
  { id: 'sky-strings', afterId: 'outfit-catalog', icon: 'i-search', ja: 'ゲーム内テキスト検索', en: 'In-game Text Search', zh: '游戏内文本查询' },
];

let tools = null;

/** 起動時に呼ぶ（同梱データをそのまま使う） */
export function initSiteLinks() {
  tools = SITE_LINK_TOOLS;
}

/** 以前はネットワークから最新の一覧を取得していた。今は同梱データだけなので、常に「変化なし」 */
export async function refreshSiteLinks() {
  return false;
}

/* ── 関連ツールの端末別並び替え ── */
export const TOOLS_ORDER_KEY = 'sky_hub_tools_order_v1';

export function getToolOrder() {
  try {
    const value = JSON.parse(localStorage.getItem(TOOLS_ORDER_KEY));
    return Array.isArray(value) ? value.filter(id => typeof id === 'string') : null;
  } catch (e) { return null; }
}

export function setToolOrder(ids) {
  try {
    if (ids) localStorage.setItem(TOOLS_ORDER_KEY, JSON.stringify(ids));
    else localStorage.removeItem(TOOLS_ORDER_KEY);
  } catch (e) { /* noop */ }
}

function toGroups(list) {
  const groups = [];
  list.forEach(tool => {
    if (tool.child && groups.length) groups[groups.length - 1].children.push(tool);
    else groups.push({ id: tool.id, tool, children: [] });
  });
  return groups;
}

function applyOrder(groups, saved) {
  if (!saved?.length) return groups;
  const byId = new Map(groups.map(group => [group.id, group]));
  const ordered = [];
  saved.forEach(id => { const group = byId.get(id); if (group && !ordered.includes(group)) ordered.push(group); });
  groups.forEach((group, index) => {
    if (ordered.includes(group)) return;
    const previous = index ? groups[index - 1] : null;
    ordered.splice(previous ? ordered.indexOf(previous) + 1 : 0, 0, group);
  });
  return ordered;
}

function defaultParts() {
  const list = [];
  // afterIdで親の直後に差し込む（差し込んだツールの直後にさらに差し込めるよう、再帰的にたどる）
  const pushWithFollowers = (t) => {
    list.push(t);
    HUB_ONLY_TOOLS.filter(h => h.afterId === t.id).forEach(pushWithFollowers);
  };
  tools.forEach(pushWithFollowers);
  const isTestGroup = t => t.badgeTest && !t.child;
  return { main: list.filter(t => !isTestGroup(t)), test: list.filter(isTestGroup) };
}

export function getReorderGroups() {
  if (!tools) return [];
  return applyOrder(toGroups(defaultParts().main), getToolOrder());
}

export function isToolOrderCustom() {
  if (!tools) return false;
  const defaults = toGroups(defaultParts().main).map(group => group.id).join(',');
  return getReorderGroups().map(group => group.id).join(',') !== defaults;
}

/** 描画用の一覧（ハブ専用ツール込み）。testグループは従来どおり最後にまとめる。 */
export function getSiteLinks() {
  if (!tools) return null;
  const { main, test } = defaultParts();
  const ordered = applyOrder(toGroups(main), getToolOrder()).flatMap(group => [group.tool, ...group.children]);
  return [...ordered, ...test];
}

/** リンク先: ハブ内ルートがあれば #/<id>、無ければ外部URL */
export function siteLinkHref(tool) {
  if (ROUTES[tool.id]) return { href: `#/${tool.id}`, hubRoute: `#/${tool.id}` };
  return { href: `https://taipak5000.github.io/${tool.path}/`, hubRoute: '' };
}

/** リンク名の表示言語 */
export function siteLinkName(tool, lang) {
  return tool[lang] || tool.en || tool.ja;
}
