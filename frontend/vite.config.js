import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative paths: Streamlit serves the built page from a component folder, not from the site root.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 900 },
});
