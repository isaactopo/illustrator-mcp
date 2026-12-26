// High-level operations. ECMAScript 3 only: Illustrator has no Array.indexOf/map, and
// nested ternaries or mixed &&/|| always need explicit parentheses in ExtendScript.
var __lib = (function () {
  var UNITS = {pt:1, px:1, mm:72 / 25.4, cm:72 / 2.54, 'in':72, pc:12};
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function has(o, k) { return own(o, k) && typeof o[k] !== 'undefined' && o[k] !== null; }
  function round(n) { return Math.round(n * 1000) / 1000; }
  function indexOf(list, value) { for (var i = 0; i < list.length; i++) if (list[i] === value) return i; return -1; }
  function guard(fn, fallback) { try { return fn(); } catch (_) { return fallback; } }
  function matcher(spec) {
    if (!spec) return null;
    var m = /^\/([\s\S]+)\/([gim]*)$/.exec(spec), re, low;
    if (m) { re = new RegExp(m[1], m[2].replace('g', '')); return function (s) { return re.test(String(s)); }; }
    low = String(spec).toLowerCase();
    return function (s) { return String(s).toLowerCase().indexOf(low) >= 0; };
  }

  // Coordinates: x grows right and y grows DOWN from the top-left of an artboard.
  function context(args) {
    var d = __target(args.document || 'app.activeDocument'), unit = UNITS[args.units || 'pt'], index, rect;
    if (!unit) throw new Error('Unknown units: ' + args.units);
    index = has(args, 'artboard') ? args.artboard : d.artboards.getActiveArtboardIndex();
    if (index >= d.artboards.length) throw new Error('Artboard index out of range: ' + index);
    rect = d.artboards[index].artboardRect;
    return {doc:d, unit:unit, artboard:index, rect:rect,
      x:function (v) { return rect[0] + v * unit; }, y:function (v) { return rect[1] - v * unit; }, len:function (v) { return v * unit; },
      box:function (b) { return {x:round((b[0] - rect[0]) / unit), y:round((rect[1] - b[1]) / unit), width:round((b[2] - b[0]) / unit), height:round((b[1] - b[3]) / unit)}; }};
  }
  // Clipped groups report the hidden artwork in their native bounds; use the mask instead.
  function bounds(item, visible) {
    var type = item.typename, i, b, out = null, child;
    if (type === 'GroupItem') {
      if (item.clipped) for (i = 0; i < item.pageItems.length; i++) {
        child = item.pageItems[i];
        if (child.typename === 'PathItem' && child.clipping) return child.geometricBounds;
        if (child.typename === 'CompoundPathItem' && child.pathItems.length && child.pathItems[0].clipping) return child.geometricBounds;
      }
      if (hasClip(item)) {
        for (i = 0; i < item.pageItems.length; i++) { b = bounds(item.pageItems[i], visible); out = union(out, b); }
        if (out) return out;
      }
    }
    return visible ? item.visibleBounds : item.geometricBounds;
  }
  function hasClip(group) {
    for (var i = 0; i < group.groupItems.length; i++) if (group.groupItems[i].clipped || hasClip(group.groupItems[i])) return true;
    return false;
  }
  function union(a, b) { return a ? [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2]), Math.min(a[3], b[3])] : [b[0], b[1], b[2], b[3]]; }
  function boundsOf(items, visible) { var out = null; for (var i = 0; i < items.length; i++) out = union(out, bounds(items[i], visible)); return out; }
  function row(c, item) {
    var out = c.box(bounds(item, false));
    out.ref = __remember(item); out.type = item.typename; if (item.name) out.name = item.name;
    return out;
  }
  function rows(c, items) { var out = []; for (var i = 0; i < items.length; i++) out.push(row(c, items[i])); return out; }

  // Accepts rN references or expressions, including expressions that return a collection.
  function items(c, list) {
    var out = [], source = [], i, j, value;
    if (!list || !list.length) {
      source = c.doc.selection;
      if (!source || !source.length || source.typename) throw new Error('Pass items or select artwork first');
      for (i = 0; i < source.length; i++) out.push(source[i]);
      return out;
    }
    for (i = 0; i < list.length; i++) {
      value = __target(list[i]);
      if (value instanceof Array || (typeof value.length === 'number' && !guard(function () { return value.uuid; }))) for (j = 0; j < value.length; j++) out.push(value[j]);
      else out.push(value);
    }
    if (!out.length) throw new Error('No items matched');
    return out;
  }
  function select(d, list) { if (app.activeDocument !== d) d.activate(); d.selection = null; for (var i = 0; i < list.length; i++) list[i].selected = true; }
  function keepSelection(d, fn) {
    var old = [], current = d.selection, i;
    if (current && !current.typename) for (i = 0; i < current.length; i++) old.push(current[i]);
    try { return fn(); }
    finally { guard(function () { d.selection = null; }); for (i = 0; i < old.length; i++) guard(function () { old[i].selected = true; }); }
  }

  function findNamed(collection, name, label) {
    for (var i = 0; i < collection.length; i++) if (collection[i].name === name) return collection[i];
    throw new Error(label + ' not found: ' + name);
  }
  function color(d, spec) {
    var out, m, h;
    if (spec === 'none' || spec === null) return new NoColor();
    if (typeof spec === 'string') {
      m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(spec);
      if (!m) return findNamed(d.swatches, spec, 'Swatch').color;
      h = m[1];
      if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
      out = new RGBColor(); out.red = parseInt(h.substr(0, 2), 16); out.green = parseInt(h.substr(2, 2), 16); out.blue = parseInt(h.substr(4, 2), 16);
      return out;
    }
    if (has(spec, 'c') || has(spec, 'm') || has(spec, 'y') || has(spec, 'k')) { out = new CMYKColor(); out.cyan = spec.c || 0; out.magenta = spec.m || 0; out.yellow = spec.y || 0; out.black = spec.k || 0; return out; }
    if (has(spec, 'r') || has(spec, 'g') || has(spec, 'b')) { out = new RGBColor(); out.red = spec.r || 0; out.green = spec.g || 0; out.blue = spec.b || 0; return out; }
    if (has(spec, 'gray')) { out = new GrayColor(); out.gray = spec.gray; return out; }
    if (has(spec, 'spot')) { out = new SpotColor(); out.spot = findNamed(d.spots, spec.spot, 'Spot color'); out.tint = has(spec, 'tint') ? spec.tint : 100; return out; }
    if (has(spec, 'swatch')) return findNamed(d.swatches, spec.swatch, 'Swatch').color;
    if (has(spec, 'gradient')) { out = new GradientColor(); out.gradient = findNamed(d.gradients, spec.gradient, 'Gradient'); return out; }
    if (has(spec, 'pattern')) { out = new PatternColor(); out.pattern = findNamed(d.patterns, spec.pattern, 'Pattern'); return out; }
    throw new Error('Unknown color. Use "#RRGGBB", "none", a swatch name, {c,m,y,k}, {r,g,b}, {gray}, {spot,tint}, {gradient} or {pattern}');
  }
  function describeColor(c) {
    if (!c) return null;
    function hex(n) { n = Math.max(0, Math.min(255, Math.round(n))).toString(16); return n.length < 2 ? '0' + n : n; }
    switch (c.typename) {
      case 'RGBColor': return '#' + (hex(c.red) + hex(c.green) + hex(c.blue)).toUpperCase();
      case 'CMYKColor': return {c:round(c.cyan), m:round(c.magenta), y:round(c.yellow), k:round(c.black)};
      case 'GrayColor': return {gray:round(c.gray)};
      case 'SpotColor': return {spot:c.spot.name, tint:round(c.tint)};
      case 'GradientColor': return {gradient:c.gradient.name};
      case 'PatternColor': return {pattern:c.pattern.name};
      case 'NoColor': return 'none';
    }
    return String(c.typename);
  }
  var CAPS = {butt:'BUTTENDCAP', round:'ROUNDENDCAP', projecting:'PROJECTINGENDCAP'};
  var JOINS = {miter:'MITERENDJOIN', round:'ROUNDENDJOIN', bevel:'BEVELENDJOIN'};
  var BLENDS = {normal:'NORMAL', multiply:'MULTIPLY', screen:'SCREEN', overlay:'OVERLAY', softLight:'SOFTLIGHT', hardLight:'HARDLIGHT', colorDodge:'COLORDODGE', colorBurn:'COLORBURN', darken:'DARKEN', lighten:'LIGHTEN', difference:'DIFFERENCE', exclusion:'EXCLUSION', hue:'HUE', saturation:'SATURATIONBLEND', color:'COLORBLEND', luminosity:'LUMINOSITY'};
  var ALIGN = {left:'LEFT', center:'CENTER', right:'RIGHT', justify:'FULLJUSTIFYLASTLINELEFT', justifyAll:'FULLJUSTIFY'};

  function paint(c, item, s) {
    var type = item.typename, i, a, value;
    if (type === 'GroupItem') { for (i = 0; i < item.pageItems.length; i++) paint(c, item.pageItems[i], s); return; }
    if (type === 'CompoundPathItem') { if (item.pathItems.length) paint(c, item.pathItems[0], s); return; }
    if (type === 'TextFrame') {
      a = item.textRange.characterAttributes;
      if (has(s, 'fill')) a.fillColor = color(c.doc, s.fill);
      if (has(s, 'stroke')) a.strokeColor = color(c.doc, s.stroke);
      if (has(s, 'strokeWidth')) a.strokeWeight = c.len(s.strokeWidth);
      return;
    }
    if (type !== 'PathItem') return;
    if (has(s, 'fill')) { value = color(c.doc, s.fill); item.filled = value.typename !== 'NoColor'; if (item.filled) item.fillColor = value; }
    if (has(s, 'stroke')) { value = color(c.doc, s.stroke); item.stroked = value.typename !== 'NoColor'; if (item.stroked) item.strokeColor = value; }
    if (has(s, 'strokeWidth')) item.strokeWidth = c.len(s.strokeWidth);
    if (has(s, 'dash')) { a = []; for (i = 0; i < s.dash.length; i++) a.push(c.len(s.dash[i])); item.strokeDashes = a; }
    if (has(s, 'cap')) item.strokeCap = StrokeCap[CAPS[s.cap]];
    if (has(s, 'join')) item.strokeJoin = StrokeJoin[JOINS[s.join]];
    if (has(s, 'miterLimit')) item.strokeMiterLimit = s.miterLimit;
    if (has(s, 'fillOverprint')) item.fillOverprint = s.fillOverprint;
    if (has(s, 'strokeOverprint')) item.strokeOverprint = s.strokeOverprint;
    if (has(s, 'gradientAngle') && item.filled && item.fillColor.typename === 'GradientColor') item.rotate(s.gradientAngle, false, false, true, false, Transformation.CENTER);
  }
  function style(c, item, s) {
    if (has(s, 'fill') || has(s, 'stroke') || has(s, 'strokeWidth') || has(s, 'dash') || has(s, 'cap') || has(s, 'join') || has(s, 'miterLimit') || has(s, 'fillOverprint') || has(s, 'strokeOverprint') || has(s, 'gradientAngle')) paint(c, item, s);
    if (has(s, 'graphicStyle')) findNamed(c.doc.graphicStyles, s.graphicStyle, 'Graphic style').applyTo(item);
    if (has(s, 'opacity')) item.opacity = s.opacity;
    if (has(s, 'blend')) item.blendingMode = BlendModes[BLENDS[s.blend]];
    if (has(s, 'name')) item.name = s.name;
    if (has(s, 'note')) item.note = s.note;
  }
  function font(name) {
    var i, f, wanted, found = guard(function () { return app.textFonts.getByName(name); });
    if (found) return found;
    wanted = String(name).toLowerCase().replace(/[\s_-]+/g, '');
    for (i = 0; i < app.textFonts.length; i++) {
      f = app.textFonts[i];
      if ((f.family + f.style).toLowerCase().replace(/[\s_-]+/g, '') === wanted) return f;
      if (!found && f.family.toLowerCase().replace(/[\s_-]+/g, '') === wanted && /^(regular|roman|book|normal)$/i.test(f.style)) found = f;
    }
    if (!found) throw new Error('Font not installed: ' + name + '. Search with illustrator_fonts');
    return found;
  }
  function typeset(c, frame, s) {
    // Illustrator invalidates earlier text attributes as soon as textRange is read again.
    var a, p;
    if (has(s, 'characterStyle')) findNamed(c.doc.characterStyles, s.characterStyle, 'Character style').applyTo(frame.textRange);
    if (has(s, 'paragraphStyle')) findNamed(c.doc.paragraphStyles, s.paragraphStyle, 'Paragraph style').applyTo(frame.textRange);
    a = frame.textRange.characterAttributes;
    if (has(s, 'font')) a.textFont = font(s.font);
    if (has(s, 'size')) a.size = c.len(s.size);
    if (has(s, 'leading')) { a.autoLeading = false; a.leading = c.len(s.leading); }
    if (has(s, 'tracking')) a.tracking = s.tracking;
    if (has(s, 'baselineShift')) a.baselineShift = c.len(s.baselineShift);
    if (has(s, 'horizontalScale')) a.horizontalScale = s.horizontalScale;
    if (has(s, 'verticalScale')) a.verticalScale = s.verticalScale;
    if (has(s, 'underline')) a.underline = s.underline;
    if (has(s, 'strikeThrough')) a.strikeThrough = s.strikeThrough;
    if (has(s, 'capitalization')) a.capitalization = FontCapsOption[{normal:'NORMALCAPS', small:'SMALLCAPS', all:'ALLCAPS'}[s.capitalization]];
    p = frame.textRange.paragraphAttributes;
    if (has(s, 'align')) p.justification = Justification[ALIGN[s.align]];
    if (has(s, 'spaceBefore')) p.spaceBefore = c.len(s.spaceBefore);
    if (has(s, 'spaceAfter')) p.spaceAfter = c.len(s.spaceAfter);
    if (has(s, 'firstLineIndent')) p.firstLineIndent = c.len(s.firstLineIndent);
    if (has(s, 'hyphenation')) p.hyphenation = s.hyphenation;
  }

  // subpath: {closed, points:[[x,y] | {x,y,in:[x,y],out:[x,y]}]}
  function drawPath(c, parent, sub) {
    var path = parent.pathItems.add(), anchors = [], curves = false, i, p, point, x, y;
    for (i = 0; i < sub.points.length; i++) {
      p = sub.points[i];
      if (p instanceof Array) anchors.push([c.x(p[0]), c.y(p[1])]);
      else { anchors.push([c.x(p.x), c.y(p.y)]); if (p['in'] || p.out) curves = true; }
    }
    path.setEntirePath(anchors);
    if (curves) for (i = 0; i < sub.points.length; i++) {
      p = sub.points[i];
      if (p instanceof Array) continue;
      point = path.pathPoints[i];
      if (p['in']) point.leftDirection = [c.x(p['in'][0]), c.y(p['in'][1])];
      if (p.out) point.rightDirection = [c.x(p.out[0]), c.y(p.out[1])];
      if (p['in'] && p.out) {
        x = (p['in'][0] - p.x) * (p.out[1] - p.y) - (p['in'][1] - p.y) * (p.out[0] - p.x);
        y = (p['in'][0] - p.x) * (p.out[0] - p.x) + (p['in'][1] - p.y) * (p.out[1] - p.y);
        point.pointType = ((Math.abs(x) < 0.001) && (y < 0)) ? PointType.SMOOTH : PointType.CORNER;
      }
    }
    path.closed = !!sub.closed;
    return path;
  }
  // Unstyled artwork inherits the document's last-used appearance, so give paths a predictable default.
  function plain(item) { item.filled = false; item.stroked = false; return item; }

  function build(c, parent, s) {
    var item, i, k, lines, holder, fit, w, h, first;
    switch (s.type) {
      case 'rectangle':
        if (s.radius) item = parent.pathItems.roundedRectangle(c.y(s.y), c.x(s.x), c.len(s.width), c.len(s.height), c.len(s.radius), c.len(s.radius));
        else item = parent.pathItems.rectangle(c.y(s.y), c.x(s.x), c.len(s.width), c.len(s.height));
        plain(item); break;
      case 'ellipse': item = plain(parent.pathItems.ellipse(c.y(s.y), c.x(s.x), c.len(s.width), c.len(s.height))); break;
      case 'polygon': item = plain(parent.pathItems.polygon(c.x(s.cx), c.y(s.cy), c.len(s.radius), s.sides)); break;
      case 'star': item = plain(parent.pathItems.star(c.x(s.cx), c.y(s.cy), c.len(s.radius), c.len(s.innerRadius), s.points)); break;
      case 'line': item = plain(drawPath(c, parent, {closed:false, points:[[s.x1, s.y1], [s.x2, s.y2]]})); break;
      case 'path':
        if (s.subpaths.length === 1) item = plain(drawPath(c, parent, s.subpaths[0]));
        else {
          item = parent.compoundPathItems.add();
          for (i = 0; i < s.subpaths.length; i++) plain(drawPath(c, item, s.subpaths[i]));
          if (s.evenOdd) item.pathItems[0].evenodd = true;
        }
        break;
      case 'text':
        if (has(s, 'width')) {
          holder = parent.pathItems.rectangle(c.y(s.y), c.x(s.x), c.len(s.width), c.len(has(s, 'height') ? s.height : 1000 / c.unit));
          item = parent.textFrames.areaText(holder);
        } else if (has(s, 'path')) item = parent.textFrames.pathText(__target(s.path));
        else item = parent.textFrames.pointText([c.x(s.x), c.y(s.y)]);
        item.contents = String(s.content).replace(/\r?\n/g, '\r');
        typeset(c, item, s);
        // Point text is anchored on its baseline natively. Place the top of the frame at y instead.
        if (!has(s, 'width') && !has(s, 'path') && !s.baseline) item.translate(0, c.y(s.y) - item.geometricBounds[1]);
        if (has(s, 'width') && !has(s, 'height')) {
          w = item.textRange.characterAttributes; h = w.leading; k = w.size;
          lines = h * item.lines.length + k * 0.3;
          item.textPath.height = lines;
          item.translate(0, c.y(s.y) - item.geometricBounds[1]);
        }
        break;
      case 'image':
        k = new File(s.path);
        if (!k.exists) throw new Error('Image does not exist: ' + s.path);
        item = parent.placedItems.add(); item.file = k;
        if (has(s, 'width') || has(s, 'height')) {
          w = has(s, 'width') ? c.len(s.width) / item.width : null; h = has(s, 'height') ? c.len(s.height) / item.height : null;
          if (w === null) w = h; if (h === null) h = w;
          if (s.fit === 'contain') w = h = Math.min(w, h);
          if (s.fit === 'cover') w = h = Math.max(w, h);
          item.width *= w; item.height *= h;
        }
        item.position = [c.x(s.x || 0), c.y(s.y || 0)];
        if ((s.fit === 'cover' || s.fit === 'contain') && has(s, 'width') && has(s, 'height')) {
          item.position = [c.x(s.x || 0) + (c.len(s.width) - item.width) / 2, c.y(s.y || 0) - (c.len(s.height) - item.height) / 2];
          if (s.fit === 'cover') {
            holder = parent.groupItems.add(); item.move(holder, ElementPlacement.PLACEATEND);
            first = holder.pathItems.rectangle(c.y(s.y || 0), c.x(s.x || 0), c.len(s.width), c.len(s.height));
            plain(first); first.move(holder, ElementPlacement.PLACEATBEGINNING); first.clipping = true; holder.clipped = true;
            if (s.embed) item.embed();
            item = holder; break;
          }
        }
        if (s.embed) { item.embed(); item = parent.pageItems[0]; }
        break;
      case 'symbol':
        item = parent.symbolItems.add(findNamed(c.doc.symbols, s.symbol, 'Symbol'));
        if (has(s, 'width')) { fit = c.len(s.width) / item.width; item.width *= fit; item.height *= fit; }
        item.position = [c.x(s.x || 0), c.y(s.y || 0)]; break;
      case 'group':
        item = parent.groupItems.add();
        // New native art is stacked on top, so the first child listed ends up at the back.
        for (i = 0; i < s.children.length; i++) build(c, item, s.children[i]);
        if (s.clip) {
          first = item.pageItems[0];
          if (first.typename === 'CompoundPathItem') first.pathItems[0].clipping = true;
          else if (first.typename === 'PathItem') first.clipping = true;
          else throw new Error('The last child of a clipped group must be a path');
          item.clipped = true;
        }
        break;
      default: throw new Error('Unknown item type: ' + s.type);
    }
    style(c, item, s);
    if (s.rotate) item.rotate(-s.rotate, true, true, true, true, Transformation.CENTER);
    return item;
  }
  function layerFor(d, name, create) {
    var i, layer;
    for (i = 0; i < d.layers.length; i++) if (d.layers[i].name === name) return d.layers[i];
    if (!create) throw new Error('Layer not found: ' + name);
    layer = d.layers.add(); layer.name = name;
    return layer;
  }

  function create(args) {
    var c = context(args), parent, out = [], i, active;
    if (args.parent) parent = __target(args.parent);
    else if (args.layer) parent = layerFor(c.doc, args.layer, true);
    else parent = c.doc.activeLayer;
    // Illustrator refuses to draw anywhere while the active layer is locked or hidden.
    active = parent.typename === 'Layer' ? parent : guard(function () { return parent.layer; });
    if (active && active !== c.doc.activeLayer) c.doc.activeLayer = active;
    for (i = 0; i < args.items.length; i++) {
      try { out.push(build(c, parent, args.items[i])); }
      catch (e) { throw new Error('Item ' + i + ' (' + args.items[i].type + ') failed after creating ' + out.length + ' items: ' + e.message); }
    }
    return {artboard:c.artboard, items:rows(c, out)};
  }

  function update(args) {
    var c = context(args), out = [], i, j, u, list, item, b, sx, sy;
    for (i = 0; i < args.updates.length; i++) {
      u = args.updates[i]; list = items(c, u.items);
      for (j = 0; j < list.length; j++) {
        item = list[j];
        if (has(u, 'locked') && !u.locked) item.locked = false;
        if (has(u, 'hidden') && !u.hidden) item.hidden = false;
        if (item.typename === 'TextFrame') { if (has(u, 'content')) item.contents = String(u.content).replace(/\r?\n/g, '\r'); typeset(c, item, u); }
        style(c, item, u);
        if (has(u, 'width') || has(u, 'height')) {
          b = bounds(item, false);
          sx = has(u, 'width') ? c.len(u.width) / (b[2] - b[0]) * 100 : null; sy = has(u, 'height') ? c.len(u.height) / (b[1] - b[3]) * 100 : null;
          if (sx === null) sx = u.keepProportions === false ? 100 : sy;
          if (sy === null) sy = u.keepProportions === false ? 100 : sx;
          item.resize(sx, sy, true, true, true, true, u.scaleStrokes ? Math.sqrt(Math.abs(sx * sy)) : 100, Transformation.TOPLEFT);
        }
        if (has(u, 'scale')) item.resize(u.scale, u.scale, true, true, true, true, u.scaleStrokes === false ? 100 : u.scale, Transformation.CENTER);
        if (has(u, 'flip')) item.resize(u.flip === 'horizontal' ? -100 : 100, u.flip === 'vertical' ? -100 : 100, true, true, true, true, 100, Transformation.CENTER);
        if (has(u, 'rotate')) item.rotate(-u.rotate, true, true, true, true, Transformation.CENTER);
        if (has(u, 'skewX')) item.transform(app.concatenateMatrix(shear(u.skewX), app.getIdentityMatrix()), true, true, true, true, 100, Transformation.CENTER);
        if (has(u, 'x') || has(u, 'y')) { b = bounds(item, false); item.translate(has(u, 'x') ? c.x(u.x) - b[0] : 0, has(u, 'y') ? c.y(u.y) - b[1] : 0); }
        if (has(u, 'moveX') || has(u, 'moveY')) item.translate(c.len(u.moveX || 0), -c.len(u.moveY || 0));
        if (has(u, 'hidden') && u.hidden) item.hidden = true;
        if (has(u, 'locked') && u.locked) item.locked = true;
        out.push(item);
      }
    }
    return {artboard:c.artboard, items:rows(c, out)};
  }
  function shear(degrees) { var m = app.getIdentityMatrix(); m.mValueC = Math.tan(-degrees * Math.PI / 180); return m; }

  function byStack(list) { return list.slice(0).sort(function (a, b) { return a.absoluteZOrderPosition - b.absoluteZOrderPosition; }); }
  function arrange(args) {
    var c = context(args), list = items(c, args.items), out = [], i, j, target, group, top, n, dx, dy, copy, children;
    switch (args.action) {
      case 'group': case 'clip':
        list = byStack(list); top = list[list.length - 1];
        if (args.action === 'clip' && top.typename !== 'PathItem' && top.typename !== 'CompoundPathItem') throw new Error('The topmost item must be the clipping path');
        group = top.layer.groupItems.add();
        group.move(top, ElementPlacement.PLACEBEFORE);
        for (i = 0; i < list.length; i++) list[i].move(group, ElementPlacement.PLACEATBEGINNING);
        if (args.action === 'clip') { if (top.typename === 'PathItem') top.clipping = true; else top.pathItems[0].clipping = true; group.clipped = true; }
        if (args.name) group.name = args.name;
        out = [group]; break;
      case 'ungroup':
        for (i = 0; i < list.length; i++) {
          if (list[i].typename !== 'GroupItem') continue;
          children = []; for (j = 0; j < list[i].pageItems.length; j++) children.push(list[i].pageItems[j]);
          if (list[i].clipped) list[i].clipped = false;
          for (j = 0; j < children.length; j++) { children[j].move(list[i], ElementPlacement.PLACEBEFORE); out.push(children[j]); }
          guard(function () { list[i].remove(); });
        }
        break;
      case 'duplicate':
        n = args.copies || 1; dx = c.len(args.dx || 0); dy = c.len(args.dy || 0);
        for (i = 0; i < list.length; i++) for (j = 1; j <= n; j++) {
          copy = args.layer ? list[i].duplicate(layerFor(c.doc, args.layer, true), ElementPlacement.PLACEATBEGINNING) : list[i].duplicate();
          copy.translate(dx * j, -dy * j); out.push(copy);
        }
        break;
      case 'delete':
        n = list.length; for (i = n - 1; i >= 0; i--) list[i].remove();
        return {deleted:n};
      case 'toLayer':
        if (!args.layer) throw new Error('toLayer needs layer');
        target = layerFor(c.doc, args.layer, true); list = byStack(list);
        for (i = 0; i < list.length; i++) list[i].move(target, ElementPlacement.PLACEATBEGINNING);
        out = list; break;
      case 'front': case 'back': case 'forward': case 'backward':
        list = byStack(list); if (args.action === 'back' || args.action === 'forward') list.reverse();
        for (i = 0; i < list.length; i++) list[i].zOrder(ZOrderMethod[{front:'BRINGTOFRONT', back:'SENDTOBACK', forward:'BRINGFORWARD', backward:'SENDBACKWARD'}[args.action]]);
        out = list; break;
      case 'above': case 'below': case 'into':
        if (!args.target) throw new Error(args.action + ' needs target');
        target = __target(args.target); list = byStack(list); if (args.action !== 'below') list.reverse();
        if (args.action === 'into') list.reverse();
        for (i = 0; i < list.length; i++) list[i].move(target, ElementPlacement[{above:'PLACEBEFORE', below:'PLACEAFTER', into:'PLACEATBEGINNING'}[args.action]]);
        out = list; break;
      case 'select': select(c.doc, list); out = list; break;
      case 'outlineText':
        for (i = 0; i < list.length; i++) if (list[i].typename === 'TextFrame') out.push(list[i].createOutline());
        break;
      case 'embed':
        for (i = 0; i < list.length; i++) if (list[i].typename === 'PlacedItem') { list[i].embed(); n = (n || 0) + 1; }
        return {embedded:n || 0};
      case 'rasterize':
        j = new RasterizeOptions(); j.resolution = args.resolution || 300; j.transparency = true; j.antiAliasingMethod = AntiAliasingMethod.ARTOPTIMIZED;
        for (i = 0; i < list.length; i++) out.push(c.doc.rasterize(list[i], list[i].visibleBounds, j));
        break;
      case 'symbol':
        if (list.length !== 1) throw new Error('Pass one item (group several first)');
        copy = c.doc.symbols.add(list[0]); if (args.name) copy.name = args.name;
        return {symbol:copy.name};
      default: throw new Error('Unknown action: ' + args.action);
    }
    return {items:rows(c, out)};
  }

  function align(args) {
    var c = context(args), list = items(c, args.items), box, i, b, dx, dy, h = args.horizontal, v = args.vertical, sorted, span, used, at, axis, gap, size;
    if (args.to === 'artboard') box = c.rect;
    else if (args.to === 'first') box = bounds(list[0], args.visible);
    else box = boundsOf(list, args.visible);
    for (i = 0; i < list.length; i++) {
      b = bounds(list[i], args.visible); dx = 0; dy = 0;
      if (h === 'left') dx = box[0] - b[0]; else if (h === 'right') dx = box[2] - b[2]; else if (h === 'center') dx = (box[0] + box[2] - b[0] - b[2]) / 2;
      if (v === 'top') dy = box[1] - b[1]; else if (v === 'bottom') dy = box[3] - b[3]; else if (v === 'middle') dy = (box[1] + box[3] - b[1] - b[3]) / 2;
      if (dx || dy) list[i].translate(dx, dy);
    }
    if (args.distribute) {
      axis = args.distribute; sorted = [];
      for (i = 0; i < list.length; i++) { b = bounds(list[i], args.visible); sorted.push({item:list[i], start:axis === 'horizontal' ? b[0] : -b[1], size:axis === 'horizontal' ? b[2] - b[0] : b[1] - b[3]}); }
      sorted.sort(function (p, q) { return p.start - q.start; });
      used = 0; for (i = 0; i < sorted.length; i++) used += sorted[i].size;
      if (args.to === 'artboard' && !has(args, 'gap')) { at = axis === 'horizontal' ? c.rect[0] : -c.rect[1]; span = axis === 'horizontal' ? c.rect[2] - c.rect[0] : c.rect[1] - c.rect[3]; }
      else { at = sorted[0].start; size = sorted[sorted.length - 1]; span = size.start + size.size - at; }
      gap = has(args, 'gap') ? c.len(args.gap) : (sorted.length > 1 ? (span - used) / (sorted.length - 1) : 0);
      for (i = 0; i < sorted.length; i++) {
        dx = at - sorted[i].start;
        if (axis === 'horizontal') sorted[i].item.translate(dx, 0); else sorted[i].item.translate(0, -dx);
        at += sorted[i].size + gap;
      }
    }
    return {items:rows(c, list)};
  }

  function kindOf(item) { return item.typename; }
  function find(args) {
    var c = context(args), all, out = [], total = 0, i, item, name = matcher(args.name), text = matcher(args.text), types = args.types, b, limit = args.limit || 100, offset = args.offset || 0, r, inside = args.bounds, value, wanted = args.fill || args.stroke, scanned;
    all = args.within ? __target(args.within).pageItems : (args.layer ? layerFor(c.doc, args.layer, false).pageItems : c.doc.pageItems);
    scanned = all.length;
    for (i = 0; i < scanned; i++) {
      item = all[i];
      if (types && indexOf(types, kindOf(item)) < 0) continue;
      if (name && !name(item.name)) continue;
      if (text && (item.typename !== 'TextFrame' || !text(item.contents))) continue;
      if (args.topLevel && item.parent.typename !== 'Layer') continue;
      if (has(args, 'hidden') && item.hidden !== args.hidden) continue;
      if (has(args, 'locked') && item.locked !== args.locked) continue;
      if (args.fill || args.stroke) {
        value = null;
        if (item.typename === 'PathItem') value = args.fill ? (item.filled ? describeColor(item.fillColor) : 'none') : (item.stroked ? describeColor(item.strokeColor) : 'none');
        else if (item.typename === 'TextFrame' && item.contents) value = describeColor(args.fill ? item.textRange.characterAttributes.fillColor : item.textRange.characterAttributes.strokeColor);
        if (value === null) continue;
        if (__json(value).toLowerCase() !== __json(wanted).toLowerCase()) continue;
      }
      if (inside || args.onArtboard) {
        b = bounds(item, false);
        r = inside ? [c.x(inside.x), c.y(inside.y), c.x(inside.x + inside.width), c.y(inside.y + inside.height)] : c.rect;
        if (b[2] < r[0] || b[0] > r[2] || b[3] > r[1] || b[1] < r[3]) continue;
      }
      total++;
      if (total <= offset || out.length >= limit) continue;
      r = row(c, item);
      if (args.details) detail(c, item, r);
      out.push(r);
    }
    return {total:total, scanned:scanned, artboard:c.artboard, items:out, nextOffset:offset + out.length < total ? offset + out.length : null};
  }
  function detail(c, item, r) {
    var a;
    r.layer = guard(function () { return item.layer.name; });
    if (item.opacity !== 100) r.opacity = round(item.opacity);
    if (item.hidden) r.hidden = true;
    if (item.locked) r.locked = true;
    if (item.typename === 'PathItem') { r.fill = item.filled ? describeColor(item.fillColor) : 'none'; r.stroke = item.stroked ? describeColor(item.strokeColor) : 'none'; if (item.stroked) r.strokeWidth = round(item.strokeWidth / c.unit); r.points = item.pathPoints.length; r.closed = item.closed; }
    else if (item.typename === 'TextFrame') guard(function () {
      r.content = item.contents.length > 500 ? item.contents.substr(0, 500) + '...' : item.contents;
      if (!item.contents) return;
      a = item.characters[0].characterAttributes; r.font = a.textFont.name; r.size = round(a.size / c.unit); r.fill = describeColor(a.fillColor);
    });
    else if (item.typename === 'GroupItem') { r.children = item.pageItems.length; if (item.clipped) r.clipped = true; }
    else if (item.typename === 'PlacedItem') r.file = guard(function () { return item.file.fsName; }, null);
    else if (item.typename === 'SymbolItem') r.symbol = item.symbol.name;
  }

  function tree(args) {
    var c = context(args), budget = args.limit || 300, cut = false, depth = args.depth || 3;
    function visit(node, level) {
      var out = {type:node.typename, name:node.name}, i;
      if (node.typename === 'Layer') { out.ref = __remember(node); if (!node.visible) out.hidden = true; if (node.locked) out.locked = true; }
      else { out = row(c, node); if (args.details) detail(c, node, out); }
      if (node.typename !== 'Layer' && node.typename !== 'GroupItem') return out;
      // A layer's pageItems only lists direct children; sublayers are separate.
      var lists = node.typename === 'Layer' ? [node.layers, node.pageItems] : [node.pageItems], count = 0, j;
      for (j = 0; j < lists.length; j++) count += lists[j].length;
      if (!count) return out;
      if (level >= depth) { out.childCount = count; return out; }
      out.children = [];
      for (j = 0; j < lists.length; j++) for (i = 0; i < lists[j].length; i++) {
        if (budget <= 0) { cut = true; out.childCount = count; return out; }
        budget--; out.children.push(visit(lists[j][i], level + 1));
      }
      return out;
    }
    var layers = [], i;
    for (i = 0; i < c.doc.layers.length; i++) layers.push(visit(c.doc.layers[i], 1));
    return {artboard:c.artboard, layers:layers, truncated:cut};
  }

  function info(args) {
    var c = context(args), d = c.doc, out, i, r, fonts = {}, list = [], name;
    out = {name:d.name, path:guard(function () { return d.path.fsName ? d.fullName.fsName : null; }, null), saved:d.saved, colorSpace:String(d.documentColorSpace), profile:guard(function () { return d.colorProfileName; }), scaleFactor:guard(function () { return d.scaleFactor; }, 1), rasterResolution:guard(function () { return d.rasterEffectSettings.resolution; }), activeArtboard:d.artboards.getActiveArtboardIndex(), artboards:artboards(args).artboards,
      counts:{layers:d.layers.length, items:d.pageItems.length, paths:d.pathItems.length, compoundPaths:d.compoundPathItems.length, groups:d.groupItems.length, texts:d.textFrames.length, linkedImages:d.placedItems.length, embeddedImages:d.rasterItems.length, symbols:d.symbols.length, symbolItems:d.symbolItems.length, swatches:d.swatches.length, spots:d.spots.length, gradients:d.gradients.length, patterns:d.patterns.length, graphicStyles:d.graphicStyles.length, characterStyles:d.characterStyles.length, paragraphStyles:d.paragraphStyles.length, brushes:d.brushes.length}};
    for (i = 0; i < Math.min(d.textFrames.length, 2000); i++) guard(function () {
      var a = d.textFrames[i].textRange.characterAttributes, n = a.textFont.name;
      if (!fonts[n]) { fonts[n] = 0; list.push(n); } fonts[n]++;
    });
    out.fonts = [];
    for (i = 0; i < list.length; i++) out.fonts.push({name:list[i], frames:fonts[list[i]]});
    return out;
  }

  function artboards(args) {
    var c = context(args), d = c.doc, i, a, r, out = [], list, b, w, rect, m;
    function area(s) { return [c.x(s.x), c.y(s.y), c.x(s.x + s.width), c.y(s.y + s.height)]; }
    switch (args.action || 'list') {
      case 'list': break;
      case 'add':
        if (!args.rect) {
          r = d.artboards[d.artboards.length - 1].artboardRect; w = r[2] - r[0]; rect = [r[2] + 20, r[1], r[2] + 20 + w, r[3]];
        } else rect = area(args.rect);
        a = d.artboards.add(rect); if (args.name) a.name = args.name; break;
      case 'update':
        a = d.artboards[c.artboard]; if (args.rect) a.artboardRect = area(args.rect); if (args.name) a.name = args.name;
        break;
      case 'activate': d.artboards.setActiveArtboardIndex(c.artboard); break;
      case 'remove': d.artboards.remove(c.artboard); break;
      case 'fit':
        m = c.len(args.margin || 0);
        if (args.items && args.items.length) list = items(c, args.items);
        else { list = []; for (i = 0; i < d.layers.length; i++) if (d.layers[i].visible) collect(d.layers[i], list); }
        if (!list.length) throw new Error('No artwork to fit');
        b = boundsOf(list, true); d.artboards[c.artboard].artboardRect = [b[0] - m, b[1] + m, b[2] + m, b[3] - m]; break;
      case 'rearrange': d.rearrangeArtboards(DocumentArtboardLayout.GridByRow, args.columns || 4, c.len(has(args, 'margin') ? args.margin : 20), true); break;
      default: throw new Error('Unknown action: ' + args.action);
    }
    for (i = 0; i < d.artboards.length; i++) {
      a = d.artboards[i]; r = a.artboardRect;
      out.push({index:i, name:a.name, width:round((r[2] - r[0]) / c.unit), height:round((r[1] - r[3]) / c.unit), rect:[round(r[0]), round(r[1]), round(r[2]), round(r[3])]});
    }
    return {active:d.artboards.getActiveArtboardIndex(), artboards:out};
  }
  function collect(layer, out) {
    var i;
    for (i = 0; i < layer.pageItems.length; i++) if (!layer.pageItems[i].hidden && !layer.pageItems[i].guides) out.push(layer.pageItems[i]);
    for (i = 0; i < layer.layers.length; i++) if (layer.layers[i].visible) collect(layer.layers[i], out);
  }

  function layers(args) {
    var c = context(args), d = c.doc, out = [], i, l, target;
    function resolve(name) { return /^r[0-9]+$/.test(name) ? __ref(name) : layerFor(d, name, false); }
    switch (args.action || 'list') {
      case 'list': break;
      case 'create':
        target = args.parent ? resolve(args.parent) : d; l = target.layers.add(); if (args.name) l.name = args.name; set(l); break;
      case 'update': l = resolve(args.layer); if (args.name) l.name = args.name; set(l); break;
      case 'delete': l = resolve(args.layer); if (d.layers.length === 1 && l.parent.typename === 'Document') throw new Error('A document needs at least one layer'); l.locked = false; l.visible = true; l.remove(); break;
      case 'activate': d.activeLayer = resolve(args.layer); break;
      default: throw new Error('Unknown action: ' + args.action);
    }
    function set(layer) {
      var col;
      if (has(args, 'visible')) layer.visible = args.visible;
      if (has(args, 'printable')) layer.printable = args.printable;
      if (has(args, 'opacity')) layer.opacity = args.opacity;
      if (has(args, 'color')) { col = color(d, args.color); layer.color = col; }
      if (args.position === 'top') layer.zOrder(ZOrderMethod.BRINGTOFRONT);
      if (args.position === 'bottom') layer.zOrder(ZOrderMethod.SENDTOBACK);
      if (args.position === 'above') layer.move(resolve(args.relativeTo), ElementPlacement.PLACEBEFORE);
      if (args.position === 'below') layer.move(resolve(args.relativeTo), ElementPlacement.PLACEAFTER);
      if (has(args, 'locked')) layer.locked = args.locked;
    }
    function list(parent, level) {
      for (var j = 0; j < parent.layers.length; j++) {
        l = parent.layers[j];
        out.push({ref:__remember(l), name:l.name, level:level, visible:l.visible, locked:l.locked, printable:l.printable, items:l.pageItems.length, active:l === d.activeLayer});
        if (l.layers.length) list(l, level + 1);
      }
    }
    list(d, 0);
    return {layers:out};
  }

  function swatches(args) {
    var c = context(args), d = c.doc, out = [], i, s, g, stop, spec, filter = matcher(args.filter), group;
    if (args.create) for (i = 0; i < args.create.length; i++) {
      spec = args.create[i];
      if (spec.stops) {
        g = d.gradients.add(); g.name = spec.name; g.type = spec.gradientType === 'radial' ? GradientType.RADIAL : GradientType.LINEAR;
        while (g.gradientStops.length < spec.stops.length) g.gradientStops.add();
        for (var j = 0; j < spec.stops.length; j++) {
          stop = g.gradientStops[j]; stop.rampPoint = spec.stops[j].offset; stop.color = color(d, spec.stops[j].color);
          if (has(spec.stops[j], 'opacity')) stop.opacity = spec.stops[j].opacity;
          if (has(spec.stops[j], 'midpoint') && j < spec.stops.length - 1) stop.midPoint = spec.stops[j].midpoint;
        }
        continue;
      }
      if (spec.kind === 'process') { s = d.swatches.add(); s.name = spec.name; s.color = color(d, spec.color); }
      else {
        g = d.spots.add(); g.name = spec.name; g.colorType = spec.kind === 'spot' ? ColorModel.SPOT : ColorModel.PROCESS; g.color = color(d, spec.color);
        s = null;
      }
      if (args.group) {
        group = guard(function () { return findNamed(d.swatchGroups, args.group, 'Group'); });
        if (!group) { group = d.swatchGroups.add(); group.name = args.group; }
        if (s) group.addSwatch(s); else group.addSpot(g);
      }
    }
    if (args.remove) for (i = 0; i < args.remove.length; i++) findNamed(d.swatches, args.remove[i], 'Swatch').remove();
    for (i = 0; i < d.swatches.length; i++) {
      s = d.swatches[i];
      if (filter && !filter(s.name)) continue;
      out.push({name:s.name, color:describeColor(s.color)});
      if (out.length >= (args.limit || 200)) break;
    }
    return {total:d.swatches.length, swatches:out};
  }

  function recolor(args) {
    var c = context(args), d = c.doc, list, i, n = 0, map = [];
    for (i = 0; i < args.map.length; i++) map.push({from:__json(args.map[i].from).toLowerCase(), to:color(d, args.map[i].to)});
    function swap(value) { var k = __json(describeColor(value)).toLowerCase(), m; for (m = 0; m < map.length; m++) if (map[m].from === k) return map[m].to; return null; }
    function visit(item) {
      var i, to, a;
      if (item.typename === 'GroupItem') { for (i = 0; i < item.pageItems.length; i++) visit(item.pageItems[i]); return; }
      if (item.typename === 'CompoundPathItem') { if (item.pathItems.length) visit(item.pathItems[0]); return; }
      if (item.typename === 'PathItem') {
        if (item.filled) { to = swap(item.fillColor); if (to) { item.fillColor = to; n++; } }
        if (item.stroked) { to = swap(item.strokeColor); if (to) { item.strokeColor = to; n++; } }
      } else if (item.typename === 'TextFrame') for (i = 0; i < item.characters.length; i++) {
        a = item.characters[i].characterAttributes; to = swap(a.fillColor); if (to) { a.fillColor = to; n++; }
      }
    }
    if (args.items && args.items.length) list = items(c, args.items);
    else { list = []; for (i = 0; i < d.pageItems.length; i++) if (d.pageItems[i].parent.typename === 'Layer') list.push(d.pageItems[i]); }
    for (i = 0; i < list.length; i++) visit(list[i]);
    return {replacements:n};
  }

  // Replaces from the end so earlier character positions and their formatting stay valid.
  function replaceIn(frame, re, replacement) {
    var text = frame.contents, found = [], m, i, range, value;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) { if (!m[0].length) { re.lastIndex++; continue; } found.push({at:m.index, size:m[0].length, groups:m}); if (!re.global) break; }
    for (i = found.length - 1; i >= 0; i--) {
      value = typeof replacement === 'function' ? replacement(found[i].groups) : expand(replacement, found[i].groups);
      range = frame.characters[found[i].at]; range.length = found[i].size;
      if (value.length) range.contents = value.replace(/\r?\n/g, '\r'); else range.remove();
    }
    return found.length;
  }
  function expand(replacement, groups) { return replacement.replace(/\$([0-9&$])/g, function (all, k) { if (k === '$') return '$'; return k === '&' ? groups[0] : (typeof groups[k] === 'undefined' ? '' : groups[k]); }); }
  function escapeRe(s) { return String(s).replace(/[\\^$.*+?()\[\]{}|\/]/g, '\\$&'); }
  function replaceText(args) {
    var c = context(args), frames, i, n, total = 0, out = [], skipped = 0, flags = 'g' + (args.caseSensitive ? '' : 'i'), source = args.regex ? args.find : escapeRe(args.find), re, item;
    if (args.wholeWord) source = '\\b' + source + '\\b';
    re = new RegExp(source, flags);
    frames = args.items && args.items.length ? items(c, args.items) : c.doc.textFrames;
    for (i = 0; i < frames.length; i++) {
      item = frames[i];
      if (item.typename !== 'TextFrame' || !item.contents) continue;
      re.lastIndex = 0;
      if (!re.test(item.contents)) continue;
      if (item.locked || !item.editable) { skipped++; continue; }
      if (args.dryRun) { re.lastIndex = 0; n = item.contents.match(re).length; } else n = replaceIn(item, re, args.regex ? args.replace : args.replace.replace(/\$/g, '$$$$'));
      total += n; if (out.length < 100) out.push({ref:__remember(item), count:n, content:item.contents.substr(0, 200)});
    }
    return {replacements:total, dryRun:!!args.dryRun, lockedFramesSkipped:skipped, frames:out};
  }

  function fonts(args) {
    var filter = matcher(args.search), out = [], total = 0, i, f, limit = args.limit || 50;
    for (i = 0; i < app.textFonts.length; i++) {
      f = app.textFonts[i];
      if (filter && !filter(f.name + ' ' + f.family + ' ' + f.style)) continue;
      total++; if (out.length < limit) out.push({name:f.name, family:f.family, style:f.style});
    }
    return {installed:app.textFonts.length, total:total, fonts:out};
  }

  function links(args) {
    var c = context(args), d = c.doc, out = [], i, p, f, m, n = 0, raw;
    if (args.relink) for (i = 0; i < args.relink.length; i++) {
      f = new File(args.relink[i].path); if (!f.exists) throw new Error('File does not exist: ' + args.relink[i].path);
      p = __target(args.relink[i].item); if (p.typename !== 'PlacedItem') throw new Error('Only linked images can be relinked');
      p.file = f; n++;
    }
    for (i = 0; i < d.placedItems.length; i++) {
      p = d.placedItems[i]; f = guard(function () { return p.file; }, null); m = p.matrix;
      raw = row(c, p); raw.file = f ? f.fsName : null; raw.missing = !f || !f.exists; raw.linked = true;
      raw.ppi = Math.round(72 / Math.sqrt(m.mValueA * m.mValueA + m.mValueB * m.mValueB)); out.push(raw);
    }
    for (i = 0; i < d.rasterItems.length; i++) {
      p = d.rasterItems[i]; m = p.matrix; raw = row(c, p); raw.linked = false; raw.colorSpace = guard(function () { return String(p.imageColorSpace); });
      raw.ppi = Math.round(72 / Math.sqrt(m.mValueA * m.mValueA + m.mValueB * m.mValueB)); out.push(raw);
    }
    return {relinked:n, images:out};
  }

  var PATHFINDER = {unite:'Live Pathfinder Add', subtract:'Live Pathfinder Subtract', intersect:'Live Pathfinder Intersect', exclude:'Live Pathfinder Exclude', minusBack:'Live Pathfinder Minus Back', divide:'Live Pathfinder Divide', trim:'Live Pathfinder Trim', merge:'Live Pathfinder Merge', crop:'Live Pathfinder Crop', outline:'Live Pathfinder Outline'};
  function pathfinder(args) {
    var c = context(args), list = items(c, args.items), out = [], i;
    if (list.length < 2 && list[0].typename !== 'GroupItem') throw new Error('Pathfinder needs two or more items or a group');
    select(c.doc, list);
    if (list.length > 1) app.executeMenuCommand('group');
    app.executeMenuCommand(PATHFINDER[args.operation]);
    if (args.expand !== false) app.executeMenuCommand('expandStyle');
    for (i = 0; i < c.doc.selection.length; i++) out.push(c.doc.selection[i]);
    // Expanding a single shape leaves it wrapped in one or more groups.
    while (args.expand !== false && out.length === 1 && out[0].typename === 'GroupItem' && out[0].pageItems.length === 1) {
      i = out[0]; list = i.pageItems[0]; list.move(i, ElementPlacement.PLACEBEFORE); guard(function () { i.remove(); }); out = [list];
    }
    if (args.name && out.length) out[0].name = args.name;
    return {items:rows(c, out)};
  }

  function num(v, fallback) { return typeof v === 'number' ? v : fallback; }
  function effectXml(c, e) {
    function tag(name, data, inner) { return '<LiveEffect name="' + name + '"><Dict data="' + data + ' ">' + (inner || '') + '</Dict></LiveEffect>'; }
    function fill(spec) {
      var k = color(c.doc, spec || '#000000');
      if (k.typename === 'CMYKColor') return '<Entry name="sclr" valueType="F"><Fill color="1 ' + [k.cyan / 100, k.magenta / 100, k.yellow / 100, k.black / 100].join(' ') + '"/></Entry>';
      if (k.typename !== 'RGBColor') throw new Error('Effect colors must be RGB or CMYK');
      return '<Entry name="sclr" valueType="F"><Fill color="5 ' + [k.red / 255, k.green / 255, k.blue / 255].join(' ') + '"/></Entry>';
    }
    var u = c.unit;
    switch (e.type) {
      case 'dropShadow': return tag('Adobe Drop Shadow', 'I blnd ' + ({normal:0, multiply:1, screen:2}[e.blend || 'multiply']) + ' R opac ' + num(e.opacity, 50) / 100 + ' R horz ' + num(e.x, 4) * u + ' R vert ' + num(e.y, 4) * u + ' R blur ' + num(e.blur, 5) * u + ' B usePSLBlur 1 I csrc 0 R dark 100 B pair 1', fill(e.color));
      case 'gaussianBlur': return tag('Adobe PSL Gaussian Blur', 'R blur ' + num(e.radius, 5) * u);
      case 'feather': return tag('Adobe Fuzzy Mask', 'R Radius ' + num(e.radius, 5) * u);
      case 'roundCorners': return tag('Adobe Round Corners', 'R radius ' + num(e.radius, 10) * u);
      case 'offsetPath': return tag('Adobe Offset Path', 'R ofst ' + num(e.offset, 5) * u + ' I jntp ' + ({round:0, bevel:1, miter:2}[e.join || 'miter']) + ' R mlim 4');
      case 'roughen': return tag('Adobe Roughen', 'R asiz ' + num(e.amount, 5) + ' R size ' + num(e.amount, 5) + ' R absoluteness 0 R dtal ' + num(e.detail, 10) + ' R roundness ' + (e.smooth ? 1 : 0));
      case 'zigzag': return tag('Adobe Zigzag', 'R amount ' + num(e.amount, 5) * u + ' R relAmount ' + num(e.amount, 5) * u + ' R absoluteness 1 R ridges ' + num(e.detail, 4) + ' R roundness ' + (e.smooth ? 1 : 0));
      case 'puckerBloat': return tag('Adobe Punk and Bloat', 'R d_factor ' + num(e.amount, 20));
      case 'twist': return tag('Adobe Twirl', 'R angle ' + num(e.angle, 45));
      case 'custom': if (!e.xml) throw new Error('custom effects need xml'); return e.xml;
    }
    throw new Error('Unknown effect: ' + e.type);
  }
  function effects(args) {
    var c = context(args), list = items(c, args.items), i, j, xml = [];
    for (j = 0; j < args.effects.length; j++) xml.push(effectXml(c, args.effects[j]));
    for (i = 0; i < list.length; i++) for (j = 0; j < xml.length; j++) list[i].applyEffect(xml[j]);
    if (args.expand) { select(c.doc, list); app.executeMenuCommand('expandStyle'); list = []; for (i = 0; i < c.doc.selection.length; i++) list.push(c.doc.selection[i]); }
    return {applied:xml.length, items:rows(c, list)};
  }

  function trace(args) {
    var c = context(args), list = items(c, [args.item]), item = list[0], plugin, t, o, group, was;
    if (item.typename !== 'PlacedItem' && item.typename !== 'RasterItem') throw new Error('Trace needs a linked or embedded image');
    plugin = item.trace(); t = plugin.tracing; o = t.tracingOptions;
    if (args.preset) { if (!o.loadFromPreset(args.preset)) throw new Error('Tracing preset not found: ' + args.preset); }
    var fields = __decode(args.options || {}), k;
    for (k in fields) if (own(fields, k)) o[k] = fields[k];
    app.redraw();
    was = {paths:guard(function () { return t.pathCount; }), anchors:guard(function () { return t.anchorCount; }), colors:guard(function () { return t.usedColorCount; })};
    if (args.expand !== false) { group = t.expandTracing(); return {result:row(c, group), stats:was}; }
    return {result:row(c, plugin), stats:was};
  }

  function importVector(args) {
    var c = context(args), f = new File(args.path), parent, g, b, s;
    if (!f.exists) throw new Error('File does not exist: ' + args.path);
    parent = args.layer ? layerFor(c.doc, args.layer, true) : c.doc.activeLayer;
    if (args.layer) c.doc.activeLayer = parent;
    g = parent.groupItems.createFromFile(f);
    if (args.name) g.name = args.name;
    b = bounds(g, false);
    if (has(args, 'width') || has(args, 'height')) {
      s = Math.min(has(args, 'width') ? c.len(args.width) / (b[2] - b[0]) : Infinity, has(args, 'height') ? c.len(args.height) / (b[1] - b[3]) : Infinity) * 100;
      g.resize(s, s, true, true, true, true, s, Transformation.TOPLEFT);
    }
    b = bounds(g, false);
    g.translate(c.x(args.x || 0) - b[0], c.y(args.y || 0) - b[1]);
    return row(c, g);
  }

  function safeName(s) { return String(s).replace(/[\/\\:*?"<>|\x00-\x1f]/g, '-').replace(/^\.+/, '') || 'untitled'; }
  var EXT = {PNG:'.png', JPEG:'.jpg', SVG:'.svg', PDF:'.pdf', WEBP:'.webp'};
  function writeArtboard(d, index, format, file, o) {
    var opt, folder, target, made, item;
    d.artboards.setActiveArtboardIndex(index);
    // Illustrator replaces spaces in exported names, so export to a plain name and copy the result.
    // Screens export writes PDF/SVG/WebP without changing the document's own file.
    folder = new Folder(file.parent.fsName + '/.mcp-export-' + new Date().getTime() + '-' + index);
    if (!folder.create()) throw new Error('Cannot create a temporary folder in ' + file.parent.fsName);
    try {
      target = new File(folder.fsName + '/x' + EXT[format]);
      item = new ExportForScreensItemToExport(); item.artboards = String(index + 1); item.document = false;
      if (format === 'PNG') { opt = new ExportOptionsPNG24(); opt.artBoardClipping = true; opt.horizontalScale = opt.verticalScale = o.scale * 100; opt.transparency = o.transparent !== false; opt.antiAliasing = true; d.exportFile(target, ExportType.PNG24, opt); }
      else if (format === 'JPEG') { opt = new ExportOptionsJPEG(); opt.artBoardClipping = true; opt.horizontalScale = opt.verticalScale = o.scale * 100; opt.qualitySetting = o.quality; opt.optimization = true; opt.antiAliasing = true; d.exportFile(target, ExportType.JPEG, opt); }
      else if (format === 'SVG') { opt = new ExportForScreensOptionsWebOptimizedSVG(); opt.coordinatePrecision = o.precision; opt.fontType = o.outlineText ? SVGFontType.OUTLINEFONT : SVGFontType.SVGFONT; opt.svgResponsive = !!o.responsive; opt.svgMinify = !!o.minify; opt.cssProperties = SVGCSSPropertyLocation.PRESENTATIONATTRIBUTES; opt.rasterImageLocation = RasterImageLocation.EMBED; d.exportForScreens(folder, ExportForScreensType.SE_SVG, opt, item, 'x'); }
      else if (format === 'PDF') { opt = new ExportForScreensPDFOptions(); if (o.pdfPreset) opt.pdfPreset = o.pdfPreset; d.exportForScreens(folder, ExportForScreensType.SE_PDF, opt, item, 'x'); }
      else { opt = new ExportForScreensOptionsWebP(); opt.scaleType = ExportForScreensScaleType.SCALEBYFACTOR; opt.scaleTypeValue = o.scale; d.exportForScreens(folder, ExportForScreensType.SE_WEBP, opt, item, 'x'); }
      made = firstFile(folder);
      if (!made) throw new Error('Illustrator produced no ' + format + ' file');
      if (file.exists) file.remove();
      if (!made.copy(file)) throw new Error('Cannot write ' + file.fsName);
    } finally { purge(folder); }
  }
  function firstFile(folder) {
    var list = folder.getFiles(), i, found;
    for (i = 0; i < list.length; i++) { if (list[i] instanceof Folder) { found = firstFile(list[i]); if (found) return found; } else if (list[i].name.charAt(0) !== '.') return list[i]; }
    return null;
  }
  function purge(folder) { var list = folder.getFiles(), i; for (i = 0; i < list.length; i++) { if (list[i] instanceof Folder) purge(list[i]); else list[i].remove(); } folder.remove(); }

  function exportAssets(args) {
    var c = context(args), d = c.doc, folder = new Folder(args.folder), jobs = [], out = [], i, j, k, list, name, seen = {}, file, format, scales = args.scales || [1], scale, old = d.artboards.getActiveArtboardIndex(), temp, copy, b, raster, key;
    if (!folder.exists && !folder.create()) throw new Error('Cannot create folder: ' + args.folder);
    if (args.items && args.items.length) { list = items(c, args.items); for (i = 0; i < list.length; i++) jobs.push({item:list[i], name:list[i].name || (list[i].typename + '-' + (i + 1)), index:i}); }
    else for (i = 0; i < d.artboards.length; i++) if (!args.artboards || indexOf(args.artboards, i) >= 0) jobs.push({board:i, name:d.artboards[i].name, index:i});
    if (!jobs.length) throw new Error('Nothing to export');
    for (i = 0; i < jobs.length; i++) {
      jobs[i].files = [];
      for (j = 0; j < args.formats.length; j++) {
        format = args.formats[j]; raster = format === 'PNG' || format === 'JPEG' || format === 'WEBP';
        for (k = 0; k < (raster ? scales.length : 1); k++) {
          scale = raster ? scales[k] : 1;
          name = safeName((args.naming || '{name}').replace(/\{name\}/g, jobs[i].name).replace(/\{index\}/g, String(jobs[i].index + 1)).replace(/\{doc\}/g, d.name.replace(/\.[^.]+$/, ''))) + (scale === 1 ? '' : '@' + scale + 'x');
          key = (name + EXT[format]).toLowerCase(); if (seen[key]) { name += '-' + (jobs[i].index + 1); key = (name + EXT[format]).toLowerCase(); } seen[key] = true;
          file = new File(folder.fsName + '/' + name + EXT[format]);
          if (file.exists && !args.overwrite) throw new Error('Destination exists; use overwrite:true explicitly: ' + file.fsName);
          jobs[i].files.push({file:file, format:format, scale:scale});
        }
      }
    }
    function run(target, board, files) {
      for (var n = 0; n < files.length; n++) {
        writeArtboard(target, board, files[n].format, files[n].file, {scale:files[n].scale, transparent:args.transparent, quality:num(args.quality, 85), outlineText:args.outlineText !== false, precision:num(args.precision, 3), responsive:args.responsive, minify:args.minify, pdfPreset:args.pdfPreset});
        out.push({path:files[n].file.fsName, format:files[n].format, scale:files[n].scale, bytes:files[n].file.length});
      }
    }
    try {
      for (i = 0; i < jobs.length; i++) {
        if (has(jobs[i], 'board')) { run(d, jobs[i].board, jobs[i].files); continue; }
        b = bounds(jobs[i].item, true); temp = null;
        try {
          temp = app.documents.add(d.documentColorSpace, Math.max(1, b[2] - b[0]), Math.max(1, b[1] - b[3]));
          copy = jobs[i].item.duplicate(temp.activeLayer, ElementPlacement.PLACEATBEGINNING);
          copy.hidden = false; b = bounds(copy, true); temp.artboards[0].artboardRect = [b[0], b[1], b[2], b[3]];
          run(temp, 0, jobs[i].files);
        } finally { if (temp) temp.close(SaveOptions.DONOTSAVECHANGES); d.activate(); }
      }
    } finally { guard(function () { d.artboards.setActiveArtboardIndex(old); }); }
    return {files:out};
  }

  function preview(args) {
    var c = context(args), d = c.doc, r, o, scale, longest, old, list;
    if (args.items && args.items.length) { list = boundsOf(items(c, args.items), true); r = [list[0] - 4, list[1] + 4, list[2] + 4, list[3] - 4]; }
    else if (args.region) r = [c.x(args.region.x), c.y(args.region.y), c.x(args.region.x + args.region.width), c.y(args.region.y + args.region.height)];
    longest = r ? Math.max(r[2] - r[0], r[1] - r[3]) : Math.max(c.rect[2] - c.rect[0], c.rect[1] - c.rect[3]);
    scale = Math.min(args.scale / 100, args.maxSize / longest);
    // Small artwork and details are enlarged so they can be inspected.
    if (r) scale = Math.min(args.maxSize / longest, 8);
    if (r) {
      o = new ImageCaptureOptions(); o.resolution = 72 * scale; o.antiAliasing = true; o.transparency = !!args.transparent;
      if (!args.transparent) { o.matte = true; o.matteColor = color(d, '#FFFFFF'); }
      if (app.activeDocument !== d) d.activate();
      d.imageCapture(new File(args.output), r, o);
    } else {
      old = d.artboards.getActiveArtboardIndex();
      try {
        d.artboards.setActiveArtboardIndex(c.artboard);
        o = args.format === 'jpeg' ? new ExportOptionsJPEG() : new ExportOptionsPNG24();
        o.artBoardClipping = true; o.antiAliasing = true; o.horizontalScale = scale * 100; o.verticalScale = scale * 100;
        if (args.format === 'jpeg') { o.qualitySetting = 80; d.exportFile(new File(args.output), ExportType.JPEG, o); }
        else { o.transparency = !!args.transparent; d.exportFile(new File(args.output), ExportType.PNG24, o); }
      } finally { d.artboards.setActiveArtboardIndex(old); }
    }
    return {artboard:c.artboard, scale:round(scale * 100)};
  }

  function preflight(args) {
    var c = context(args), d = c.doc, issues = [], counts = {}, i, item, a, s, cmyk = d.documentColorSpace === DocumentColorSpace.CMYK, minPpi = num(args.minPpi, 250), minText = num(args.minTextSize, 5), minStroke = num(args.minStrokeWidth, 0.25), m, ppi, f, onBoard, b, j, rich, r;
    function add(level, code, message, target) {
      counts[code] = (counts[code] || 0) + 1;
      if (counts[code] > 25) return;
      r = {level:level, code:code, message:message}; if (target) { r.ref = __remember(target); if (target.name) r.name = target.name; }
      issues.push(r);
    }
    function images(collection) {
      for (var i = 0; i < collection.length; i++) {
        item = collection[i];
        if (item.typename === 'PlacedItem') { f = guard(function () { return item.file; }, null); if (!f || !f.exists) { add('error', 'missing_link', 'Linked file is missing', item); continue; } }
        m = item.matrix; ppi = Math.round(72 / Math.sqrt(m.mValueA * m.mValueA + m.mValueB * m.mValueB));
        // Placed vector files always report 72 ppi at 100%.
        if (item.typename === 'PlacedItem' && /\.(ai|pdf|eps|svg)$/i.test(f.name)) continue;
        if (ppi < minPpi) add('warning', 'low_resolution', 'Image is ' + ppi + ' ppi', item);
        if (item.typename === 'RasterItem' && cmyk && guard(function () { return item.imageColorSpace === ImageColorSpace.RGB; })) add('warning', 'rgb_image', 'RGB image in a CMYK document', item);
      }
    }
    images(d.placedItems); images(d.rasterItems);
    for (i = 0; i < d.textFrames.length; i++) {
      item = d.textFrames[i];
      if (!item.contents) { add('info', 'empty_text', 'Empty text frame', item); continue; }
      a = guard(function () { return item.characters[0].characterAttributes; }); if (!a) continue;
      if (guard(function () { return a.size; }, 99) < minText) add('warning', 'small_text', 'Text is ' + round(a.size) + ' pt', item);
      if (item.kind === TextType.AREATEXT && item.story.textFrames.length === 1 && overset(item)) add('error', 'text_overflow', 'Text does not fit in its frame', item);
      if (cmyk) { s = guard(function () { return a.fillColor; }); if (s && s.typename === 'CMYKColor' && s.black > 50 && s.cyan + s.magenta + s.yellow > 100 && a.size < 14) add('warning', 'rich_black_text', 'Small text uses several inks', item); }
    }
    for (i = 0; i < d.pathItems.length; i++) {
      item = d.pathItems[i];
      if (item.guides) continue;
      if (item.pathPoints.length === 1) add('info', 'stray_point', 'Stray anchor point', item);
      if (item.stroked && item.strokeWidth < minStroke) add('warning', 'hairline', 'Stroke is ' + round(item.strokeWidth) + ' pt', item);
      if (!item.filled && !item.stroked && !item.clipping && item.pathPoints.length > 1 && item.parent.typename !== 'CompoundPathItem') add('info', 'invisible_path', 'Path has no fill or stroke', item);
      if (cmyk && item.fillOverprint && item.filled && item.fillColor.typename === 'CMYKColor' && item.fillColor.cyan + item.fillColor.magenta + item.fillColor.yellow + item.fillColor.black === 0) add('error', 'white_overprint', 'White fill is set to overprint and will disappear', item);
    }
    for (i = 0; i < d.layers.length; i++) for (j = 0; j < d.layers[i].pageItems.length; j++) {
      item = d.layers[i].pageItems[j]; b = guard(function () { return bounds(item, true); }); if (!b) continue; onBoard = false;
      for (m = 0; m < d.artboards.length; m++) { a = d.artboards[m].artboardRect; if (!(b[2] < a[0] || b[0] > a[2] || b[3] > a[1] || b[1] < a[3])) { onBoard = true; break; } }
      if (!onBoard && !item.guides) add('info', 'outside_artboards', 'Artwork is outside every artboard', item);
    }
    rich = [];
    for (i = 0; i < d.spots.length; i++) if (d.spots[i].colorType === ColorModel.SPOT) rich.push(d.spots[i].name);
    return {ok:!hasError(issues), colorSpace:String(d.documentColorSpace), spotColors:rich, counts:counts, issues:issues};
  }
  function hasError(list) { for (var i = 0; i < list.length; i++) if (list[i].level === 'error') return true; return false; }
  function overset(frame) {
    var visible = 0, i, total = frame.characters.length;
    for (i = 0; i < frame.lines.length; i++) visible += frame.lines[i].characters.length;
    // Paragraph returns are not part of any line.
    return visible + (frame.contents.match(/[\r\n\x03]/g) || []).length < total;
  }

  function mergeRow(args) {
    var source = new File(args.template), d, i, item, key, used = {}, out, f, w, h, p;
    if (!source.exists) throw new Error('Template does not exist: ' + args.template);
    d = app.open(source);
    try {
      for (i = 0; i < d.textFrames.length; i++) {
        item = d.textFrames[i];
        replaceIn(item, /\{\{\s*([^{}]+?)\s*\}\}/g, function (m) { if (!has(args.row, m[1])) throw new Error('Row has no value for {{' + m[1] + '}}'); used[m[1]] = true; return String(args.row[m[1]]); });
      }
      for (i = d.placedItems.length - 1; i >= 0; i--) {
        item = d.placedItems[i]; key = item.name.replace(/^\{\{\s*|\s*\}\}$/g, '');
        if (!item.name || !has(args.row, key)) continue;
        f = new File(String(args.row[key])); if (!f.exists) throw new Error('Image does not exist: ' + args.row[key]);
        p = [item.left, item.top]; w = item.width; h = item.height; item.file = f;
        var s = Math.min(w / item.width, h / item.height); item.width *= s; item.height *= s;
        item.position = [p[0] + (w - item.width) / 2, p[1] - (h - item.height) / 2]; used[key] = true;
      }
      out = exportAssets({document:'app.activeDocument', folder:args.folder, formats:args.formats, naming:args.name + (d.artboards.length > 1 ? '-{index}' : ''), scales:args.scales, overwrite:args.overwrite, transparent:args.transparent});
      if (args.saveAi) { f = new File(args.folder + '/' + safeName(args.name) + '.ai'); if (f.exists && !args.overwrite) throw new Error('Destination exists; use overwrite:true explicitly: ' + f.fsName); d.saveAs(f, new IllustratorSaveOptions()); out.files.push({path:f.fsName, format:'AI', scale:1, bytes:f.length}); }
      return out;
    } finally { d.close(SaveOptions.DONOTSAVECHANGES); }
  }

  function history(args) {
    for (var i = 0; i < args.steps; i++) if (args.action === 'undo') app.undo(); else app.redo();
    app.redraw();
    return {action:args.action, steps:args.steps, saved:app.activeDocument.saved};
  }

  // Runs several generic operations in one round trip. "$0" refers to the result of step 0.
  function batch(args) {
    var values = [], out = [], i, step, target, value, k, list, call;
    function link(v) {
      var o, k;
      if (typeof v === 'string' && /^\$[0-9]+$/.test(v)) { k = Number(v.substr(1)); if (k >= values.length) throw new Error('Step ' + v + ' has not run yet'); return values[k]; }
      if (!v || typeof v !== 'object') return v;
      if (has(v, '$step')) return link('$' + v.$step);
      if (v.$ref || v.$expr || v.$file || v.$folder || v.$undefined || v.$new) return __decode(v);
      o = v instanceof Array ? [] : {}; for (k in v) if (own(v, k)) o[k] = link(v[k]); return o;
    }
    // A simple pattern on purpose: ExtendScript's engine fails on nested repeated groups.
    function resolve(t) { var m = /^\$([0-9]+)([.\[].*)?$/.exec(t), o, parts, j; if (!m) return __target(t); o = link('$' + m[1]); parts = m[2] ? m[2].match(/[A-Za-z0-9_$]+/g) : []; for (j = 0; j < parts.length; j++) o = o[/^[0-9]+$/.test(parts[j]) ? Number(parts[j]) : parts[j]]; return o; }
    for (i = 0; i < args.steps.length; i++) {
      step = args.steps[i];
      try {
        target = resolve(step.target || 'app');
        if (step.op === 'call') { value = __invoke(target, step.method, link(step.arguments || [])); }
        else if (step.op === 'set') { list = link(step.properties); for (k in list) if (own(list, k)) target[k] = list[k]; value = target; }
        else { value = {}; for (k = 0; k < step.names.length; k++) value[step.names[k]] = target[step.names[k]]; }
        values.push(value); out.push(step.silent ? null : __pack(value, 0));
      } catch (e) {
        values.push(undefined); out.push({$error:String(e.message || e)});
        if (!args.continueOnError) return {completed:i, failedStep:i, error:String(e.message || e), results:out};
      }
    }
    return {completed:args.steps.length, results:out};
  }

  return {context:context, items:items, bounds:bounds, color:color, describeColor:describeColor, create:create, update:update, arrange:arrange, align:align, find:find, tree:tree, info:info, artboards:artboards, layers:layers, swatches:swatches, recolor:recolor, replaceText:replaceText, fonts:fonts, links:links, pathfinder:pathfinder, effects:effects, trace:trace, importVector:importVector, exportAssets:exportAssets, preview:preview, preflight:preflight, mergeRow:mergeRow, history:history, batch:batch};
})();
