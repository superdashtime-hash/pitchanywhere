/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { arrange, cardsOf, moved, paced, readGoal, readPace, shownOf, startTab, tabsOf, toggled, weekOf } from '@/lib/customize';
import { hostParams, readHost } from '@/lib/host';
import { ACCENTS, contrast, DEFAULT_LOOK, mix, paint, readLook, THEMES } from '@/lib/look';
import { accountHome, EMPTY_CARD, freshCard, MAIN, nameOf, readCard, readProfiles, scopedKey } from '@/lib/profiles';
import type { SessionPlan } from '@/lib/types';

test('every theme with every accent can be read', () => {
  const bad: string[] = [];
  for (const theme of THEMES)
    for (const a of ACCENTS)
      for (const device of [false, true]) {
        const { colors: c } = paint({ theme: theme.id, accent: a.id }, device);
        const check = (x: string, y: string, what: string, min = 4.5) => contrast(x, y) < min && bad.push(`${theme.id}/${a.id}: ${what} ${contrast(x, y).toFixed(2)}`);
        for (const k of ['white', 'soft', 'pitch', 'amber', 'sky'] as const) {
          check(c[k], c.ink, `${k} on the page`);
          check(c[k], c.card, `${k} on a card`);
        }
        check(c.ink, c.pitch, 'text on a button');
        check(c.white, c.line, 'text on a grey button');
        check(c.rose, c.ink, 'rose on the page');
        check(c.rose, c.card, 'rose on a card', 3.5);
      }
  assert.deepEqual([...new Set(bad)], []);
});

test('global.css starts with the default theme', () => {
  const css = fs.readFileSync('global.css', 'utf8');
  const { vars } = paint(DEFAULT_LOOK);
  for (const [k, v] of Object.entries(vars)) assert.ok(css.includes(`${k}: ${v};`), k);
  const used = [...fs.readFileSync('tailwind.config.js', 'utf8').matchAll(/v\('([\w-]+)'\)/g)].map((m) => `--${m[1]}`);
  assert.deepEqual([...new Set(used)].sort(), Object.keys(vars).sort());
});

test('odd saved looks fall back', () => {
  assert.deepEqual(readLook(null), DEFAULT_LOOK);
  assert.deepEqual(readLook({ theme: 'neon', accent: 'blue', motion: false }), { ...DEFAULT_LOOK, accent: 'blue', motion: false });
  assert.equal(mix('#000000', '#FFFFFF', 0.5), '#808080');
});

test('tabs can be moved and hidden, but Train stays and the start tab is visible', () => {
  assert.deepEqual(shownOf(tabsOf()), ['index', 'coach', 'drills', 'train', 'progress']);
  assert.deepEqual(shownOf(tabsOf(moved(tabsOf(), 'progress', -1))), ['index', 'coach', 'drills', 'progress', 'train']);
  assert.equal(moved(tabsOf(), 'index', -1).order[0], 'index');
  assert.ok(shownOf(tabsOf(toggled(tabsOf(), 'train'))).includes('train'));
  const noHome = tabsOf(toggled(tabsOf(), 'index'));
  assert.equal(startTab(noHome, 'index'), 'coach');
  assert.equal(startTab(noHome), 'coach');
  assert.equal(startTab(tabsOf(), 'progress'), 'progress');
  assert.equal(startTab(tabsOf()), 'index');
  assert.deepEqual(tabsOf(toggled(noHome, 'index')), tabsOf());
});

test('cards from a newer version show up, removed ones disappear', () => {
  assert.deepEqual(arrange(['a', 'b', 'c'], { order: ['c', 'gone', 'c', 'a'], hidden: ['a', 'gone'] }), [
    { id: 'c', shown: true },
    { id: 'a', shown: false },
    { id: 'b', shown: true },
  ]);
  assert.equal(shownOf(cardsOf()).length, 11);
});

test('rest times follow the player, odd values do not count', () => {
  const block = { drillId: 'x', sets: 2, workSeconds: 30, role: 'main' };
  const plan = { blocks: [{ ...block, restSeconds: 20 }, { ...block, restSeconds: 0 }] } as unknown as SessionPlan;
  const rests = (by: number) => paced(plan, by).blocks.map((b) => b.restSeconds);
  assert.deepEqual([rests(0.5), rests(1.5), rests(1)], [[10, 0], [30, 0], [20, 0]]);
  assert.deepEqual(readPace({ prep: -5, rest: 100, next: 20 }), { prep: 5, rest: 1, next: 20 });
});

test('the week runs from Monday to Sunday', () => {
  const week = weekOf([{ date: '2026-12-14' }, { date: '2026-12-16' }, { date: '2026-12-13' }], '2026-12-16');
  assert.deepEqual([week[0].date, week[6].date], ['2026-12-14', '2026-12-20']);
  assert.equal(week.filter((d) => d.trained).length, 2);
  assert.equal(week.find((d) => d.today)?.date, '2026-12-16');
  assert.equal(weekOf([], '2026-12-20')[0].date, '2026-12-14');
  assert.deepEqual([readGoal(9), readGoal(5), readGoal('2')], [3, 5, 3]);
});

test('profiles: the first player keeps the old storage, others get their own', () => {
  assert.deepEqual(readProfiles(null), { active: MAIN, list: [{ id: MAIN, me: EMPTY_CARD }] });
  assert.equal(scopedKey('k.v1', MAIN), 'k.v1');
  assert.equal(scopedKey('k.v1', 'player-2'), 'k.v1.player-2');
  const p = readProfiles({ active: 'nobody', list: [{ id: 'a', me: { name: '  Sam  ', number: 7 } }, { id: 'a' }, { id: 'bad id!' }, null, { id: 'b', uid: 'u1' }] });
  assert.deepEqual([p.active, p.list.map((x) => x.id), p.list[0].me.name, p.list[1].uid], ['a', ['a', 'b'], 'Sam', 'u1']);
  assert.equal(nameOf(p.list[1], p.list), 'Player 2');
  assert.notEqual(freshCard(p.list).avatar, p.list[0].me.avatar);
  assert.deepEqual(readCard({ name: 'x'.repeat(99), number: 120, position: 'goalie', color: 'url(x)' }), { ...EMPTY_CARD, name: 'x'.repeat(24) });
});

test('accounts never mix two players', () => {
  const list = [{ id: 'a', me: EMPTY_CARD, uid: 'u1' }, { id: 'b', me: EMPTY_CARD }];
  assert.deepEqual(accountHome({ active: 'b', list }, 'u1'), { profile: 'a' });
  assert.deepEqual(accountHome({ active: 'b', list }, 'u2'), { link: 'b' });
  assert.deepEqual(accountHome({ active: 'a', list }, 'u2'), { create: true });
});

test('the Android app passes look and player to the pages it shows', () => {
  const look = { ...DEFAULT_LOOK, theme: 'light' as const };
  const profiles = { active: 'b', list: [{ id: 'a', me: EMPTY_CARD }, { id: 'b', me: EMPTY_CARD }] };
  assert.deepEqual(readHost(`?embed=1${hostParams(look, profiles)}`), { look, players: ['b', 'a'] });
  assert.deepEqual(readHost(hostParams(look, profiles)), {});
  assert.deepEqual(readHost('?embed=1&look={bad&player='), {});
});

test('a player card keeps the exact position and its group together', () => {
  const card = readCard({ name: 'Sam', role: 'goalkeeper', position: 'attacker' });
  assert.equal(card.role, 'goalkeeper');
  assert.equal(card.position, 'defender');
  assert.equal(readCard({ role: 'libero', position: 'midfielder' }).role, undefined);
  assert.equal(readCard({ position: 'midfielder' }).position, 'midfielder');
});
