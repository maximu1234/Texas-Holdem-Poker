declare module "node:zlib" {
  export function inflateSync(buffer: Uint8Array): Uint8Array;
}

declare module "node:crypto" {
  export function createHash(algorithm: string): {
    update(data: Uint8Array): { digest(encoding: "hex"): string };
  };
}
