/** Parsed TOML and JSON values: type guards for them, and the TOML parser. */

/**
 * Tells a table (object) apart from arrays and scalars.
 * @param value Any parsed TOML or JSON value.
 * @returns Whether `value` is a table.
 */
export function isTable(value: unknown): value is Record<string, unknown> {
  // noqa: MNT304 -- the skill imports nothing outside its own folder
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Tells an array of strings apart from other parsed values (TOML config, JSON records or options).
 * @param value Any parsed TOML or JSON value.
 * @returns Whether `value` is an array whose items are all strings.
 */
export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

/**
 * Tells a list of string pairs apart from other parsed values (JSON options or stdin).
 * @param value Any parsed JSON value.
 * @returns Whether `value` is an array of two-string arrays.
 */
export function isStringPairs(value: unknown): value is [string, string][] {
  return Array.isArray(value) && value.every(item => isStringList(item) && item.length === 2);
}

/**
 * Parses TOML text with Bun's parser.
 * @param text TOML source.
 * @returns The top-level table.
 * @throws {SyntaxError} With Bun's message when the text is not valid TOML.
 */
export function parseToml(text: string): Record<string, unknown> {
  const parsed: unknown = Bun.TOML.parse(text);
  if (!isTable(parsed)) {
    throw new SyntaxError("TOML document is not a table");
  }
  return parsed;
}
