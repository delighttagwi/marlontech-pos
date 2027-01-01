import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // Variables with these prefixes are readable in the browser. Never give a secret such a name.
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  test: { include: ['tests/**/*.test.ts'] },
})
