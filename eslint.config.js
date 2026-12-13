import js from "@eslint/js";
import globals from "globals";
import security from "eslint-plugin-security";

export default [
  {
    ignores: [
      "node_modules/**",
      ".wrangler/**",
      "coverage/**",
      "dist/**",
      "site/**",
      ".venv*/**",
      "public/vendor/**",
    ],
  },
  js.configs.recommended,
  security.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.serviceworker,
        HTMLRewriter: "readonly",
      },
    },
    rules: {
      "no-unexpected-multiline": "error",
      "no-useless-assignment": "error",
      "preserve-caught-error": "error",
      "no-useless-escape": "error",
      "no-constant-binary-expression": "error",
      "no-duplicate-imports": "error",
      "no-promise-executor-return": "error",
      "no-template-curly-in-string": "error",
      "require-atomic-updates": "error",
    },
  },
];
