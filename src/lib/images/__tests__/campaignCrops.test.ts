import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aspectOf, campaignCropsToJson, cropCentre, headBox, headCut, parseCampaignCrops, PHONE_BOX, shownPart, unchosenPart } from '../campaignCrops';

const PART = { x: 0.2, y: 0.1, width: 0.6, height: 0.4 };

describe('parts of a campaign cover', () => {
  it('reads the parts and the format of the picture, and writes them as they were', () => {
    const stored = { head: PART, phone: { x: 0, y: 0, width: 0.5, height: 1 }, card: PART, ratio: 1.5 };
    expect(parseCampaignCrops(stored)).toEqual(stored);
    expect(campaignCropsToJson(parseCampaignCrops(stored))).toEqual(stored);
    expect(parseCampaignCrops({ card: PART })).toEqual({ card: PART });
  });

  it('drops what it cannot place', () => {
    expect(parseCampaignCrops({ head: PART })).toEqual({});
    expect(parseCampaignCrops({ head: PART, ratio: 0 })).toEqual({});
    expect(parseCampaignCrops({ head: PART, ratio: '1.5' })).toEqual({});
    expect(parseCampaignCrops({ head: { ...PART, z: 1 }, ratio: 1.5, card: PART })).toEqual({ card: PART });
    expect(parseCampaignCrops({ ratio: 1.5 })).toEqual({});
    expect(parseCampaignCrops(null)).toEqual({});
  });

  it('keeps a stored 8:1 strip as the part that stays visible', () => {
    // A 16:9 picture: the full strip is 16/9/8 of its height
    const banner = { x: 0, y: 0.3, width: 1, height: 0.2222 };
    const crops = parseCampaignCrops({ banner });
    expect(crops.head).toEqual(banner);
    expect(crops.ratio).toBeCloseTo(16 / 9, 2);
    const shown = shownPart(banner, crops.ratio ?? 0, 1440 / 520);
    expect(shown.width).toBe(1);
    expect(shown.y).toBeLessThan(0.3);
    expect(shown.y + shown.height).toBeGreaterThan(0.5222);
    // A new choice wins over the strip
    expect(parseCampaignCrops({ banner, head: PART, ratio: 1.5 }).head).toEqual(PART);
  });

  it('shows exactly the chosen part in the window it was chosen in', () => {
    const aspect = aspectOf(headBox(1440));
    const part = { x: 0.3, y: 0.2, width: 0.5, height: (0.5 * 1.5) / aspect };
    expect(shownPart(part, 1.5, aspect)).toBe(part);
  });

  it('adds to the part in other windows and never leaves the picture', () => {
    const ratio = 1.5;
    const chosen = { x: 0.3, y: 0.2, width: 0.5, height: 0.27 };
    for (const width of [800, 1024, 1920, 2560, 3840]) {
      const aspect = aspectOf(headBox(width));
      const shown = shownPart(chosen, ratio, aspect);
      expect((shown.width * ratio) / shown.height).toBeCloseTo(aspect, 1);
      expect(shown.x).toBeLessThanOrEqual(chosen.x);
      expect(shown.x + shown.width).toBeGreaterThanOrEqual(chosen.x + chosen.width - 0.001);
      expect(shown.y).toBeGreaterThanOrEqual(0);
      expect(shown.y + shown.height).toBeLessThanOrEqual(1.0001);
    }
    // Too wide for an upright head: the full height around its middle
    const phone = shownPart({ x: 0, y: 0.2, width: 1, height: 0.5 }, ratio, aspectOf(PHONE_BOX));
    expect(phone.height).toBe(1);
    expect(phone.x + phone.width / 2).toBeCloseTo(0.5, 3);
  });

  it('knows what shows without a choice', () => {
    expect(unchosenPart(1.5, 3, { x: 0.5, y: 0.45 })).toEqual({ x: 0, y: 0.225, width: 1, height: 0.5 });
  });

  it('measures the head as the styles draw it', () => {
    expect(headBox(1440)).toEqual({ width: 1440, height: 520 });
    expect(headBox(2540).height).toBeCloseTo(558.8, 1);
    expect(headBox(4000).height).toBe(736);
    // On a phone the frame has the format of a common window
    expect(headBox(390)).toEqual({ width: 1440, height: 520 });
    const css = readFileSync('src/styles/head-picture.css', 'utf8');
    expect(css).toContain('height: clamp(32.5rem, 22vw, 46rem);');
    expect(css).toContain('height: 26.875rem;');
  });

  it('gives the page all it needs to place the picture', () => {
    expect(headCut({ head: PART })).toBeNull();
    expect(headCut({ card: PART, ratio: 1.5 })).toBeNull();
    const cut = headCut({ head: PART, ratio: 2 });
    expect(cut?.cut).toBe('head phone');
    expect(cut?.style).toMatchObject({ '--cut-tall': '0.5', '--head-x': '0.5', '--head-y': '0.3', '--head-w': '0.6', '--head-h': '0.2', '--phone-x': '0.5' });
    const phone = headCut({ phone: PART, ratio: 2 });
    expect(phone?.cut).toBe('phone');
    expect(phone?.style).not.toHaveProperty('--head-x');
    expect(cropCentre({ head: PART })).toEqual({ x: 50, y: 30 });
    expect(cropCentre({})).toBeUndefined();
  });
});
