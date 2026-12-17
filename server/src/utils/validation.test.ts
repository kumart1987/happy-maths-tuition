import { describe, expect, it } from 'vitest';
import { formatDateDDMonYYYY, formatINR, phone10Schema, rupeesToPaise } from './validation.js';

describe('validation & formatting helpers', () => {
  it('formats ISO date to dd-Mon-yyyy', () => {
    expect(formatDateDDMonYYYY('2026-12-14')).toBe('14-Dec-2026');
    expect(formatDateDDMonYYYY('2026-05-03')).toBe('03-May-2026');
  });

  it('formats paise as Indian grouped INR', () => {
    expect(formatINR(15000000)).toBe('₹1,50,000');
    expect(formatINR(250000)).toBe('₹2,500');
    expect(rupeesToPaise(1250)).toBe(125000);
  });

  it('validates 10-digit mobile numbers', () => {
    expect(phone10Schema.safeParse('9876543210').success).toBe(true);
    expect(phone10Schema.safeParse('98765').success).toBe(false);
    expect(phone10Schema.safeParse('987654321a').success).toBe(false);
  });
});
