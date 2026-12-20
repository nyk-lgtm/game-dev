import { drawGlyph } from '../../unspoken/render/glyphs';
import { islandLanguage, nameGlyphs } from '../core/names';
import type { Genome } from '../core/types';

/** glyph advance as a share of the line height */
const ADVANCE = 0.92;
/** the body mark's size under the last glyph, as a share of the line height */
const MARK = 0.34;

/** width in px of a name written at `height` */
export function nameScriptWidth(seed: number, genome: Genome, height: number): number {
  const n = nameGlyphs(seed, genome).length;
  return (n - 1) * height * ADVANCE + height;
}

/** draw a species name in the island's script, one glyph per root, top-left at (x, y) */
export function drawName(ctx: CanvasRenderingContext2D, seed: number, genome: Genome, x: number, y: number, height: number, color?: string): void {
  const { lang } = islandLanguage(seed);
  const ink = color ?? lang.style.ink;
  // the last glyph shrinks to leave room for the body mark under it
  const gs = height * (1 - MARK * 0.7);
  nameGlyphs(seed, genome).forEach((ng, i) => {
    const gx = x + i * height * ADVANCE;
    if (!ng.under) {
      drawGlyph(ctx, ng.glyph, lang, gx, y, height, ink);
      return;
    }
    drawGlyph(ctx, ng.glyph, lang, gx + (height - gs) / 2, y, gs, ink);
    const ms = height * MARK;
    drawGlyph(ctx, { strokes: ng.under, frame: false, mark: 'under' }, lang, gx + (height - ms) / 2, y + height - ms * 0.95, ms, ink);
  });
}
