import crypto from 'node:crypto';
import picomatch from 'picomatch';
import { changedFiles, readEvent } from './git.js';
import { TOOL_NAME, VERSION, loadConfig, type DiffDutyConfig, type Requirement, type Rule } from './config.js';
import { createResult, type Finding, type Mode, type ScanResult } from './report.js';

export interface ScanOptions {
  base: string;
  head: string;
  cwd?: string;
  configPath?: string;
  configOverrides?: Partial<DiffDutyConfig>;
  mode?: Mode;
  eventPath?: string;
  modelPath?: string;
  since?: string;
  coverage?: string;
}

interface Context {
  files: string[];
  labels: Set<string>;
  title: string;
  body: string;
}

export async function runScan(options: ScanOptions): Promise<ScanResult> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(options.configPath, cwd, options.configOverrides);
  const mode = options.mode ?? config.mode;
  const event = readEvent(options.eventPath);
  const context: Context = {
    files: changedFiles(options.base, options.head, cwd),
    labels: new Set((event?.labels ?? []).map((label) => label.toLowerCase())),
    title: event?.title ?? '',
    body: event?.body ?? ''
  };
  const findings: Finding[] = [];

  for (const rule of config.rules) {
    if (!matchesRule(rule, context)) continue;
    const result = requirementSatisfied(rule.require, context);
    if (!result.satisfied) {
      findings.push({
        id: 'diffduty:' + stableHash(rule.name),
        severity: rule.severity,
        title: 'PR obligation not satisfied',
        message: 'Rule ' + rule.name + ' matched, but its obligations were not satisfied.',
        evidence: { rule: rule.name, missing: result.reason, summary: result.reason },
        recommendation: describeRequirement(rule.require)
      });
    }
  }

  return createResult({ tool: TOOL_NAME, version: VERSION, base: options.base, head: options.head, mode, findings });
}

function matchesRule(rule: Rule, context: Context): boolean {
  const checks: boolean[] = [];
  if (rule.when.files && rule.when.files.length > 0) checks.push(context.files.some((file) => matchesAny(file, rule.when.files ?? [])));
  if (rule.when.labels && rule.when.labels.length > 0) checks.push(rule.when.labels.some((label) => context.labels.has(label.toLowerCase())));
  if (rule.when.title_matches && rule.when.title_matches.length > 0) checks.push(rule.when.title_matches.some((pattern) => regex(pattern).test(context.title)));
  return checks.length > 0 && checks.every(Boolean);
}

function requirementSatisfied(requirement: Requirement, context: Context): { satisfied: boolean; reason: string } {
  const direct: Array<{ ok: boolean; reason: string }> = [];
  if (requirement.files && requirement.files.length > 0) direct.push({ ok: context.files.some((file) => matchesAny(file, requirement.files ?? [])), reason: 'one file matching ' + requirement.files.join(', ') });
  if (requirement.labels && requirement.labels.length > 0) direct.push({ ok: requirement.labels.some((label) => context.labels.has(label.toLowerCase())), reason: 'one label from ' + requirement.labels.join(', ') });
  if (requirement.checklist && requirement.checklist.length > 0) direct.push({ ok: requirement.checklist.every((text) => context.body.includes(text)), reason: 'checklist text: ' + requirement.checklist.join('; ') });
  if (requirement.any_of && requirement.any_of.length > 0) {
    const children = requirement.any_of.map((item) => requirementSatisfied(item, context));
    direct.push({ ok: children.some((child) => child.satisfied), reason: 'any of [' + children.map((child) => child.reason).join(' | ') + ']' });
  }
  if (requirement.all_of && requirement.all_of.length > 0) {
    const children = requirement.all_of.map((item) => requirementSatisfied(item, context));
    direct.push({ ok: children.every((child) => child.satisfied), reason: 'all of [' + children.map((child) => child.reason).join(' | ') + ']' });
  }
  if (direct.length === 0) return { satisfied: true, reason: 'no obligations configured' };
  const missing = direct.filter((item) => !item.ok).map((item) => item.reason);
  return { satisfied: missing.length === 0, reason: missing.join('; ') };
}

function describeRequirement(requirement: Requirement): string {
  const parts: string[] = [];
  if (requirement.files?.length) parts.push('change one of: ' + requirement.files.join(', '));
  if (requirement.labels?.length) parts.push('add one of: ' + requirement.labels.join(', '));
  if (requirement.checklist?.length) parts.push('include checklist text: ' + requirement.checklist.join('; '));
  if (requirement.any_of?.length) parts.push('satisfy any configured alternative');
  if (requirement.all_of?.length) parts.push('satisfy every configured requirement');
  return parts.length > 0 ? parts.join('; ') + '.' : 'No action required.';
}

function matchesAny(file: string, patterns: string[]): boolean {
  return patterns.length > 0 && picomatch(patterns, { dot: true })(file);
}

function regex(pattern: string): RegExp {
  try { return new RegExp(pattern, 'i'); } catch { return new RegExp(escapeRegExp(pattern), 'i'); }
}

function escapeRegExp(value: string): string {
  return value.replace(/[-/\^$*+?.()|[]{}]/g, '\$&');
}

function stableHash(value: string): string { return crypto.createHash('sha256').update(value).digest('hex').slice(0, 12); }
