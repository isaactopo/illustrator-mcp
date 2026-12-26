import { z } from 'zod';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { doc, expression, path, properties } from './tools.js';
import { parsePath } from './svgpath.js';

const COLORS = '"#RRGGBB", "none", a swatch name, {c,m,y,k} 0-100, {r,g,b} 0-255, {gray}, {spot,tint}, {gradient:name} or {pattern:name}';

export function registerDesignTools(register, bridge) {
  const lib = name => input => bridge.run(`return __lib.${name}(args);`, input);
  const units = z.enum(['pt', 'px', 'mm', 'cm', 'in', 'pc']).default('pt');
  const artboard = z.number().int().min(0).optional().describe('Artboard index for coordinates; defaults to the active one.');
  const place = { ...doc, artboard, units };
  const list = z.array(expression).max(2000).describe('Item references or expressions; an expression may return a collection.');
  const items = list.optional().describe('Item references or expressions. Defaults to the current selection.');
  const number = z.number(), size = z.number().positive(), flag = z.boolean();
  // Kept loose on purpose: a full union here would be repeated dozens of times in the advertised schemas.
  const paint = z.union([z.string().min(1).max(200), z.record(z.string(), z.union([z.string(), number]))]);
  const style = {
    fill: paint.optional(), stroke: paint.optional(), strokeWidth: number.min(0).optional(), dash: z.array(number.min(0)).max(6).optional(), cap: z.enum(['butt', 'round', 'projecting']).optional(), join: z.enum(['miter', 'round', 'bevel']).optional(), miterLimit: number.optional(),
    gradientAngle: number.optional(), fillOverprint: flag.optional(), strokeOverprint: flag.optional(), opacity: number.min(0).max(100).optional(),
    blend: z.enum(['normal', 'multiply', 'screen', 'overlay', 'softLight', 'hardLight', 'colorDodge', 'colorBurn', 'darken', 'lighten', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity']).optional(),
    graphicStyle: z.string().optional(), name: z.string().max(500).optional(), note: z.string().max(5000).optional()
  };
  const type = {
    font: z.string().optional().describe('PostScript name or family, e.g. "MyriadPro-Bold" or "Myriad Pro Bold".'), size: size.optional(), leading: size.optional(), tracking: number.optional(), align: z.enum(['left', 'center', 'right', 'justify', 'justifyAll']).optional(),
    baselineShift: number.optional(), horizontalScale: size.optional(), verticalScale: size.optional(), underline: flag.optional(), strikeThrough: flag.optional(), capitalization: z.enum(['normal', 'small', 'all']).optional(), spaceBefore: number.optional(), spaceAfter: number.optional(), firstLineIndent: number.optional(), hyphenation: flag.optional(), characterStyle: z.string().optional(), paragraphStyle: z.string().optional()
  };
  const pair = z.array(number).length(2), rotate = number.optional().describe('Degrees clockwise.');
  const shape = { ...style, rotate };
  const anchor = z.union([pair, z.object({ x: number, y: number, in: pair.optional(), out: pair.optional() })]);
  const child = z.lazy(() => z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('rectangle'), x: number, y: number, width: size, height: size, radius: number.min(0).optional(), ...shape }),
    z.strictObject({ type: z.literal('ellipse'), x: number, y: number, width: size, height: size, ...shape }),
    z.strictObject({ type: z.literal('polygon'), cx: number, cy: number, radius: size, sides: z.number().int().min(3).max(1000), ...shape }),
    z.strictObject({ type: z.literal('star'), cx: number, cy: number, radius: size, innerRadius: size, points: z.number().int().min(3).max(1000), ...shape }),
    z.strictObject({ type: z.literal('line'), x1: number, y1: number, x2: number, y2: number, ...shape }),
    z.strictObject({ type: z.literal('path'), d: z.string().max(200000).optional().describe('SVG path data.'), points: z.array(anchor).min(1).max(5000).optional(), closed: flag.optional(), evenOdd: flag.optional(), ...shape }),
    z.strictObject({ type: z.literal('text'), content: z.string(), x: number.default(0), y: number.default(0), width: size.optional().describe('Makes an area text frame.'), height: size.optional().describe('Omit to fit the frame to its lines.'), baseline: flag.optional().describe('Treat y as the baseline rather than the top.'), path: expression.optional().describe('Path to set the text on; it is consumed.'), ...type, ...shape }),
    z.strictObject({ type: z.literal('image'), path, x: number.default(0), y: number.default(0), width: size.optional(), height: size.optional(), fit: z.enum(['stretch', 'contain', 'cover']).default('contain'), embed: flag.default(false), ...shape }),
    z.strictObject({ type: z.literal('symbol'), symbol: z.string(), x: number.default(0), y: number.default(0), width: size.optional(), ...shape }),
    z.strictObject({ type: z.literal('group'), children: z.array(child).min(1).max(2000), clip: flag.optional().describe('Use the last child as the clipping path.'), ...shape })
  ]));
  const prepare = list => list.map(item => {
    if (item.type === 'group') return { ...item, children: prepare(item.children) };
    if (item.type !== 'path') return item;
    const { d, points, closed, ...rest } = item;
    if (!d === !points) throw new Error('A path needs either d or points.');
    return { ...rest, subpaths: d ? parsePath(d) : [{ closed: closed ?? false, points }] };
  });

  // Clients see one compact description; the strict definitions above validate each item.
  const advertised = z.looseObject({ type: z.enum(['rectangle', 'ellipse', 'polygon', 'star', 'line', 'path', 'text', 'image', 'symbol', 'group']) }).describe(`Fields by type (* required):
rectangle: x* y* width* height* radius
ellipse: x* y* width* height*
polygon: cx* cy* radius* sides*
star: cx* cy* radius* innerRadius* points*
line: x1* y1* x2* y2*
path: d (SVG path data) or points ([x,y] or {x,y,in:[x,y],out:[x,y]}) with closed; evenOdd
text: content* x y, width for area text (height omitted = fit), baseline (y is the baseline), path (reference of a path to follow), font size leading tracking align(left|center|right|justify|justifyAll) baselineShift horizontalScale verticalScale underline strikeThrough capitalization(normal|small|all) spaceBefore spaceAfter firstLineIndent hyphenation characterStyle paragraphStyle
image: path* x y width height fit(contain|cover|stretch) embed
symbol: symbol* x y width
group: children* (same item format), clip (last child masks the rest)
All: fill stroke strokeWidth dash([..]) cap(butt|round|projecting) join(miter|round|bevel) miterLimit gradientAngle opacity(0-100) blend graphicStyle rotate(degrees clockwise) name note. No fill or stroke by default.
Colors: ${COLORS}`);
  const parseItems = list => { const parsed = z.array(child).safeParse(list); if (!parsed.success) throw new Error('Invalid items: ' + parsed.error.issues.slice(0, 5).map(issue => `[${issue.path.join('.')}] ${issue.message}`).join('; ')); return prepare(parsed.data); };

  register('create_items', 'Draw many editable items in one call: shapes, Bezier paths (SVG path data), text, placed images, symbols, nested groups and clipping groups, with their full style. Items are stacked in the given order, last on top. Origin is the artboard top-left, x right, y down.', { ...place, layer: z.string().optional().describe('Layer name; created when missing.'), parent: expression.optional().describe('Layer or group to draw in, instead of layer.'), items: z.array(advertised).min(1).max(2000) }, input => bridge.run('return __lib.create(args);', { ...input, items: parseItems(input.items) }));
  register('update_items', 'Change style, text, position, size, rotation, visibility or lock on many items at once. Each update applies to all its items. x/y set the top-left corner; moveX/moveY are relative. Colors: ' + COLORS + '.', { ...place, updates: z.array(z.strictObject({ items, ...style, ...type, content: z.string().optional(), x: number.optional(), y: number.optional(), moveX: number.optional(), moveY: number.optional(), width: size.optional(), height: size.optional(), keepProportions: flag.default(true).describe('When only one of width/height is given.'), scale: size.optional().describe('Percent.'), scaleStrokes: flag.optional(), rotate, flip: z.enum(['horizontal', 'vertical']).optional(), skewX: number.min(-89).max(89).optional(), hidden: flag.optional(), locked: flag.optional() })).min(1).max(1000) }, lib('update'));
  register('find_items', 'Search artwork by type, name, text, layer, color, area or state. Returns compact rows with references, position and size. name and text accept a substring or /regex/i. details adds colors, fonts, content and layer.', { ...place, types: z.array(z.enum(['PathItem', 'CompoundPathItem', 'GroupItem', 'TextFrame', 'PlacedItem', 'RasterItem', 'SymbolItem', 'MeshItem', 'PluginItem', 'GraphItem', 'NonNativeItem', 'LegacyTextItem'])).optional(), name: z.string().optional(), text: z.string().optional(), layer: z.string().optional(), within: expression.optional().describe('Search inside this group or layer.'), fill: paint.optional(), stroke: paint.optional(), bounds: z.object({ x: number, y: number, width: number, height: number }).optional(), onArtboard: flag.default(false), topLevel: flag.default(false), hidden: flag.optional(), locked: flag.optional(), details: flag.default(false), offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(1000).default(100) }, lib('find'));
  register('document_tree', 'Outline of layers, groups and items with references, positions and sizes. Use it to understand an unfamiliar document.', { ...place, depth: z.number().int().min(1).max(20).default(3), limit: z.number().int().min(1).max(5000).default(300), details: flag.default(false) }, lib('tree'));
  register('document_info', 'Summary of one document: color space, profile, artboards, item counts and fonts in use.', place, lib('info'));
  register('arrange_items', 'Group, ungroup, clip, duplicate, delete, reorder, move between layers or groups, select, outline text, embed, rasterize or turn into a symbol. clip uses the topmost item as mask.', { ...place, items, action: z.enum(['group', 'ungroup', 'clip', 'duplicate', 'delete', 'front', 'back', 'forward', 'backward', 'above', 'below', 'into', 'toLayer', 'select', 'outlineText', 'embed', 'rasterize', 'symbol']), target: expression.optional().describe('For above, below and into.'), layer: z.string().optional().describe('For toLayer and duplicate; created when missing.'), name: z.string().optional().describe('For group, clip and symbol.'), copies: z.number().int().min(1).max(1000).default(1), dx: number.default(0).describe('Offset between duplicates.'), dy: number.default(0), resolution: z.number().min(36).max(2400).default(300) }, lib('arrange'));
  register('align_items', 'Align items to each other, the first item or the artboard, and distribute them with equal or exact gaps.', { ...place, items, horizontal: z.enum(['left', 'center', 'right']).optional(), vertical: z.enum(['top', 'middle', 'bottom']).optional(), distribute: z.enum(['horizontal', 'vertical']).optional(), gap: number.optional().describe('Exact gap when distributing.'), to: z.enum(['selection', 'first', 'artboard']).default('selection'), visible: flag.default(false).describe('Include strokes and effects in the measurements.') }, lib('align'));
  register('pathfinder', 'Combine shapes: unite, subtract (front from back), intersect, exclude, minusBack, divide, trim, merge, crop or outline. Expands to plain paths unless expand:false keeps it live.', { ...place, items, operation: z.enum(['unite', 'subtract', 'intersect', 'exclude', 'minusBack', 'divide', 'trim', 'merge', 'crop', 'outline']), expand: flag.default(true), name: z.string().optional() }, lib('pathfinder'));
  register('effects', 'Apply live effects: drop shadow, blur, feather, round corners, offset path, roughen, zigzag, pucker/bloat, twist, or custom LiveEffect XML.', { ...place, items, effects: z.array(z.strictObject({ type: z.enum(['dropShadow', 'gaussianBlur', 'feather', 'roundCorners', 'offsetPath', 'roughen', 'zigzag', 'puckerBloat', 'twist', 'custom']), x: number.optional(), y: number.optional(), blur: number.min(0).optional(), opacity: number.min(0).max(100).optional(), color: paint.optional(), radius: number.min(0).optional(), offset: number.optional(), join: z.enum(['miter', 'round', 'bevel']).optional(), amount: number.optional(), detail: number.optional(), smooth: flag.optional(), angle: number.optional(), blend: z.enum(['normal', 'multiply', 'screen']).optional().describe('For dropShadow.'), xml: z.string().max(100000).optional() })).min(1).max(20), expand: flag.default(false) }, lib('effects'));
  register('layers', 'List, create, update, delete or activate layers, including sublayers, order, visibility, lock and color.', { ...doc, action: z.enum(['list', 'create', 'update', 'delete', 'activate']).default('list'), layer: z.string().optional().describe('Layer name or reference; required for update, delete and activate.'), parent: z.string().optional(), name: z.string().optional(), visible: flag.optional(), locked: flag.optional(), printable: flag.optional(), opacity: number.min(0).max(100).optional(), color: paint.optional(), position: z.enum(['top', 'bottom', 'above', 'below']).optional(), relativeTo: z.string().optional() }, input => { if (['update', 'delete', 'activate'].includes(input.action) && !input.layer) throw new Error(`${input.action} needs layer.`); return lib('layers')(input); });
  register('artboards', 'List, add, update, remove, activate, rearrange or fit artboards to their artwork. rect is measured from the reference artboard.', { ...place, action: z.enum(['list', 'add', 'update', 'remove', 'activate', 'fit', 'rearrange']).default('list'), rect: z.object({ x: number, y: number, width: size, height: size }).optional(), name: z.string().optional(), items: list.optional().describe('For fit; defaults to all visible artwork.'), margin: number.optional(), columns: z.number().int().min(1).optional() }, lib('artboards'));
  register('swatches', 'List, create or remove swatches: process, global and spot colors, and gradients with stops. New swatches can go into a group. Colors: ' + COLORS + '.', { ...doc, filter: z.string().optional(), create: z.array(z.strictObject({ name: z.string().min(1), color: paint.optional(), kind: z.enum(['process', 'global', 'spot']).default('process'), stops: z.array(z.object({ offset: number.min(0).max(100), color: paint, opacity: number.min(0).max(100).optional(), midpoint: number.min(13).max(87).optional() })).min(2).max(50).optional(), gradientType: z.enum(['linear', 'radial']).default('linear') })).max(500).optional(), group: z.string().optional(), remove: z.array(z.string()).optional(), limit: z.number().int().min(1).max(1000).default(200) }, input => { for (const s of input.create ?? []) if (!s.stops === !s.color) throw new Error(`Swatch ${s.name} needs either color or stops.`); return lib('swatches')(input); });
  register('recolor', 'Replace exact colors across the document or the given items, in fills, strokes and text. from uses the format that find_items reports.', { ...doc, items: list.optional(), map: z.array(z.object({ from: paint, to: paint })).min(1).max(200) }, lib('recolor'));
  register('replace_text', 'Find and replace text across the document, keeping character formatting. Supports regular expressions with $1 groups and a dry run.', { ...doc, items: list.optional(), find: z.string().min(1).max(5000), replace: z.string().max(100000), regex: flag.default(false), caseSensitive: flag.default(true), wholeWord: flag.default(false), dryRun: flag.default(false) }, lib('replaceText'));
  register('fonts', 'Search installed fonts by name, family or style. Returns the PostScript names used elsewhere.', { search: z.string().optional(), limit: z.number().int().min(1).max(2000).default(50) }, lib('fonts'), true);
  register('images', 'List linked and embedded images with path, missing state and effective resolution, and relink files.', { ...place, relink: z.array(z.object({ item: expression, path })).max(500).optional() }, lib('links'));
  register('trace_image', 'Vectorize a linked or embedded image with Image Trace, and expand it to editable paths. preset is a name from app.tracingPresetsList.', { ...place, item: expression, preset: z.string().optional(), options: properties.default({}).describe('TracingOptions properties.'), expand: flag.default(true) }, lib('trace'));
  register('import_vector', 'Import SVG markup, or an SVG/AI/PDF/EPS file, as editable artwork at a position and size.', { ...place, svg: z.string().max(900000).optional(), path: path.optional(), layer: z.string().optional(), name: z.string().optional(), x: number.default(0), y: number.default(0), width: size.optional(), height: size.optional() }, async input => {
    if (!input.svg === !input.path) throw new Error('Pass either svg or path.');
    if (input.path) return lib('importVector')(input);
    const directory = await mkdtemp(join(tmpdir(), 'illustrator-svg-'));
    try {
      const file = join(directory, 'import.svg');
      await writeFile(file, input.svg, { mode: 0o600 });
      return await lib('importVector')({ ...input, svg: undefined, path: file });
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  const naming = z.string().min(1).max(300), scales = z.array(z.number().min(0.1).max(10)).min(1).max(10).default([1]);
  const formats = z.array(z.enum(['PNG', 'JPEG', 'SVG', 'PDF', 'WEBP'])).min(1);
  register('export_assets', 'Export every artboard, chosen artboards or single items to several formats and scales in one call. Never changes the document file. Existing files need overwrite:true.', { ...doc, folder: path, artboards: z.array(z.number().int().min(0)).optional(), items: list.optional(), formats: formats.default(['PNG']), scales, naming: naming.default('{name}').describe('Tokens: {name}, {index}, {doc}.'), overwrite: flag.default(false), transparent: flag.default(true), quality: z.number().min(0).max(100).default(85), outlineText: flag.default(true).describe('SVG text as outlines.'), precision: z.number().int().min(1).max(7).default(3), responsive: flag.default(false), minify: flag.default(false), pdfPreset: z.string().optional() }, lib('exportAssets'));
  register('data_merge', 'Produce one design per data row from a saved AI template. {{key}} in text is replaced keeping its format; a linked image whose name equals a key takes that file. The template itself is never modified.', { template: path.describe('Saved .ai template.'), folder: path, rows: z.array(z.record(z.string(), z.union([z.string(), number]))).min(1).max(500), naming: naming.default('{index}').describe('{index} or any {column}.'), formats: formats.default(['PDF']), scales, saveAi: flag.default(false), transparent: flag.default(false), overwrite: flag.default(false) }, async input => {
    const names = input.rows.map((row, i) => input.naming.replace(/\{([^{}]+)\}/g, (all, key) => key === 'index' ? String(i + 1) : key in row ? String(row[key]) : all));
    if (new Set(names.map(name => name.toLowerCase())).size !== names.length) throw new Error('naming gives the same file name to several rows; add {index}.');
    const files = [];
    for (const [i, row] of input.rows.entries()) {
      try { files.push(...(await bridge.run('return __lib.mergeRow(args);', { ...input, rows: undefined, row, name: names[i] })).files); }
      catch (error) { error.message = `Row ${i + 1} failed after ${files.length} files: ${error.message}`; throw error; }
    }
    return { rows: input.rows.length, files };
  });
  register('preflight', 'Check a document before delivery: missing links, low resolution, overset or tiny text, hairlines, RGB images in CMYK, white overprint, stray points and artwork outside artboards.', { ...doc, minPpi: size.default(250), minTextSize: size.default(5), minStrokeWidth: size.default(0.25) }, lib('preflight'));
  register('history', 'Undo or redo steps in the active document. How many edits form one step depends on Illustrator.', { action: z.enum(['undo', 'redo']).default('undo'), steps: z.number().int().min(1).max(100).default(1) }, lib('history'));
  const step = { target: z.string().min(1).max(8192).default('app').describe('Reference, expression, or $N (result of step N), optionally with a path: $0.layers[0].'), silent: flag.default(false).describe('Omit this result.') };
  register('batch', 'Run several generic call/set/get steps in one round trip. Use "$N" for the result of an earlier step. Much faster than separate calls. Stops at the first error unless continueOnError; there is no rollback.', { steps: z.array(z.discriminatedUnion('op', [
    z.strictObject({ op: z.literal('call'), ...step, method: z.string().regex(/^[A-Za-z_$][\w$]*$/), arguments: z.array(z.json()).max(100).default([]) }),
    z.strictObject({ op: z.literal('set'), ...step, properties }),
    z.strictObject({ op: z.literal('get'), ...step, names: z.array(z.string().min(1).max(200)).min(1).max(100) })
  ])).min(1).max(500), continueOnError: flag.default(false) }, lib('batch'));
  register('recover', 'After a timeout or unconfirmed operation: check that Illustrator answers, report whether the earlier operation finished, and clear its lock. force applies to another client that has stopped responding.', { force: flag.default(false) }, input => bridge.recover(input));
}
