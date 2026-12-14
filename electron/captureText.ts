/**
 * Offline OCR and async capture-text reader for Electron main process.
 *
 * - Zero network requests: uses a local `tesseract` binary when installed or
 *   macOS's built-in Apple Vision framework (`VNRecognizeTextRequest` via `/usr/bin/swift`).
 * - Never blocks on cloud files: reads capture files asynchronously via `readText`
 *   from `caseReader.ts` and `fs.promises`.
 * - Caches on-demand OCR results for existing captures under
 *   `<caseDir>/.trace/ocr/<sourceId>/<captureId>.txt` so original SHA-256-verified
 *   evidence files in `<caseDir>/evidence/` are never modified after capture.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { exists, readText } from './caseReader';
import { evidenceDir } from './evidenceStore';
import { extractTextFromMhtml, MAX_EXTRACTED_CHARS } from '../src/services/evidence/captureText';

const OCR_TIMEOUT_MS = 25_000;
/** The first run after a restart or system update took almost a minute while macOS prepared Swift; later ones take 1–2 s. */
const VISION_TIMEOUT_MS = 90_000;
const ID_RE = /^[a-zA-Z0-9_\-.]{1,128}$/;
const CAPTURE_ID_RE = /^[0-9A-Za-z_-]{1,40}$/;

const EXTRA_BIN_DIRS =
  process.platform === 'win32'
    ? ['C:\\Program Files\\Tesseract-OCR', 'C:\\Program Files (x86)\\Tesseract-OCR']
    : ['/opt/homebrew/bin', '/usr/local/bin', '/run/current-system/sw/bin', '/nix/var/nix/profiles/default/bin', '/usr/bin'];

function findTesseract(): string | null {
  const exe = process.platform === 'win32' ? 'tesseract.exe' : 'tesseract';
  const dirs = [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), ...EXTRA_BIN_DIRS];
  for (const dir of dirs) {
    const candidate = path.join(dir, exe);
    try {
      const st = fs.statSync(candidate);
      if (st.isFile()) return candidate;
    } catch {
      /* continue */
    }
  }
  return null;
}

function execFileText(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      if (err) return reject(err);
      resolve(String(stdout ?? ''));
    });
  });
}

const TESSERACT_LANGS: Record<string, string> = {
  en: 'eng', uk: 'ukr', ru: 'rus', pl: 'pol', de: 'deu', fr: 'fra', es: 'spa', it: 'ita', pt: 'por', cs: 'ces', ro: 'ron', tr: 'tur',
};

/** Languages for Tesseract: those of this computer plus English, as far as they are installed. */
export function tesseractLanguages(preferred: string[], installed: string[]): string[] {
  const wanted = [...preferred.map((l) => TESSERACT_LANGS[l.toLowerCase().split(/[-_]/)[0]]), 'eng'];
  return [...new Set(wanted)].filter((l) => !!l && installed.includes(l)).slice(0, 4);
}

async function tesseractLanguageArgs(tess: string, preferred: string[]): Promise<string[]> {
  const list = await execFileText(tess, ['--list-langs'], 5000).catch(() => '');
  const langs = tesseractLanguages(preferred, list.split(/\r?\n/).map((l) => l.trim()));
  return langs.length > 0 ? ['-l', langs.join('+')] : [];
}

/** Without Apple's command line tools /usr/bin/swift only opens an installer window, so ask first. */
const hasSwift = () => execFileText('/usr/bin/xcode-select', ['-p'], 5000).then((p) => p.trim().length > 0, () => false);

const MAC_VISION_SWIFT = `
import Foundation
import Vision
import AppKit

let args = CommandLine.arguments
guard args.count > 1 else { exit(1) }
let url = URL(fileURLWithPath: args[1])
guard let img = NSImage(contentsOf: url),
      let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  exit(2)
}
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.usesLanguageCorrection = true
if #available(macOS 13.0, *) { req.automaticallyDetectsLanguage = true }
let handler = VNImageRequestHandler(cgImage: cg, options: [:])
try handler.perform([req])
let lines = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }
print(lines.joined(separator: "\\n"))
`;

/** Runs offline OCR on a local image path (macOS Vision, or `tesseract`). */
export async function runOfflineOcr(imagePath: string, languages: string[] = []): Promise<{ ok: true; text: string; engine: string } | { ok: false; error: string }> {
  let failure = '';
  // Apple Vision first on a Mac: it knows many more languages than Tesseract's default install.
  if (process.platform === 'darwin' && (await hasSwift())) {
    try {
      const out = await execFileText('/usr/bin/swift', ['-e', MAC_VISION_SWIFT, imagePath], VISION_TIMEOUT_MS);
      return { ok: true, text: out.trim().slice(0, MAX_EXTRACTED_CHARS), engine: 'macos-vision' };
    } catch (e: any) {
      failure = e?.message || 'macOS Vision OCR failed';
    }
  }
  const tess = findTesseract();
  if (tess) {
    try {
      const out = await execFileText(tess, [imagePath, 'stdout', ...(await tesseractLanguageArgs(tess, languages)), '--loglevel', 'ERROR'], OCR_TIMEOUT_MS);
      return { ok: true, text: out.trim().slice(0, MAX_EXTRACTED_CHARS), engine: 'tesseract' };
    } catch (e: any) {
      failure = e?.message || 'Tesseract OCR failed';
    }
  }
  if (failure) return { ok: false, error: failure };

  return {
    ok: false,
    error: 'No offline OCR engine found. Install Tesseract (e.g. "brew install tesseract" or "apt install tesseract-ocr").',
  };
}

function ocrCachePath(projectDir: string, sourceId: string, captureId: string): string {
  if (!ID_RE.test(sourceId) || sourceId === '.' || sourceId === '..') throw new Error('Invalid source id');
  if (!CAPTURE_ID_RE.test(captureId)) throw new Error('Invalid capture id');
  const root = path.resolve(projectDir, '.trace', 'ocr');
  const file = path.resolve(root, sourceId, `${captureId}.txt`);
  if (!file.startsWith(root + path.sep)) throw new Error('Invalid OCR cache path');
  return file;
}

/** Runs offline OCR on a preserved capture's `screenshot.png`. Writes nothing; see saveOcrText. */
export async function ocrEvidenceCapture(
  projectDir: string,
  sourceId: string,
  captureId: string,
  languages: string[] = [],
): Promise<{ ok: true; text: string; engine: string } | { ok: false; error: string }> {
  const capDir = evidenceDir(projectDir, sourceId, captureId);
  const screenshotPath = path.join(capDir, 'screenshot.png');
  try {
    const st = await fs.promises.lstat(screenshotPath);
    if (!st.isFile() || st.isSymbolicLink()) return { ok: false, error: 'Capture has no screenshot.png' };
  } catch {
    return { ok: false, error: 'Capture screenshot.png not found' };
  }

  return runOfflineOcr(screenshotPath, languages);
}

/** Keeps recognised text in `.trace/ocr/`. Does nothing when the case was locked or removed meanwhile. */
export async function saveOcrText(projectDir: string, sourceId: string, captureId: string, text: string): Promise<void> {
  if (!(await exists(path.join(projectDir, 'project.md')))) return;
  const cacheFile = ocrCachePath(projectDir, sourceId, captureId);
  await fs.promises.mkdir(path.dirname(cacheFile), { recursive: true });
  const tmp = `${cacheFile}.tmp.${Date.now()}`;
  await fs.promises.writeFile(tmp, text, 'utf-8');
  await fs.promises.rename(tmp, cacheFile);
}

const isMissing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT';

async function readOptionalText(filePath: string): Promise<string> {
  try {
    const st = await fs.promises.lstat(filePath);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 15 * 1024 * 1024) return '';
    // Only online: opening a case must not download all of its evidence.
    if (st.blocks === 0 && st.size > 4096) return '';
    return await readText(filePath);
  } catch (e) {
    if (isMissing(e)) return '';
    return '';
  }
}

/**
 * Reads all searchable captured-page text (`page.txt`, or extracted from `page.mhtml`)
 * and OCR text (`ocr.txt` and `.trace/ocr/<sourceId>/<captureId>.txt`) for a project,
 * keyed by `sourceId`. Uses only async I/O.
 */
export async function readProjectCaptureTexts(projectDir: string): Promise<Record<string, string>> {
  const evidenceRoot = path.join(projectDir, 'evidence');
  let sourceDirs: fs.Dirent[];
  try {
    sourceDirs = await fs.promises.readdir(evidenceRoot, { withFileTypes: true });
  } catch {
    return {};
  }

  const out: Record<string, string> = {};

  for (const sEntry of sourceDirs) {
    if (!sEntry.isDirectory() || sEntry.isSymbolicLink() || !ID_RE.test(sEntry.name)) continue;
    const sourceId = sEntry.name;
    let capDirs: fs.Dirent[];
    try {
      capDirs = await fs.promises.readdir(path.join(evidenceRoot, sourceId), { withFileTypes: true });
    } catch {
      continue;
    }

    const chunks: string[] = [];
    for (const cEntry of capDirs) {
      if (!cEntry.isDirectory() || cEntry.isSymbolicLink() || !CAPTURE_ID_RE.test(cEntry.name)) continue;
      const capId = cEntry.name;
      const capPath = path.join(evidenceRoot, sourceId, capId);

      const [pageTxt, ocrTxt, cachedOcr] = await Promise.all([
        readOptionalText(path.join(capPath, 'page.txt')),
        readOptionalText(path.join(capPath, 'ocr.txt')),
        readOptionalText(ocrCachePath(projectDir, sourceId, capId)),
      ]);

      if (pageTxt.trim()) {
        chunks.push(pageTxt.trim());
      } else {
        const mhtml = await readOptionalText(path.join(capPath, 'page.mhtml'));
        if (mhtml) {
          await new Promise((r) => setImmediate(r)); // parsing is synchronous; let the app breathe between archives
          const extracted = extractTextFromMhtml(mhtml);
          if (extracted) chunks.push(extracted);
        }
      }

      if (ocrTxt.trim()) chunks.push(ocrTxt.trim());
      if (cachedOcr.trim() && cachedOcr.trim() !== ocrTxt.trim()) chunks.push(cachedOcr.trim());
    }

    if (chunks.length > 0) {
      out[sourceId] = chunks.join('\n\n').slice(0, MAX_EXTRACTED_CHARS);
    }
  }

  return out;
}
