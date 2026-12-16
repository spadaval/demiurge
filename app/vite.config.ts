import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// A static, browser-only build: `bun run build` writes dist/, which any static
// host can serve. Routing uses the URL hash, so no server rewrites are needed.
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    // isomorphic-git uses the Node Buffer API even in its browser entry.
    // Supply it to that module alone, without changing the browser globals.
    {
      name: "git-buffer",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/isomorphic-git/index.js"))
          return `import { Buffer } from "buffer/";\n${code}`;
      },
    },
  ],
  resolve: {
    alias: { "~": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
