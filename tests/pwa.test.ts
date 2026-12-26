import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import manifest from '../src/app/manifest'

const ROOT = process.cwd()

describe('PWA: Manifest, Icons & Service Worker Privacy', () => {
  it('generates a valid standalone Web App Manifest with Lithub editorial identity', () => {
    const m = manifest()
    assert.equal(m.name, 'Lithub')
    assert.equal(m.short_name, 'Lithub')
    assert.equal(m.start_url, '/')
    assert.equal(m.scope, '/')
    assert.equal(m.display, 'standalone')
    assert.equal(m.orientation, 'portrait')
    assert.equal(m.background_color, '#ffffff')
    assert.equal(m.theme_color, '#14171a')
    assert.ok(Array.isArray(m.icons) && m.icons.length >= 3)
  })

  it('provides all required PNG icons (192, 512, 512 maskable, 180 apple-touch) with valid PNG headers', () => {
    const iconFiles = [
      'public/icons/icon-192.png',
      'public/icons/icon-512.png',
      'public/icons/icon-512-maskable.png',
      'public/icons/apple-touch-icon.png',
    ]
    for (const rel of iconFiles) {
      const full = path.join(ROOT, rel)
      assert.equal(existsSync(full), true, `Missing icon: ${rel}`)
      const buf = readFileSync(full)
      assert.equal(buf[0], 0x89)
      assert.equal(buf[1], 0x50)
      assert.equal(buf[2], 0x4e)
      assert.equal(buf[3], 0x47)
    }
  })

  it('Service Worker strictly blocks /api/, /uploads/, .epub, .pdf, and navigate requests from caching', () => {
    const sw = readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')
    assert.match(sw, /pathname\.startsWith\('\/api\/'\)/)
    assert.match(sw, /pathname\.startsWith\('\/uploads\/'\)/)
    assert.match(sw, /pathname\.endsWith\('\.epub'\)/)
    assert.match(sw, /pathname\.endsWith\('\.pdf'\)/)
    assert.match(sw, /request\.mode === 'navigate'/)
    assert.match(sw, /SKIP_WAITING/)
    assert.match(sw, /self\.clients\.claim\(\)/)
  })
})
