import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // CodeMirror and its vim mode load with the first `vi` (apps/Terminal.tsx). As chunks of their own they stay
          // cached across releases of the editor's code, and each stays under the 500 kB warning.
          groups: [
            { name: "codemirror", test: /[\\/]node_modules[\\/](?:@codemirror|@lezer|codemirror)[\\/]/, priority: 2 },
            { name: "codemirror-vim", test: /[\\/]node_modules[\\/]@replit[\\/]codemirror-vim[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
});
