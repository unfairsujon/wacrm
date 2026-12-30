import { describe, expect, it } from 'vitest';
import {
  buildBusinessBehavior,
  EMPTY_BUSINESS_PROFILE,
  hasBusinessProfile,
  isGeneratedBusinessBehavior,
  normalizeBusinessProfile,
  requiresBengaliReply,
} from './business-profile';

describe('business profile behavior builder', () => {
  it('creates a safe behavior prompt from answered business questions', () => {
    const profile = normalizeBusinessProfile({
      businessName: 'Acme Shop',
      delivery: 'Usually 2-3 business days',
      additionalInstructions: 'Ask before collecting order details.',
    });

    expect(profile).not.toBeNull();
    expect(buildBusinessBehavior(profile!)).toContain(
      '- Business name: Acme Shop'
    );
    expect(buildBusinessBehavior(profile!)).toContain(
      '- Delivery, shipping, and availability: Usually 2-3 business days'
    );
    expect(buildBusinessBehavior(profile!)).toContain(
      'Never invent or guess prices'
    );
    expect(hasBusinessProfile(profile!)).toBe(true);
  });

  it('does not imply facts when the questionnaire has no answers', () => {
    expect(hasBusinessProfile(EMPTY_BUSINESS_PROFILE)).toBe(false);
    const behavior = buildBusinessBehavior(EMPTY_BUSINESS_PROFILE);
    expect(behavior).toContain(
      'No verified business details have been provided yet.'
    );
    expect(isGeneratedBusinessBehavior(behavior)).toBe(true);
  });

  it('rejects invalid answer types', () => {
    expect(normalizeBusinessProfile({ businessName: 42 })).toBeNull();
  });

  it('distinguishes existing custom instructions from generated behavior', () => {
    expect(
      isGeneratedBusinessBehavior('My custom assistant instructions')
    ).toBe(false);
  });

  it('enforces Bengali when that response language is selected', () => {
    const profile = normalizeBusinessProfile({ languages: 'বাংলা' });
    expect(profile).not.toBeNull();

    const behavior = buildBusinessBehavior(profile!);
    expect(behavior).toContain(
      'Always reply in natural Bengali (বাংলা) using Bengali script.'
    );
    expect(requiresBengaliReply(behavior)).toBe(true);
    expect(
      requiresBengaliReply(buildBusinessBehavior(EMPTY_BUSINESS_PROFILE))
    ).toBe(false);
  });
});
