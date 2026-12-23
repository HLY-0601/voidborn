// cloud-config.js — 云同步配置（只留一项待填）
// 填法：Google Cloud 建项目 → 启用 Drive API → 建 Web OAuth 客户端
// （授权 JavaScript 来源填 https://hly-0601.github.io）→ 把 Client ID 抄到下面。
export const GOOGLE_CLIENT_ID = '404817425196-k53fd6vuk7lhhjtcoqlscbr8fcvhrmlq.apps.googleusercontent.com';
export const cloudConfigured = () => Boolean(GOOGLE_CLIENT_ID);
