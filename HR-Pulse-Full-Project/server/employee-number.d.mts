/** The number of an Employee ID: CMPL123, CMLL123, "CMLL 0123" and 123 are one person; '' when it is not a number. */
export function employeeNumber(value:unknown):string;
/** Two names of one person: the same words, or the same first name with one more word in common. */
export function samePerson(a:unknown,b:unknown):boolean;
