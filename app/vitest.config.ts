import path from 'node:path'
import { defineConfig } from 'vitest/config'

// Unit tests for the till's pure logic in src/lib. Kept apart from
// vite.config.ts so tests don't load the React/Tauri build plugins.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
