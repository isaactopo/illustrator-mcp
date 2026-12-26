function __quote(s) {
  return '"' + String(s).replace(/["\\\x00-\x1f\u2028\u2029]/g, function (c) {
    var escapes = {'"':'\\"', '\\':'\\\\', '\n':'\\n', '\r':'\\r', '\t':'\\t'};
    return escapes[c] || '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
  }) + '"';
}
function __json(v) {
  if (v === null || typeof v === 'undefined') return 'null';
  if (typeof v === 'string') return __quote(v);
  if (typeof v === 'number') return isFinite(v) ? String(v) : 'null';
  if (typeof v === 'boolean') return String(v);
  var parts = [], k, i;
  if (v instanceof Array) {
    for (i = 0; i < v.length; i++) parts.push(__json(v[i]));
    return '[' + parts.join(',') + ']';
  }
  for (k in v) if (v.hasOwnProperty(k)) parts.push(__quote(k) + ':' + __json(v[k]));
  return '{' + parts.join(',') + '}';
}
// References stay in Illustrator's persistent scripting engine for this bridge process.
// The runtime itself is shared by every bridge, so each operation selects its own registry.
var __registry;
function __use(key) {
  if (!$.global[key]) $.global[key] = {next:1, size:0, objects:{}};
  __registry = $.global[key];
  // Objects with a uuid are found through an index; only the rest need a linear scan.
  if (!__registry.uuids) {
    __registry.uuids = {}; __registry.plain = [];
    for (var id in __registry.objects) if (__registry.objects.hasOwnProperty(id)) __registry.plain.push(id);
  }
}
function __release() { __registry.objects = {}; __registry.uuids = {}; __registry.plain = []; __registry.size = 0; }
function __ref(key) {
  var value = __registry.objects[key];
  if (typeof value === 'undefined') throw new Error('Unknown or expired object reference: ' + key);
  return value;
}
function __forget(id) { if (__registry.objects.hasOwnProperty(id)) { delete __registry.objects[id]; __registry.size--; } }
function __lookup(ids, value) {
  for (var i = ids.length - 1; i >= 0; i--) {
    try {
      if (!__registry.objects.hasOwnProperty(ids[i])) { ids.splice(i, 1); continue; }
      if (__registry.objects[ids[i]] === value) return ids[i];
    } catch (_) { __forget(ids[i]); ids.splice(i, 1); }
  }
  return null;
}
function __sweep() {
  for (var id in __registry.objects) if (__registry.objects.hasOwnProperty(id)) {
    try { String(__registry.objects[id].typename); } catch (_) { __forget(id); }
  }
}
function __remember(value) {
  var uuid, ids, id;
  try { uuid = value.uuid; } catch (_) {}
  if (typeof uuid === 'string' && uuid) {
    // The same uuid can exist in several open documents, so keep a short list for each.
    if (!__registry.uuids['u' + uuid]) __registry.uuids['u' + uuid] = [];
    ids = __registry.uuids['u' + uuid];
  } else ids = __registry.plain;
  id = __lookup(ids, value);
  if (id) return id;
  if (__registry.size >= 10000) {
    __sweep();
    if (__registry.size >= 10000) throw new Error('Reference limit reached; use release_references or restart the bridge');
  }
  id = 'r' + __registry.next++;
  __registry.size++;
  __registry.objects[id] = value;
  ids.push(id);
  return id;
}
function __pack(v, depth) {
  if (typeof v === 'undefined') return {$undefined:true};
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return isFinite(v) ? v : {$number:String(v)};
  if (v instanceof File) return {$file:v.fsName};
  if (v instanceof Folder) return {$folder:v.fsName};
  if (v instanceof Date) return {$date:String(v)};
  if (typeof v === 'function') return {$type:'Function'};
  if (depth > 12) return {$truncated:true};
  var out, k, i, type = '';
  if (v instanceof Array) {
    out = [];
    for (i = 0; i < Math.min(v.length, 1000); i++) out.push(__pack(v[i], depth + 1));
    if (v.length > 1000) out.push({$truncated:true, total:v.length});
    return out;
  }
  try { type = v.reflect.name; } catch (_) {}
  if (type === 'Enumerator') return {$enum:String(v), value:Number(v)};
  // Illustrator enums report Object and expose their identity through toString.
  if (type === 'Object') {
    var text = String(v);
    if (/^[A-Za-z_$][A-Za-z0-9_$]*\.[A-Za-z_$][A-Za-z0-9_$]*$/.test(text)) return {$enum:text, $expr:text};
  }
  if (type && type !== 'Object') {
    out = {$ref:__remember(v), $type:type};
    try { if (typeof v.name === 'string') out.name = v.name; } catch (_) {}
    try { if (typeof v.uuid === 'string') out.uuid = v.uuid; } catch (_) {}
    try { if (typeof v.length === 'number') out.length = v.length; } catch (_) {}
    return out;
  }
  out = {};
  for (k in v) if (v.hasOwnProperty(k)) {
    try { out[k] = __pack(v[k], depth + 1); } catch (e) { out[k] = {$error:String(e)}; }
  }
  return out;
}
function __target(expression) {
  var value = /^r[0-9]+$/.test(expression) ? __ref(expression) : eval(expression);
  if (value === null || typeof value === 'undefined') throw new Error('Target resolved to nothing: ' + expression);
  return value;
}
function __decode(value) {
  if (!value || typeof value !== 'object') return value;
  if (value.$ref) return __ref(value.$ref);
  if (value.$expr) return __target(value.$expr);
  if (value.$file) return new File(value.$file);
  if (value.$folder) return new Folder(value.$folder);
  if (value.$undefined) return undefined;
  if (value.$new) {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value.$new)) throw new Error('Invalid constructor name');
    var constructor = eval(value.$new), options = new constructor(), fields = value.properties || {};
    for (var field in fields) if (fields.hasOwnProperty(field)) options[field] = __decode(fields[field]);
    return options;
  }
  var out = value instanceof Array ? [] : {}, k;
  for (k in value) if (value.hasOwnProperty(k)) out[k] = __decode(value[k]);
  return out;
}
function __describe(target, filter, values) {
  var reflection = target.reflect, out = {name:reflection.name, description:reflection.description, properties:[], methods:[]};
  function info(r) {
    var result = {name:r.name, type:r.type, dataType:r.dataType, description:r.description, help:r.help};
    if (r.arguments) {
      result.arguments = [];
      for (var a = 0; a < r.arguments.length; a++) {
        var arg = r.arguments[a];
        result.arguments.push({name:arg.name, dataType:arg.dataType, description:arg.description, optional:arg.optional});
      }
    }
    return result;
  }
  var i, r, entry;
  for (i = 0; i < reflection.properties.length; i++) {
    r = reflection.properties[i];
    if (filter && r.name.toLowerCase().indexOf(filter.toLowerCase()) < 0) continue;
    entry = info(r);
    if (values) try { entry.value = __pack(target[r.name], 0); } catch (e) { entry.error = String(e); }
    out.properties.push(entry);
  }
  for (i = 0; i < reflection.methods.length; i++) {
    r = reflection.methods[i];
    if (!filter || r.name.toLowerCase().indexOf(filter.toLowerCase()) >= 0) out.methods.push(info(r));
  }
  return out;
}
function __invoke(__object, method, __args) {
  var params = [];
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(method)) throw new Error('Invalid method name');
  for (var i = 0; i < __args.length; i++) params.push('__args[' + i + ']');
  return eval('__object[' + __quote(method) + '](' + params.join(',') + ')');
}
