{
  lib,
  stdenv,
  buildNpmPackage,
  nodejs_22,
  electron,
  python312,
  makeWrapper,
  makeDesktopItem,
  copyDesktopItems,
  src,
  commit ? "unknown",
  # Commit time (seconds); otherwise Nix's default SOURCE_DATE_EPOCH (1980) ends up in the build id.
  buildTime ? null,
}:

let
  pkg = lib.importJSON ../package.json;
in
buildNpmPackage {
  pname = "trace";
  version = pkg.version;
  inherit src;

  nodejs = nodejs_22;

  # After any change to package-lock.json: set this to lib.fakeHash, run
  # `nix build`, and paste the hash Nix reports (see docs/NIX.md).
  npmDepsHash = "sha256-EgF/+CBIZRm9HzAXisjpoDAxAADGPZFD55I+YfDmL2g=";

  env = {
    ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
    # Read by build/buildId.ts: there is no .git inside the Nix sandbox.
    TRACE_BUILD_COMMIT = commit;
  }
  // lib.optionalAttrs (buildTime != null) { SOURCE_DATE_EPOCH = toString buildTime; };

  npmBuildScript = "build:electron";

  nativeBuildInputs = [
    makeWrapper
  ]
  ++ lib.optionals stdenv.hostPlatform.isLinux [ copyDesktopItems ];

  # Same layout as a development checkout: electron/main.ts resolves
  # ../dist/index.html and ../dist-mcp/trace-mcp.mjs from dist-electron/.
  installPhase = ''
    runHook preInstall

    app=$out/share/trace
    mkdir -p $app
    cp -r dist dist-electron dist-mcp package.json $app/

    makeWrapper ${lib.getExe electron} $out/bin/trace \
      --add-flags $app \
      --set TRACE_INSTALLED_VIA nix \
      --prefix PATH : ${lib.makeBinPath [ python312 ]} \
      --add-flags "\''${NIXOS_OZONE_WL:+\''${WAYLAND_DISPLAY:+--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations}}"

    makeWrapper ${lib.getExe nodejs_22} $out/bin/trace-mcp \
      --add-flags $app/dist-mcp/trace-mcp.mjs

    install -Dm644 build/icon.png $out/share/icons/hicolor/512x512/apps/trace.png

    runHook postInstall
  '';

  desktopItems = [
    (makeDesktopItem {
      name = "trace";
      desktopName = "Trace";
      comment = pkg.description or "Local-first OSINT investigation and link analysis";
      exec = "trace %U";
      icon = "trace";
      categories = [ "Utility" ];
      startupWMClass = "Trace";
    })
  ];

  meta = {
    description = "Local-first OSINT investigation and link analysis";
    homepage = "https://github.com/dlxarl/Trace";
    license = lib.licenses.mit;
    mainProgram = "trace";
    platforms = lib.platforms.linux ++ lib.platforms.darwin;
  };
}
