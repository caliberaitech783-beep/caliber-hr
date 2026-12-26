/* What the screens read of person-form-fields.mjs: the four skills and how a written word is read as one. */
export const SKILL_TYPES: readonly string[];
/** Highly Skilled, Skilled, Semi-skilled or Unskilled, as a workbook may write it; '' when the word is not one of the four. */
export function skillOf(value: unknown): string;
