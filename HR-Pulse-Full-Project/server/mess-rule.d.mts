export type MessUnit='day'|'month'|'none';
export const STARTING_MESS_MASTER:{sites:{site:string;company:string;plans:boolean;rules:Record<string,unknown>[]}[];plans:{id:string;t:MessUnit;r:number;label:string}[]};
export function accommodationValue(value:unknown):''|'Camp'|'NonCamp'|null;
export function accommodationLabel(value:unknown):''|'Camp'|'Non-Camp';
export function messSiteName(site:unknown):string;
export function messPlanValue(value:unknown,master?:unknown):string|null;
export function messPlanLabel(value:unknown,master?:unknown):string;
export function messFor(office?:Record<string,unknown>,master?:unknown):{messUnit:MessUnit;messAmount:number;messRule:string}|null;
