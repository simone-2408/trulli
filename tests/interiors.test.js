import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { Vector3 } from "three";
import { prepareRooms } from "../src/rooms.js";
import { createWalkSurface } from "../src/walkSurface.js";

const asset = path => new URL("../public/" + path, import.meta.url);
const { nodes } = JSON.parse(readFileSync(asset("tour_360/tour_360_manifest.json")));
const grid = JSON.parse(readFileSync(asset("models/walk_surface.json")));

test("all panorama cameras have a single room, calibrated angles and aligned assets", () => {
  const rooms = prepareRooms(nodes);
  assert.equal(rooms.length, 20);
  assert.equal(nodes.length, 45);
  const ids = rooms.flatMap(room => room.points.map(n => n.id));
  assert.equal(ids.length, nodes.length);
  assert.equal(new Set(ids).size, nodes.length);
  for (const n of nodes) {
    assert.ok(ids.includes(n.id) && n.title && n.detail, n.id);
    assert.ok([n.yaw, n.pitch, n.portraitYaw].every(Number.isFinite), n.id);
    const [x, y, z] = n.blenderPos;
    assert.ok(new Vector3(x + 4, z, 11 - y).distanceTo(new Vector3(...n.posThree)) < 0.001, n.id);
    for (const file of [n.panoUrl, n.depthUrl, "tour_360/views/" + n.id + ".webp"]) {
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
    ["corridoio", local(-.42, -13.7), local(-.42, -10.475)],
    ["camera Federica", local(-.38, -13.78), local(-3.4, -13.78)],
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
  const plan = readFileSync(asset("tour_360/" + floorplan.image));
  assert.deepEqual([plan.readUInt32BE(16),plan.readUInt32BE(20)], [floorplan.width,floorplan.height]);
  const b = floorplan.boundsThree;
  for (const n of nodes) {
    const [x,,z] = n.posThree;
    assert.ok(x > b.xmin && x < b.xmax && z > b.zmin && z < b.zmax,n.id);
  }
  assert.equal(prepareRooms(nodes).find(r=>r.title==="Garage").points.length,2);
  assert.equal(prepareRooms(nodes).find(r=>r.title==="Veranda").points.length,4);
  assert.equal(prepareRooms(nodes).find(r=>r.title==="Solarium e piscina").points.length,2);
});


test("both derived models are complete and the section contains valid embedded texture sources", () => {
  for (const filename of ["villa_walk.glb","villa_dollhouse.glb"]) {
    const b = readFileSync(asset("models/" + filename));
    assert.equal(b.readUInt32LE(8), b.length);
    const doc = JSON.parse(b.toString("utf8",20,20+b.readUInt32LE(12)));
    assert.ok(doc.meshes.length);
    if (filename === "villa_walk.glb") continue;
    assert.ok(doc.nodes.some(n => n.name?.includes("Coupé")));
    assert.ok(doc.nodes.some(n => n.name?.includes("TV · pannello")));
    assert.ok(doc.nodes.every(n => !n.name?.includes("CylindricalStoneDrum")));
    for (const texture of doc.textures) {
      const index = texture.extensions?.EXT_texture_webp?.source ?? texture.source;
      const image = doc.images[index];
      assert.ok(image && doc.bufferViews[image.bufferView]?.byteLength > 0, "source " + index);
    }
    function checkSlots(obj) {
      for (const [k,v] of Object.entries(obj)) {
        if (k.endsWith("Texture")) assert.ok(doc.textures[v.index], k);
        if (v && typeof v === "object") checkSlots(v);
      }
    }
    checkSlots(doc.materials);
  }
});
