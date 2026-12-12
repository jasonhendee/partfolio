import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// Dialog.jsx gives every dialog its width and its phone sheet, so nothing else may open one directly.
test('every dialog opens through Dialog.jsx', () => {
  const dir = new URL('../app/src/', import.meta.url);
  const direct = /\b(Modal|Drawer)\b[^;]*from '@mantine\/core'|<(Modal|Drawer)\b|modals\.open(ConfirmModal|ContextModal)?\(/;
  const offenders = readdirSync(dir)
    .filter((f) => /\.jsx?$/.test(f) && f !== 'Dialog.jsx')
    .filter((f) => direct.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(offenders, []);
});
