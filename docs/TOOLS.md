# Tools: running OSINT tools from TRACE

**Tools** in the left rail opens a marketplace of external OSINT collectors that TRACE installs (or detects on your system) and runs locally. TRACE stays the workspace: tools collect, and their findings always go through the import review before entering a case.

Desktop app only.

## Python & system binaries

PyPI tools need Python 3.9+. TRACE checks for it automatically and uses, in order:

1. TRACE's own **portable Python** if it was installed before;
2. the system Python (`python3` / `python`, or `py -3` on Windows).

If neither exists, installing a PyPI tool (or **Install Python** in the Tools header) downloads a portable **Python 3.12.15** from [python-build-standalone](https://github.com/astral-sh/python-build-standalone) (release `20261021`, about 25 MB). The archive's SHA-256 is pinned in `electron/python.ts` and checked before extraction — a mismatching download is rejected and deleted. It is extracted to `<app data>/python/3.12.15/`, needs no admin rights and changes nothing system-wide. (On NixOS, `/etc/NIXOS`, Python is provided by the Nix wrapper instead.)

System binary tools (currently **ExifTool**) are detected automatically on `PATH` and standard package-manager locations (`/opt/homebrew/bin`, `/usr/local/bin`, `/run/current-system/sw/bin`, WinGet/Chocolatey/Scoop). When absent, TRACE shows the platform install command (`brew install exiftool`, `nix profile install nixpkgs#exiftool`, `winget install OliverBetz.ExifTool`, `sudo apt install libimage-exiftool-perl`).

## Catalog

| Tool | Input | What it finds | Package / Binary |
| :--- | :--- | :--- | :--- |
| [Sherlock](https://github.com/sherlock-project/sherlock) | username | Accounts with that username on 400+ sites | `sherlock-project` |
| [Maigret](https://github.com/soxoj/maigret) | username | Accounts on the top 500 sites, with profile details (name, location, IDs…) where exposed | `maigret` |
| [Social Analyzer](https://github.com/qeeqbox/social-analyzer) | username | Profiles across top social sites with OpenGraph metadata (title, bio, country, language, match score) | `social-analyzer` |
| [Holehe](https://github.com/megadose/holehe) | email | Services where the email is registered (password-recovery probes disabled, so the target is not notified) | `holehe` |
| [Ignorant](https://github.com/megadose/ignorant) | phone (`+1 2025550123`) | Services where the phone number is registered | `ignorant` |
| [whoisit (RDAP)](https://github.com/meeb/whoisit) | domain or IP | Structured WHOIS / RDAP registration records: registrar, network allocation, name servers, organizations, emails and phones | `whoisit` |
| [DNSRecon](https://github.com/darkoperator/dnsrecon) | domain | A / AAAA / NS / MX / CNAME records → host and IP entities; TXT and SOA kept as references | `dnsrecon` |
| [dnstwist](https://github.com/elceef/dnstwist) | domain | Registered look-alike / typosquatting domains (max 300 listed) | `dnstwist` |
| [waymore](https://github.com/xnl-h4ck3r/waymore) | domain | Archived historical URLs and subdomains from Wayback Machine and URLScan (no API keys required) | `waymore` |
| [ExifTool](https://exiftool.org) | local file | Offline EXIF, GPS coordinates, XMP, camera/device, author/organization and contact metadata from images, PDFs and documents | system `exiftool` |

Domain inputs accept a URL and keep the hostname.

Not included, and why: **theHarvester** is not installable from PyPI (the `theHarvester` package there is a placeholder), **Sublist3r** and **socialscan** proved unreliable in testing, **h8mail** needs paid API keys to be useful, **ipwhois**'s `ipwhois_cli` script raises `ImportError` on Python 3.12 (replaced by `whoisit`, which handles both IP and domain RDAP cleanly and supports `--proxy`), and **waybackpy** emits `click` option-collision warnings and stalls on large CDX queries (replaced by `waymore --stream`).

## Install, update and remove

**Install** creates `<app data>/tools/<tool>/` (a Python virtual environment) and runs `pip install <package>` into it. **Check for updates** asks PyPI (`pip install --dry-run --report -`) whether newer versions exist, and **Update** upgrades the package in place. **Uninstall** deletes that folder.

App data folder: `~/Library/Application Support/trace` (macOS), `%APPDATA%\trace` (Windows), `~/.config/trace` (Linux).

## Run, batch run and per-case history

1. **Single target:** Choose a **case entity** (or type/browse an input) and press **Run**.
2. **Batch run across selected entities:**
   - Select multiple entities in **Records** (table/cards) and click **Run tool…**,
   - Lasso-select (`S`) or Shift-click multiple nodes on the **Graph**, right-click, and pick a tool under **Run tool (N selected)**, or
   - Switch to **Batch** mode directly inside a tool's panel in **Tools**.
   TRACE runs the collector sequentially across all selected matching entities and merges the findings into one combined import review.
3. **Run history & Re-run:** Every run executed while a case is open is saved in `<case>/.trace/runs/` and listed under **Run history** in Tools (and at the bottom of each tool's panel). From there you can **Review** past results again or **Re-run** single or batch runs with one click. Locking a case encrypts `.trace/runs/` inside the `.trace-vault` file automatically.
4. **Review & add to case:** Findings are never written straight into the case. All links start as **Candidate**, carry the tool tag and `imported`, preserve raw provenance, and never overwrite existing records.

## Security & proxy routing

- The renderer can only send a catalog tool id and an input value. The command line is built in the main process from the catalog.
- Inputs are validated (usernames `[A-Za-z0-9._-]`, max 64; emails; domains; IPv4/IPv6 addresses; phone numbers as `+code number`; absolute local file paths for ExifTool), and can never start with `-`, so they cannot become command-line flags.
- Processes are spawned without a shell, in a temporary working directory that is deleted afterwards, in their own process group so Stop/timeout also ends helper processes.
- Proxy / Tor routing:
  - `Sherlock`, `Maigret` and `whoisit` pass `--proxy`.
  - `Social Analyzer`, `Holehe`, `Ignorant` and `waymore` route through `ALL_PROXY` / `HTTP(S)_PROXY` (with SOCKS support packages installed automatically).
  - `DNSRecon` and `dnstwist` send raw DNS queries directly and are blocked while a proxy is enabled unless direct runs are explicitly allowed in Settings → Network.
  - `ExifTool` runs strictly offline on local files and makes no network requests.
