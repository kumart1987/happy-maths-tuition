import { describe, expect, it } from 'vitest';
import { fillTemplate } from './holiday';

const HOLIDAY_TEMPLATE = `Dear all,
HMT {title} holidays start from ({from} to {to}) {days} tuition  will be closed on these {n}days..

Note: Regular Classes will be resuming on *{resume}*as usual timings 
🙏🏻Thank you!
😊Happy learning
Regards,
HMT`;

describe('Holiday notice template (Section 8.3)', () => {
  it('reproduces the exact sample text for 23-05-2026 to 26-05-2026', () => {
    const rendered = fillTemplate(HOLIDAY_TEMPLATE, {
      title: 'Summer',
      from: '2026-05-23',
      to: '2026-05-26',
      resume: '2026-05-27',
    });

    expect(rendered).toBe(
`Dear all,
HMT Summer holidays start from (23-05-2026 to 26-05-2026) Saturday,Monday &Tuesday tuition  will be closed on these 3days..

Note: Regular Classes will be resuming on *27/05/26(Wednesday)*as usual timings 
🙏🏻Thank you!
😊Happy learning
Regards,
HMT`
    );
  });
});
