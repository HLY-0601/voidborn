/* ================================================================
   Service Worker（オフライン対応＋起動の高速化＋殼の原子性）。

   【今回の変更：殼（シェル）を「整版原子切換」にした】
   以前は全ファイルを stale-while-revalidate で個別に更新していたため、
   公開直後は「新しい index.html ＋ 古い CSS」のような混在状態が返り、
   CSS が当たっていない裸のページが見えることがあった。

   対策として、初回表示に必要な殼一式（index.html、CSS 5件、
   js/app.js の静的 import 閉包 43件、manifest、アイコン）を
   1バージョン＝1単位として扱う：
   ・install 時、cache.addAll で一式を全部取り切る。1件でも失敗すれば
     install 自体が失敗し、新 SW は redundant になる
     → 旧 SW と旧キャッシュ（完全な旧版一式）がそのまま生き続ける。
   ・殼への fetch は現行バージョンのキャッシュからのみ返す（再検証で
     混ぜない）。だから HTML と CSS と殼 JS は必ず同一版になる。
   ・skipWaiting は一式が揃った後にだけ呼ぶ。

   【殼の外（features の遅延モジュール、データ、CDN）は従来どおり】
   stale-while-revalidate のまま：キャッシュがあれば即返し、裏で
   cache:'no-cache' で取り直す。CACHE_VERSION を上げ忘れても
   モジュール側は開くたびに最新化される（従来の性質を維持）。
   ただし殼そのものの更新には CACHE_VERSION の bump が必要になった。
   CACHE_VERSION は従来どおり「今すぐ全端末のキャッシュを捨てたい」
   時の手動トリガーでもある。

   ・同一オリジンの GET と、Vue / html2canvas / フォントの CDN だけが対象
     （Wiki の画像などの外部画像は対象外＝オフラインでは表示されない）。
   ・ナビゲーションは現行版キャッシュの index.html を返す
     （ルートは # 以降なのでページ自体は常に 1 枚）。
   ================================================================ */
const CACHE_VERSION = 'v276';
const CACHE_NAME = 'tai-hub-' + CACHE_VERSION;
const CDN_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

/* 殼一式：index.html のリンク＋ js/app.js の静的 import 閉包（2026-12-07 実測 53 件
   ＝ JS 43 ＋ CSS 5 ＋ index/manifest/アイコン等 5）。
   殼に静的 import を追加したら、この一覧にも足すこと（足し忘れても
   そのファイルは SWR 側で動くが、原子性はその分だけ弱くなる）。 */
const SHELL_ASSETS = [
  './', 'index.html', 'manifest.json', 'icons/app-icon-192.png', 'icons/app-icon-512.png',
  'css/chrome.css', 'css/glass.css', 'css/item.css', 'css/theme.css', 'css/tokens.css', 'css/ui-enhance.css',
  'features/bingo/bingo-state.js', 'features/friends/friends-state.js',
  'features/item/data/categories.js', 'features/item/data/season-data.js',
  'features/shared/event-dashboard.js', 'features/shared/places.js',
  'features/tai-card/data/title-catalog.js',
  'js/app-update.js', 'js/app.js', 'js/changelog-data.js', 'js/glass.js', 'js/hyalite.js',
  'js/chrome/dash-modal.js', 'js/chrome/notice-modal.js', 'js/chrome/pf-modal.js',
  'js/chrome/settings-modal.js', 'js/chrome/side-panels.js', 'js/chrome/site-dock.js',
  'js/chrome/tools-drawer.js',
  'js/i18n-zh-companion.js', 'js/i18n-zh-extra.js', 'js/i18n-zh-runtime.js', 'js/i18n-zh.js',
  'js/i18n.js', 'js/icon-sprite.js', 'js/motion.js', 'js/notices.js', 'js/pacific-time.js', 'js/refresh.js',
  'js/router-registry.js', 'js/router.js', 'js/sheet-engine.js', 'js/shortcuts.js',
  'js/site-links-data.js', 'js/site-links.js', 'js/sky-data.js', 'js/state.js',
  'js/theme-fx.js', 'js/theme.js',
  'js/theme/color.js', 'js/theme/css.js', 'js/theme/model.js', 'js/theme/palette.js',
  'js/theme/store.js', 'js/theme/wallpaper.js',
  'js/titles.js',
];
const SCOPE_URL = self.registration.scope;
const SHELL_URLS = new Set(SHELL_ASSETS.map((u) => new URL(u, SCOPE_URL).href));
const INDEX_URL = new URL('index.html', SCOPE_URL).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      // 1件でも欠けたら install を失敗させる（addAll は全件成功が前提）。
      // ブラウザの HTTP キャッシュ（GitHub Pages は最大10分）を経由せず取りに行く。
      // GitHub Pages は 1ファイル単位で 503 を返すことがある。
      // addAll は1件失敗で全部やり直しになるので、1件ずつ入れて 503 だけ再試行する。
      const put = async (u) => {
        let lastErr;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            // 版号クエリで CDN の古いエッジキャッシュを避ける（保存キーは素の URL）。
            // これが無いと、公開直後に古い index/changelog を新キャッシュへ
            // 取り込んでしまい、次の bump まで旧版表示のまま固定される。
            const bust = u + (u.includes('?') ? '&' : '?') + 'swv=' + CACHE_VERSION;
            const res = await fetch(new Request(bust, { cache: 'no-cache' }));
            if (!res.ok) throw new Error('status ' + res.status);
            await cache.put(u, res);
            return;
          } catch (err) {
            lastErr = err;
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          }
        }
        throw lastErr || new Error('failed: ' + u);
      };
      // 並列取得（同時6件）：直列だと殼57件で install が長引き、
      // 完了前にタブを閉じられると新版がいつまでも有効化されない。
      const queue = [...SHELL_ASSETS];
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (queue.length) await put(queue.shift());
      }));
    } catch (err) {
      // 失敗した版の空キャッシュを残さない（次に成功した版の activate でも消えるが、念のため）。
      await caches.delete(CACHE_NAME);
      throw err;
    }
    // 一式が揃ってから初めて有効化へ進む。
    await self.skipWaiting();
  })());
});

// 強制更新：ページ側が待機中 SW を見つけたら即座に有効化させる。
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('tai-hub-') && n !== CACHE_NAME).map((n) => caches.delete(n)));
    // 旧版に制御されていたページだけを対象にする（claim 前に拾う）。
    // 初回インストール時の未制御ページを navigate すると読み込みが卡まる。
    const clients = await self.clients.matchAll({ type: 'window' });
    await self.clients.claim();
    // 新版が有効化されたら開いている全ページを即座に新版へ切り替える
    // （旧版 JS の controllerchange 待ちに頼らない強制更新）。
    await Promise.all(clients.map((c) => c.navigate(c.url).catch(() => {})));
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 版号の強制校验（?fresh=）は SW を通さずネットワーク直行させる。
  if (url.searchParams.has('fresh')) return;
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !CDN_HOSTS.includes(url.hostname)) return;
  // プランナーの大量アイテム画像は SW を通さずブラウザのHTTPキャッシュに任せる
  if (url.pathname.includes('/features/planner/img/')) return;
  // 图标包（节日/代币图标）は常に最新を取りたいので SW のキャッシュを通さない
  if (url.pathname.includes('/assets/iconpack/') || url.pathname.includes('/assets/event-tree-icons/')) return;

  const isNav = req.mode === 'navigate';
  const isShell = sameOrigin && (isNav || SHELL_URLS.has(url.href));
  // 版号の要（index と changelog）はネットワーク優先：
  // 新版公開後はキャッシュの旧版に固定されず、次に開いた時点で必ず最新を取りに行く。
  // 2.5秒で応答が無ければキャッシュへ落とす（オフライン・低速回線でも開ける）。
  const isVersionKey = sameOrigin && (isNav || url.href === INDEX_URL
    || url.pathname.endsWith('/js/changelog-data.js'));
  if (isVersionKey) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const key = isNav ? INDEX_URL : req.url;
      const cached = await cache.match(key);
      try {
        const res = await Promise.race([
          fetch(new Request(req, { cache: 'no-cache' })),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
        ]);
        if (res && res.ok) {
          cache.put(key, res.clone());
          return res;
        }
        if (cached) return cached;
        return res;
      } catch (err) {
        if (cached) return cached;
        throw err;
      }
    })());
    return;
  }

  if (isShell) {
    // 殼：現行バージョンのキャッシュからのみ返す（混在を作らない）。
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const hit = isNav
        ? (await cache.match(INDEX_URL)) || (await cache.match(new URL('./', SCOPE_URL).href))
        : await cache.match(req.url);
      if (hit) return hit;
      // キャッシュに無い場合だけネットワーク（install 直後の競合などの自己修復）。
      const res = await fetch(req, { cache: 'no-cache' });
      if (res && res.ok) cache.put(isNav ? INDEX_URL : req.url, res.clone());
      return res;
    })());
    return;
  }

  // 殼の外：従来どおり stale-while-revalidate。
  event.respondWith((async () => {
    const cached = await caches.match(req);
    const revalidate = (async () => {
      try {
        const res = sameOrigin
          ? await fetch(new Request(req, { cache: 'no-cache' }))
          : await fetch(req);
        if (res && (res.ok || (!sameOrigin && res.type === 'opaque'))) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, res.clone());
        }
        return res;
      } catch (err) {
        return cached || Response.error(); // オフライン等はキャッシュへフォールバック
      }
    })();
    if (cached) {
      event.waitUntil(revalidate); // 裏側の更新はレスポンスを待たせず継続させる
      return cached;
    }
    return revalidate; // キャッシュが無い初回はネットワークの完了を待つ
  })());
});
