import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_TEXT_SCALE, MIN_TEXT_SCALE } from '../src/settings';

interface ContentScriptManifest {
  js?: string[];
  matches?: string[];
  world?: string;
}

interface ExtensionManifest {
  content_scripts?: ContentScriptManifest[];
  minimum_chrome_version?: string;
  name?: string;
  web_accessible_resources?: Array<{ matches?: string[]; resources?: string[] }>;
}

function readManifest(relativePath: string): ExtensionManifest {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8')) as ExtensionManifest;
}

function readText(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

describe('independent extension packaging', () => {
  const hbo = readManifest('../public/manifest.json');
  const netflix = readManifest('../netflix-public/manifest.json');

  it('keeps HBO and Netflix hosts in separate manifests', () => {
    const hboMatches = hbo.content_scripts?.flatMap((script) => script.matches ?? []) ?? [];
    const netflixMatches = netflix.content_scripts?.flatMap((script) => script.matches ?? []) ?? [];

    expect(hbo.name).toContain('HBO Max');
    expect(new Set(hboMatches)).toEqual(new Set(['https://www.hbomax.com/*', 'https://play.hbomax.com/*']));
    expect(hboMatches.some((match) => match.includes('netflix.com'))).toBe(false);

    expect(netflix.name).toContain('Netflix');
    expect(new Set(netflixMatches)).toEqual(new Set(['https://www.netflix.com/*']));
    expect(netflixMatches.some((match) => match.includes('hbomax.com'))).toBe(false);
  });

  it('exposes the HBO page hook on every host the content script runs on', () => {
    const contentMatches = hbo.content_scripts?.flatMap((script) => script.matches ?? []) ?? [];
    const pageHook = hbo.web_accessible_resources?.find((entry) => entry.resources?.includes('page-hook.js'));

    expect(new Set(pageHook?.matches)).toEqual(new Set(contentMatches));
  });

  it('runs only the Netflix page hook in the MAIN world', () => {
    expect(netflix.content_scripts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ js: ['page-hook.js'], world: 'MAIN' }),
        expect.objectContaining({ js: ['content.js'], world: 'ISOLATED' }),
      ]),
    );
  });

  it('keeps browsers that lack the APIs in use on an older version', () => {
    // :has() and checkVisibility() on HBO Max, MAIN-world content scripts on Netflix.
    expect(Number(hbo.minimum_chrome_version)).toBeGreaterThanOrEqual(105);
    expect(Number(netflix.minimum_chrome_version)).toBeGreaterThanOrEqual(111);
  });

  it('never caps the height of a subtitle, which would push it over the other one', () => {
    for (const [styles, name] of [
      [readText('../public/styles.css'), 'hbo-dual-sub-overlay'],
      [readText('../netflix-public/styles.css'), 'netflix-dual-sub-overlay'],
    ]) {
      const overlayRules = [...styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => selector.includes(`.${name}`));
      expect(overlayRules.length).toBeGreaterThan(1);
      expect(overlayRules.some(([, , body]) => body.includes('max-height'))).toBe(false);
    }
  });

  it('offers the same font-family choices in both popups', () => {
    for (const popup of [readText('../public/popup.html'), readText('../netflix-public/popup.html')]) {
      expect(popup).toContain('data-font-family="sans-serif"');
      expect(popup).toContain('data-font-family="serif"');
    }
  });

  it('offers the full, separate text size ranges in both popups', () => {
    for (const popup of [readText('../public/popup.html'), readText('../netflix-public/popup.html')]) {
      for (const name of ['primaryTextScale', 'secondaryTextScale']) {
        expect(popup).toContain(`name="${name}" type="range" min="${MIN_TEXT_SCALE}" max="${MAX_TEXT_SCALE}"`);
      }
    }
  });

  it('previews position and both subtitles in both popups', () => {
    for (const popup of [readText('../public/popup.html'), readText('../netflix-public/popup.html')]) {
      for (const name of ['screen', 'picture', 'upper', 'lower', 'primary', 'secondary']) {
        expect(popup).toContain(`data-preview="${name}"`);
      }
    }
  });

  it('keeps Netflix track selection in the injected native menu', () => {
    const popup = readText('../netflix-public/popup.html');
    expect(popup).not.toContain('id="secondaryTrack"');
    expect(popup).not.toContain('Official Netflix track');
  });
});
