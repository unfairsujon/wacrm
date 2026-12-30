import { describe, expect, it } from 'vitest';
import {
  buildBusinessBehavior,
  EMPTY_BUSINESS_PROFILE,
} from './business-profile';
import { BENGALI_REPLY_RULE } from './business-profile';
import { buildSystemPrompt } from './defaults';

describe('buildSystemPrompt', () => {
  it('places a required Bengali response language after retrieved context', () => {
    const userPrompt = buildBusinessBehavior({
      ...EMPTY_BUSINESS_PROFILE,
      languages: 'বাংলা',
    });
    const prompt = buildSystemPrompt({
      userPrompt,
      mode: 'auto_reply',
      knowledge: ['Customers may ask questions in English.'],
    });

    expect(prompt.endsWith(BENGALI_REPLY_RULE)).toBe(true);
  });
});
