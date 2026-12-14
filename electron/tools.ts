/**
 * Runs catalog OSINT tools from the main process.
 *
 * - PyPI tools live in isolated Python virtual environments:
 *   <userData>/tools/<id>/  (installed with `python -m venv` + `pip install <package>`)
 * - System tools (such as ExifTool) use an existing executable detected on PATH
 *   or standard package-manager locations, without modifying anything system-wide.
 * - Only ids from TOOL_CATALOG are accepted; the command line is built here from
 *   the catalog, the renderer only supplies a validated input value.
 * - Processes are spawned without a shell, in a throw-away working directory,
 *   with a hard timeout, and can be cancelled.
 */
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { routeTool, toolRouting, PROXY_EXTRAS, type NetworkSettings, DEFAULT_NETWORK } from '../src/services/tools/proxy';
import {
  TOOL_CATALOG,
  buildToolArgs,
  getToolSpec,
  isSystemTool,
  normaliseToolInput,
  systemInstallHint,
  toolBinName,
  type ToolSpec,
} from '../src/services/tools/catalog';
import { hasPortablePython, installPortablePython, portablePythonExe } from './python';

const MAX_OUTPUT = 5 * 1024 * 1024;
const isWin = process.platform === 'win32';

export interface ToolStatus {
  id: string;
  installed: boolean;
  version?: string;
  installedAt?: string;
  /** True when provided by a system binary rather than a PyPI venv. */
  system?: boolean;
  /** Suggested system install command when a system binary is missing. */
  installHint?: string;
}

export interface PythonInfo {
  found: boolean;
  /** Display form, e.g. "python3" or the portable interpreter path. */
  command?: string;
  version?: string;
  /** True when it is TRACE's own portable Python. */
  managed?: boolean;
  /** Executable and leading args (kept separate: paths may contain spaces). */
  exe?: string;
  pre?: string[];
}

type Log = (line: string, stream: 'stdout' | 'stderr' | 'info') => void;

/** Standard package-manager folders that GUI Electron apps on macOS/Linux/Windows may miss in PATH. */
function systemSearchDirs(): string[] {
  const fromPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const home = os.homedir();
  const extras = isWin
    ? [
        'C:\\Program Files\\ExifTool',
        'C:\\Program Files (x86)\\ExifTool',
        path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links'),
        'C:\\ProgramData\\chocolatey\\bin',
        path.join(home, 'scoop', 'shims'),
      ]
    : [
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/opt/local/bin',
        '/run/current-system/sw/bin',
        path.join(home, '.nix-profile', 'bin'),
        '/nix/var/nix/profiles/default/bin',
        '/usr/bin',
        '/bin',
      ];
  return [...new Set([...fromPath, ...extras])];
}

function isExecutableFile(p: string): boolean {
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return false;
    if (!isWin) fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Kills a process and everything it started (tools may spawn helpers). */
function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return;
  if (isWin) {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM'); // whole process group (spawned detached)
  } catch {
    child.kill('SIGTERM');
  }
  setTimeout(() => {
    try {
      process.kill(-child.pid!, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }, 3000).unref();
}

export class ToolManager {
  private running = new Map<string, ChildProcess>();
  private python: PythonInfo | null = null;
  private systemVersions = new Map<string, string>();

  /**
   * @param root        folder for tool virtual environments
   * @param pythonRoot  folder for TRACE's portable Python (installed on demand)
   */
  constructor(
    private readonly root: string,
    private readonly pythonRoot: string = path.join(path.dirname(root), 'python'),
    /** Current network settings (proxy / Tor); read on every run. */
    private readonly getNetwork: () => NetworkSettings = () => DEFAULT_NETWORK,
    /** Called with what is about to leave the computer, for the outbound log. */
    private readonly onOutbound: (e: { tool: string; via: string }) => void = () => {},
    /** Optional override search dirs for system binaries (used in isolated unit tests). */
    private readonly systemDirs?: string[],
  ) {}

  private dir(spec: ToolSpec) {
    return path.join(this.root, spec.id);
  }
  private venvBin(spec: ToolSpec, name: string) {
    return isWin ? path.join(this.dir(spec), 'Scripts', `${name}.exe`) : path.join(this.dir(spec), 'bin', name);
  }
  private marker(spec: ToolSpec) {
    return path.join(this.dir(spec), '.trace-tool.json');
  }

  /** Resolves a system binary tool on disk (checks local test override under root/<id>/bin first, then system dirs). */
  findSystemBin(spec: ToolSpec): string | null {
    if (!spec.system) return null;
    const localOverride = this.venvBin(spec, spec.system.bin);
    if (isExecutableFile(localOverride)) return localOverride;
    const names = isWin ? [`${spec.system.bin}.exe`, `${spec.system.bin}.bat`, spec.system.bin] : [spec.system.bin];
    const dirs = this.systemDirs ?? systemSearchDirs();
    for (const d of dirs) {
      for (const n of names) {
        const candidate = path.join(d, n);
        if (isExecutableFile(candidate)) return candidate;
      }
    }
    return null;
  }

  /** Reads version strings for detected system binaries so status() can report them without blocking. */
  async probeSystemTools(): Promise<void> {
    await Promise.all(
      TOOL_CATALOG.filter(isSystemTool).map(
        (spec) =>
          new Promise<void>((resolve) => {
            const exe = this.findSystemBin(spec);
            if (!exe) {
              this.systemVersions.delete(spec.id);
              resolve();
              return;
            }
            const verArgs = spec.id === 'exiftool' ? ['-ver'] : ['--version'];
            execFile(exe, verArgs, { timeout: 4000 }, (err, stdout) => {
              const v = !err ? String(stdout || '').trim().split(/\s+/)[0] : '';
              if (v && /^[\d.]+/.test(v)) this.systemVersions.set(spec.id, v);
              resolve();
            });
          }),
      ),
    );
  }

  private probe(exe: string, pre: string[]): Promise<string | null> {
    return new Promise((resolve) =>
      execFile(exe, [...pre, '--version'], { timeout: 8000 }, (err, stdout, stderr) => {
        const m = !err && /Python (3)\.(\d+)\.(\d+)/.exec(`${stdout}${stderr}`);
        resolve(m && Number(m[2]) >= 9 ? `${m[1]}.${m[2]}.${m[3]}` : null);
      }),
    );
  }

  /** TRACE's portable Python first (known-good), then the system one. */
  async findPython(force = false): Promise<PythonInfo> {
    if (this.python && !force) return this.python;
    if (hasPortablePython(this.pythonRoot)) {
      const exe = portablePythonExe(this.pythonRoot);
      const v = await this.probe(exe, []);
      if (v) return (this.python = { found: true, managed: true, exe, pre: [], command: 'TRACE portable Python', version: v });
    }
    const candidates: [string, string[]][] = isWin
      ? [
          ['py', ['-3']],
          ['python', []],
          ['python3', []],
        ]
      : [
          ['python3', []],
          ['python', []],
        ];
    for (const [cmd, pre] of candidates) {
      const v = await this.probe(cmd, pre);
      if (v) return (this.python = { found: true, managed: false, exe: cmd, pre, command: [cmd, ...pre].join(' '), version: v });
    }
    return (this.python = { found: false });
  }

  /** Downloads TRACE's portable Python (verified) when no usable Python exists. */
  async installPython(log: Log): Promise<{ ok: boolean; error?: string }> {
    const r = await installPortablePython(this.pythonRoot, log);
    await this.findPython(true);
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }

  status(): ToolStatus[] {
    const isNixOS = !isWin && fs.existsSync('/etc/NIXOS');
    return TOOL_CATALOG.map((spec) => {
      if (isSystemTool(spec)) {
        const exe = this.findSystemBin(spec);
        const installed = Boolean(exe);
        return {
          id: spec.id,
          installed,
          version: installed ? this.systemVersions.get(spec.id) : undefined,
          system: true,
          installHint: systemInstallHint(spec, process.platform, isNixOS),
        };
      }
      const installed = Boolean(spec.pip && fs.existsSync(this.venvBin(spec, spec.pip.bin)));
      let meta: { version?: string; installed_at?: string } = {};
      try {
        meta = JSON.parse(fs.readFileSync(this.marker(spec), 'utf-8'));
      } catch {
        /* no marker */
      }
      return {
        id: spec.id,
        installed,
        version: installed ? meta.version : undefined,
        installedAt: installed ? meta.installed_at : undefined,
      };
    });
  }

  private exec(
    cmd: string,
    args: string[],
    log: Log,
    opts: { cwd?: string; timeoutMs: number; runId?: string; capture?: boolean; env?: Record<string, string> },
  ) {
    return new Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean; cancelled: boolean }>((resolve) => {
      const child = spawn(cmd, args, {
        cwd: opts.cwd,
        shell: false,
        windowsHide: true,
        // Own process group on POSIX so Stop / timeout can kill helpers too.
        detached: !isWin,
        env: {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          PYTHONUNBUFFERED: '1',
          NO_COLOR: '1',
          PIP_DISABLE_PIP_VERSION_CHECK: '1',
          ...(opts.env ?? {}),
        },
      });
      if (opts.runId) this.running.set(opts.runId, child);
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let cancelled = false;
      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child);
      }, opts.timeoutMs);
      const pipe = (stream: NodeJS.ReadableStream | null, name: 'stdout' | 'stderr') => {
        let buf = '';
        stream?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf-8');
          if (name === 'stdout' && opts.capture && stdout.length < MAX_OUTPUT) stdout += text;
          if (name === 'stderr' && stderr.length < 64 * 1024) stderr += text;
          buf += text;
          const parts = buf.split(/\r?\n|\r/);
          buf = parts.pop() ?? '';
          parts.forEach((l) => l.trim() && log(l, name));
        });
        stream?.on('end', () => buf.trim() && log(buf, name));
      };
      pipe(child.stdout, 'stdout');
      pipe(child.stderr, 'stderr');
      child.on('error', (err) => {
        log(String(err.message || err), 'stderr');
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        if (opts.runId) {
          if (!this.running.has(opts.runId)) cancelled = true;
          this.running.delete(opts.runId);
        }
        if (signal && !timedOut && !cancelled) cancelled = true;
        resolve({ code, stdout, stderr, timedOut, cancelled });
      });
    });
  }

  async install(id: string, log: Log): Promise<{ ok: boolean; error?: string }> {
    const spec = getToolSpec(id);
    if (!spec) return { ok: false, error: 'Unknown tool' };
    if (!spec.pip) {
      const hint = systemInstallHint(spec, process.platform, !isWin && fs.existsSync('/etc/NIXOS'));
      return {
        ok: false,
        error: `${spec.name} is a system binary. Install it with your package manager${hint ? ` (${hint})` : ''}, then refresh Tools.`,
      };
    }
    let py = await this.findPython(true);
    if (!py.found) {
      log('Python 3.9+ not found on this computer — installing a portable Python for TRACE.', 'info');
      const r = await this.installPython(log);
      if (!r.ok) return { ok: false, error: r.error };
      py = await this.findPython(true);
    }
    if (!py.found || !py.exe) return { ok: false, error: 'Python is not available.' };
    const dir = this.dir(spec);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(this.root, { recursive: true });
    log(`Creating virtual environment (${py.command} ${py.version})…`, 'info');
    const venv = await this.exec(py.exe, [...(py.pre ?? []), '-m', 'venv', dir], log, { timeoutMs: 120_000 });
    if (venv.code !== 0) {
      fs.rmSync(dir, { recursive: true, force: true });
      return { ok: false, error: 'Could not create a Python virtual environment.' };
    }
    const extras = PROXY_EXTRAS[spec.id] ?? [];
    log(`pip install ${[spec.pip.package, ...extras].join(' ')}`, 'info');
    const vpy = this.venvBin(spec, 'python');
    const pip = await this.exec(vpy, ['-m', 'pip', 'install', '--no-input', spec.pip.package, ...extras], log, { timeoutMs: 600_000 });
    if (pip.code !== 0 || !fs.existsSync(this.venvBin(spec, spec.pip.bin))) {
      fs.rmSync(dir, { recursive: true, force: true });
      return { ok: false, error: pip.timedOut ? 'Installation timed out.' : 'pip install failed — see the log.' };
    }
    const version = await this.installedVersion(spec);
    fs.writeFileSync(
      this.marker(spec),
      JSON.stringify({ package: spec.pip.package, version, extras, installed_at: new Date().toISOString() }, null, 2),
    );
    log(`Installed ${spec.name} ${version ?? ''}`.trim(), 'info');
    return { ok: true };
  }

  /** Installed PyPI tools that have a newer version on PyPI which fits their Python. Nothing is installed. */
  async checkUpdates(): Promise<{ updates: { id: string; version: string }[]; failed: string[] }> {
    const updates: { id: string; version: string }[] = [];
    const failed: string[] = [];
    const installed = new Set(this.status().filter((t) => t.installed && !t.system).map((t) => t.id));
    await Promise.all(
      TOOL_CATALOG.filter((spec) => installed.has(spec.id) && spec.pip).map(async (spec) => {
        const args = ['-m', 'pip', 'install', '--no-input', '--upgrade', '--no-deps', '--dry-run', '--quiet', '--report', '-', spec.pip!.package];
        const r = await this.exec(this.venvBin(spec, 'python'), args, () => {}, { timeoutMs: 60_000, capture: true });
        try {
          if (r.code !== 0) throw new Error('pip failed');
          const report = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))) as { install?: { metadata?: { version?: string } }[] };
          const version = report.install?.[0]?.metadata?.version;
          if (version) updates.push({ id: spec.id, version });
        } catch {
          failed.push(spec.id);
        }
      }),
    );
    return { updates, failed };
  }

  /** Upgrades a PyPI tool in place. When pip fails, the installed version stays. */
  async update(id: string, log: Log): Promise<{ ok: boolean; error?: string }> {
    const spec = getToolSpec(id);
    if (!spec) return { ok: false, error: 'Unknown tool' };
    if (!spec.pip) return { ok: false, error: `${spec.name} is managed by your system package manager.` };
    if (!fs.existsSync(this.venvBin(spec, spec.pip.bin))) return { ok: false, error: `${spec.name} is not installed` };
    const vpy = this.venvBin(spec, 'python');
    log(`pip install --upgrade ${spec.pip.package}`, 'info');
    const pip = await this.exec(vpy, ['-m', 'pip', 'install', '--no-input', '--upgrade', spec.pip.package], log, { timeoutMs: 600_000 });
    if (pip.code !== 0) return { ok: false, error: pip.timedOut ? 'The update timed out.' : 'pip could not update the tool. See the log.' };
    const version = await this.installedVersion(spec);
    let meta: Record<string, unknown> = {};
    try {
      meta = JSON.parse(fs.readFileSync(this.marker(spec), 'utf-8'));
    } catch {
      /* no marker */
    }
    fs.writeFileSync(
      this.marker(spec),
      JSON.stringify({ ...meta, package: spec.pip.package, version, updated_at: new Date().toISOString() }, null, 2),
    );
    log(`Updated ${spec.name} to ${version ?? 'the latest version'}`, 'info');
    return { ok: true };
  }

  private async installedVersion(spec: ToolSpec): Promise<string | undefined> {
    if (!spec.pip) return undefined;
    const show = await this.exec(this.venvBin(spec, 'python'), ['-m', 'pip', 'show', spec.pip.package], () => {}, {
      timeoutMs: 30_000,
      capture: true,
    });
    return /^Version:\s*(\S+)/m.exec(show.stdout)?.[1];
  }

  /** Tools installed before proxy support lack the SOCKS helper packages; add them on first proxied run. */
  private async ensureExtras(spec: ToolSpec, log: Log): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!spec.pip) return { ok: true };
    const extras = PROXY_EXTRAS[spec.id] ?? [];
    if (extras.length === 0) return { ok: true };
    let meta: { extras?: string[] } = {};
    try {
      meta = JSON.parse(fs.readFileSync(this.marker(spec), 'utf-8'));
    } catch {
      /* no marker */
    }
    if (extras.every((e) => meta.extras?.includes(e))) return { ok: true };
    log(`Adding proxy support (${extras.join(', ')})…`, 'info');
    const r = await this.exec(this.venvBin(spec, 'python'), ['-m', 'pip', 'install', '--no-input', ...extras], log, { timeoutMs: 300_000 });
    if (r.code !== 0) return { ok: false, error: 'Could not add proxy support to this tool. Turn the proxy off or reinstall the tool.' };
    try {
      fs.writeFileSync(this.marker(spec), JSON.stringify({ ...meta, extras, updated_at: new Date().toISOString() }, null, 2));
    } catch {
      /* marker is advisory */
    }
    return { ok: true };
  }

  uninstall(id: string): { ok: boolean; error?: string } {
    const spec = getToolSpec(id);
    if (!spec) return { ok: false, error: 'Unknown tool' };
    if (!spec.pip) return { ok: false, error: `${spec.name} is a system binary and is not managed by TRACE.` };
    const dir = this.dir(spec);
    if (path.dirname(path.resolve(dir)) !== path.resolve(this.root)) return { ok: false, error: 'Refusing to delete outside the tools folder' };
    fs.rmSync(dir, { recursive: true, force: true });
    return { ok: true };
  }

  async run(id: string, rawInput: string, runId: string, log: Log) {
    const spec = getToolSpec(id);
    if (!spec) return { ok: false as const, error: 'Unknown tool' };
    const input = normaliseToolInput(spec.input.kind, rawInput);
    if (!input.ok) return { ok: false as const, error: input.error };

    const bin = isSystemTool(spec) ? this.findSystemBin(spec) : this.venvBin(spec, spec.pip!.bin);
    if (!bin || !fs.existsSync(bin)) {
      const hint = isSystemTool(spec) ? systemInstallHint(spec, process.platform, !isWin && fs.existsSync('/etc/NIXOS')) : undefined;
      return {
        ok: false as const,
        error: hint ? `${spec.name} is not installed on this system (install with: ${hint})` : `${spec.name} is not installed`,
      };
    }

    if (spec.input.kind === 'file') {
      try {
        const st = await fs.promises.stat(input.value);
        if (!st.isFile()) return { ok: false as const, error: 'The selected path is not a regular file.' };
      } catch {
        return { ok: false as const, error: `File not found: ${input.value}` };
      }
    }

    if (this.running.has(runId)) return { ok: false as const, error: 'Run id already in use' };

    const route = routeTool(spec.id, spec.name, this.getNetwork());
    if (!route.ok) return { ok: false as const, error: route.error };
    if (route.via) {
      const missing = await this.ensureExtras(spec, log);
      if (!missing.ok) return { ok: false as const, error: missing.error };
    }

    const isLocal = toolRouting(spec.id) === 'local';
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), `trace-${spec.id}-`));
    const args = [...route.args, ...buildToolArgs(spec, input.value)];
    log(
      isLocal ? 'Local file inspection (offline, no network)' : route.via ? `Routing through ${route.via}` : 'Direct connection (no proxy)',
      'info',
    );
    log(`$ ${toolBinName(spec)} ${args.join(' ')}`, 'info');
    if (!isLocal) {
      this.onOutbound({ tool: spec.name, via: route.via ?? 'direct' });
    }
    const started = Date.now();
    try {
      const r = await this.exec(bin, args, log, { cwd, timeoutMs: spec.timeoutSec * 1000, runId, capture: true, env: route.env });
      return {
        ok: true as const,
        value: input.value,
        exitCode: r.code,
        stdout: r.stdout,
        stderrTail: r.stderr.slice(-4000),
        timedOut: r.timedOut,
        cancelled: r.cancelled,
        durationMs: Date.now() - started,
        startedAt: new Date(started).toISOString(),
      };
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }

  cancel(runId: string): boolean {
    const child = this.running.get(runId);
    if (!child) return false;
    this.running.delete(runId);
    killTree(child);
    return true;
  }

  cancelAll() {
    for (const id of [...this.running.keys()]) this.cancel(id);
  }
}
