import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // xterm.js loads with the Terminal (apps/lazy.tsx), vim and nano included. As a chunk of its own it stays
          // cached across releases of the Terminal's code.
          groups: [{ name: "xterm", test: /[\\/]node_modules[\\/]@xterm[\\/]/ }],
        },
      },
    },
  },
});
