import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runScan } from '../src/index.js';
import type { DiffDutyConfig } from '../src/config.js';

function repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diffduty-'));
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Human']);
  git(dir, ['config', 'user.email', 'human@example.com']);
  write(dir, 'README.md', 'initial\n');
  commit(dir, 'initial');
  return dir;
}
function git(cwd: string, args: string[]): string { return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim(); }
function write(cwd: string, file: string, content: string): void { fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true }); fs.writeFileSync(path.join(cwd, file), content); }
function commit(cwd: string, msg: string): void { git(cwd, ['add', '.']); git(cwd, ['commit', '-m', msg]); }
function event(cwd: string, labels: string[] = [], body = '', title = 'change'): string { const file = path.join(cwd, 'event.json'); fs.writeFileSync(file, JSON.stringify({ pull_request: { title, body, labels: labels.map((name) => ({ name })), user: { login: 'human' } } })); return file; }

const config: DiffDutyConfig = {
  mode: 'warn',
  rules: [
    { name: 'migration safety', severity: 'error', when: { files: ['db/migrations/**'] }, require: { any_of: [{ files: ['tests/migrations/**'] }, { labels: ['migration-reviewed'] }] } },
    { name: 'api checklist', severity: 'warning', when: { files: ['openapi/**'] }, require: { all_of: [{ files: ['CHANGELOG.md'] }, { checklist: ['Rollback path described'] }] } }
  ]
};

describe('diffduty', () => {
  it('reports when a rule matches a changed file', async () => {
    const cwd = repo();
    const base = git(cwd, ['rev-parse', 'HEAD']);
    write(cwd, 'db/migrations/001.sql', 'select 1;\n');
    commit(cwd, 'migration');
    const result = await runScan({ base, head: 'HEAD', cwd, eventPath: event(cwd), configOverrides: config });
    expect(result.findings).toHaveLength(1);
  });

  it('accepts a required file alternative', async () => {
    const cwd = repo();
    const base = git(cwd, ['rev-parse', 'HEAD']);
    write(cwd, 'db/migrations/001.sql', 'select 1;\n');
    write(cwd, 'tests/migrations/001.test.ts', 'test("migration", () => {});\n');
    commit(cwd, 'migration test');
    const result = await runScan({ base, head: 'HEAD', cwd, eventPath: event(cwd), configOverrides: config });
    expect(result.findings).toHaveLength(0);
  });

  it('accepts a required label alternative', async () => {
    const cwd = repo();
    const base = git(cwd, ['rev-parse', 'HEAD']);
    write(cwd, 'db/migrations/001.sql', 'select 1;\n');
    commit(cwd, 'migration');
    const result = await runScan({ base, head: 'HEAD', cwd, eventPath: event(cwd, ['migration-reviewed']), configOverrides: config });
    expect(result.findings).toHaveLength(0);
  });

  it('enforces all_of semantics and renders clear markdown', async () => {
    const cwd = repo();
    const base = git(cwd, ['rev-parse', 'HEAD']);
    write(cwd, 'openapi/customer.yaml', 'openapi: 3\n');
    write(cwd, 'CHANGELOG.md', '- api\n');
    commit(cwd, 'api');
    const result = await runScan({ base, head: 'HEAD', cwd, eventPath: event(cwd, [], ''), configOverrides: config });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.message).toContain('api checklist');
  });
});
