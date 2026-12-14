{
  description = "Trace: local-first OSINT investigation and link analysis";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      # package.json uses Electron 41, which nixpkgs marks EOL (insecure) and
      # refuses to build; use the oldest Electron nixpkgs still supports.
      electronFor = pkgs: pkgs.electron_43 or pkgs.electron;
      # Full revision; build/buildId.ts keeps the first 12 characters.
      commit = self.rev or self.dirtyRev or "unknown";
    in
    {
      packages = forAllSystems (pkgs: rec {
        trace = pkgs.callPackage ./nix/package.nix {
          electron = electronFor pkgs;
          src = self;
          inherit commit;
          buildTime = self.lastModified or null;
        };
        default = trace;
      });

      apps = forAllSystems (pkgs: {
        default = {
          type = "app";
          program = "${self.packages.${pkgs.system}.trace}/bin/trace";
        };
        mcp = {
          type = "app";
          program = "${self.packages.${pkgs.system}.trace}/bin/trace-mcp";
        };
      });

      overlays.default = final: _prev: {
        trace-osint = final.callPackage ./nix/package.nix {
          electron = electronFor final;
          src = self;
          inherit commit;
          buildTime = self.lastModified or null;
        };
      };

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.nodejs_22
            pkgs.python312
            pkgs.git
          ];
          # Use Electron from nixpkgs instead of the npm download (which does not run on NixOS).
          ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
          ELECTRON_OVERRIDE_DIST_PATH =
            if pkgs.stdenv.isDarwin then "${electronFor pkgs}/Applications" else "${electronFor pkgs}/bin";
        };
      });

      checks = forAllSystems (pkgs: {
        build = self.packages.${pkgs.system}.trace;
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
