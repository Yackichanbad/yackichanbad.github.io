import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Relative paths let the same build run from any folder, such as GitHub Pages.
  base: './',
  plugins: [react()],
  // AudioWorklet modules must stay real files: inlined data: URLs are not accepted everywhere.
  build: { assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.ts'] },
})
