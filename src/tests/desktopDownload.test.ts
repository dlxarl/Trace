import { describe, expect, it } from 'vitest';
import { detectSystem, isPhone } from '../services/device';
import { filesFor, resolveDownload } from '../services/updates/desktopDownload';
import { createSampleProject } from '../services/storage/sampleData';
import { SAMPLE_CASE_ID } from '../services/storage/savedCases';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  androidTablet: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0',
};

describe('phones', () => {
  it('are recognised, also when they ask for the desktop site', () => {
    expect(isPhone({ userAgent: UA.iphone, maxTouchPoints: 5, screenShortSide: 393 })).toBe(true);
    expect(isPhone({ userAgent: UA.android, maxTouchPoints: 5, screenShortSide: 412 })).toBe(true);
    expect(isPhone({ userAgent: UA.mac, maxTouchPoints: 5, screenShortSide: 393 })).toBe(true);
    expect(isPhone({ userAgent: UA.linux, maxTouchPoints: 5, screenShortSide: 412 })).toBe(true);
  });
  it('are not tablets or computers', () => {
    expect(isPhone({ userAgent: UA.mac, maxTouchPoints: 5, screenShortSide: 744 })).toBe(false); // iPad mini
    expect(isPhone({ userAgent: UA.androidTablet, maxTouchPoints: 10, screenShortSide: 800 })).toBe(false);
    expect(isPhone({ userAgent: UA.mac, maxTouchPoints: 0, screenShortSide: 900 })).toBe(false);
    expect(isPhone({ userAgent: UA.win, maxTouchPoints: 10, screenShortSide: 768 })).toBe(false); // touch laptop
    expect(isPhone({})).toBe(false);
  });
});

describe('desktop downloads', () => {
  const labels = (hints: Parameters<typeof detectSystem>[0]) => filesFor(detectSystem(hints)).map((f) => f.suffix);
  it('offers the files for this system', () => {
    expect(labels({ userAgent: UA.mac })).toEqual(['-mac-arm64.dmg', '-mac-x86_64.dmg']);
    expect(labels({ uaDataPlatform: 'macOS', uaDataArchitecture: 'x86' })).toEqual(['-mac-x86_64.dmg']);
    expect(labels({ userAgent: UA.win })).toEqual(['-win-x86_64.exe']);
    expect(labels({ userAgent: UA.linux })).toEqual(['-linux-x86_64.AppImage']);
    expect(labels({ uaDataPlatform: 'Windows', uaDataArchitecture: 'arm' })).toEqual([]); // no such build
    expect(labels({ userAgent: UA.mac, maxTouchPoints: 5 })).toEqual([]); // iPad
  });

  const base = 'https://github.com/dlxarl/Trace/releases/download/v9.0.0/';
  const reply = (assets: unknown) => ({ fetchImpl: async () => new Response(JSON.stringify([{ tag_name: 'v9.0.0', assets }])) });
  const [file] = filesFor(detectSystem({ userAgent: UA.win }));
  const name = 'Trace-9.0.0-win-x86_64.exe';
  it('takes the address from the newest release, and only from this repository', async () => {
    expect(await resolveDownload(file, reply([{ name, browser_download_url: base + name }]))).toBe(base + name);
    expect(await resolveDownload(file, reply([{ name, browser_download_url: `https://example.com/${name}` }]))).toBeNull();
    expect(await resolveDownload(file, reply([{ name, browser_download_url: `https://github.com/other/repo/releases/download/v9/${name}` }]))).toBeNull();
  });
  it('has no address while files are missing or GitHub does not answer', async () => {
    expect(await resolveDownload(file, reply([]))).toBeNull();
    expect(await resolveDownload(file, reply([{ name, browser_download_url: base + name, state: 'starter' }]))).toBeNull();
    expect(await resolveDownload(file, { fetchImpl: async () => { throw new Error('offline'); } })).toBeNull();
  });
  it('knows the tutorial case, which is not one of the user’s own', () => {
    expect(createSampleProject().project.id).toBe(SAMPLE_CASE_ID);
  });
});
