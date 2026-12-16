import { describe, expect, it } from "vitest";
import { SHELL_CACHE, shellScript } from "../../src/offline/shell.js";

interface CacheRequest {
  url: string;
}

function installCache(origin: string) {
  const buckets = new Map<string, Map<string, string>>();
  const caches = {
    async open(name: string) {
      let bucket = buckets.get(name);
      if (!bucket) {
        bucket = new Map();
        buckets.set(name, bucket);
      }
      return {
        async addAll(urls: string[]) {
          for (const url of urls) bucket!.set(new URL(url, `${origin}/sw.js`).href, "cached");
        },
        async keys(): Promise<CacheRequest[]> {
          return [...bucket!.keys()].map((url) => ({ url }));
        },
        async delete(request: CacheRequest) {
          bucket!.delete(request.url);
        },
        async match(request: CacheRequest | string) {
          const href = typeof request === "string" ? new URL(request, `${origin}/sw.js`).href : request.url;
          return bucket!.has(href) ? { url: href, body: bucket!.get(href) } : undefined;
        },
      };
    },
    async keys() {
      return [...buckets.keys()];
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
    async match(request: CacheRequest | string) {
      const href = typeof request === "string" ? new URL(request, `${origin}/sw.js`).href : request.url;
      for (const bucket of buckets.values()) {
        if (bucket.has(href)) return { url: href, body: bucket.get(href) };
      }
      return undefined;
    },
  };
  return { buckets, caches };
}

async function boot(script: string, caches: ReturnType<typeof installCache>["caches"], storage: { data: Record<string, string> }) {
  const listeners = new Map<string, (event: Record<string, unknown>) => void>();
  const self = {
    addEventListener(type: string, fn: (event: Record<string, unknown>) => void) {
      listeners.set(type, fn);
    },
    skipWaiting() {},
    clients: { claim: async () => {} },
    location: { origin: "http://127.0.0.1:4173" },
  };
  const run = new Function("self", "caches", "Response", "URL", "fetch", "localStorage", script);
  run(self, caches, { error: () => ({ error: true }) }, URL, async () => {
    throw new Error("offline");
  }, storage);
  async function emit(type: string, event: Record<string, unknown>) {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)?.({
      ...event,
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      },
    });
    await Promise.all(pending);
  }
  return { emit };
}

describe("офлайн-оболочка", () => {
  it("кэширует собранные файлы и не трогает localStorage при обновлении кэша", async () => {
    const first = shellScript(["./index.html", "./assets/old.js"]);
    const second = shellScript(["./index.html", "./assets/new.js"]);
    expect(first).not.toMatch(/localStorage|indexedDB|poker-academy/i);
    expect(second).toContain(SHELL_CACHE);
    const storage = { data: { "poker-academy.v1.player-model": "{\"kept\":true}" } };
    const { buckets, caches } = installCache("http://127.0.0.1:4173");
    buckets.set("academy-shell-previous", new Map([["http://127.0.0.1:4173/legacy.js", "old-cache"]]));
    const started = await boot(first, caches, storage);
    await started.emit("install", {});
    await started.emit("activate", {});
    expect(buckets.has("academy-shell-previous")).toBe(false);
    expect(buckets.get(SHELL_CACHE)?.has("http://127.0.0.1:4173/assets/old.js")).toBe(true);

    const updated = await boot(second, caches, storage);
    await updated.emit("install", {});
    await updated.emit("activate", {});
    const current = buckets.get(SHELL_CACHE);
    expect(current?.has("http://127.0.0.1:4173/assets/old.js")).toBe(false);
    expect(current?.has("http://127.0.0.1:4173/assets/new.js")).toBe(true);
    expect(current?.has("http://127.0.0.1:4173/index.html")).toBe(true);
    expect(storage.data["poker-academy.v1.player-model"]).toBe("{\"kept\":true}");
  });

  it("при обрыве сети отдаёт сохранённый index.html", async () => {
    const { caches } = installCache("http://127.0.0.1:4173");
    const started = await boot(shellScript(["./index.html"]), caches, { data: {} });
    await started.emit("install", {});
    let served: Promise<unknown> | undefined;
    await started.emit("fetch", {
      request: { method: "GET", url: "http://127.0.0.1:4173/", mode: "navigate" },
      respondWith(result: Promise<unknown>) {
        served = result;
      },
    });
    const body = await served;
    expect(body).toMatchObject({ url: "http://127.0.0.1:4173/index.html" });
  });
});
