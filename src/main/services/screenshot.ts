import { desktopCapturer, screen, type Display } from 'electron';
import sharp from 'sharp';
import type { ScreenRegion } from '../../shared/screenshot';
import { ProviderError } from '../llm/errors';

export function displayUnderCursor(): Display {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

export function screenCaptureError() {
  return new ProviderError({
    code: 'INVALID_RESPONSE',
    userMessage: 'Could not capture this display. Try again or attach a screenshot file.',
    retryable: true,
  });
}

export function screenCaptureCancelled() {
  return new ProviderError({ code: 'ABORTED', userMessage: 'Cancelled', retryable: false });
}

export async function captureDisplay(
  display: Display,
  region: ScreenRegion | undefined,
  signal: AbortSignal,
): Promise<Buffer> {
  try {
    signal.throwIfAborted();
    const connected = screen.getAllDisplays();
    const current = connected.find(({ id }) => id === display.id);
    if (
      !current ||
      current.bounds.width !== display.bounds.width ||
      current.bounds.height !== display.bounds.height ||
      current.scaleFactor !== display.scaleFactor ||
      current.rotation !== display.rotation
    )
      throw screenCaptureError();
    const { width, height } = current.bounds;
    const scale = Math.min(current.scaleFactor, 8192 / Math.max(width, height));
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
      },
    });
    signal.throwIfAborted();
    const source =
      sources.find(({ display_id }) => display_id === String(current.id)) ??
      (connected.length === 1 && sources.length === 1 && !sources[0]?.display_id
        ? sources[0]
        : undefined);
    if (!source || source.thumbnail.isEmpty()) throw screenCaptureError();
    const bytes = source.thumbnail.toPNG();
    if (!region) return bytes;
    const image = sharp(bytes);
    const { width: pxWidth, height: pxHeight } = await image.metadata();
    signal.throwIfAborted();
    const left = Math.floor(region.left * pxWidth);
    const top = Math.floor(region.top * pxHeight);
    return await image
      .extract({
        left,
        top,
        width: Math.ceil(region.right * pxWidth) - left,
        height: Math.ceil(region.bottom * pxHeight) - top,
      })
      .png()
      .toBuffer();
  } catch {
    if (signal.aborted) throw screenCaptureCancelled();
    throw screenCaptureError();
  }
}
