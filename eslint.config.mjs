/**
 * WYRE-AI TypeScript connector ESLint baseline (flat config).
 *
 * Pilot copy for node-auvik; keep this file self-contained so it can be
 * lifted into a shared package later (recommended home:
 * `@wyre-ai/eslint-config` published from a dedicated WYRE-AI/eslint-config
 * repo to GitHub Packages; consumers would
 * `import wyre from '@wyre-ai/eslint-config/connectors'`).
 *
 * Required peer/devDependencies (pin in the consuming repo):
 *   - eslint (^10)  # bulk suppressions; ESLint 10 matches conduit fleet
 *   - typescript-eslint (^8)
 *   - @eslint/js (^10)
 *   - globals
 *   - @eslint-community/eslint-plugin-eslint-comments
 *   - typescript (already present; type-checked rules need it)
 *
 * Companion files (per repo, not shared):
 *   - eslint-suppressions.json (baseline; only NEW violations fail CI)
 *   - tsconfig.eslint.json (include the paths you lint for type-aware rules)
 *
 * Generate / prune suppressions:
 *   npm run lint:suppressions:baseline
 *   npm run lint:suppressions:prune
 */

import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import eslint from '@eslint/js';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const __dirname = dirname(fileURLToPath(import.meta.url));

const SWALLOWED_ERROR_MESSAGE =
  'Swallowed error. Rethrow it, log it with your logger then apply a typed fallback, or move intentional parse/fallback into a named helper. Do not leave an empty catch or .catch(() => {}).';

/**
 * Flag empty catch blocks and silent promise rejection handlers.
 * Mirrors the intent of WYRE-AI/conduit `conduit/no-swallowed-error`
 * (PR #3187) with connector-library fix guidance.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
const noSwallowedErrorRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow empty catch blocks and silent .catch(() => {}) / .catch(() => undefined) handlers',
    },
    schema: [],
    messages: {
      swallowed: SWALLOWED_ERROR_MESSAGE,
    },
  },
  create(context) {
    /**
     * @param {import('estree').Node} node
     */
    function isEmptyBlock(node) {
      return node.type === 'BlockStatement' && node.body.length === 0;
    }

    /**
     * @param {import('estree').Node | undefined | null} node
     */
    function isGlobalUndefined(node) {
      if (!node || node.type !== 'Identifier' || node.name !== 'undefined') {
        return false;
      }
      let scope = context.sourceCode.getScope(node);
      while (scope) {
        const variable = scope.set.get('undefined');
        if (variable) {
          return variable.defs.length === 0;
        }
        scope = scope.upper;
      }
      return true;
    }

    /**
     * @param {import('estree').Node | undefined | null} node
     */
    function isVoidZero(node) {
      return (
        !!node &&
        node.type === 'UnaryExpression' &&
        node.operator === 'void' &&
        node.argument.type === 'Literal' &&
        node.argument.value === 0
      );
    }

    /**
     * True for `() => {}`, `function () {}`, `() => undefined`, `() => void 0`,
     * `() => null`, and `() => { return; }` / `return undefined|null|void 0`.
     * @param {import('estree').Node | undefined | null} node
     */
    function isSilentHandler(node) {
      if (!node) return false;

      if (
        node.type !== 'ArrowFunctionExpression' &&
        node.type !== 'FunctionExpression'
      ) {
        return false;
      }

      const { body } = node;
      if (isEmptyBlock(body)) return true;

      if (node.type === 'ArrowFunctionExpression') {
        if (isGlobalUndefined(body)) return true;
        if (isVoidZero(body)) return true;
        if (body.type === 'Literal' && body.value === null) return true;
      }

      if (body.type === 'BlockStatement' && body.body.length === 1) {
        const only = body.body[0];
        if (only.type === 'ReturnStatement') {
          if (!only.argument) return true;
          if (isGlobalUndefined(only.argument)) return true;
          if (isVoidZero(only.argument)) return true;
          if (only.argument.type === 'Literal' && only.argument.value === null) {
            return true;
          }
        }
      }

      return false;
    }

    /**
     * @param {import('estree').MemberExpression} member
     */
    function isCatchProperty(member) {
      if (!member.computed) {
        return (
          member.property.type === 'Identifier' && member.property.name === 'catch'
        );
      }
      return member.property.type === 'Literal' && member.property.value === 'catch';
    }

    return {
      CatchClause(node) {
        if (isEmptyBlock(node.body)) {
          context.report({ node, messageId: 'swallowed' });
        }
      },
      CallExpression(node) {
        if (
          node.callee.type !== 'MemberExpression' ||
          !isCatchProperty(node.callee)
        ) {
          return;
        }
        const handler = node.arguments[0];
        if (isSilentHandler(handler)) {
          context.report({ node: handler, messageId: 'swallowed' });
        }
      },
    };
  },
};

/** @type {import('eslint').ESLint.Plugin} */
const wyrePlugin = {
  meta: {
    name: 'eslint-plugin-wyre-connectors',
    version: '0.1.0',
  },
  rules: {
    'no-swallowed-error': noSwallowedErrorRule,
  },
};

/**
 * Canonical connector baseline. Export named so a future shared package can
 * re-export this array without rewriting consumers.
 *
 * @type {import('eslint').Linter.Config[]}
 */
export const wyreConnectorEslintConfig = tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      'eslint.config.mjs',
      'eslint-suppressions.json',
      '**/*.cjs',
      // Build/test runner configs are outside the library surface.
      'tsup.config.ts',
      'vitest.config.ts',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        // Dedicated lint tsconfig so type-aware rules cover src + tests
        // without changing the emit tsconfig (src-only). Prefer
        // projectService in the shared package once every consumer has a
        // single lint tsconfig; pinned project is the portable pilot form.
        project: ['./tsconfig.eslint.json'],
        tsconfigRootDir: __dirname,
      },
      globals: {
        ...globals.node,
      },
    },
    plugins: {
      wyre: wyrePlugin,
      '@eslint-community/eslint-comments': eslintComments,
    },
    rules: {
      // Prefer explicit types or unknown + narrowing over any.
      '@typescript-eslint/no-explicit-any': 'error',

      // Floating promises must be awaited, returned, or voided with intent.
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          ignoreVoid: true,
          ignoreIIFE: false,
        },
      ],

      // Empty catch / silent .catch(() => {}): see SWALLOWED_ERROR_MESSAGE.
      'wyre/no-swallowed-error': 'error',

      // Every eslint-disable needs a reason so disables do not accumulate.
      '@eslint-community/eslint-comments/require-description': 'error',
      '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
      '@eslint-community/eslint-comments/disable-enable-pair': [
        'error',
        { allowWholeFile: true },
      ],

      // Libraries should not print; use thrown errors or caller-supplied loggers.
      'no-console': 'error',

      // Keep unused vars usable for intentional underscores without disabling.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
  // CLI / maintenance scripts may use console; library src may not.
  {
    files: ['scripts/**/*.{js,mjs,cjs,ts}'],
    rules: {
      'no-console': 'off',
    },
  },
  // Tests: allow console; mock Response/json helpers are often async for
  // fetch typing without an await. Still enforce swallowed-error / any /
  // floating promises so test code cannot hide the same defects as src.
  {
    files: [
      'tests/**/*.{ts,tsx}',
      '**/*.test.ts',
      '**/*.spec.ts',
      '**/__tests__/**/*.{ts,tsx}',
    ],
    rules: {
      'no-console': 'off',
      '@typescript-eslint/require-await': 'off',
    },
  },
);

export default wyreConnectorEslintConfig;
