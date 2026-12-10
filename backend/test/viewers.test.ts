import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Viewers } from '../src/viewers.ts';

test('adds nicknames to legacy viewers without backfilling or renumbering', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'danmaku-viewers-'));
  const path = join(directory, 'viewers.sqlite');
  const database = new DatabaseSync(path);
  t.after(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });
  database.exec(`
    CREATE TABLE viewers (number INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE) STRICT;
    INSERT INTO viewers (number, uid) VALUES (7, 'legacy'), (12, 'untouched');
  `);

  const viewers = new Viewers(path);
  try {
    assert.equal(database.prepare('SELECT nickname FROM viewers WHERE uid = ?').get('legacy')?.nickname, null);
    assert.equal(viewers.numberFor('legacy', '老观众的新昵称'), 7);
    assert.equal(viewers.numberFor('new', '新观众'), 13);
    const rows = database.prepare('SELECT number, uid, nickname FROM viewers ORDER BY number').all();
    assert.deepEqual(rows.map(row => ({ ...row })), [
      { number: 7, uid: 'legacy', nickname: '老观众的新昵称' },
      { number: 12, uid: 'untouched', nickname: null },
      { number: 13, uid: 'new', nickname: '新观众' },
    ]);
  } finally {
    viewers.close();
  }

  const reopened = new Viewers(path);
  try {
    assert.equal(reopened.lookup('legacy'), 7);
    assert.equal(database.prepare('SELECT nickname FROM viewers WHERE uid = ?').get('legacy')?.nickname, '老观众的新昵称');
  } finally {
    reopened.close();
  }
});

test('stores and updates nicknames by UID while keeping VIP numbers stable', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'danmaku-viewers-'));
  const path = join(directory, 'viewers.sqlite');
  const viewers = new Viewers(path);
  const database = new DatabaseSync(path, { readOnly: true });
  t.after(() => {
    database.close();
    viewers.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const nickname = "小明'); DROP TABLE viewers; -- 🌟";
  assert.equal(viewers.numberFor('90071992547409931', nickname), 1);
  assert.equal(viewers.numberFor('another', nickname), 2);
  assert.equal(database.prepare('SELECT nickname FROM viewers WHERE number = 1').get()?.nickname, nickname);
  assert.equal(viewers.numberFor('90071992547409931', '小明的新昵称'), 1);
  assert.equal(database.prepare('SELECT nickname FROM viewers WHERE number = 1').get()?.nickname, '小明的新昵称');
  assert.equal(database.prepare('SELECT nickname FROM viewers WHERE number = 2').get()?.nickname, nickname);
  assert.equal(viewers.numberFor('third', '第三位'), 3);
});
