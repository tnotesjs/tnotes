import { defineConfig } from 'tsup'

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['esm'],
    dts: true,
    splitting: true,
    clean: true,
    external: ['vue', '@tnotesjs/ui']
  },
  {
    entry: { cli: 'src/bin.ts' },
    format: ['esm'],
    dts: false,
    banner: { js: '#!/usr/bin/env node' },
    external: ['vue', '@tnotesjs/ui']
  }
])
