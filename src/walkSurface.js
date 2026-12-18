// Height field sampled from the Blender scene. Zero is occupied, other values
// are the floor level in centimetres relative to -1 m.
export async function loadWalkSurface() {
  const response = await fetch("./models/walk_surface.json");
  if (!response.ok) throw new Error("Piano di calpestio non disponibile");
  return createWalkSurface(await response.json());
}

export function createWalkSurface({ x0, z0, resolution, width, height, runs, base = -1, step = 0.01 }) {
  const floor = new Uint8Array(width * height);
  let start = 0;
  for (let i = 0; i < runs.length; i += 2) {
    floor.fill(runs[i], start, start + runs[i + 1]);
    start += runs[i + 1];
  }
  if (start !== floor.length) throw new Error("Piano di calpestio incompleto");
  const at = (x, z) => {
    const ix = Math.round((x - x0) * resolution);
    const iz = Math.round((z - z0) * resolution);
    if (ix < 0 || iz < 0 || ix >= width || iz >= height) return 0;
    return floor[iz * width + ix];
  };
  let eye = 1.48;
  return {
    // Some photo cameras sit above a bench. Start beside it, on the same level.
    place(p) {
      eye = 1.48;
      if (at(p.x, p.z)) return;
      let best = Infinity, dx = 0, dz = 0;
      for (let x = -14; x <= 14; x++) for (let z = -14; z <= 14; z++) {
        const d = x * x + z * z;
        if (d >= best || !at(p.x + x / resolution, p.z + z / resolution)) continue;
        best = d;
        dx = x / resolution;
        dz = z / resolution;
      }
      p.x += dx;
      p.z += dz;
    },
    move(p, direction, stepDist, dt) {
      const dx = direction.x * stepDist, dz = direction.z * stepDist;
      // Substeps stop a large scroll event jumping through a wall. Move each
      // axis independently so the visitor slides along the clear side.
      const count = Math.ceil(Math.hypot(dx, dz) * resolution * 1.5);
      for (let i = 0; i < count; i++) {
        if (at(p.x + dx / count, p.z)) p.x += dx / count;
        if (at(p.x, p.z + dz / count)) p.z += dz / count;
      }
      eye = Math.min(1.7, Math.max(1.06, eye + direction.y * stepDist));
      const level = at(p.x, p.z);
      if (level) p.y += (base + level * step + eye - p.y) * (1 - Math.exp(-14 * dt));
    },
  };
}
