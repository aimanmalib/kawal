// The home page's saved files (decision 0038): each image is a WebP of the size and address config/gallery.json gives,
// within the byte budget, and the saved first-screen answer is a call that goes through with two danger warnings.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import gallery from '../../../config/gallery.json';

const publicDir = join(import.meta.dirname, '..', 'public');
const MAX_BYTES = 200 * 1024;

/** Width and height from a WebP file's first chunk (lossy VP8, lossless VP8L or extended VP8X). */
function webpSize(b: Buffer): { width: number; height: number } {
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') throw new Error('not a WebP file');
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  throw new Error('unknown WebP chunk ' + chunk);
}

describe('home media', () => {
  for (const [name, img] of Object.entries({ poster: gallery.homeMedia.poster, shot: gallery.homeMedia.shot })) {
    it(`${name} is a WebP of the configured size, at an address carrying its hash`, () => {
      const [path, query] = img.src.split('?');
      const file = readFileSync(join(publicDir, path!));
      expect(file.length).toBeLessThanOrEqual(MAX_BYTES);
      expect(webpSize(file)).toEqual({ width: img.width, height: img.height });
      expect(query).toBe('v=' + createHash('sha256').update(file).digest('hex').slice(0, 12));
    });
  }
});

describe('saved first-screen answer', () => {
  const saved = JSON.parse(readFileSync(join(publicDir, gallery.homePreview.replace(/^\//, '')), 'utf8')) as {
    tx: { data: string };
    preview: Record<string, { success: boolean; block: number; warnings: { level: string }[] }>;
  };

  it('is an unlimited approval that goes through with two danger warnings in each language', () => {
    expect(saved.tx.data.slice(0, 10)).toBe('0x095ea7b3');
    expect(saved.tx.data.slice(-64)).toBe('f'.repeat(64));
    for (const lang of ['en', 'ms']) {
      const p = saved.preview[lang]!;
      expect(p.success).toBe(true);
      expect(p.warnings.filter((w) => w.level === 'danger').length).toBeGreaterThanOrEqual(2);
      expect(p.block).toBeGreaterThan(0);
    }
  });
});
