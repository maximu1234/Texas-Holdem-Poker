declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function readFileSync(path: string): Uint8Array;
  export function readdirSync(path: string): string[];
  export function statSync(path: string): { isDirectory(): boolean; size: number };
  export function lstatSync(path: string): { isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean; size: number };
  export function fstatSync(fd: number): { isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean; size: number };
  export function realpathSync(path: string): string;
  export function symlinkSync(target: string, path: string): void;
  export const constants: { O_RDONLY: number; O_NOFOLLOW: number };
  export function openSync(path: string, flags: string | number): number;
  export function closeSync(fd: number): void;
  export function readSync(
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number,
  ): number;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function mkdtempSync(prefix: string): string;
  export function cpSync(src: string, dest: string, options?: { recursive?: boolean }): void;
  export function writeFileSync(path: string, data: Uint8Array | string): void;
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}
