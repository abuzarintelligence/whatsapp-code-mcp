import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildConfig } from '../src/config.js';
import { createServer } from '../src/server.js';

function setupWorkspace() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-mcp-ci-'));
  const cfg = buildConfig([]);
  cfg.whisper.enabled = false;
  cfg.workspace.initial = tmp;
  cfg.stateDir = path.join(tmp, '.state');
  const hub = createServer(cfg);
  const mcp = hub.runtimes.get('default').mcp;
  const call = (name, args = {}) =>
    mcp.tools.get(name).handler(args, { signal: new AbortController().signal, progress: () => {} });
  const cleanup = () => {
    hub.cleanup();
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  return { tmp, call, cleanup };
}

test('write_file supports create, overwrite, and progressive append', async () => {
  const { tmp, call, cleanup } = setupWorkspace();
  try {
    const r1 = await call('write_file', { path: 'app.js', content: 'const a = 1;', mode: 'create' });
    assert.match(r1, /Created app\.js/);

    await assert.rejects(
      () => call('write_file', { path: 'app.js', content: 'const a = 2;', mode: 'create' }),
      /already exists/,
    );

    const r2 = await call('write_file', { path: 'app.js', content: 'const b = 2;', mode: 'append' });
    assert.match(r2, /Appended to app\.js/);
    assert.equal(fs.readFileSync(path.join(tmp, 'app.js'), 'utf8'), 'const a = 1;\nconst b = 2;');
  } finally {
    cleanup();
  }
});

test('read_file supports info, outline, head_tail, negative offset, and char cap', async () => {
  const { call, cleanup } = setupWorkspace();
  try {
    const lines = [
      'export function alpha() {',
      '  return 1;',
      '}',
      ...Array.from({ length: 40 }, (_, i) => `const v${i} = ${i};`),
      'export function omega() {',
      '  return 99;',
      '}',
    ];
    await call('write_file', { path: 'big.js', content: lines.join('\n') });

    const info = await call('read_file', { path: 'big.js', mode: 'info' });
    assert.match(info, /46 lines/);

    const outline = await call('read_file', { path: 'big.js', mode: 'outline' });
    assert.match(outline, /export function alpha/);
    assert.match(outline, /export function omega/);

    const tail = await call('read_file', { path: 'big.js', offset: -3 });
    assert.match(tail, /lines 44-46/);
    assert.match(tail, /return 99;/);

    const ht = await call('read_file', { path: 'big.js', mode: 'head_tail', limit: 6 });
    assert.match(ht, /lines omitted/);

    const capped = await call('read_file', { path: 'big.js', max_chars: 500 });
    assert.match(capped, /capped at 500 chars/);
  } finally {
    cleanup();
  }
});

test('edit_file supports CRLF-aware atomic multi-edit and stale-read protection', async () => {
  const { tmp, call, cleanup } = setupWorkspace();
  try {
    const file = path.join(tmp, 'win.js');
    fs.writeFileSync(file, 'function one() {\r\n  return 1;\r\n}\r\nfunction two() {\r\n  return 2;\r\n}\r\n');
    await call('read_file', { path: 'win.js' });

    const res = await call('edit_file', {
      path: 'win.js',
      edits: [
        { old_string: 'function one() {\n  return 1;\n}', new_string: 'function one() {\n  return 10;\n}' },
        { old_string: 'return 2;', new_string: 'return 20;', expected_replacements: 1 },
      ],
    });
    assert.match(res, /2 replacements/);
    const updated = fs.readFileSync(file, 'utf8');
    assert.ok(updated.includes('return 10;\r\n'));
    assert.ok(updated.includes('return 20;\r\n'));

    // External modification triggers stale-read guard unless force=true
    fs.writeFileSync(file, updated + '// external edit\r\n');
    await assert.rejects(
      () => call('edit_file', { path: 'win.js', old_string: 'return 20;', new_string: 'return 30;' }),
      /modified on disk/,
    );
    const forced = await call('edit_file', { path: 'win.js', old_string: 'return 20;', new_string: 'return 30;', force: true });
    assert.match(forced, /1 replacement/);
  } finally {
    cleanup();
  }
});

test('grep_search and search_files support literal search and pagination', async () => {
  const { call, cleanup } = setupWorkspace();
  try {
    await call('write_file', { path: 'src/a.js', content: 'const price = "$10.00";\nconst price2 = "$20.00";\n' });
    await call('write_file', { path: 'src/b.js', content: 'const price3 = "$30.00";\n' });

    const g1 = await call('grep_search', { pattern: '$10.00', literal: true });
    assert.match(g1, /a\.js:1:/);

    const gPage1 = await call('grep_search', { pattern: 'price', limit: 1, offset: 0 });
    assert.match(gPage1, /use offset=1/);

    const fPage1 = await call('search_files', { pattern: '**/*.js', limit: 1, offset: 0 });
    assert.match(fPage1, /use offset=1/);
  } finally {
    cleanup();
  }
});
