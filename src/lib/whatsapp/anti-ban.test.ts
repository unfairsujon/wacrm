import { describe, it, expect } from 'vitest'
import {
  allowSend, classifyMetaError, isOptInMessage, isOptOutMessage,
  jitterDelayMs, resolveAntiBan, shouldAbortBulk,
} from './anti-ban'

describe('anti-ban', () => {
  it('detects opt-out / opt-in keywords', () => {
    expect(isOptOutMessage(' STOP. ')).toBe(true)
    expect(isOptOutMessage('বন্ধ')).toBe(true)
    expect(isOptOutMessage('please stop by tomorrow')).toBe(false)
    expect(isOptInMessage('Start')).toBe(true)
  })
  it('jitter stays within bounds', () => {
    expect(jitterDelayMs(100, 200, () => 0)).toBe(100)
    expect(jitterDelayMs(100, 200, () => 0.999)).toBeLessThan(200)
    expect(jitterDelayMs(500, 100)).toBe(500)
  })
  it('sliding window limiter blocks after limit then recovers', () => {
    const k = 'k1'
    expect(allowSend(k, 2, 1000, 0)).toBe(true)
    expect(allowSend(k, 2, 1000, 10)).toBe(true)
    expect(allowSend(k, 2, 1000, 20)).toBe(false)
    expect(allowSend(k, 2, 1000, 2000)).toBe(true)
  })
  it('classifies Meta errors', () => {
    expect(classifyMetaError('(#131047) Re-engagement message')).toBe('window_closed')
    expect(shouldAbortBulk(classifyMetaError('131048 spam rate limit'))).toBe(true)
    expect(shouldAbortBulk(classifyMetaError('131026'))).toBe(false)
  })
  it('resolves defaults', () => {
    expect(resolveAntiBan(null).enabled).toBe(true)
    expect(resolveAntiBan({ anti_ban_enabled: false }).enabled).toBe(false)
  })
})
