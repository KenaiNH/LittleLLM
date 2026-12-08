import { z } from 'zod';

const fraction = z.number().min(0).max(1);
export const screenRegionSchema = z
  .object({ left: fraction, top: fraction, right: fraction, bottom: fraction })
  .strict()
  .refine(({ left, top, right, bottom }) => right > left && bottom > top);
export const screenSelectionSchema = screenRegionSchema.nullable();
export type ScreenRegion = z.infer<typeof screenRegionSchema>;

declare global {
  interface Window {
    screenSelector: { finish(region: ScreenRegion | null): void };
  }
}
