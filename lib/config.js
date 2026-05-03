import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
export const TOOL_NAME = 'diffduty';
export const VERSION = '0.1.2';
export const DEFAULT_CONFIG_PATH = '.github/diffduty.yml';
const ConfigSchema = z.object({
    mode: z.enum(['warn', 'fail']).default('warn'),
    rules: z.array(z.any()).default([])
});
export function loadConfig(configPath = DEFAULT_CONFIG_PATH, cwd = process.cwd(), overrides = {}) {
    const resolved = path.resolve(cwd, configPath);
    let raw = {};
    if (fs.existsSync(resolved))
        raw = parse(fs.readFileSync(resolved, 'utf8')) ?? {};
    const parsed = ConfigSchema.parse({ ...raw, ...compact(overrides) });
    return { mode: parsed.mode, rules: parsed.rules.map(normalizeRule) };
}
function normalizeRule(value) {
    const when = {};
    const files = strings(value?.when?.files);
    const labels = strings(value?.when?.labels);
    const titleMatches = strings(value?.when?.title_matches);
    if (files)
        when.files = files;
    if (labels)
        when.labels = labels;
    if (titleMatches)
        when.title_matches = titleMatches;
    return {
        name: String(value?.name ?? 'unnamed rule'),
        severity: ['info', 'warning', 'error'].includes(value?.severity) ? value.severity : 'error',
        when,
        require: normalizeRequirement(value?.require ?? {})
    };
}
function normalizeRequirement(value) {
    const requirement = {};
    const files = strings(value?.files);
    const labels = strings(value?.labels);
    const checklist = strings(value?.checklist);
    if (files)
        requirement.files = files;
    if (labels)
        requirement.labels = labels;
    if (checklist)
        requirement.checklist = checklist;
    if (Array.isArray(value?.any_of))
        requirement.any_of = value.any_of.map(normalizeRequirement);
    if (Array.isArray(value?.all_of))
        requirement.all_of = value.all_of.map(normalizeRequirement);
    return requirement;
}
function strings(value) {
    if (!Array.isArray(value))
        return undefined;
    return value.map((item) => String(item)).filter(Boolean);
}
function compact(value) {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}
//# sourceMappingURL=config.js.map