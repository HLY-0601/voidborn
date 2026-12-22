/* ================================================================
   live-events.js — 活动日历实时数据（对接 VoidCipher3/skyevent）

   skyevent 每 30 分钟抓一次官方活动排程，产出 docs/data/schedule.json。
   本模块在日历页后台拉这份 JSON，挑出「即将结束 / 即将开始」的
   有时间窗事件追加到静态日历下方。

   注意（2026-12-22 实测）：skyevent 的 label.cn 与内部 name 完全相同
   （全量 820 条无一翻译），不能靠 label.cn 过滤/显示——旧版正是这么
   写的，导致本段永远为空。活动名改靠自家映射（与 skyintl-bot 同表），
   未映射的内部名不露，避免噪音。回归测试见 tests/live-events.test.mjs，
   其 mock 必须保持真实形状（label.cn === name）。
   ================================================================ */

const SCHEDULE_URL = 'https://raw.githubusercontent.com/VoidCipher3/skyevent/main/docs/data/schedule.json';
const STATUS_URL = 'https://raw.githubusercontent.com/VoidCipher3/skyevent/main/docs/data/status.json';
const TIMEOUT_MS = 6000;
const DAY = 86400000;

// 与 skyintl-bot commands_info._EVENT_NAMES 同表，改一处记得同步另一处。
const EVENT_NAMES = [
  ['feast', '宴会节'], ['winter', '冬日活动'], ['love', '爱之日'],
  ['fortune', '新春活动'], ['lunar', '新春活动'], ['bloom', '花憩节'],
  ['rainbow', '彩虹日'], ['anniversary', '周年庆'], ['skyfest', '周年庆'],
  ['mischief', '恶作剧之日'], ['halloween', '恶作剧之日'],
  ['giving', '赠礼节'], ['moonlight', '月光活动'], ['music', '音乐节'],
  ['aurora', '极光季活动'], ['sunlight', '夏日活动'], ['summer', '夏日活动'],
  ['cinnamoroll', '玉桂狗联动'], ['moomin', '姆明联动'],
  ['alice', '爱丽丝联动'], ['prince', '小王子联动'],
];
const EVENT_NOISE = ['quest_', 'spiritshopitem_', 'collectible_', 'social_feed',
  'weekly_', 'musicshop_', 'survey_', 'wing_buff', 'basecamp',
  'global_office', 'global_home', 'global_weekly', 'dye_rotation'];

export function eventZh(name) {
  const low = String(name || '').toLowerCase();
  if (EVENT_NOISE.some((p) => low.startsWith(p))) return null;
  for (const [key, zh] of EVENT_NAMES) {
    if (low.includes(key)) return zh;
  }
  return null;
}

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'default' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function parseDT(s) {
  if (!s) return NaN;
  // 上游是 "YYYY-MM-DD HH:MM:SS"（UTC）
  return new Date(s.replace(' ', 'T') + 'Z').getTime();
}

/**
 * 纯函数：从 skyevent events 里挑即将结束（≤1 天）/ 即将开始（≤3 天）
 * 的可识别长活动。同一活动多个 phase 只留结束最晚的一条。
 */
export function pickLiveEvents(evts, now = Date.now()) {
  const ending = new Map();
  const starting = new Map();
  for (const e of evts || []) {
    // 跳过常驻任务（end 为空 / 时长超过 10 万分钟）
    if (!e.end || (e.duration_minutes || 0) > 100000) continue;
    // 只留 2~60 天的长活动，短时轮换不进本段
    const dur = e.duration_minutes || 0;
    if (dur < 2880 || dur > 86400) continue;
    const zh = eventZh(e.name);
    if (!zh) continue;
    const start = parseDT(e.start);
    const end = parseDT(e.end);
    if (!start || !end) continue;

    if (now <= end && end - now <= DAY) {
      const prev = ending.get(zh);
      if (!prev || end > parseDT(prev.end)) {
        ending.set(zh, { label: zh, start: e.start, end: e.end, ms: end - now });
      }
    } else if (start > now && start - now <= DAY * 3) {
      const prev = starting.get(zh);
      if (!prev || end > parseDT(prev.end)) {
        starting.set(zh, { label: zh, start: e.start, end: e.end, ms: start - now });
      }
    }
  }
  const byMs = (a, b) => a.ms - b.ms;
  return {
    endingSoon: [...ending.values()].sort(byMs).slice(0, 10),
    startingSoon: [...starting.values()].sort(byMs).slice(0, 10),
  };
}

/**
 * @returns {Promise<{endingSoon:Array, startingSoon:Array, fetchedAt:string|null}|null>}
 */
export async function loadLiveEvents() {
  try {
    const [schedule, status] = await Promise.all([
      fetchJson(SCHEDULE_URL),
      fetchJson(STATUS_URL),
    ]);
    const evts = schedule?.data?.events;
    if (!Array.isArray(evts)) return null;

    const { endingSoon, startingSoon } = pickLiveEvents(evts);
    const fetchedAt = schedule?.meta?.fetched_at_fmt
      || status?.snapshots?.event_schedule?.fetched_at_fmt || null;

    return { endingSoon, startingSoon, fetchedAt };
  } catch {
    return null;
  }
}
