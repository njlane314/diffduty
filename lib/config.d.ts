export declare const TOOL_NAME = "diffduty";
export declare const VERSION = "0.1.3";
export declare const DEFAULT_CONFIG_PATH = ".github/diffduty.yml";
export interface Requirement {
    files?: string[];
    labels?: string[];
    checklist?: string[];
    any_of?: Requirement[];
    all_of?: Requirement[];
}
export interface Rule {
    name: string;
    severity: 'info' | 'warning' | 'error';
    when: {
        files?: string[];
        labels?: string[];
        title_matches?: string[];
    };
    require: Requirement;
}
export interface DiffDutyConfig {
    mode: 'warn' | 'fail';
    rules: Rule[];
}
export declare function loadConfig(configPath?: string, cwd?: string, overrides?: Partial<DiffDutyConfig>): DiffDutyConfig;
