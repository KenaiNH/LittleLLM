const screen = String.raw`(?:my|the) (?:screen|display|desktop|monitor)`;
const here = String.raw`(?: right now| now| for me)?`;
const polite = String.raw`(?:(?:hey[, ]+)?(?:please |(?:can|could|would|will) you (?:please )?)?)`;
const inspect = String.raw`(?:(?:look at|check|inspect|view|read|see|describe|analyze|analyse|take a look at) ${screen}|(?:take|capture) (?:a )?(?:snapshot|screenshot) of ${screen})`;
const identify = String.raw`(?:(?:tell|show) me )?(?:what(?:'s| is| do you see)(?: (?:this|that))? (?:on|in) ${screen})`;
const request = new RegExp(
  String.raw`^${polite}(?:${inspect}${here}(?:,? (?:and|to) [^\n]+)?|${identify}${here})[?.!]*$`,
  'i',
);

export function requestsScreenSnapshot(text: string): boolean {
  const prompt = text.trim().replaceAll('’', "'");
  return (
    !/\b(?:don't|do not|without|never|no need to|must not|should not)\b/i.test(prompt) &&
    request.test(prompt)
  );
}
