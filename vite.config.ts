import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { shellScript } from "./src/offline/shell.js";

function academyOffline(): Plugin {
  return {
    name: "academy-offline",
    apply: "build",
    generateBundle(_options, bundle) {
      const assets = ["./index.html", ...Object.keys(bundle).map((file) => `./${file}`)];
      this.emitFile({ type: "asset", fileName: "sw.js", source: shellScript(assets) });
    },
  };
}

export default defineConfig({
  plugins: [react(), academyOffline()],
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
