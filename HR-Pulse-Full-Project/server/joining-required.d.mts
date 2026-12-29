export const EMPLOYMENT_CATEGORIES: readonly string[];
export function requiredEmployeeDetail(label:string):boolean;
export function missingJoiningField(office?:Record<string,unknown>,options?:{workingHours?:boolean}):string|undefined;
export function siteProjectMismatch(office?:Record<string,unknown>):string;
export const BANK_PROOF: string;
export const BANK_PROOF_LABEL: string;
export function joiningFieldLabel(label:string):string;
