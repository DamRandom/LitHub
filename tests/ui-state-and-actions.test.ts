import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  combineLoadingFlags,
  getBookReadActionLabel,
  resolveAsyncViewState,
} from '../src/lib/ui-state'

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8')
}

describe('Book Reading Action Labels & Collection Book Rows', () => {
  it('maps Reading -> Continue and Want to Read / Finished / other statuses -> Read strictly by status', () => {
    assert.equal(getBookReadActionLabel('reading'), 'Continue')
    assert.equal(getBookReadActionLabel('unread'), 'Read')
    assert.equal(getBookReadActionLabel('finished'), 'Read')
    assert.equal(getBookReadActionLabel('abandoned'), 'Read')
    assert.equal(getBookReadActionLabel(undefined), 'Read')
    assert.equal(getBookReadActionLabel('custom_status'), 'Read')
  })

  it('BookDetailModal uses persisted status via getBookReadActionLabel and still opens reader', () => {
    const src = readSrc('src/components/BookDetailModal.tsx')
    assert.equal(src.includes('getBookReadActionLabel(currentBook.status)'), true)
    assert.equal(src.includes("currentBook.progress > 0 ? 'Continue' : 'Read book'"), false)
    assert.equal(src.includes('handleStartOrContinueReading'), true)
    assert.equal(src.includes('openReader(bookToOpen)'), true)
  })

  it('Collections detail rows omit Continue action buttons so title spans full available width', () => {
    const src = readSrc('src/components/Collections.tsx')
    assert.equal(src.includes('openReader('), false)
    assert.equal(src.includes("book.progress > 0 ? 'Continue' : 'Read'"), false)
    assert.equal(src.includes('setSelectedBook(book)'), true)
  })
})

describe('Global Loading States: loading, success, empty, error & multi-request guards', () => {
  it('returns loading while request is pending and never shows empty prematurely', () => {
    assert.equal(
      resolveAsyncViewState({
        isLoading: true,
        hasLoaded: false,
        error: null,
        itemCount: 0,
      }),
      'loading'
    )
    assert.equal(
      resolveAsyncViewState({
        isLoading: false,
        hasLoaded: false,
        error: null,
        itemCount: 0,
      }),
      'loading'
    )
  })

  it('returns empty only after a successful completed request with zero items', () => {
    assert.equal(
      resolveAsyncViewState({
        isLoading: false,
        hasLoaded: true,
        error: null,
        itemCount: 0,
      }),
      'empty'
    )
  })

  it('returns success when records are available and preserves data during background refresh', () => {
    assert.equal(
      resolveAsyncViewState({
        isLoading: false,
        hasLoaded: true,
        error: null,
        itemCount: 4,
      }),
      'success'
    )
    assert.equal(
      resolveAsyncViewState({
        isLoading: true,
        hasLoaded: true,
        error: null,
        itemCount: 4,
      }),
      'success'
    )
  })

  it('returns error instead of empty when a request fails', () => {
    assert.equal(
      resolveAsyncViewState({
        isLoading: false,
        hasLoaded: true,
        error: 'Could not load your library data.',
        itemCount: 0,
      }),
      'error'
    )
  })

  it('keeps loading active until all independent dependencies complete', () => {
    assert.equal(combineLoadingFlags(true, false, false), true)
    assert.equal(combineLoadingFlags(false, true, false), true)
    assert.equal(combineLoadingFlags(false, false, true), true)
    assert.equal(combineLoadingFlags(false, false, false), false)
  })

  it('verifies context.tsx and standalone routes guard against premature empty flashes and stale responses', () => {
    const ctxSrc = readSrc('src/lib/context.tsx')
    assert.equal(ctxSrc.includes('isAuthLoading'), true)
    assert.equal(ctxSrc.includes('requestSeqRef'), true)
    assert.equal(ctxSrc.includes('hasLoadedData'), true)
    assert.equal(ctxSrc.includes('loadError'), true)

    for (const pagePath of [
      'src/app/collections/page.tsx',
      'src/app/quotes/page.tsx',
      'src/app/stats/page.tsx',
      'src/app/dashboard/page.tsx',
    ]) {
      const pageSrc = readSrc(pagePath)
      assert.equal(pageSrc.includes('hasLoadedData'), true, `${pagePath} should wait for hasLoadedData`)
      assert.equal(pageSrc.includes('combineLoadingFlags'), true, `${pagePath} should combine auth and data loading`)
    }
  })
})
