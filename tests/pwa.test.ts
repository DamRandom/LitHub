import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import manifest from '../src/app/manifest'

const ROOT = process.cwd()

describe('PWA: Manifest, Icons & Service Worker Privacy', () => {
  it('generates a valid standalone Web App Manifest with LitHub editorial identity', () => {
    const m = manifest()
    assert.equal(m.name, 'LitHub')
    assert.equal(m.short_name, 'LitHub')
    assert.equal(m.start_url, '/')
    assert.equal(m.scope, '/')
    assert.equal(m.display, 'standalone')
    assert.equal(m.orientation, 'portrait')
    assert.equal(m.background_color, '#fdf8f7')
    assert.equal(m.theme_color, '#38312b')
    assert.ok(Array.isArray(m.icons) && m.icons.length >= 3)
  })

  it('provides all required PNG icons (32, 48, 192, 512, 512 maskable, 180 apple-touch) and favicon.ico with valid headers', () => {
    const iconFiles = [
      'public/icons/favicon-32.png',
      'public/icons/favicon-48.png',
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

    for (const icoRel of ['public/favicon.ico', 'src/app/favicon.ico']) {
      const icoFull = path.join(ROOT, icoRel)
      assert.equal(existsSync(icoFull), true, `Missing favicon: ${icoRel}`)
      const icoBuf = readFileSync(icoFull)
      assert.equal(icoBuf.readUInt16LE(0), 0)
      assert.equal(icoBuf.readUInt16LE(2), 1) // ICO type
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
