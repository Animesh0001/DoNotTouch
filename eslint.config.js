import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/**", "test-results/**"] },
  js.configs.recommended,
  {
    files: ["js/**/*.js", "shared/**/*.js"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: { ...globals.browser } }
  },
  {
    files: ["js/env.js"],
    languageOptions: { sourceType: "script" }
  },
  {
    files: ["server/**/*.js", "scripts/**/*.mjs", "tests/**/*.js", "tests/**/*.mjs", "eslint.config.js"],
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: { ...globals.node } }
  },
  {
    files: ["tests/e2e/**"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  },
  {
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }]
    }
  }
];
