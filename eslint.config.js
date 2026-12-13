import js from "@eslint/js";
import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";
import globals from "globals";

// Only the player may reach the reveal module (Blueprint v0.3.1 §1, §4). Nobody may import package JSON statically.
export const REVEAL_RULE = {
  patterns: [
    { regex: "(^|/)reveal(/|$)", message: "Only src/player may import src/reveal (decision-lock boundary)." },
    {
      regex: "(^|/)packages/.*\\.json",
      message: "Packages are fetched/verified at run time, never imported.",
    },
  ],
};

export default tseslint.config(
  { ignores: ["dist", "node_modules", "packages", "private", "tools", "test-results", "playwright-report"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": hooks },
    rules: { ...hooks.configs.recommended.rules, "no-restricted-imports": ["error", REVEAL_RULE] },
  },
  {
    files: ["src/player/**", "src/reveal/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [REVEAL_RULE.patterns[1]] }] },
  },
  // three.js objects (materials, uniforms, attributes, cameras) are mutable by design and are mutated in frame and
  // layout callbacks; the React Compiler purity rules do not apply to them. Scene code only.
  {
    files: ["src/scene/**"],
    rules: { "react-hooks/immutability": "off", "react-hooks/refs": "off" },
  },
  { files: ["scripts/**/*.mjs"], languageOptions: { globals: globals.node } },
);
