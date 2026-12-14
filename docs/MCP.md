# TRACE MCP server

TRACE ships a local [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI agents explore your investigations and — only when you explicitly turn on **Allow write** — queue structured proposals for your review. It runs on your machine over stdio and needs no cloud services.

**Read-only by default; case files are never modified directly.** Even when **Allow write** is enabled, agents have no tool that edits, overwrites or deletes existing records, and proposals sit outside the case in `<workspace>/.trace/proposals/<case>/` as **Candidate** items tagged `mcp` until you review and apply them in **Tools → AI proposals**.

## Turning it on

Open **Tools** (left rail) → **MCP server**. Two independent switches govern access, both **off by default**:

1. **MCP server** (`mcpEnabled` in `trace-config.json`): allows connected AI clients to list and read unlocked cases in your workspace.
2. **Allow write** (`mcpWriteEnabled` in `trace-config.json`): requires **MCP server** to be on as well, and exposes the four proposal tools (`propose_entity`, `propose_relationship`, `propose_note`, `attach_source`).

The panel shows the exact client configuration with copy buttons; the server is bundled inside the app and runs with TRACE's own binary, so Node.js is not required:

```json
{
  "mcpServers": {
    "trace": {
      "command": "/Applications/Trace.app/Contents/MacOS/Trace",
      "args": ["/Applications/Trace.app/Contents/Resources/mcp/trace-mcp.mjs"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

Both switches are re-read from `trace-config.json` on **every request**, so turning either switch off takes effect immediately without restarting the AI client.

Access rule: whenever the desktop app has been run on the machine, its switches decide (both off unless enabled). On a bare source checkout without the desktop app, read tools run against `--workspace` while write tools stay off unless `TRACE_MCP_ALLOW_WRITE=1` is set explicitly.

## Running from source

```bash
npm install
npm run build:mcp          # → dist-mcp/trace-mcp.mjs (single file, no node_modules needed)
node dist-mcp/trace-mcp.mjs --workspace ~/Documents/trace
```

Workspace resolution, first match wins:

1. `--workspace <path>`
2. `TRACE_WORKSPACE` environment variable
3. the folder chosen in the TRACE desktop app (read from its `trace-config.json`)
4. `~/Documents/trace`

Only `<workspace>/projects/` is ever read for case data; proposals and the MCP write audit log live under `<workspace>/.trace/`.

Client configuration for a source checkout:

```bash
claude mcp add trace -- node /absolute/path/to/Trace/dist-mcp/trace-mcp.mjs --workspace ~/Documents/trace
```

## Read tools

Available when **MCP server** is On (`readOnlyHint: true`, `destructiveHint: false`). Results are JSON (`structuredContent` plus the same JSON as text).

| Tool | Purpose |
| :--- | :--- |
| `list_projects` | Unlocked investigations with entity / relationship / source / note counts |
| `get_project_summary` | Counts, entity types, verification statuses, evidence classes, unsourced links, connected components, most connected entities, the case brief (truncated) |
| `search_entities` | Ranked search over names, aliases, tags, attribute values and notes; optional `entity_type` filter |
| `get_entity` | Attributes, aliases, tags, notes, provenance (`manual` or `import` with tool, file, timestamps) and relationship-type breakdown |
| `get_entity_neighbors` | Subgraph around an entity up to depth 3: neighbours with distance + the relationships between them |
| `get_relationship` | Endpoints, type, direction, status, evidence class, confidence, explanation, provenance and evidence sources |
| `get_evidence` | One of: sources behind a relationship, all sources behind an entity's links (plus its unsourced links), or a source's content and the links it supports |
| `find_paths` | All shortest paths between two entities (links treated as undirected), each with its weakest evidence class |

Sources returned by `get_relationship` and `get_evidence` include `rating` (Admiralty code such as `B2`, or null), `archive_url` and `preserved_copies` (number of captures with hashes).

Evidence classes: `observed` (confirmed / supported), `hypothesis` (unverified / candidate), `disproven` (rejected). Rejected links are excluded from neighbourhoods and paths unless `include_rejected: true`.

Bounded outputs: search ≤ 100 results, neighbours ≤ 200 entities and depth ≤ 3, paths ≤ 20 and depth ≤ 6, long Markdown bodies are truncated to 4,000 characters with a `*_truncated` flag.

## Proposal tools (when “Allow write” is On)

Available only when both **MCP server** and **Allow write** are On (`readOnlyHint: false`, `destructiveHint: false`). None of these tools writes to `<workspace>/projects/`: every call appends a JSON proposal to `<workspace>/.trace/proposals/<project_id>/` with `status: "candidate"` and tag `mcp`.

| Tool | Purpose |
| :--- | :--- |
| `propose_entity` | Propose an entity (`entity_type`, `name`, optional `aliases`, scalar `attributes`, `tags`, `rationale`, `source_url`) |
| `propose_relationship` | Propose a `candidate` relationship between two entities (existing entity IDs or `proposal_id`s from earlier `propose_entity` calls), with optional `confidence` (0–100), `valid_from` / `valid_to`, `source_id`, `source_url` and `rationale` |
| `propose_note` | Propose an analyst note in Markdown (`title`, `content`, optional `entity_ids` linked via `[[wikilinks]]`, `tags`) |
| `attach_source` | Propose an evidence source (`title`, optional `http(s)` `url`, `source_type`, `content`, and optional `entity_id` or `relationship_id`) |

### Reviewing and applying AI proposals

1. Open **Tools → AI proposals** (or press <kbd>⌘K</kbd> → *AI proposals*).
2. Review proposed entities, relationships, notes and attached sources in the same grouped **ImportReview** interface used for external OSINT tool imports — complete with duplicate matching (`Use existing` vs `Create new`) and graph preview.
3. Click **Save version & apply to case**:
   - TRACE first saves a version snapshot in **History** (`Before applying AI proposals`, reason `import`) so the entire batch can be rolled back in one click.
   - Approved records are created with `trace_import` provenance and tag `mcp`; proposed relationships enter as **Candidate**. Existing records in the case are referenced, never overwritten.
   - Applied proposals are removed from the queue (or use **Dismiss all** to discard queued proposals).

## Security model and audit log

- Project and record ids must match `^[a-zA-Z0-9_\-.]{1,128}$`; `.` and `..` are rejected.
- Project directories are resolved with `realpath` and must stay inside `<workspace>/projects`; symlinked projects or proposal directories are refused, and symlinked or oversized (> 2 MB) Markdown files are skipped.
- **Locked (encrypted) cases** (`<workspace>/vaults/<id>.trace-vault`) are completely inaccessible: they do not appear in `list_projects`, and both read tools and write proposal tools refuse them. Locking a case also removes any pending plaintext proposals for that case alongside its history and backups.
- **Audit log**: every MCP write tool invocation — whether queued, rejected because **Allow write** is off, rejected because a case is locked, or rejected for invalid arguments — is recorded in `<workspace>/.trace/mcp-audit.jsonl` and shown in **Tools → MCP server → MCP write audit log**.
- Unknown arguments, non-`http(s)` URLs, wrong types and unknown tools are rejected with an error result. Internal errors never return stack traces or filesystem paths.
- Only `initialize`, `ping`, `tools/list` and `tools/call` are implemented; resources, prompts and sampling are not offered.

## Architecture

```
MCP client ──stdio JSON-RPC──▶ src/mcp/server.ts          protocol & live switch checks
                               src/mcp/tools.ts           schemas, validation, read/proposal dispatch
                               src/mcp/proposalStore.ts   sandboxed proposal queue & write audit log (.trace/)
                               src/services/mcp/proposals.ts  pure proposal → ImportBatch conversion
                               src/core/investigation.ts  pure read-only graph queries (InvestigationIndex)
                               src/core/fsWorkspace.ts    sandboxed workspace reader (reuses markdownParser)
```

## Limitations

- Locked (encrypted) cases cannot be read or targeted by proposals until unlocked in the app. Version history and backups (`.trace/history/`, `.trace/backups/`) are never read by MCP tools.
- Projects are re-read from disk on every call (always fresh, but slower on very large cases).
- Only the desktop app's on-disk workspace is supported; the browser build's data lives in browser storage and is not reachable.
