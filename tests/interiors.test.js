import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { Vector3 } from "three";
import { prepareRooms } from "../src/rooms.js";
import { createWalkSurface } from "../src/walkSurface.js";
import { DOLLHOUSE_ROOMS } from "../src/dollhouse.js";

const asset = path => new URL("../public/" + path, import.meta.url);
const { nodes } = JSON.parse(readFileSync(asset("tour_360/tour_360_manifest.json")));
const grid = JSON.parse(readFileSync(asset("models/walk_surface.json")));

test("all panorama cameras have a single room, calibrated angles and aligned assets", () => {
  const rooms = prepareRooms(nodes);
  assert.equal(rooms.length, 22);
  assert.equal(nodes.length, 60);
  const ids = rooms.flatMap(room => room.points.map(n => n.id));
  assert.equal(ids.length, nodes.length);
  assert.equal(new Set(ids).size, nodes.length);
  for (const n of nodes) {
    assert.ok(ids.includes(n.id) && n.title && n.detail, n.id);
    assert.ok([n.yaw, n.pitch, n.portraitYaw].every(Number.isFinite), n.id);
    const [x, y, z] = n.blenderPos;
    assert.ok(new Vector3(x + 4, z, 11 - y).distanceTo(new Vector3(...n.posThree)) < 0.001, n.id);
    const outside = n.outside ? [n.outside] : [];
    for (const file of [n.panoUrl, ...Object.values(n.hours ?? {}), ...outside, n.depthUrl, "tour_360/views/" + n.id + ".webp"]) {
      assert.ok(statSync(asset(file)).size > 0, file);
    }
    const png = readFileSync(asset("models/walk_depth/" + n.id + ".png"));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1024, 512], n.id);
    const depth = readFileSync(asset(n.depthUrl));
    assert.deepEqual([depth.readUInt32BE(16), depth.readUInt32BE(20)], [512, 256], n.id);
    assert.ok(n.neighbors.every(id => ids.includes(id)), n.id);
  }
  assert.equal(readFileSync(asset("models/villa_walk.glb")).toString("ascii", 0, 4), "glTF");
});

test("every camera starts on floor reachable from the veranda, including the C3 passage", () => {
  const surface = createWalkSurface(grid);
  const { x0, z0, resolution, width, height, runs, base = -1, step = 0.01 } = grid;
  const floor = [];
  for (let i = 0; i < runs.length; i += 2) {
    for (let j = 0; j < runs[i + 1]; j++) floor.push(runs[i]);
  }
  assert.equal(floor.length, width * height);
  const index = (x, z) => Math.round((z - z0) * resolution) * width + Math.round((x - x0) * resolution);
  const pending = [index(1.15, 1.45)];
  const visited = new Set(pending);
  assert.ok(floor[pending[0]]);
  for (const i of pending) {
    for (const j of [i - 1, i + 1, i - width, i + width]) {
      if (Math.abs(j % width - i % width) > 1 || !floor[j] || visited.has(j)) continue;
      visited.add(j);
      pending.push(j);
    }
  }
  for (const n of nodes) {
    const origin = new Vector3(...n.posThree);
    const p = origin.clone();
    surface.place(p);
    assert.ok(p.distanceTo(origin) < 0.4, n.id);
    assert.ok(visited.has(index(p.x, p.z)), n.id);
    assert.ok(Math.abs(base + floor[index(p.x, p.z)] * step - n.floorYThree) < .22, n.id);
  }
});

test("large steps stop before a wall, slide along it and follow the floor level", () => {
  // 3 columns by 6 rows, with a solid wall in the middle column.
  const surface = createWalkSurface({
    x0: 0, z0: 0, width: 3, height: 6, resolution: 10,
    runs: Array.from({ length: 6 }, () => [110, 1, 0, 1, 110, 1]).flat(),
  });
  const p = new Vector3(0, 1.13, 0);
  surface.move(p, new Vector3(1, 0, 1), .3, 1);
  assert.ok(p.x < .05 && Math.abs(p.z - .3) < .001);
  assert.ok(Math.abs(p.y - 1.58) < .001);
});

test("straight crossings in both directions at arches and garage door", () => {
  const angle = 12.9 * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const local = (x, y) => new Vector3(4 + c*x + s*y, 1.58, -23 + s*x - c*y);
  const passages = [
    ["trulli in asse", local(.45, -14.35), local(.45, -9.3)],
    ["camera Federica", local(.35, -11.6), local(-2.7, -11.6)],
    ["bagno Simone", local(-5.374, -7.28), local(-5.374, -5.6)],
    ["camera Giuseppe", local(-.41, -5.27), local(-.41, -3.08)],
    ["disimpegno", local(-.55, -5.305), local(-3.45, -5.305)],
    ["garage", new Vector3(-4.3,1,9.765), new Vector3(-7.5,1,9.765)],
  ];
  for (const [label, a, b] of passages) {
    for (const [from,to] of [[a,b],[b,a]]) {
      const surface = createWalkSurface(grid);
      const p = from.clone(), forward = to.clone().sub(from).normalize();
      surface.place(p);
      const steps = 120;
      for (let k=0;k<steps;k++) surface.move(p,forward,from.distanceTo(to)/steps,1/60);
      assert.ok(Math.hypot(p.x-to.x,p.z-to.z)<.01, label);
    }
  }
});

test("rooms and new garage cameras lie inside the enlarged plan", () => {
  const { floorplan } = JSON.parse(readFileSync(asset("tour_360/tour_360_manifest.json")));
  const plan = readFileSync(asset("tour_360/" + floorplan.image), "utf8");
  assert.ok(plan.includes(`viewBox="0 0 ${floorplan.width} ${floorplan.height}"`));
  for (const [name, x, y] of floorplan.rooms) {
    assert.ok(name && x > 0 && x < floorplan.width && y > 0 && y < floorplan.height, name);
  }
  const b = floorplan.boundsThree;
  for (const n of nodes) {
    const [x,,z] = n.posThree;
    assert.ok(x > b.xmin && x < b.xmax && z > b.zmin && z < b.zmax,n.id);
  }
  assert.equal(prepareRooms(nodes).find(r=>r.title==="Garage").points.length,2);
  assert.equal(prepareRooms(nodes).find(r=>r.title==="Veranda").points.length,5);
  assert.equal(prepareRooms(nodes).find(r=>r.title==="Solarium e piscina").points.length,3);
});

test("bathrooms open from their own bedroom, as in the DWG", () => {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const reachable = (id, room) => byId.get(id).neighbors.every(n => room.some(prefix => n.startsWith(prefix)));
  assert.ok(reachable("B18_01_BagnoSpa_Ingr", ["C5_", "B18_"]), "Simone");
  assert.ok(reachable("B18_02_BagnoSpa_Doccia", ["C5_", "B18_"]), "Simone");
  assert.ok(reachable("B13_01_Soglia", ["C3_", "B13_"]), "Federica");
  assert.ok(reachable("B22_02_BagnoMaster_Centro", ["C8_", "B22_"]), "Mamma e Papà");
  assert.ok(reachable("B24_01_BagnoOspiti_Ingr", ["C7_", "B24_"]), "Giuseppe");
  assert.ok(byId.get("C3_01_Ingresso").neighbors.includes("C4_01_Ingresso_Sud"), "Federica dal trullo piccolo");
});

test("every cutaway pin opens an existing view and no bathroom is left out", () => {
  const views = new Set(nodes.map(n => n.id));
  assert.equal(new Set(DOLLHOUSE_ROOMS.map(r => r.id)).size, DOLLHOUSE_ROOMS.length);
  for (const { id, targetType, nodeId } of DOLLHOUSE_ROOMS) {
    if (targetType === "360") assert.ok(views.has(nodeId), id);
  }
  const pins = DOLLHOUSE_ROOMS.filter(r => r.category === "bagni").map(r => r.label).sort();
  assert.deepEqual(pins, prepareRooms(nodes).map(r => r.title).filter(n => n.startsWith("Bagno")).sort());
});

test("the walk and the cutaway share finishes and reliefs, and the section is closed above the doors", () => {
  const finishes = ["floor", "stone", "plaster", "wood", "linen", "marble", "metal", "paint", "light", "glass", "water"];
  for (const filename of ["villa_walk.glb", "villa_dollhouse.glb"]) {
    const b = readFileSync(asset("models/" + filename));
    assert.equal(b.readUInt32LE(8), b.length);
    const doc = JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));
    const cut = filename === "villa_dollhouse.glb";
    // In the walk what is outdoors is a mesh of its own, with the light of every hour.
    const names = doc.nodes.map(n => n.name);
    const outdoors = names.filter(n => n.endsWith("_fuori"));
    assert.deepEqual([...new Set(names.map(n => n.replace("_fuori", "")))].sort(), [...finishes, ...(cut ? ["section"] : [])].sort(), filename);
    assert.ok(cut ? !outdoors.length : outdoors.length > 7, filename + " all'aperto");
    for (const { primitives, name } of doc.meshes) {
      for (const { attributes } of primitives) {
        if (outdoors.includes(name)) assert.ok(["_TRAMONTO", "_ORA_BLU", "_NOTTE"].every(k => k in attributes || k.toLowerCase() in attributes), name);
        assert.ok(["POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0"].every(k => k in attributes), name);
        if (cut) assert.ok(doc.accessors[attributes.POSITION].max[1] < 2.27, name + " sopra il taglio");
      }
    }
  }
  for (const kind of ["stone", "plaster", "wood", "linen", "marble", "floor"]) {
    assert.ok(statSync(asset(`models/rilievi/${kind}.webp`)).size > 1000, kind);
  }
});

test("the exterior model is complete and every window pane has its lit room", () => {
  const { formats, defaultFormat } = JSON.parse(readFileSync(asset("models/model-manifest.json")));
  const { url, totalBytes } = formats[defaultFormat];
  const rad = readFileSync(asset(url));
  assert.equal(rad.toString("latin1", 0, 4), "RAD0");
  const { chunks } = JSON.parse(rad.toString("utf8", 8, 8 + rad.readUInt32LE(4)));
  const bytes = chunks.map(({ filename, bytes: size }) => {
    const found = statSync(new URL(filename, asset(url))).size;
    assert.equal(found, size, filename);
    return found;
  }).reduce((a, b) => a + b, rad.length);
  assert.ok(Math.abs(bytes - totalBytes) < 1e5, `${bytes} byte`);

  const { vetri } = JSON.parse(readFileSync(asset("models/finestre_notte.json")));
  assert.ok(statSync(asset("models/finestre_notte.webp")).size > 1000);
  assert.equal(new Set(vetri.map(v => v.id)).size, 20);
  for (const { id, angoli, uv } of vetri) {
    const [a, b, c, d] = angoli.map(p => new Vector3(...p));
    // Upright rectangle, counter-clockwise seen from the garden, inside the atlas.
    assert.ok(b.clone().sub(a).angleTo(c.clone().sub(d)) < .01 && Math.abs(a.y - b.y) < .001 && c.y > b.y, id);
    assert.ok(uv.every(v => v >= 0 && v <= 1) && uv[0] < uv[2] && uv[1] < uv[3], id);
  }
});
