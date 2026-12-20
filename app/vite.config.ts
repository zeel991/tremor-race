import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  define: { "process.env": {}, global: "globalThis" },
  resolve: { alias: { buffer: "buffer/" } },
  optimizeDeps: {
    include: [
      "buffer", "react", "react-dom/client", "@coral-xyz/anchor", "@solana/web3.js",
      "@solana/wallet-adapter-react", "@solana/wallet-adapter-base",
    ],
  },
  server: { port: 5173, host: "127.0.0.1" },
  build: { outDir: "dist", emptyOutDir: true },
});
