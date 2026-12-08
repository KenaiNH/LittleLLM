import { expect, it } from 'vitest';
import { requestsScreenSnapshot } from '../../src/main/services/screenRequest';
import { screenRegionSchema } from '../../src/shared/screenshot';

it.each([
  'Look at my screen',
  'Could you look at my screen and tell me what app is open?',
  'What’s on my screen?',
  'What do you see on my monitor?',
  'Can you see my screen right now?',
  'Please take a screenshot of my display',
  'Tell me what is on my desktop.',
])('captures for a direct request: %s', (text) => {
  expect(requestsScreenSnapshot(text)).toBe(true);
});

it.each([
  'Look at my screen, but do not capture it.',
  'Do not look at my screen',
  'How do I capture a screenshot of my screen?',
  'What is the privacy risk of sharing what is on my screen?',
  'Write a script that will look at my screen',
  'Translate "What is on my screen?" into Spanish.',
  '"Look at my screen"',
  'Look at my screen in this attached screenshot',
  'Describe the attached screenshot',
])('keeps ordinary messages text-only: %s', (text) => {
  expect(requestsScreenSnapshot(text)).toBe(false);
});

it('only accepts nonempty rectangles within one display', () => {
  expect(screenRegionSchema.safeParse({ left: 0, right: 1, top: 0, bottom: 1 }).success).toBe(true);
  for (const [left, right] of [
    [0.5, 0.5],
    [0.9, 0.1],
    [-0.1, 1],
    [0, 1.1],
  ]) {
    expect(screenRegionSchema.safeParse({ left, right, top: 0, bottom: 1 }).success).toBe(false);
  }
});
