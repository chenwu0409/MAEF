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
      // A name that starts with an underscore says that the value is not
      // used on purpose, for example the argument of a method of a stand-in
      // that has to match a signature.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
);
