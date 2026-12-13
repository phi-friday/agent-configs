/**
 * Tool versions the skill runs, pinned here instead of in the repository config:
 * a repository-chosen version could break the skill's own runner (decision 23).
 * This is the only place they are written: the docs point here, and the dev dependency
 * the plugin's types come from follows OXLINT through `bun run sync:oxlint` (a test checks).
 */
export const PYTHON = { major: 3, minor: 15 } as const;

/** oxlint, run as `bunx --bun oxlint@<version>`; the plugin uses its JS plugin API. */
export const OXLINT = "1.97.0";
