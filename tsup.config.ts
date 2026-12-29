import { defineConfig } from 'tsup'

const isDev = process.env.NODE_ENV === 'development'

export default defineConfig({
  entry: {
    main: 'electron/main.ts',
    preload: 'electron/preload.ts',
  },
  outDir: 'dist-electron',
  format: ['cjs'],
  platform: 'node',
  target: 'node22',
  external: ['electron'],
  outExtension: () => ({ js: '.cjs' }),
  sourcemap: isDev,
  clean: true,
})
