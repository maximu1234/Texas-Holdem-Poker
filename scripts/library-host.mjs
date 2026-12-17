import { createServer } from "vite";

const vite = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});
const host = await vite.ssrLoadModule("/src/strategy/postflop-library/host.ts");
const running = await host.listenLibraryHost({ port: 4737 });
console.log(running.url);

async function stop() {
  await running.close();
  await vite.close();
  process.exit(0);
}

process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
