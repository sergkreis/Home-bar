import { defineConfig } from "vitest/config";

export default defineConfig({
  // Metro allows deep icon imports; Vite enforces Lucide's export map.
  resolve: { alias: { "lucide-react-native/dist/cjs/icons": "lucide-react-native/icons" } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    globals: false,
  },
});
