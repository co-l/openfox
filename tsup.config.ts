import { defineConfig } from 'tsup'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'))

/**
 * Distribution identity baked into the build so the running CLI knows which
 * npm package and repository it updates from. A fork only edits its own
 * package.json → openfoxDistribution; no fork-specific value lives in src/.
 */
const distribution = pkg.openfoxDistribution ?? {
  package: pkg.name,
  repository: 'co-l/openfox',
  branches: { stable: 'main', preRelease: 'pre-release', dev: 'develop' },
}

export default defineConfig({
  define: {
    'process.env.VERSION': JSON.stringify(pkg.version),
    'process.env.OPENFOX_DISTRIBUTION': JSON.stringify(JSON.stringify(distribution)),
  },
  entry: {
    'cli/index': 'src/cli/index.ts',
    'cli/dev': 'src/cli/dev.ts',
    'server/index': 'src/server/index.ts',
    'shared/index': 'src/shared/index.ts',
    'provider/index': 'src/provider/index.ts',
    'plugin/index': 'src/plugin/index.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  external: ['better-sqlite3', 'vscode-jsonrpc', 'vscode-languageserver-protocol', 'ws', 'node-pty', 'undici'],
  noExternal: ['@clack/prompts', '@clack/core', 'sisteransi'],
})
