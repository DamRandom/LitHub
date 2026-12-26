import { registerHooks } from 'node:module'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const SRC_ROOT = path.resolve(process.cwd(), 'src')
const TESTS_ROOT = path.resolve(process.cwd(), 'tests')
process.env.LITHUB_TEST_HARNESS = '1'

function isFile(p) {
  return existsSync(p) && statSync(p).isFile()
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    // Isolated test harness mocks (only active when running API integration tests)
    if (process.env.LITHUB_TEST_HARNESS === '1') {
      if (specifier === 'next/headers') {
        return {
          url: pathToFileURL(path.join(TESTS_ROOT, 'mocks', 'next-headers.ts')).href,
          shortCircuit: true,
        }
      }
      if (specifier === '@/lib/prisma' || (specifier === './prisma' && context.parentURL?.includes('/src/lib/'))) {
        return {
          url: pathToFileURL(path.join(TESTS_ROOT, 'mocks', 'prisma-mock.ts')).href,
          shortCircuit: true,
        }
      }
      if (specifier === 'next/server') {
        return {
          url: pathToFileURL(path.join(TESTS_ROOT, 'mocks', 'next-server.ts')).href,
          shortCircuit: true,
        }
      }
    }

    // Support @/ alias
    if (specifier.startsWith('@/')) {
      const target = path.join(SRC_ROOT, specifier.slice(2))
      for (const candidate of [target, `${target}.ts`, `${target}.tsx`, path.join(target, 'index.ts')]) {
        if (isFile(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true }
        }
      }
    }

    // Support extensionless relative TS imports when running under Node --experimental-strip-types
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL))
      const target = path.resolve(parentDir, specifier)
      for (const candidate of [`${target}.ts`, `${target}.tsx`, path.join(target, 'index.ts')]) {
        if (isFile(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true }
        }
      }
    }

    return nextResolve(specifier, context)
  },
})
