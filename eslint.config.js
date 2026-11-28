import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // conductor/ holds plans and throwaway proving-test scripts, not plugin code.
  { ignores: ['node_modules/**', 'conductor/**', '.claude/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
);
