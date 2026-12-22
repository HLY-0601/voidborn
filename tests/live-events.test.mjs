// 回归测试：node tests/live-events.test.mjs
// mock 必须是 skyevent 真实形状：label.cn === name（无翻译）。
// 2026-12-22 旧版靠 label.cn 过滤导致日历页实时段永远为空，
// skyintl-bot 当时也因 mock 编了中文名没测出来——此处锁死真实形状。
import assert from 'node:assert';
import { pickLiveEvents, eventZh } from '../features/calendar/live-events.js';

const now = Date.parse('2026-12-22T03:27:00Z');
const ev = (name, start, end, duration_minutes) => ({
  name,
  label: { tw: name, cn: name, en: name },
  start, end, duration_minutes, active: true, upcoming: false,
});

const events = [
  // 宴会节：12 小时后结束 → 即将结束（两个 phase 只留结束最晚）
  ev('days_of_feast_2026_phase1', '2026-12-18 16:00:00', '2026-12-22 12:00:00', 5760),
  ev('days_of_feast_2026', '2026-12-18 16:00:00', '2026-12-22 15:27:00', 28800),
  // 冬日活动：2 天后开始 → 即将开始
  ev('winter_event_2026', '2026-12-24 16:00:00', '2027-01-08 16:00:00', 21600),
  // 噪音与未映射：不露内部名
  ev('quest_ap27_fetch_02_part1', '2026-12-21 16:00:00', '2026-12-22 16:00:00', 1440),
  ev('collectible_bird', '2026-12-21 16:00:00', '2026-12-22 16:00:00', 1440),
  ev('internal_evt_xyz', '2026-12-21 16:00:00', '2026-12-23 16:00:00', 2880),
  // 常驻：end 为空
  ev('quest_ap11_fetch_04', '2021-08-02 15:00:00', null, 99999999),
  // 还远：不进即将开始
  ev('days_of_love_2027', '2027-02-01 16:00:00', '2027-02-15 16:00:00', 20160),
];

const { endingSoon, startingSoon } = pickLiveEvents(events, now);
assert.deepEqual(endingSoon.map((e) => e.label), ['宴会节']);
assert.equal(endingSoon[0].end, '2026-12-22 15:27:00');
assert.deepEqual(startingSoon.map((e) => e.label), ['冬日活动']);
assert.equal(eventZh('quest_feast_thing'), null);
assert.equal(eventZh(''), null);
console.log('live-events tests passed');
