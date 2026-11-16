import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["**/dist/**", "**/node_modules/**", "build/**", ".maef/**"],
  },
  ...tseslint.configs.recommended,
  {
    files: ["packages/**/*.ts", "tests/**/*.ts", "scripts/**/*.mjs"],
    languageOptions: {
      parserOptions: {
        projectService: false,
      },
    },
    rules: {
      "no-console": "off",
    },
  },
);
