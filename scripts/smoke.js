import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdir, writeFile, readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const output = resolve('outputs', `smoke-${new Date().toISOString().replace(/[:.]/g, '-')}`);
await mkdir(output, { recursive: true });
const transport = new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('../src/cli.js', import.meta.url))], stderr: 'inherit', env: Object.fromEntries(['ILLUSTRATOR_APP', 'ILLUSTRATOR_TIMEOUT_MS'].filter(key => process.env[key]).map(key => [key, process.env[key]])) });
const client = new Client({ name: 'illustrator-live-smoke', version: '1.0.0' });
const opened = new Set();
const report = [];
const actionSet = 'MCP test ' + Date.now();
let actionLoaded = false;
async function call(name, args = {}, expectError = false) {
  const result = await client.callTool({ name: `illustrator_${name}`, arguments: args }, undefined, { timeout: 180000 });
  if (Boolean(result.isError) !== expectError) throw new Error(`${name}: ${result.content.map(c => c.text || '').join('\n')}`);
  report.push({ tool: name, ok: true, expectedError: expectError });
  console.log(`PASS ${name}${expectError ? ' (guard)' : ''}`);
  return result.structuredContent?.result ?? result;
}
// The dedicated design tools, in a document of their own.
async function design() {
  const made = await call('create_document', { width: 600, height: 400 });
  const document = made.$ref;
  opened.add(document);
  const drawn = await call('create_items', { document, layer: 'Diseño ñ', items: [
    { type: 'rectangle', x: 0, y: 0, width: 600, height: 400, fill: '#102850', name: 'Fondo' },
    { type: 'ellipse', x: 40, y: 40, width: 80, height: 80, fill: '#00AA88', name: 'a' },
    { type: 'ellipse', x: 80, y: 40, width: 80, height: 80, fill: '#00AA88', name: 'b' },
    { type: 'path', d: 'M300 40a40 40 0 1 1 0 80a40 40 0 1 1 0-80zM300 60v40h20v-40z', fill: '#FFCC00', evenOdd: true, name: 'curvo' },
    { type: 'text', content: 'Hola {{nombre}}, año 漢字', x: 40, y: 200, size: 28, fill: '#FFFFFF', name: 'título' },
    { type: 'group', clip: true, name: 'recorte', children: [{ type: 'rectangle', x: 400, y: 200, width: 150, height: 100, fill: '#FF0000' }, { type: 'ellipse', x: 420, y: 200, width: 80, height: 80 }] }
  ] });
  assert.equal(drawn.items.length, 6);
  assert.deepEqual([drawn.items[1].x, drawn.items[1].y, drawn.items[1].width], [40, 40, 80]);
  assert.equal(drawn.items[5].width, 80);
  const ref = Object.fromEntries(drawn.items.map(item => [item.name, item.ref]));
  assert.equal((await call('get_properties', { target: ref['título'], names: ['contents'] })).contents, 'Hola {{nombre}}, año 漢字');
  assert.equal((await call('find_items', { document, text: 'año', details: true })).total, 1);
  assert.equal((await call('document_tree', { document })).layers[0].name, 'Diseño ñ');
  assert.equal((await call('document_info', { document })).counts.texts, 1);
  await call('pathfinder', { document, items: [ref.a, ref.b], operation: 'unite', name: 'unión' });
  await call('update_items', { document, updates: [{ items: [ref.curvo], x: 200, y: 40, rotate: 45, opacity: 80 }] });
  await call('align_items', { document, items: [ref['título']], horizontal: 'center', to: 'artboard' });
  await call('effects', { document, items: [ref.curvo], effects: [{ type: 'dropShadow', color: '#000000' }] });
  await call('arrange_items', { document, items: [ref.curvo], action: 'duplicate', copies: 2, dy: 90 });
  await call('swatches', { document, create: [{ name: 'Marca', color: '#112233', kind: 'global' }, { name: 'Degradado', stops: [{ offset: 0, color: '#FF0000' }, { offset: 100, color: '#0000FF' }] }], group: 'Kit' });
  assert.equal((await call('recolor', { document, map: [{ from: '#102850', to: '#203860' }] })).replacements, 1);
  await call('layers', { document, action: 'create', name: 'Extra' });
  await call('artboards', { document, action: 'add', name: 'Segunda', rect: { x: 620, y: 0, width: 200, height: 200 } });
  assert.ok((await call('fonts', { search: 'myriad' })).installed > 0);
  await call('import_vector', { document, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#0a0"/></svg>', x: 650, y: 20, width: 80 });
  const steps = await call('batch', { steps: [{ op: 'call', target: `__ref("${document}").pathItems`, method: 'rectangle', arguments: [60, 10, 50, 50] }, { op: 'set', target: '$0', properties: { name: 'lote' } }, { op: 'get', target: '$0', names: ['name'] }] });
  assert.equal(steps.results[2].name, 'lote');
  const picture = await call('create_items', { document, items: [{ type: 'image', path: join(output, 'preview.png'), x: 20, y: 280, width: 100, embed: true, name: 'foto' }] });
  assert.equal((await call('images', { document })).images.length, 1);
  await call('trace_image', { document, item: picture.items[0].ref });
  assert.equal((await call('preflight', { document })).ok, true);
  const closeUp = await call('preview', { document, items: [ref.curvo], maxSize: 400 });
  await writeFile(join(output, 'close-up.png'), Buffer.from(closeUp.content[0].data, 'base64'));
  const design = await call('preview', { document });
  await writeFile(join(output, 'design.png'), Buffer.from(design.content[0].data, 'base64'));
  const { files } = await call('export_assets', { document, folder: join(output, 'exportación'), formats: ['PNG', 'SVG', 'PDF', 'JPEG', 'WEBP'], scales: [1, 2] });
  assert.equal(files.length, 16);
  for (const file of files) assert.ok((await stat(file.path)).size > 0);
  const spaced = join(output, 'nombre con año.png');
  await call('export_document', { document, path: spaced, format: 'PNG24' });
  assert.ok((await stat(spaced)).size > 0);
  await writeFile(spaced, 'old');
  await call('export_document', { document, path: spaced, format: 'PNG24', overwrite: true });
  assert.ok((await stat(spaced)).size > 3);
  await assert.rejects(stat(join(output, 'nombre-con-año.png')));
  const template = join(output, 'plantilla con año.ai');
  await call('save_document', { document, path: template });
  await call('close_document', { document });
  opened.delete(document);
  const merged = await call('data_merge', { template, folder: join(output, 'combinación'), naming: '{index}-{nombre}', formats: ['PNG'], rows: [{ nombre: 'Íñigo' }, { nombre: 'Zoë' }] });
  assert.ok((await stat(join(output, 'combinación', '1-Íñigo-1.png'))).size > 0);
  assert.equal(merged.files.length, 4);
  assert.equal((await call('recover')).recovered, false);
}
try {
  await client.connect(transport);
  const status = await call('status');
  console.log(`Connected to Illustrator ${status.version}`);
  const before = await call('documents');
  await writeFile(join(output, 'initial-documents.json'), JSON.stringify(before, null, 2));
  const enumValue = await call('get_properties', { target: 'DocumentColorSpace', names: ['RGB'] });
  assert.equal(enumValue.RGB.$expr, 'DocumentColorSpace.RGB');
  const reflected = await call('inspect', { target: 'app', filter: 'document' });
  assert.ok(reflected.properties.length > 0);
  const created = await call('create_document', { width: 600, height: 400, artboards: 2, properties: { title: 'MCP smoke test' } });
  assert.equal(created.$type, 'Document');
  opened.add(created.$ref);
  const d = `__ref(${JSON.stringify(created.$ref)})`;
  const layer = await call('call', { target: `${d}.layers`, method: 'add' });
  await call('set_properties', { target: layer.$ref, properties: { name: 'MCP test artwork' } });
  const rectangle = await call('call', { target: `__ref("${layer.$ref}").pathItems`, method: 'rectangle', arguments: [400, 0, 600, 400] });
  await call('set_properties', { target: rectangle.$ref, properties: { name: 'Background', stroked: false, fillColor: { $new: 'RGBColor', properties: { red: 16, green: 40, blue: 80 } } } });
  const art = await call('execute_script', { code: `var d=${d};var t=d.textFrames.add();t.contents=args.title;t.position=[40,320];t.textRange.characterAttributes.size=36;var white=new RGBColor();white.red=245;white.green=245;white.blue=235;t.textRange.characterAttributes.fillColor=white;var p=d.pathItems.ellipse(210,40,120,120);var red=new RGBColor();red.red=255;red.green=90;red.blue=50;p.fillColor=red;p.stroked=false;var line=d.pathItems.add();line.setEntirePath([[200,120],[300,230],[400,120]]);line.stroked=true;line.strokeColor=white;line.strokeWidth=6;return {text:t,ellipse:p,path:line};`, args: { title: 'Hello Illustrator MCP' } });
  assert.equal(art.text.$type, 'TextFrame');
  const read = await call('get_properties', { target: art.text.$ref, names: ['contents', 'position', 'typename'] });
  assert.equal(read.contents, 'Hello Illustrator MCP');
  const textApi = await call('inspect', { target: art.text.$ref, filter: 'outline' });
  assert.ok(textApi.methods.some(x => x.name === 'createOutline'));
  const pageItems = await call('list', { target: `${d}.pageItems`, limit: 2, fields: ['name', 'typename'] });
  assert.equal(pageItems.items.length, 2);
  assert.ok(pageItems.nextOffset);
  await call('selection');
  if (!process.argv.includes('--skip-action')) {
  const actionPath = join(output, 'opacity-test.aia');
  const installed = process.env.ILLUSTRATOR_APP || '/Applications/Adobe Illustrator 2027/Adobe Illustrator.app';
  const actions = await readFile(join(dirname(installed), 'Presets.localized/en_US/Actions/Default_Actions.aia'), 'utf8');
  const firstAction = actions.slice(0, actions.indexOf('/action-2 {'));
  const names = [...firstAction.matchAll(/\/name\s*\[\s*\d+\s+([a-f0-9\s]+)\]/gi)];
  assert.equal(names.length, 2);
  const actionName = Buffer.from(names[1][1].replace(/\s/g, ''), 'hex').toString('utf8');
  const fixture = firstAction.replace(names[0][0], '/name [ ' + actionSet.length + '\r\t' + Buffer.from(actionSet).toString('hex') + '\r]').replace(/\/actionCount \d+/, '/actionCount 1');
  await writeFile(actionPath, fixture);
  await call('call', { target: 'app', method: 'loadAction', arguments: [{ $file: actionPath }] });
  actionLoaded = true;
  await call('set_properties', { target: art.ellipse.$ref, properties: { selected: true } });
  await call('action', { name: actionName, set: actionSet });
  const acted = await call('get_properties', { target: art.ellipse.$ref, names: ['opacity'] });
  assert.ok(Math.abs(acted.opacity - 60) < 0.01);
  await call('set_properties', { target: art.ellipse.$ref, properties: { opacity: 100, selected: false } });
  await call('call', { target: 'app', method: 'unloadAction', arguments: [actionSet, ''] });
  actionLoaded = false;
  }
  await call('menu_command', { command: 'deselectall' });
  const native = join(output, 'native-test.jsx');
  await writeFile(native, `${d}.name; $.global.ILLUSTRATOR_MCP_ARGS.message;`);
  assert.equal(await call('run_script_file', { path: native, args: { message: 'native-jsx-ok' } }), 'native-jsx-ok');
  await call('close_document', { document: created.$ref }, true);
  await call('export_document', { document: created.$ref, path: join(output, 'test.svg'), options: { embedRasterImages: true } });
  await call('export_document', { document: created.$ref, path: join(output, 'test.svg') }, true);
  await call('export_document', { document: created.$ref, path: join(output, 'test.png'), format: 'PNG24', options: { artBoardClipping: true, transparency: false } });
  const preview = await call('preview', { document: created.$ref, artboard: 0 });
  const image = preview.content.find(c => c.type === 'image');
  assert.ok(image);
  await writeFile(join(output, 'preview.png'), Buffer.from(image.data, 'base64'));
  const more = await call('execute_script', { code: `var d=${d};var g=d.gradients.add();g.name="MCP gradient";g.type=GradientType.LINEAR;var gc=new GradientColor();gc.gradient=g;var shape=d.pathItems.rectangle(90,40,200,30);shape.fillColor=gc;shape.stroked=false;var symbol=d.symbols.add(shape);var instance=d.symbolItems.add(symbol);instance.position=[300,90];var group=d.groupItems.add();group.name="MCP group";instance.move(group,ElementPlacement.PLACEATEND);return {gradient:g,symbol:symbol,group:group};` });
  assert.equal(more.symbol.$type, 'Symbol');
  for (const [format, extension] of [['PNG8', 'png'], ['JPEG', 'jpg'], ['TIFF', 'tif'], ['GIF', 'gif'], ['PHOTOSHOP', 'psd'], ['AUTOCAD', 'dwg']]) {
    const destination = join(output, 'export-' + format.toLowerCase() + '.' + extension);
    await call('export_document', { document: created.$ref, path: destination, format });
    assert.ok((await stat(destination)).size > 0);
  }
  const outlined = await call('call', { target: art.text.$ref, method: 'duplicate' });
  const outlines = await call('call', { target: outlined.$ref, method: 'createOutline' });
  assert.equal(outlines.$type, 'GroupItem');
  await call('call', { target: outlines.$ref, method: 'remove' });
  const placed = await call('call', { target: `${d}.placedItems`, method: 'add' });
  await call('set_properties', { target: placed.$ref, properties: { file: { $file: join(output, 'preview.png') }, width: 120, height: 80, position: [440,120] } });
  await design();
  await call('save_document', { document: created.$ref, path: join(output, 'test.ai') });
  const pdf = await call('save_document', { document: created.$ref, path: join(output, 'test.pdf'), format: 'PDF', options: { preserveEditability: true } });
  assert.equal(pdf.path, join(output, 'test.pdf'));
  assert.equal((await readFile(pdf.path)).subarray(0, 5).toString(), '%PDF-');
  await call('save_document', { document: created.$ref, path: join(output, 'test.eps'), format: 'EPS' });
  const eps = await readFile(join(output, 'test.eps'));
  const psOffset = eps.readUInt32BE(0) === 0xc5d0d3c6 ? eps.readUInt32LE(4) : 0;
  assert.equal(eps.subarray(psOffset, psOffset + 4).toString(), '%!PS');
  await call('save_document', { document: created.$ref, path: join(output, 'test.ai'), overwrite: true });
  await call('close_document', { document: created.$ref });
  opened.delete(created.$ref);
  const reopened = await call('open_document', { path: join(output, 'test.ai') });
  opened.add(reopened.$ref);
  const check = await call('get_properties', { target: reopened.$ref, names: ['name', 'saved', 'pageItems', 'artboards'] });
  assert.equal(check.saved, true);
  await call('close_document', { document: reopened.$ref });
  opened.delete(reopened.$ref);
  const after = await call('documents');
  assert.deepEqual(after.map(x => x.name).sort(), before.map(x => x.name).sort());
  await call('release_references');
  await call('get_properties', { target: reopened.$ref, names: ['name'] }, true);
  for (const name of ['test.ai', 'test.pdf', 'test.eps', 'test.svg', 'test.png', 'preview.png']) assert.ok((await stat(join(output, name))).size > 0);
  await writeFile(join(output, 'report.json'), JSON.stringify({ status, calls: report, existingDocumentsPreserved: true }, null, 2));
  console.log(`Live smoke passed: ${report.length} calls. Artifacts: ${output}`);
} finally {
  if (actionLoaded) {
    try { await call('call', { target: 'app', method: 'unloadAction', arguments: [actionSet, ''] }); }
    catch (error) { console.error('Action fixture cleanup: ' + error.message); }
  }
  for (const ref of opened) {
    try { await call('close_document', { document: ref, discardChanges: true }); }
    catch (error) { console.error(`Test document ${ref} remains open: ${error.message}`); }
  }
  try {
    await call('execute_script', { code: 'for(var i=app.documents.length-1;i>=0;i--){var d=app.documents[i],path="";try{path=d.fullName.fsName;}catch(_){}if(path.indexOf(args.output+"/")===0)d.close(SaveOptions.DONOTSAVECHANGES);}return true;', args: { output } });
  } catch (error) { console.error('Fixture cleanup: ' + error.message); }
  await client.close();
}
