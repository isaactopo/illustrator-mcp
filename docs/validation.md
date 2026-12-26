# Validation

## Version 0.3.0

Validated on 26 Dec 2026 with Adobe Illustrator 2027 **31.0.0**, macOS **27.2.1** and Node.js **26.9.0**.

- `npm test`: **32 tests passed**, on Linux and on the Mac.
- `npm run bench`: median **3.9 ms** per call with the persistent connection and **184.2 ms** with one process per call (15 calls each).
- `node scripts/smoke.js --skip-action`: **75 live calls passed** in 6.6 s, covering the design tools, exports to five formats, AI/PDF/EPS saves, reopening and data merge, with accents, Chinese characters and spaces in text and file names.

Defects found live and fixed: accents were corrupted because Illustrator reads scripts in the system encoding; exported names had spaces replaced by hyphens; AppleScript stopped after two minutes whatever the configured timeout.

Open problems and limits:

- **Recorded actions:** on the first run, playing the test action froze Illustrator and a force quit was needed. The same step passed with 0.2.0 on macOS 27.0.1. The cause is unknown, so the final run skipped it. Save before using `illustrator_action`.
- **Windows:** the persistent PowerShell loop was only exercised with a simulated Illustrator object.
- Recovery after a real freeze was confirmed once, after restarting Illustrator.

## Version 0.2.0

Validated on 17 Nov 2026 with Adobe Illustrator 2027 **31.0.0**, macOS **27.0.1**, Node.js **26.9.0** and MCP SDK **1.32.2**.

## Automated checks

- `npm run check`: passed.
- `npm test`: **22 tests passed**.
- `npm audit --omit=dev`: **0 known vulnerabilities** in the locked dependency set.

Tests cover serialization, native enums and references, invalidated objects, typed arguments, reflection, command escaping, lock/recovery behavior, native action dispatch, MCP tool/resource/prompt discovery, input validation, HTTP Host/Origin/authentication checks, OAuth discovery, DCR, PKCE, resource binding, refresh rotation, revocation, durable hashed-token state, file permissions, corrupt-state rejection and installer preservation/idempotency.

## Live Illustrator test

`npm run smoke` passed **50 MCP calls**, including expected-error guards, followed by successful fixture cleanup. It started with no open documents and restored that state.

Covered every exposed MCP tool and the following native operations:

- API inspection, enum round-trips, references and paginated collections.
- A two-artboard RGB document, layers, rectangles, ellipses, Bezier paths and editable text.
- Character styling, selection, an internal menu command and an existing JSX file with arguments.
- Loading, playing and unloading a recorded action through native automation, with the resulting opacity verified.
- Gradients, symbols, instances, groups and placed raster images.
- Duplicating text, converting it to editable vector outlines and removing the duplicate.
- PNG24, PNG8, JPEG, TIFF, GIF, Photoshop, AutoCAD and SVG exports.
- AI, PDF and EPS saves, including PDF/PostScript signature checks.
- Artboard PNG preview, visually inspected.
- Reopening the saved AI document and checking its saved state.
- Existing-destination and unsaved-change guards, reference release and expired-reference rejection.

Live testing identified invalidated-reference comparisons, Illustrator's native enum representation, a conditional-constructor save-options problem and an action playback hang when invoked from ExtendScript. The final implementation handles references/enums, uses explicit save-option constructor branches and invokes recorded actions through native AppleScript/COM automation. The native action route passed the live Mac test. Earlier isolated test instances were recovered with user authorization; their stale locks were removed only after confirming that the corresponding processes exited.

## Installer and local clients

The macOS installer was run successfully and verified idempotent. It detects Illustrator, preserves other client settings and creates backups before changes. The source package includes equivalent Windows launchers and COM support, which remain untested on Windows.

Claude Code reports **illustrator connected**. OpenCode 2.3 reports **illustrator connected**; the installer performs its required runtime activation automatically. Claude Desktop configuration is installed, with the prior file backed up; the desktop app must restart to load the new configuration. Its UI has not been separately verified.

## Public HTTPS and OAuth

The user explicitly authorized the temporary Cloudflare Quick Tunnel and its Illustrator/file access scope. The running endpoint passed health, anonymous-request rejection and OAuth protected-resource metadata checks.

An official MCP client then completed the real public HTTPS OAuth flow with DCR and S256 PKCE, discovered **19 tools**, and successfully called `illustrator_status` against Illustrator 31.0.0. The temporary test grant was revoked afterward.

The launcher waits for DNS publication before probing the public hostname, preventing premature NXDOMAIN caching during Quick Tunnel startup. Its diagnostic log is private under `.remote/`.

OAuth clients and hashed tokens persist between restarts at the same resource endpoint. Automated tests verify restart, refresh and revocation behavior. A Quick Tunnel hostname changes when restarted, so normal use should have a fixed HTTPS domain or a Secure MCP Tunnel.

## Remaining limits

Windows execution, JSXBIN files, third-party plugin APIs, physical printing, tracing, legacy Flash export and every individual Adobe method have not been live-tested. The generic gateway exposes the installed scripting API and does not guarantee automation of every UI/cloud feature.

The service is personal and single-owner. Authorized scripts have Illustrator's local file/application authority. There is no sandbox, multi-user document isolation or guaranteed rollback. The bridge retains its recovery lock after uncertain desktop execution to prevent blind retries.
