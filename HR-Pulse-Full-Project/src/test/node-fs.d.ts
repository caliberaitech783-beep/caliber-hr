/* Tests that read a stylesheet from disk (vitest gives '' for a .css import). The project has no @types/node. */
declare module 'node:fs'{export function readFileSync(path:string,encoding:'utf8'):string;}
