/** What kind of computer or phone the web version runs on. Nothing is sent anywhere. */

export type OsName = 'mac' | 'win' | 'linux' | 'other';
export type ArchName = 'arm64' | 'x86_64';

export interface DeviceHints {
  userAgent?: string;
  /** navigator.userAgentData.platform */
  uaDataPlatform?: string;
  /** High-entropy `architecture` value: "arm" | "x86" | "" */
  uaDataArchitecture?: string;
  maxTouchPoints?: number;
  /** The shorter side of the screen (not the window) in CSS pixels. */
  screenShortSide?: number;
}

/** Below this, a touch screen belongs to a phone: the smallest iPad is 744, small Android tablets are 600. */
const TABLET_SHORT_SIDE = 600;

/**
 * Phones only: tablets and narrow desktop windows open the app. The screen size also
 * catches phones that ask for the desktop site and so claim to be a Mac or Linux PC.
 */
export function isPhone({ userAgent = '', maxTouchPoints = 0, screenShortSide = Infinity }: DeviceHints): boolean {
  if (/iPhone|iPod/.test(userAgent)) return true;
  return maxTouchPoints > 0 && screenShortSide > 0 && screenShortSide < TABLET_SHORT_SIDE;
}

function osOf(hints: DeviceHints): OsName {
  const p = hints.uaDataPlatform?.toLowerCase();
  if (p === 'macos') return 'mac';
  if (p === 'windows') return 'win';
  if (p === 'linux' || p === 'chrome os' || p === 'chromeos') return 'linux';
  if (p === 'android' || p === 'ios') return 'other';
  const ua = hints.userAgent ?? '';
  if (/android|iphone|ipad|ipod/i.test(ua)) return 'other';
  if (/windows/i.test(ua)) return 'win';
  // iPadOS reports a desktop Mac; touch points give it away.
  if (/macintosh|mac os x/i.test(ua)) return (hints.maxTouchPoints ?? 0) > 1 ? 'other' : 'mac';
  if (/linux|x11|cros/i.test(ua)) return 'linux';
  return 'other';
}

/** Browsers report Apple Silicon and Intel Macs alike, so `arch` is a guess unless `archKnown`. */
export function detectSystem(hints: DeviceHints): { os: OsName; arch: ArchName; archKnown: boolean } {
  const os = osOf(hints);
  const reported = hints.uaDataArchitecture?.toLowerCase();
  if (reported === 'arm') return { os, arch: 'arm64', archKnown: true };
  if (reported === 'x86') return { os, arch: 'x86_64', archKnown: true };
  return { os, arch: os === 'mac' ? 'arm64' : 'x86_64', archKnown: false };
}

type NavigatorUaData = Navigator & {
  userAgentData?: { platform?: string; getHighEntropyValues?: (hints: string[]) => Promise<{ architecture?: string }> };
};

export function deviceHints(): DeviceHints {
  const nav = navigator as NavigatorUaData;
  return {
    userAgent: nav.userAgent,
    uaDataPlatform: nav.userAgentData?.platform,
    maxTouchPoints: nav.maxTouchPoints,
    screenShortSide: Math.min(window.screen.width, window.screen.height),
  };
}

export async function deviceHintsWithArch(): Promise<DeviceHints> {
  const architecture = await (navigator as NavigatorUaData).userAgentData?.getHighEntropyValues?.(['architecture']).catch(() => undefined);
  return { ...deviceHints(), uaDataArchitecture: architecture?.architecture };
}
