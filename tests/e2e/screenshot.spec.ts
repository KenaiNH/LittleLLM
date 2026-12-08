import { expect, test, _electron } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { launchEnvironment } from './environment';

type Message = { content: string | { type: string; image_url?: { url: string } }[] };
const images = (messages: Message[]) =>
  messages.flatMap(({ content }) =>
    Array.isArray(content) ? content.flatMap((part) => part.image_url?.url ?? []) : [],
  );

test('Windows captures and sends reviewed regions and direct screen requests', async () => {
  test.skip(process.platform !== 'win32', 'Requires a Windows desktop.');
  const requests: Message[][] = [];
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += String(chunk);
    requests.push((JSON.parse(text) as { messages: Message[] }).messages);
    res.setHeader('Content-Type', 'text/event-stream');
    res.end(
      'data: {"choices":[{"delta":{"content":"Screen request received."},"finish_reason":"stop"}]}\n\n' +
        'data: [DONE]\n\n',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No fixture port');
  const directory = await mkdtemp(join(tmpdir(), 'littlellm-screenshot-'));
  const app = await _electron.launch({
    args: ['out/main/index.js'],
    env: launchEnvironment(directory),
  });
  try {
    const pet = await app.firstWindow();
    await pet.getByTestId('sprite').waitFor();
    await app.evaluate(async ({ BrowserWindow, screen }) => {
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const backdrop = new BrowserWindow({
        ...display.bounds,
        show: false,
        focusable: false,
        frame: false,
        skipTaskbar: true,
        backgroundColor: '#b02060',
      });
      await backdrop.loadURL('data:text/html,<body style="background:%23b02060">');
      backdrop.setAlwaysOnTop(true, 'pop-up-menu');
      backdrop.showInactive();
    });
    await pet.evaluate(async (baseUrl) => {
      const cfg = await window.companion.getConfig();
      if (!cfg.ok) throw new Error(cfg.error.userMessage);
      await window.companion.setConfig('llm', {
        ...cfg.value.llm,
        baseUrl,
        model: 'vision-fixture',
        maxImageDim: '512',
        reencodeFormat: 'png',
        persistence: 'permanent',
      });
      await window.companion.setConfig('input', { ...cfg.value.input, keepOpenAfterSend: true });
      await window.companion.toggleInput();
    }, `http://127.0.0.1:${address.port}/v1`);
    const input = app.windows().find((page) => page.url().includes('view=input'));
    if (!input) throw new Error('No input window');
    const capture = input.getByRole('button', { name: 'Capture screen region' });
    const draft = input.getByRole('textbox', { name: 'Your response' });
    const send = input.getByRole('button', { name: 'Send response' });
    const openSelector = async () => {
      const window = app.waitForEvent('window');
      await capture.click();
      const selector = await window;
      await selector.getByRole('main', { name: 'Capture screen region' }).waitFor();
      return selector;
    };
    await draft.fill('Describe the selected region');
    let selector = await openSelector();
    const cancelled = selector.waitForEvent('close');
    await selector.keyboard.down('Escape').catch((error: unknown) => {
      if (!selector.isClosed()) throw error;
    });
    await cancelled;
    await expect(draft).toHaveValue('Describe the selected region');
    await expect(input.getByRole('listitem')).toHaveCount(0);
    expect(requests).toHaveLength(0);

    selector = await openSelector();
    const bounds =
      selector.viewportSize() ??
      (await selector.evaluate(() => ({ width: innerWidth, height: innerHeight })));
    await selector.mouse.move(bounds.width * 0.45, bounds.height * 0.45);
    await selector.mouse.down();
    await selector.mouse.move(bounds.width * 0.25, bounds.height * 0.25, { steps: 5 });
    await selector.mouse.up().catch((error: unknown) => {
      if (!selector.isClosed()) throw error;
    });
    await expect(input.getByRole('img', { name: 'Screenshot', exact: true })).toBeVisible();
    expect(requests).toHaveLength(0);
    await send.click();
    await expect.poll(() => requests.length).toBe(1);
    await expect(pet.getByTestId('bubble')).toHaveAttribute('data-streaming', 'false');
    const manual = images(requests[0] ?? []);
    expect(manual).toHaveLength(1);

    await draft.fill('What’s on my screen?');
    await send.click();
    await expect.poll(() => requests.length).toBe(2);
    await expect(pet.getByTestId('bubble')).toHaveAttribute('data-streaming', 'false');
    await expect(pet.getByRole('img', { name: 'Screen snapshot' })).toHaveCount(1);
    const automatic = images(requests[1]?.slice(-1) ?? []);
    expect(automatic).toHaveLength(1);
    for (const url of [...manual, ...automatic]) {
      const image = sharp(Buffer.from(url.split(',')[1] ?? '', 'base64'));
      const { width, height } = await image.metadata();
      expect(Math.max(width, height)).toBeLessThanOrEqual(512);
      const pixel = await image
        .extract({
          left: Math.floor(width * 0.3),
          top: Math.floor(height * 0.3),
          width: 1,
          height: 1,
        })
        .removeAlpha()
        .raw()
        .toBuffer();
      expect([...pixel]).toEqual([176, 32, 96]);
    }
    expect(automatic[0]).not.toBe(manual[0]);

    await pet.getByRole('button', { name: 'Regenerate' }).click();
    await expect.poll(() => requests.length).toBe(3);
    await expect(pet.getByTestId('bubble')).toHaveAttribute('data-streaming', 'false');
    expect(images(requests[2]?.slice(-1) ?? [])).toEqual(automatic);

    await draft.fill('How do I take a screenshot on Windows?');
    await send.click();
    await expect.poll(() => requests.length).toBe(4);
    await expect(pet.getByTestId('bubble')).toHaveAttribute('data-streaming', 'false');
    expect(images(requests[3] ?? [])).toEqual(manual);
    const disk = await readFile(join(directory, 'conversation.json'), 'utf8');
    expect(disk).toContain(manual[0]?.split(',')[1]);
    expect(disk).not.toContain(automatic[0]?.split(',')[1]);

    await pet.evaluate(async () => {
      const cfg = await window.companion.getConfig();
      if (cfg.ok)
        await window.companion.setConfig('llm', { ...cfg.value.llm, model: 'gpt-3.5-turbo' });
    });
    await expect(capture).toBeDisabled();
    await draft.fill('Look at my screen');
    await send.click();
    await expect(input.getByRole('alert')).toContainText('text-only');
    await expect(draft).toHaveValue('Look at my screen');
    expect(requests).toHaveLength(4);

    await pet.evaluate(async () => {
      const cfg = await window.companion.getConfig();
      if (cfg.ok) {
        await window.companion.setConfig('input', { ...cfg.value.input, width: 'match-bubble' });
        await window.companion.setConfig('bubble', {
          ...cfg.value.bubble,
          baseWidthPx: 320,
          scale: 0.5,
        });
      }
    });
    await expect.poll(() => input.evaluate(() => innerWidth)).toBe(160);
    const nameRight = await input.getByText('You', { exact: true }).evaluate((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      return range.getBoundingClientRect().right;
    });
    const captureBox = await capture.boundingBox();
    expect(captureBox?.x).toBeGreaterThan(nameRight);
  } finally {
    await app.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { force: true, recursive: true });
  }
});
