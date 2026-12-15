import eslint from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/build/**",
      "**/.react-router/**",
      "coverage/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["web/**/*.{ts,tsx}"], ...reactHooks.configs.flat.recommended },
  // The agent reaches tools only through the toolbox, which it wraps in a
  // LimitedToolBox. A raw tool would skip the limits and the tool log.
  {
    files: ["src/**/*.ts"],
    ignores: ["src/agent/tools/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "/tools/(?!toolbox\\.js$)",
              message:
                "Import tools only through tools/toolbox.js, wrapped in a LimitedToolBox.",
            },
          ],
        },
      ],
    },
  },
);
