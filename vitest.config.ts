import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, '.'), 'server-only': path.resolve(import.meta.dirname, 'tests/server-only-stub.ts') } },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000, hookTimeout: 120000, pool: 'forks', setupFiles: ['tests/setup-env.ts'] },
})
