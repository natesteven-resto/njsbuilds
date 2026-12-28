// Lets `node --test` run the money engine's TypeScript directly: the app's
// source uses extensionless relative imports (resolved by Next.js), which
// Node's own resolver does not try. Usage:
//   node --import ./scripts/money-ts-resolve.mjs --test scripts/money-engine.test.ts
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL) {
      const candidate = new URL(specifier + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context)
    }
    return nextResolve(specifier, context)
  },
})
