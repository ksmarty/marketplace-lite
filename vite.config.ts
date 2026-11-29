import { readFileSync } from "node:fs";
import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";

// The release workflow bumps package.json, so this is the version that shipped.
const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

const base = process.env.VITE_BASE || "/";
const mount = base.endsWith("/") ? base : base + "/";
const apiTarget = process.env.VITE_API || "http://127.0.0.1:8787";

// The client asks for `${BASE_URL}api/...`, which under a preview deployment is
// `/preview/<id>/api/...`. Express only knows `/api/...`, so the prefix has to
// come off on the way through.
const stripPreview = (path: string) => path.replace(/^\/preview\/[^/]+\/api/, "/api");
const stripMount = (path: string) => (mount === "/" ? path : path.replace(mount.replace(/\/$/, ""), ""));

const proxy: Record<string, ProxyOptions> = {
  "^/(?:preview/[^/]+/)?api": { target: apiTarget, changeOrigin: true, rewrite: stripPreview },
  [mount + "api"]: { target: apiTarget, changeOrigin: true, rewrite: stripMount },
};

// Serve the index at "/" too, so a plain request to the host port works even
// though every asset URL is base-prefixed.
const rootAlias = {
  name: "root-alias",
  configureServer(server: { middlewares: { use: (fn: unknown) => void } }) {
    if (mount === "/") return;
    server.middlewares.use((req: { url?: string }, _res: unknown, next: () => void) => {
      const url = req.url ?? "/";
      if (url === "/" || url === "/index.html") req.url = mount;
      else if (!url.startsWith(mount) && !url.includes("/api") && !url.startsWith("/@")) {
        req.url = mount + url.replace(/^\//, "");
      }
      next();
    });
  },
};

export default defineConfig({
  base,
  plugins: [react(), rootAlias],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    host: process.env.VITE_HOST || "0.0.0.0",
    port: Number(process.env.VITE_PORT || 5173),
    strictPort: true,
    proxy,
  },
  build: {
    outDir: "dist",
  },
});
