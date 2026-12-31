/* What the screens read of person-form-fields.mjs: the four skills and how a written word is read as one. */
export const SKILL_TYPES: readonly string[];
/** Highly Skilled, Skilled, Semi-skilled or Unskilled, as a workbook may write it; '' when the word is not one of the four. */
export function skillOf(value: unknown): string;
/** What is wrong with one typed box, in words; '' when it can be kept. */
export function fieldProblem(field: string, value: unknown, today?: string): string;
/** What is wrong between two boxes: {the box named wrong: words}. */
export function pairProblems(values: Record<string, string>): Record<string, string>;
export const PAIRED_FIELDS: Readonly<Record<string, string>>;
export const DUPLICATE_FIELDS: Readonly<Record<string, 'stop' | 'warn'>>;
export function aadhaarValid(value: unknown): boolean;

export function placeholder(value: unknown): boolean;
export const JOINING_REFERENCE_TYPES: readonly string[];
export function hasReferenceType(value: unknown): boolean;
export const LOCKED_FIELDS: readonly string[];
export function joiningProblem(joiningDate: string, dob: string): string;
