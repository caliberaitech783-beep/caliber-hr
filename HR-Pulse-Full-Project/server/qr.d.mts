export function qrMatrix(text: string, fixedMask?: number): {version: number; mask: number; modules: boolean[][]};
export function qrPath(modules: boolean[][]): string;
