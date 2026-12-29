import { beforeEach, describe, expect, it } from 'vitest'
import { getNavState, navigate, subscribeNav } from './nav'

describe('nav store', () => {
  beforeEach(() => {
    navigate('cleanup')
  })

  it('defaults to the cleanup page', () => {
    expect(getNavState()).toEqual({ active: 'cleanup' })
  })

  it('navigate switches the active page', () => {
    navigate('ports')
    expect(getNavState()).toEqual({ active: 'ports' })
  })

  it('notifies subscribers on every change and stops after unsubscribe', () => {
    let calls = 0
    const unsubscribe = subscribeNav(() => {
      calls += 1
    })

    navigate('ports')
    navigate('settings')
    expect(calls).toBe(2)

    unsubscribe()
    navigate('cleanup')
    expect(calls).toBe(2)
  })
})
