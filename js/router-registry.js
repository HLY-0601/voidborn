/* ================================================================
   ROUTESテーブル：ツールキー -> {mount(container, sub), unmount(), title(sub)}

   🩹 各ツールのビューモジュールは、以前はここで static import * as ... で
   全14ツール分を一括して読み込んでいた。ES Modulesの仕様上、type="module"の
   エントリポイント（js/app.js）はその静的import依存グラフ全体（router.js→
   router-registry.js→14ツール分のview module→さらにその先の数十〜百件の
   サブファイル。例えばspirit-catalogのデータファイル1つだけで41,591行ある）を
   フェッチ・パースし終えるまで、app.js自身のトップレベルコード（テーマ適用・
   アイコンスプライト注入・サイトドック描画・ルーター起動）を一切実行できない
   ——つまりユーザーが実際に見ているのがitemだけであっても、他13ツール分の
   コードを全部読み込み終えるまでdockすら表示されない。これが「tai-hubを
   開くと一瞬UIの無い画面が表示される」不具合の主因だった。
   対処として、CATEGORY_REGISTRY（軽量なデータのみ）以外の
   全ツールのview moduleを動的import()（初回mount時に必要な分だけ遅延読み込み、
   以後はモジュール側のキャッシュが効くので2回目以降は再フェッチされない）に
   変更した。動的importは静的依存グラフに含まれないため、app.js側の初期化は
   一切ブロックされなくなる。読み込み中は#app-rootに.rt-loadingスピナー
   （css/chrome.css）を一瞬だけ表示する。
   ================================================================ */

import { CATEGORY_REGISTRY } from '../features/item/data/categories.js';
import { CURRENT_LANG, pickLang } from './i18n.js';

export const DEFAULT_ROUTE = 'item';

const LOADING_HTML = '<div class="rt-loading"><div class="rt-spinner"></div></div>';
// 読み込みに失敗したとき（通信が切れた・外部のライブラリが届かない など）。
// 以前はくるくるが回り続けるだけで、待てばよいのか分からなかった（2026-12-12）
function loadErrorHtml() {
  return `<div class="rt-loading rt-load-error" role="alert">
    <p>${CURRENT_LANG === 'en' ? 'This page could not be loaded. Check your connection and try again.' : 'このページを読み込めませんでした。通信状態を確かめて、もう一度お試しください。'}</p>
    <button type="button" class="rt-retry-btn" onclick="location.reload()">${CURRENT_LANG === 'en' ? 'Reload' : '読み込み直す'}</button>
  </div>`;
}

/* ── item専用エントリ：dashboard/category/cost/music_sheetの4サブビューを
   それぞれ独立して遅延読み込み・キャッシュする ── */
const itemImporters = {
  dashboard: () => import('../features/item/dashboard-view.js'),
  category: () => import('../features/item/category-view.js'),
  cost: () => import('../features/item/cost-view.js'),
  musicSheet: () => import('../features/item/music-sheet-view.js'),
  allItems: () => import('../features/item/all-items-view.js'),
  nesting: () => import('../features/item/nesting-view.js'),
};
const itemMods = {};
let itemToken = 0;

const itemEntry = {
  async mount(container, sub) {
    const myToken = ++itemToken;
    let targetKey;
    let cat = null;
    let sharedCoordSub = null; // コーデの共有リンク（#/item/coord=<code>）: ダッシュボードの上にプレビューを出す
    if (!sub) {
      targetKey = 'dashboard';
    } else if (sub.startsWith('coord=')) {
      targetKey = 'dashboard';
      sharedCoordSub = sub;
    } else if (sub === 'cost') {
      targetKey = 'cost';
    } else if (sub === 'all') {
      targetKey = 'allItems';
    } else if (sub === 'nesting') {
      targetKey = 'nesting';
    } else {
      cat = CATEGORY_REGISTRY.find(c => c.key === sub);
      if (cat && cat.section === 'special') {
        // music_sheet は MUSIC_SHEETS という別形状のデータ（曲ごとの入手方法・
        // 難易度・音楽キー等）を持ち、汎用category-view.jsの前提（ITEMS_DATA型の
        // フィールド）に合わないため、item_cost.html同様に専用ビューとして移植した。
        targetKey = 'musicSheet';
      } else if (cat) {
        targetKey = 'category';
      } else {
        // 未知のサブルートはダッシュボードへフォールバック
        location.hash = '#/item';
        return;
      }
    }

    if (!itemMods[targetKey]) {
      container.innerHTML = LOADING_HTML;
      itemMods[targetKey] = await itemImporters[targetKey]();
    }
    if (myToken !== itemToken) return; // 読み込み待ち中に別ルートへ遷移済み

    const mod = itemMods[targetKey];
    if (targetKey === 'category') mod.mount(container, cat);
    else mod.mount(container);
    if (sharedCoordSub) {
      import('../features/item/coord/coord-share.js').then(m => {
        if (myToken === itemToken) m.openSharedCoordFromRoute(sharedCoordSub);
      });
    }
  },
  unmount() {
    itemToken++; // 進行中のmount()（動的import待ち等）を無効化
    Object.values(itemMods).forEach(mod => mod && mod.unmount && mod.unmount());
  },
  title(sub) {
    if (!sub || sub.startsWith('coord=')) return 'Voidborn';
    if (sub === 'cost') return pickLang('Cost Calculator - Voidborn', 'コスト集計 - Voidborn');
    if (sub === 'all') return pickLang('All Items - Voidborn', '全アイテム一覧 - Voidborn');
    if (sub === 'nesting') return CURRENT_LANG === 'en' ? 'Nesting Workshop Rotation - Voidborn' : CURRENT_LANG === 'zh' ? '筑巢工房 周替一览 - Voidborn' : '巣づくり工房の週替わり - Voidborn';
    const cat = CATEGORY_REGISTRY.find(c => c.key === sub);
    if (cat) return `${pickLang(cat.nameEn, cat.name)} - Voidborn`;
    return 'Voidborn';
  },
};

// 🎨 ツールの多くはmount()の中で自分のCSSを<link>で足す。初めて開いたときは
// CSSが届く前に中身が描かれ、整っていない画面が一瞬見えていた（2026-12-12）。
// mount()で新しく足された<link>がまだ読み込み中なら、届くまで中身を見えなくする。
// 読み込みに失敗しても、遅くても1.5秒で必ず見せる（何も出ないままにはしない）。
function holdUntilStylesLoaded(container, before) {
  const pending = [...document.querySelectorAll('link[rel="stylesheet"]')]
    .filter(l => !before.has(l) && !l.sheet);
  if (!pending.length) return () => {};
  // 中身は隠し、代わりに読み込み中のくるくるを出す（真っ白な画面で待たせない。2026-12-13）
  container.classList.add('rt-style-pending');
  let left = pending.length;
  let shown = false;
  const show = () => {
    if (shown) return;
    shown = true;
    container.classList.remove('rt-style-pending');
  };
  pending.forEach(l => {
    const done = () => { if (--left <= 0) show(); };
    l.addEventListener('load', done, { once: true });
    l.addEventListener('error', done, { once: true });
  });
  setTimeout(show, 1500);
  return show;
}

// 単一ページ系ツール共通のROUTESエントリ。ビューモジュールは初回mount時に
// 動的import()で遅延読み込みし、以後は使い回す。subは常にそのままビューへ渡す
// （サブルートを持たないビューのmount(container)はJSの仕様上、余分な第2引数を
// 単に無視するだけなので安全——item以外の全ツールをこの1関数で統一できる）。
function lazyToolEntry(importFn, nameJa, nameEn) {
  let mod = null;
  let token = 0;
  let reveal = () => {};
  return {
    async mount(container, sub) {
      const myToken = ++token;
      if (!mod) {
        container.innerHTML = LOADING_HTML;
        try {
          mod = await importFn();
        } catch (e) {
          console.error('[router] failed to load view', e);
          if (myToken === token) container.innerHTML = loadErrorHtml();
          return;
        }
      }
      if (myToken !== token) return; // 読み込み待ち中に別ルートへ遷移済み
      const before = new Set(document.querySelectorAll('link[rel="stylesheet"]'));
      const result = mod.mount(container, sub);
      reveal = holdUntilStylesLoaded(container, before);
      // mount()が非同期で失敗した（Vueなど外部のライブラリが届かなかった）ときも、案内を出す
      if (result && typeof result.catch === 'function') {
        result.catch(e => {
          console.error('[router] failed to mount view', e);
          if (myToken === token) { reveal(); container.innerHTML = loadErrorHtml(); }
        });
      }
    },
    unmount() {
      token++; // 進行中のmount()（動的import待ち）を無効化
      reveal(); // CSS待ちで隠したまま別のページへ移るときは、隠したままにしない
      if (mod) mod.unmount();
    },
    title() { return `${pickLang(nameEn, nameJa)} - Voidborn`; },
  };
}

export const ROUTES = {
  item: itemEntry,
  emote: lazyToolEntry(() => import('../features/emote/emote-view.js'), 'エモート所持率管理', 'Emote Collection Tracker'),
  share: lazyToolEntry(() => import('../features/share/share-view.js'), '創作物管理ツール', 'Creation Manager'),
  'tai-nomacan': lazyToolEntry(() => import('../features/tai-nomacan/nomacan-view.js'), 'ノマキャン計算機', 'Candle Calculator'),
  'tai-nomacan-pro': lazyToolEntry(() => import('../features/tai-nomacan-pro/nomacan-pro-view.js'), 'ノマキャン計算機プロ', 'Candle Calculator Pro'),
  'star-candle': lazyToolEntry(() => import('../features/star-candle/star-candle-view.js'), '星のキャンドル計算機', 'Star Candle Calculator'),
  'dye-calc': lazyToolEntry(() => import('../features/dye-calc/dye-calc-view.js'), '染料計算機', 'Dye Calculator'),
  wings: lazyToolEntry(() => import('../features/wings/wings-view.js'), '光の翼管理', 'Wing Tracker'),
  companion: lazyToolEntry(() => import('../features/companion/companion-view.js'), '精霊同行ツール', 'Spirit Companion Tool'),
  'spirit-catalog': lazyToolEntry(() => import('../features/spirit-catalog/spirit-catalog-view.js'), '精霊ツリー管理', 'Spirit Tree Catalog'),
  'season-calc': lazyToolEntry(() => import('../features/season-calc/season-calc-view.js'), '季節精霊計算機', 'Season Spirit Calculator'),
  'price-compare': lazyToolEntry(() => import('../features/price-compare/price-compare-view.js'), 'ショップ価格比較', 'Shop Price Compare'),
  'outfit-catalog': lazyToolEntry(() => import('../features/outfit-catalog/outfit-catalog-view.js'), '衣装図鑑', 'Outfit Catalog'),
  'friendship-tree': lazyToolEntry(() => import('../features/friendship-tree/friendship-tree-view.js'), 'フレンドツリー', 'Friendship Tree'),
  'friendship-tree-generator': lazyToolEntry(() => import('../features/friendship-tree-generator/friendship-tree-generator-view.js'), '先祖のフレンドツリー生成', 'Spirit Friendship Tree Generator'),
  'height': lazyToolEntry(() => import('../features/height/height-view.js'), '身長チェック', 'Height Checker'),
  'music': lazyToolEntry(() => import('../features/music/music-view.js'), '琴窓', 'Music Piano'),
  'calendar': lazyToolEntry(() => import('../features/calendar/calendar-view.js'), 'イベントカレンダー', 'Event Calendar'),
  'calendar-sub': lazyToolEntry(() => import('../features/calendar-sub/calendar-sub-view.js'), 'カレンダー購読', 'Calendar Subscription'),
  'daily-check': lazyToolEntry(() => import('../features/daily-check/daily-roster-view.js'), 'デイリーチェックシート', 'Daily Checklist'),
  // 旧リンク用の別名（ナビには出さない）。中身は daily-check と同じページ
  'checklist': { ...lazyToolEntry(() => import('../features/daily-check/daily-roster-view.js'), 'デイリーチェックシート', 'Daily Checklist'), hidden: true },
  'daily-quest': lazyToolEntry(() => import('../features/daily-quest/daily-quest-view.js'), 'デイリータスク（国際版＋中国版）', 'Daily Quests (Global + China)'),
  creations: lazyToolEntry(() => import('../features/creations/creations-view.js'), '創作物管理', 'Creations Manager'),
  'timeline': lazyToolEntry(() => import('../features/timeline/timeline-view.js'), 'タイムライン', 'Timeline'),
  'event-shop': lazyToolEntry(() => import('../features/event-shop/event-shop-view.js'), 'イベントとショップ', 'Events & Shops'),
  'cn-events': lazyToolEntry(() => import('../features/cn-events/cn-events-view.js'), '中国版イベント（日程と価格）', 'China Server Events'),
  'in-game-shop': lazyToolEntry(() => import('../features/in-game-shop/shop-view.js'), 'ゲーム内ショップ価格表', 'In-game Shop Prices'),
  shards: lazyToolEntry(() => import('../features/shards/shard-view.js'), '隕石予測', 'Shard (Red/Black) Schedule'),
  shop: lazyToolEntry(() => import('../features/shop/shop-view.js'), '公式ショップ', 'Official Shop'),
  map: lazyToolEntry(() => import('../features/map/map-view.js'), 'ワールドマップ', 'World Map'),
  'tai-revisit': lazyToolEntry(() => import('../features/tai-revisit/tai-revisit-view.js'), '再訪精霊データベース', 'Revisit Spirit Database'),
  'tai-score': lazyToolEntry(() => import('../features/tai-score/tai-score-view.js'), '楽譜づくり', 'Sheet Music Maker'),
  'tai-card': lazyToolEntry(() => import('../features/tai-card/tai-card-view.js'), '星紡ぎカード', 'Self-Intro Card Maker'),
  'data-transfer': lazyToolEntry(() => import('../features/data-transfer/data-transfer-view.js'), 'データ引継ぎ', 'Data Transfer'),
  account: lazyToolEntry(() => import('../features/account/account-view.js'), 'ローカルアカウント', 'Local Account'),
  me: lazyToolEntry(() => import('../features/me/me-view.js'), 'マイページ', 'My Page'),
  'tai-info': lazyToolEntry(() => import('../features/tai-info/tai-info-view.js'), '設定・クレジット', 'Settings & Credits'),
  profile: lazyToolEntry(() => import('../features/profile/profile-view.js'), '作者プロフィール', 'Creator Profile'),
  // 🎈 ゲームの記録とは別の「楽しむための」ツール（2026-11-05追加）
  // 週替わりビンゴはデイリーチェックシートの画面の中へ移した（2026-11-06）。古いリンク用に、その画面をビンゴを広げて開く
  bingo: { mount: (c) => ROUTES['daily-check'].mount(c, 'bingo'), unmount: () => ROUTES['daily-check'].unmount(), title: () => ROUTES['daily-check'].title(), hidden: true },
  friends: lazyToolEntry(() => import('../features/friends/friends-view.js'), 'フレンド記念日', 'Friend Anniversaries'),
  recap: lazyToolEntry(() => import('../features/recap/recap-view.js'), 'ふりかえり', 'Recap'),
  // 第2弾（2026-11-06追加）
  // 「今日やること」はデイリーチェックシートの画面へまとめた（2026-11-06）。古いリンク用に同じ画面を開く（非公開）
  planner: lazyToolEntry(() => import('../features/planner/planner-view.js'), '光遇プランナー', 'Sky Planner'),
  'wish-plan': lazyToolEntry(() => import('../features/wish-plan/wish-plan-view.js'), 'ほしいもの計画', 'Wishlist Plan'),
  'unlock-goals': lazyToolEntry(() => import('../features/unlock-goals/unlock-goals-view.js'), '解放目標計算機', 'Unlock Goal Calculator'),
  'wing-checklist': lazyToolEntry(() => import('../features/wing-checklist/wing-checklist-view.js'), '永久翼・光の子チェックリスト', 'Wing Buff & Winged Light Checklist'),
  closet: lazyToolEntry(() => import('../features/closet/closet-view.js'), 'クローゼット', 'Closet'),
  'item-source': lazyToolEntry(() => import('../features/item-source/item-source-view.js'), 'アイテムの出どころ', 'Item Source'),
  'coord-diary': lazyToolEntry(() => import('../features/coord-diary/coord-diary-view.js'), 'コーデ日記', 'Outfit Diary'),
  titles: lazyToolEntry(() => import('../features/titles/titles-view.js'), '称号一覧', 'Titles'),
  'sky-strings': lazyToolEntry(() => import('../features/sky-strings/sky-strings-view.js'), 'ゲーム内テキスト検索', 'In-game Text Search'),
  // 旧スタンプ帳（2026-11-06に称号一覧へ置き換えた）。古いリンク用に称号一覧を開く
  stamps: { ...lazyToolEntry(() => import('../features/titles/titles-view.js'), '称号一覧', 'Titles'), hidden: true },
};
