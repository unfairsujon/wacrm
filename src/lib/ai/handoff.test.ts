import { describe, it, expect } from 'vitest';
import { buildHandoffAcknowledgement, buildHandoffSummary } from './handoff';

describe('buildHandoffAcknowledgement', () => {
  it('uses the customer language for Bengali and Korean', () => {
    expect(
      buildHandoffAcknowledgement([{ role: 'user', content: 'দাম কত?' }])
    ).toContain('আমাদের টিমের কাছে');
    expect(
      buildHandoffAcknowledgement([
        { role: 'user', content: '가격이 얼마예요?' },
      ])
    ).toContain('담당자에게 전달');
  });

  it('uses a concise English fallback when the language is unknown', () => {
    expect(buildHandoffAcknowledgement([{ role: 'user', content: 'Hi' }])).toBe(
      'Thanks for your message. I’m passing this to our team so they can help with accurate information.'
    );
  });

  it('uses Bengali fallback when the business requires Bengali replies', () => {
    expect(
      buildHandoffAcknowledgement(
        [{ role: 'user', content: 'How much does this cost?' }],
        true
      )
    ).toContain('আমাদের টিমের কাছে');
  });
});

describe('buildHandoffSummary', () => {
  it('quotes the last customer message', () => {
    const summary = buildHandoffSummary({
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello! How can I help?' },
        { role: 'user', content: 'I want a refund' },
      ],
    });
    expect(summary).toBe(
      '🤖 AI agent handed off to a human. Last customer message: “I want a refund”'
    );
  });

  it('picks the most recent customer turn, ignoring assistant turns', () => {
    const summary = buildHandoffSummary({
      messages: [
        { role: 'user', content: 'first' },
        { role: 'user', content: 'second' },
        { role: 'assistant', content: 'a reply' },
      ],
    });
    expect(summary).toContain('“second”');
  });

  it('collapses whitespace and truncates a long message', () => {
    const long = 'x'.repeat(300);
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: long }],
    });
    expect(summary).toContain('…');
    // 160-char cap on the quote; the whole note stays well under 250.
    expect(summary.length).toBeLessThan(250);
  });

  it('degrades gracefully when there is no customer message', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'assistant', content: 'greeting' }],
    });
    expect(summary).toBe('🤖 AI agent handed off to a human.');
  });
});
