# Illustrator API guide

This server exposes every method and writable property available to the installed Illustrator ExtendScript engine through generic tools. It does not maintain a fixed method allowlist. Runtime discovery reflects the installed version, including scriptable plugin objects. Read-only properties remain read-only. UI-only features, Adobe cloud services and private plugin APIs require their own supported automation routes.

## Design tools first

The dedicated tools do most work in few calls. Their coordinates start at the top-left of an artboard, x to the right and **y down**, in the chosen `units`. The generic tools and scripts below use Illustrator's native coordinates, where **y grows up**.

`illustrator_create_items` draws a whole layout, bottom item first:

```json
{"layer":"Poster","units":"mm","items":[
  {"type":"rectangle","x":0,"y":0,"width":210,"height":297,"fill":"#102850","name":"Background"},
  {"type":"path","d":"M20 40 C40 10 70 10 90 40 Z","fill":"#FFCC00"},
  {"type":"text","content":"Mercado","x":20,"y":60,"size":20,"font":"Myriad Pro Bold","fill":"#FFFFFF"},
  {"type":"image","path":"/absolute/photo.jpg","x":20,"y":100,"width":170,"height":90,"fit":"cover"},
  {"type":"group","clip":true,"children":[{"type":"rectangle","x":20,"y":200,"width":60,"height":60,"fill":"#FF5A32"},{"type":"ellipse","x":20,"y":200,"width":50,"height":50}]}
]}
```

`units` also apply to text sizes and stroke widths, so 20 mm above is a large title. New paths have no fill or stroke unless given.

- Find, then change: `illustrator_find_items {"text":"/precio/i","details":true}` returns references for `illustrator_update_items {"updates":[{"items":["r4","r5"],"fill":"#E0245E","moveY":10}]}`. Most item tools use the current selection when `items` is omitted.
- Colors are `"#RRGGBB"`, `"none"`, a swatch name, `{"c":0,"m":100,"y":0,"k":0}`, `{"r":..}`, `{"gray":50}`, `{"spot":"PMS 185","tint":60}`, `{"gradient":"Name"}` or `{"pattern":"Name"}`. Illustrator converts hex to CMYK in CMYK documents, so pass CMYK values when they must be exact.
- `illustrator_export_assets` exports artboards or single items without altering the document, unlike saving as PDF. `illustrator_data_merge` works on a saved template: text `{{name}}` and linked images named `name` take each row's value.
- `illustrator_batch` chains generic steps: `{"steps":[{"op":"call","target":"app.activeDocument.pathItems","method":"rectangle","arguments":[100,10,50,50]},{"op":"set","target":"$0","properties":{"name":"Box"}}]}`. `$0` is the first step's result, `$0.pathPoints[1]` part of it, and `{"$step":0}` passes it as an argument.
- `illustrator_preview` with `items` or `region` gives an enlarged close-up.
- Scripts can call the same helpers, e.g. `return __lib.find({name:"logo"});`, `__lib.create`, `__lib.color(document, "#FF0000")`.

## Discover and address objects

1. Call `illustrator_status`, then `illustrator_documents`.
2. Call `illustrator_inspect` on `app`, `app.activeDocument`, any returned reference, collection, constructor or enum. Filter by part of a method/property name. Reflection can omit documentation for some Adobe objects; consult Adobe's reference and installed sample scripts for those.
3. Read properties with `illustrator_get_properties`. Browse collections with `illustrator_list` and pagination.
4. Use `illustrator_call` for methods and `illustrator_set_properties` for writable properties.
5. For compound workflows use `illustrator_execute_script` with ECMAScript 3 syntax, JSON `args`, and an explicit `return`.

A returned object looks like `{"$ref":"r7","$type":"PathItem","name":"Background"}`. Set `target` to `r7`, or use `__ref("r7")` within a script/expression. References are scoped to the running bridge process and Illustrator engine. They survive active document/selection changes, but expire when the object is deleted, Illustrator/server restarts, or `illustrator_release_references` runs. Different client processes have different references. Use expressions to reacquire objects after reconnecting. The reference limit is 10,000 retained objects; release references between large independent batches.

## Typed arguments

JSON cannot directly represent native objects. The generic tools recursively decode these forms:

| JSON | Native value |
| --- | --- |
| `{"$ref":"r7"}` | Previously returned native object |
| `{"$expr":"DocumentColorSpace.RGB"}` | Evaluated enum or expression |
| `{"$file":"/absolute/path/image.png"}` | ExtendScript `File` |
| `{"$folder":"/absolute/path"}` | ExtendScript `Folder` |
| `{"$undefined":true}` | Optional positional `undefined` |
| `{"$new":"RGBColor","properties":{"red":255,"green":80,"blue":30}}` | New native options/color object with properties |

`$new` supports zero-argument constructors. For constructors that take arguments, such as `new File("/path")`, use `$expr` or a script. Reserved `$` keys are control values; pass ordinary document data through `execute_script.args` when those keys must stay literal.

Returned Illustrator enums include `$enum` and `$expr` with their native name, so the same object can be passed back as a typed argument.

Method invocation preserves the native receiver and positional arguments without relying on `.apply`, which Adobe host methods may lack. Plain objects are not automatically converted into native options; use `$new` for those.

## Example: create editable artwork

Call `illustrator_create_document` with `{"width":600,"height":400,"colorSpace":"RGB"}`, then `illustrator_execute_script`:

```javascript
var d = app.activeDocument;
var layer = d.layers.add();
layer.name = 'MCP artwork';
var background = layer.pathItems.rectangle(400, 0, 600, 400);
var ink = new RGBColor();
ink.red = 25; ink.green = 45; ink.blue = 100;
background.fillColor = ink;
background.stroked = false;
var text = layer.textFrames.add();
text.contents = args.title;
text.position = [40, 330];
text.textRange.characterAttributes.size = 36;
return {layer: layer, text: text, background: background};
```

Pass `args: {"title":"Hello Illustrator"}`. Positions and dimensions are points (72 per inch). Document and artboard coordinate systems differ; inspect artboardRect, rulerOrigin and app.coordinateSystem before geometric operations. Use `app.convertCoordinate` or `Document.convertCoordinate` where the installed API provides them.

To create a rectangle with generic calls:

```json
{"target":"app.activeDocument.pathItems","method":"rectangle","arguments":[400,0,600,400]}
```

Apply a color to its returned reference:

```json
{"target":"r7","properties":{"fillColor":{"$new":"RGBColor","properties":{"red":255,"green":80,"blue":30}},"stroked":false}}
```

## Functional coverage

The gateway reaches the installed API across documents, artboards, layers, groups, compound paths, Bezier path points, shapes, text frames and ranges, character/paragraph attributes and styles, swatches, spots, gradients, patterns, brushes, graphic styles, symbols and instances, placed/raster images, tracing, meshes, transforms, clipping, opacity, live effects, variables/datasets, tags, selection, preferences, presets, printing, saving and exports. Availability depends on Adobe's installed API, not this list.

Examples: `pathItem.setEntirePath`, `pathItem.applyEffect`, `textFrame.createOutline`, `placedItem.embed`, `rasterItem.trace`, `tracingObject.tracing.expandTracing`, `symbolItems.add`, `dataSets.add`, `document.rasterize`, `document.print`, `app.getIdentityMatrix`, `app.concatenateMatrix`, `app.sendScriptMessage`.

Use `illustrator_menu_command` for internal menu strings and `illustrator_action` for recorded actions. The action tool uses native AppleScript/COM playback to avoid reentering the action engine from ExtendScript. Actions can extend coverage to operations not directly exposed in the DOM. Load `.aia` files with `illustrator_call` on `app.loadAction` and unload with `app.unloadAction`. Exact command strings and available actions are version/context dependent. This server cannot discover every internal menu string or guarantee that an unsupported UI feature is automatable.

Existing JSX/JSXBIN files run with `illustrator_run_script_file`. They can read `$.global.ILLUSTRATOR_MCP_ARGS`. The previous value is restored even on failure. Illustrator's native script engine here is ExtendScript; this server does not claim InDesign's UXP scripting support for Illustrator.

## Save, export and review

`illustrator_save_document` writes AI, PDF or EPS with native options. PDF example: `{"document":"r1","path":"/absolute/output.pdf","format":"PDF","options":{"preserveEditability":true}}`. PDF/EPS saves can change the document's backing file. Save to AI again afterward if needed. An in-place save without a path is available for AI files. Generic `call` can invoke other native save APIs.

`illustrator_export_document` supports the listed native ExportType values and native export options. For SVG fonts/outlining, artboard ranges or raster resolution, inspect the relevant `ExportOptions*` class. AutoCAD may require `.dxf` through a direct generic call and matching native options. Legacy Flash export can be unavailable. `document.exportForScreens` is accessible through generic tools when installed.

`illustrator_preview` returns a PNG MCP image of an artboard and restores the active artboard. It reduces the image to `maxSize` (1600 pixels by default, 4096 at most) and caps the payload at 8 MiB.

## Execution and recovery

Illustrator operations are serialized, and a second client waits for the first. After a timeout or unreadable result the bridge refuses further edits. Inspect Illustrator, then call `illustrator_recover`; it reports whether the earlier operation finished. Never repeat a mutation blindly after an uncertain result.

ExtendScript invalidates earlier text attributes when `textRange` is read again: finish using `characterAttributes` before reading `paragraphAttributes`.

Illustrator has no InDesign-style `ENTIRE_SCRIPT` transaction used by this bridge. Undo behavior depends on the operation and redraw boundaries. Generic `app.undo()` is available, but is not guaranteed rollback. A failed script can leave partial edits and files. Specialized save/export tools guard against unintended destination overwrites; arbitrary scripts, setters, methods and actions retain native authority and can overwrite/delete files.

Dialogs are suppressed with `UserInteractionLevel.DONTDISPLAYALERTS` and the previous level is restored. Explicit alerts, file dialogs, plugins and actions can still block; avoid them in unattended work. Only authorize trusted clients: scripts are not sandboxed from files accessible to Illustrator.
