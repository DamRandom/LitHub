import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyTouchGesture,
  detectMoveAxis,
  findWordBoundaries,
  getEdgeZoneWidth,
} from '../src/components/reader/readerGestures'

describe('Mobile Reader Gestures: Edge Taps, Swipes & Center Toggle', () => {
  it('computes narrow edge zones clamped between 44px and 68px', () => {
    assert.equal(getEdgeZoneWidth(360), 57.6)
    assert.equal(getEdgeZoneWidth(390), 62.4)
    assert.equal(getEdgeZoneWidth(430), 68)
    assert.equal(getEdgeZoneWidth(240), 44)
  })

  it('navigates next/prev on narrow left and right edge taps and toggles controls in the center', () => {
    // Left edge tap (x = 24 on 390px viewport)
    assert.deepEqual(
      classifyTouchGesture({
        startX: 24,
        startY: 400,
        endX: 25,
        endY: 401,
        durationMs: 120,
        containerWidth: 390,
        isSwiping: false,
        isLockedVertical: false,
        longPressTriggered: false,
        hasActiveSelection: false,
      }),
      { type: 'page-prev', source: 'edge-tap' }
    )

    // Right edge tap (x = 370 on 390px viewport)
    assert.deepEqual(
      classifyTouchGesture({
        startX: 370,
        startY: 400,
        endX: 369,
        endY: 400,
        durationMs: 95,
        containerWidth: 390,
        isSwiping: false,
        isLockedVertical: false,
        longPressTriggered: false,
        hasActiveSelection: false,
      }),
      { type: 'page-next', source: 'edge-tap' }
    )

    // Center tap (x = 195 on 390px viewport) -> toggles controls, never turns page
    assert.deepEqual(
      classifyTouchGesture({
        startX: 195,
        startY: 400,
        endX: 196,
        endY: 402,
        durationMs: 110,
        containerWidth: 390,
        isSwiping: false,
        isLockedVertical: false,
        longPressTriggered: false,
        hasActiveSelection: false,
      }),
      { type: 'toggle-controls' }
    )
  })

  it('classifies horizontal swipes left/right and ignores vertical scrolling', () => {
    assert.equal(detectMoveAxis(-18, 3), 'horizontal')
    assert.equal(detectMoveAxis(3, 22), 'vertical')
    assert.equal(detectMoveAxis(4, 4), 'none')

    // Swipe right-to-left -> next page
    assert.deepEqual(
      classifyTouchGesture({
        startX: 280,
        startY: 350,
        endX: 200,
        endY: 355,
        durationMs: 220,
        containerWidth: 390,
        isSwiping: true,
        isLockedVertical: false,
        longPressTriggered: false,
        hasActiveSelection: false,
      }),
      { type: 'page-next', source: 'swipe' }
    )

    // Swipe left-to-right -> previous page
    assert.deepEqual(
      classifyTouchGesture({
        startX: 100,
        startY: 350,
        endX: 180,
        endY: 348,
        durationMs: 210,
        containerWidth: 390,
        isSwiping: true,
        isLockedVertical: false,
        longPressTriggered: false,
        hasActiveSelection: false,
      }),
      { type: 'page-prev', source: 'swipe' }
    )

    // Vertical scroll locked -> no navigation
    assert.deepEqual(
      classifyTouchGesture({
        startX: 200,
        startY: 300,
        endX: 150,
        endY: 450,
        durationMs: 200,
        containerWidth: 390,
        isSwiping: false,
        isLockedVertical: true,
        longPressTriggered: false,
        hasActiveSelection: false,
      }),
      { type: 'none' }
    )
  })

  it('blocks navigation and center toggle during long-press or active text selection', () => {
    assert.deepEqual(
      classifyTouchGesture({
        startX: 370,
        startY: 400,
        endX: 370,
        endY: 400,
        durationMs: 550,
        containerWidth: 390,
        isSwiping: false,
        isLockedVertical: false,
        longPressTriggered: true,
        hasActiveSelection: false,
      }),
      { type: 'none' }
    )

    assert.deepEqual(
      classifyTouchGesture({
        startX: 195,
        startY: 400,
        endX: 195,
        endY: 400,
        durationMs: 100,
        containerWidth: 390,
        isSwiping: false,
        isLockedVertical: false,
        longPressTriggered: false,
        hasActiveSelection: true,
      }),
      { type: 'none' }
    )
  })

  it('expands caret offsets cleanly to word boundaries for long-press selection', () => {
    const sample = 'Silence and Shadow by Erin Beaty'
    const bounds = findWordBoundaries(sample, 14) // inside "Shadow"
    assert.deepEqual(bounds, { start: 12, end: 18 })
    assert.equal(sample.slice(bounds!.start, bounds!.end), 'Shadow')
  })
})
