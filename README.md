# Adobe Illustrator MCP

Control Adobe Illustrator from ChatGPT, Claude, OpenCode or another MCP client. The server runs on the computer where Illustrator is installed. It provides 43 tools: dedicated design tools that draw, edit, search, export and check artwork in few calls, plus live API discovery, object references, native script execution, artwork previews, stdio and authenticated Streamable HTTP.

**Full API access:** any method and writable property exposed by the installed Illustrator ExtendScript API is reachable through the generic tools. This includes version-specific and scriptable plugin APIs without adding wrappers. Adobe does not expose every Illustrator UI/cloud feature through scripting. Recorded actions and internal menu commands extend automation where Adobe supports them; full coverage of every UI feature cannot be guaranteed.

## Install on another computer

Open `Install on Mac.command` or `Install on Windows.cmd` after cloning or downloading this repository. The installer downloads the locked dependencies, detects Illustrator and configures Claude Desktop, Claude Code and OpenCode while preserving other settings and creating backups. Node.js 22+ is required. Re-run the installer after moving the folder.

See [the user installation guide](docs/installation.md) for the complete workflow in Spanish, including ChatGPT, persistent authorization and multiple computers. Terminal installation: `npm ci --ignore-scripts`, then `npm run setup`.

## Requirements and quick start

- macOS or Windows, a licensed and launchable desktop Illustrator, and Node.js 22 or newer.
- On macOS, allow the launching app to automate Illustrator when prompted under System Settings → Privacy & Security → Automation.
- Run Illustrator in your signed-in desktop session. Linux/headless servers cannot host the desktop bridge.

```sh
npm ci --ignore-scripts
node src/cli.js --doctor
node src/cli.js --config
```

`--doctor` checks the real application. `--config` prints absolute executable/script paths for this installation. When several Illustrator versions are installed, pin the version before generating configuration:

```sh
ILLUSTRATOR_APP='/Applications/Adobe Illustrator 2027/Adobe Illustrator.app' node src/cli.js --config
```

On Windows, `ILLUSTRATOR_APP` is a COM ProgID such as `Illustrator.Application`, rather than an executable path. The bridge uses PowerShell and `DoJavaScriptFile`; macOS uses AppleScript `do javascript`. No extension installation, Illustrator plugin or paid API key is required beyond Illustrator itself.

The files in `examples/` use placeholder paths; `npm run setup` rewrites them for your computer. The project `.mcp.json` and `opencode.json` start `node src/cli.js` from this folder and use the default Illustrator installation until setup runs.

## Claude

### Claude Desktop

Merge the `mcpServers.illustrator` entry from [examples/claude-desktop.json](examples/claude-desktop.json) or your generated config into Claude Desktop's developer configuration, preserving existing servers. Restart Claude Desktop.

Typical configuration locations:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

The `command` must be the absolute Node executable; `args` contains the absolute path to `src/cli.js`. Use the printed values from `--config`. If you use a version manager, do not rely on Claude Desktop inheriting your interactive shell's PATH.

### Claude Code

This project contains `.mcp.json`. Open Claude Code in this folder and approve the project server when Claude asks. For another checkout, regenerate the paths, or register the command with `claude mcp add --transport stdio illustrator -- /absolute/path/to/node /absolute/path/to/Illustrator/src/cli.js`. Set `ILLUSTRATOR_APP` through its environment option when pinning a version.

Claude web can use the OAuth HTTP endpoint described below through its custom connector settings.

## OpenCode

This checkout contains `opencode.json` for **OpenCode 2.x**, using the `mcp.servers.illustrator` configuration structure. Run OpenCode in this folder, or merge [examples/opencode.json](examples/opencode.json) into the desired project config. Older OpenCode versions have a different configuration shape; regenerate/check against the documentation for your installed version.

```sh
opencode mcp list
```

The tool execution timeout is 180 seconds; the bridge defaults to 120 seconds. If you raise `ILLUSTRATOR_TIMEOUT_MS`, also raise the client's timeout. OpenCode 2.3 has been connected successfully after explicitly activating the server through its local API. The connection verification is recorded in [docs/validation.md](docs/validation.md).

## ChatGPT and remote Claude

ChatGPT connects to remote MCP endpoints rather than starting this local stdio command. Run the HTTP server on the Illustrator computer and make it reachable through an HTTPS reverse proxy/tunnel, or a supported secure MCP tunnel. The computer must stay awake with Illustrator available. ChatGPT custom app availability depends on your plan and workspace settings.

The public HTTPS route must forward to `http://127.0.0.1:3040` at the origin root, including `/mcp`, `/authorize`, `/approve`, `/token`, `/register`, `/revoke` and `/.well-known/*`. Use a stable origin where possible. Configure that origin before starting the server:

```sh
export ILLUSTRATOR_MCP_PUBLIC_URL='https://illustrator.your-domain.example'
export ILLUSTRATOR_MCP_PASSWORD='REPLACE_WITH_A_PRIVATE_RANDOM_PASSWORD_OF_32_OR_MORE_CHARACTERS'
npm run start:http
```

Choose your own private password, for example with a password manager. The example password above must be replaced. Alternatively copy `.env.example` to `.env`, fill it in, and run `node --env-file=.env src/cli.js --http`. `.env` is ignored by source control.

In ChatGPT's custom MCP app/developer settings:

1. Add `https://illustrator.your-domain.example/mcp` as the server URL.
2. Select **OAuth**. Use dynamic client registration; leave static client ID/secret unset when that option is available. This server implements DCR, rather than Client ID Metadata Documents (CIMD).
3. Start authorization. On this server's consent page, verify the client and callback, enter your server owner password and approve access. Never paste that password into the conversation or client JSON config.
4. Enable the app's tools in the conversation. Start with “Check Illustrator and list my open documents.”

The OAuth server implements discovery, protected resource metadata, S256 PKCE, resource-bound access tokens, refresh rotation and grant revocation. It is a **personal, single-owner service**. Password knowledge grants the full scripting authority of the Illustrator desktop user. Clients and hashed tokens are saved to a private OAuth state file; authorizations survive restarts at the same endpoint. Pending sign-in requests remain in memory. It does not provide multi-user isolation.

For a temporary endpoint, `npm run start:remote` starts a Cloudflare Quick Tunnel and the authenticated server, verifies its public connection, and prints the endpoint. It stores its private owner password under `.remote/` without printing it. The URL changes on restart; use a named tunnel/domain or Secure MCP Tunnel for regular use. Browser OAuth consent remains a user step. Do not deploy this desktop bridge to a cloud VM without Illustrator.

### Local HTTP with a bearer token

Clients supporting explicit Authorization headers can use local HTTP without an OAuth issuer. Leave `ILLUSTRATOR_MCP_PUBLIC_URL` unset, set a random `ILLUSTRATOR_MCP_TOKEN` of at least 32 characters and run `npm run start:http`. Send `Authorization: Bearer YOUR_TOKEN` to `http://127.0.0.1:3040/mcp`. Use OAuth for ChatGPT's custom app flow.

HTTP binds to loopback and refuses anonymous MCP calls. Host and Origin checks protect the desktop endpoint. `/health` reports server health without launching Illustrator. The HTTP implementation is stateless Streamable HTTP with JSON responses; legacy SSE is not implemented.

## Tools

| Tool | Purpose |
| --- | --- |
| `illustrator_status` | Application, version and connection check |
| `illustrator_documents` | Open documents and references |
| `illustrator_create_document` | RGB/CMYK document and artboards |
| `illustrator_open_document` | Open supported artwork files |
| `illustrator_save_document` | AI, PDF and EPS with native options |
| `illustrator_close_document` | Guard unsaved changes before closing |
| `illustrator_export_document` | SVG, raster and other native exports |
| `illustrator_selection` | Current selection and references |
| `illustrator_inspect` | Runtime properties, methods and signatures |
| `illustrator_get_properties` | Read properties on any object |
| `illustrator_set_properties` | Set any writable properties |
| `illustrator_call` | Invoke any exposed scripting method |
| `illustrator_list` | Paginated native arrays and collections |
| `illustrator_execute_script` | Arbitrary ExtendScript and compound workflows |
| `illustrator_run_script_file` | Existing JSX/JSXBIN scripts |
| `illustrator_menu_command` | Internal menu command strings |
| `illustrator_action` | Recorded Illustrator actions (can freeze Illustrator, see [validation](docs/validation.md)) |
| `illustrator_preview` | Artboard, item or region returned as an MCP image |
| `illustrator_release_references` | Free retained object references |

Design tools. Coordinates start at the artboard's top-left with y down, in pt, px, mm, cm, in or pc:

| Tool | Purpose |
| --- | --- |
| `illustrator_create_items` | Shapes, SVG paths, text, images, symbols, groups and masks in one call |
| `illustrator_update_items` | Style, text, position, size, rotation and visibility of many items |
| `illustrator_find_items` | Search by type, name, text, color, layer, area or state |
| `illustrator_document_tree` / `illustrator_document_info` | Structure and summary of a document |
| `illustrator_arrange_items` | Group, mask, duplicate, delete, order, move, outline, embed, rasterize |
| `illustrator_align_items` | Align and distribute |
| `illustrator_pathfinder` | Unite, subtract, intersect, divide and other shape operations |
| `illustrator_effects` | Shadow, blur, feather, round corners, offset, distortions, custom XML |
| `illustrator_layers` / `illustrator_artboards` | Manage layers and artboards |
| `illustrator_swatches` / `illustrator_recolor` | Swatches, spot colors, gradients; replace colors |
| `illustrator_replace_text` / `illustrator_fonts` | Find and replace keeping format; search fonts |
| `illustrator_images` / `illustrator_trace_image` | Links, resolution, relinking; vectorize |
| `illustrator_import_vector` | SVG markup or vector files as editable artwork |
| `illustrator_export_assets` | Artboards or items to PNG, JPEG, SVG, PDF, WebP at several scales |
| `illustrator_data_merge` | One design per data row from a saved template |
| `illustrator_preflight` | Checks before delivery |
| `illustrator_history` | Undo and redo |
| `illustrator_batch` | Several generic calls in one round trip |
| `illustrator_recover` | Safe recovery after a timeout |

The [API guide](docs/api-guide.md), also served as `illustrator://guide`, explains typed arguments, coordinates, references, coverage and examples. A discovery/edit/review prompt is exposed as `illustrator-workflow`.

Example requests:

- “Create an editable two-artboard document with a blue background and title, then show me a preview.”
- “Inspect the selected path's methods, duplicate it, and rotate the copy by 30 degrees.”
- “List fonts used by the text frames and export this document to PDF and SVG.”

## Authority and recovery

Scripts, target expressions and native methods have full Illustrator scripting/file authority. Authorize trusted clients only. Tool annotations mark expression-taking tools as potentially destructive, even when the usual operation reads data. File paths refer to the Illustrator computer. The specialized save/export tools require explicit overwrite for other existing destinations; arbitrary native operations retain Adobe's behavior.

Operations are serialized, with a per-user cross-process lock. Another client waits for its turn, up to `ILLUSTRATOR_LOCK_WAIT_MS`. If a desktop request times out or its output cannot be read, the bridge keeps the lock and its files and refuses further edits. Inspect Illustrator and call `illustrator_recover`: it checks that Illustrator answers, which proves that the earlier script ended, returns that script's result if it finished, and then clears the lock. Uncertain mutations are never retried automatically.

Undo is not a transaction. Script errors can leave partial changes and file writes. Dialog suppression is restored after each operation, but plugins/actions/explicit dialogs can still block. Reacquire object references after server/application restarts and release references between large batches.

## Performance

One automation process (osascript or PowerShell) stays open and serves every call; it closes after ten idle minutes and falls back to one process per call if it cannot start. The runtime is compiled once inside Illustrator and reused. On the validation Mac a call takes 3.9 ms instead of 184 ms (median). `npm run bench` compares both routes on your computer. For large jobs, prefer one `create_items`, `update_items` or `batch` call over many small ones.

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `ILLUSTRATOR_APP` | macOS bundle ID / Windows `Illustrator.Application` | Target installed application |
| `ILLUSTRATOR_TIMEOUT_MS` | `120000` | Desktop request timeout, 1000–3600000 ms |
| `ILLUSTRATOR_LOCK_WAIT_MS` | `30000` | How long to wait for another client, 0–3600000 ms |
| `ILLUSTRATOR_PERSISTENT` | on | Set to `0` to start one automation process per call |
| `PORT` | `3040` | Loopback HTTP port |
| `ILLUSTRATOR_MCP_PUBLIC_URL` | unset | HTTPS issuer origin for OAuth |
| `ILLUSTRATOR_MCP_PASSWORD` | unset | Private OAuth owner password, 32+ characters |
| `ILLUSTRATOR_MCP_TOKEN` | unset | Bearer token for local HTTP mode, 32+ characters |
| `ILLUSTRATOR_MCP_AUTH_FILE` | `.remote/oauth.json` | Private persistent OAuth clients and hashed token state |

## Validation

```sh
npm run check
npm test
npm run smoke
npm run bench
```

The automated suite validates serialization, references, errors/locks, protocol discovery and HTTP/OAuth security. The live smoke test creates its own documents and writes AI/PDF/SVG/PNG and a report under `outputs/`. It closes its fixtures and preserves existing documents. Run it with Illustrator available in your desktop session. See [docs/validation.md](docs/validation.md) for the actual results and remaining limits.

Built on the official [MCP TypeScript SDK](https://ts.sdk.modelcontextprotocol.io/server). Integration references: [Adobe scripting](https://helpx.adobe.com/illustrator/desktop/automate-visualize-data/automate-actions/install-and-run-scripts.html), [ChatGPT custom MCP apps](https://developers.openai.com/api/docs/guides/custom-mcp-server), [OpenAI OAuth](https://developers.openai.com/plugins/build/auth), [Claude MCP](https://code.claude.com/docs/en/mcp), [OpenCode MCP](https://opencode.ai/docs/mcp-servers).
