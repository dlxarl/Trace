# Nix

Trace ships a Nix flake (`flake.nix`) for Linux (x86_64, aarch64) and macOS (Apple Silicon, Intel).

## Run or install

```bash
nix run github:dlxarl/Trace            # start Trace
nix run github:dlxarl/Trace#mcp        # start the read-only MCP server on stdio
nix profile install github:dlxarl/Trace
```

The package provides two commands:

| Command | What it is |
| :--- | :--- |
| `trace` | the desktop app, on Electron from nixpkgs |
| `trace-mcp` | the MCP server (see [MCP.md](MCP.md)); use it as the `command` in your MCP client configuration |

On Linux a desktop entry and icon are installed. On macOS `trace` is a command (no `.app` bundle yet).

## NixOS, nix-darwin, home-manager

```nix
{
  inputs.trace.url = "github:dlxarl/Trace";

  outputs = { nixpkgs, trace, ... }: {
    nixosConfigurations.my-host = nixpkgs.lib.nixosSystem {
      modules = [
        { nixpkgs.overlays = [ trace.overlays.default ]; }
        ({ pkgs, ... }: { environment.systemPackages = [ pkgs.trace-osint ]; })
        # home-manager: home.packages = [ pkgs.trace-osint ];
      ];
    };
  };
}
```

The overlay adds the package as `trace-osint`, so it does not clash with other packages named `trace`. Or use it directly: `trace.packages.${system}.default`.

Set `NIXOS_OZONE_WL=1` to run natively on Wayland.

## Tools and Python

The `trace` wrapper puts Python 3.12 from nixpkgs on `PATH` (the version the portable Python uses and the tools are tested with), so the **Tools** tab creates its virtual environments with it. TRACE's portable Python (python-build-standalone) is not used on NixOS: its binaries need `/lib64/ld-linux*`, which NixOS does not have. If you run the AppImage on NixOS instead, add `python3` to your packages (or enable `programs.nix-ld`).

Some tools install Python packages with native extensions from PyPI; if one fails to build on NixOS, the install log in the Tools tab shows the compiler error.

## Updates

**Check for Updates** still compares with GitHub releases, but the app is updated through Nix: `nix profile upgrade` for a profile install, or `nix flake update trace` in the flake that pins it.

## Development

```bash
nix develop        # Node.js 22, Python 3 and Electron from nixpkgs
npm install
npm run dev:electron
```

In the dev shell `ELECTRON_SKIP_BINARY_DOWNLOAD` and `ELECTRON_OVERRIDE_DIST_PATH` make `npm` use Electron from nixpkgs instead of downloading its own (which does not run on NixOS).

### When `package-lock.json` changes

`nix/package.nix` pins the npm dependencies with `npmDepsHash`. After changing dependencies:

1. set `npmDepsHash = lib.fakeHash;`
2. run `nix build`; it fails and prints `got: sha256-…`
3. paste that hash into `npmDepsHash` and build again.

The **Nix** GitHub workflow prints the new hash as an error annotation when it is out of date.

Update nixpkgs with `nix flake update`. `flake.nix` uses `electron_43`: nixpkgs marks Electron 41 (the version in `package.json`) end-of-life and refuses to build it. Keep `electronFor` on the oldest Electron that nixpkgs still supports, and move it together with `package.json` when Electron is upgraded.
