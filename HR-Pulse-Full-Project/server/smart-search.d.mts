export function normalizeSearchText(value: unknown): string;
/** A test for one search, to use on many lines. */
export function smartMatcher(query: unknown): (...parts: unknown[]) => boolean;
export function matchesSmartSearch(query: unknown, ...parts: unknown[]): boolean;
export function smartSearchSql(expressions: string[], parameter: string): string;
