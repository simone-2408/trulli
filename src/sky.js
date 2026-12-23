import * as THREE from "three";

/** Lowest elevation in the sky pictures, in degrees (tools/cieli.py). Below it the last row goes on. */
const SKY_BOTTOM = -14;
const SKY_URL = "./models/cieli";

/** Sphere whose texture spans from SKY_BOTTOM to the zenith. */
function skyGeometry() {
  const geometry = new THREE.SphereGeometry(2200, 64, 60);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) {
    const elevation = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(position.getY(i) / 2200, -1, 1)));
    uv.setY(i, THREE.MathUtils.clamp((elevation - SKY_BOTTOM) / (90 - SKY_BOTTOM), 0, 1));
  }
  return geometry;
}

/**
 * One real sky per hour, graded with the same light that the exterior splats carry.
 *
 * Two domes hold the hours before and after the current one; the second fades over the first in
 * display space, exactly as the splats mix their own colours. Until a picture has loaded its dome
 * shows the gradient drawn from the same picture, so the hour never changes against a wrong sky.
 */
export class VillaSky {
  constructor(scene, dome, { compact = false, onChange } = {}) {
    this.scene = scene;
    this.dome = dome;
    this.compact = compact;
    this.onChange = onChange || (() => {});
    this.colorSpace =
      THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    this.pictures = new Map(); // name -> { gradient, texture, loading }
    dome.geometry.dispose();
    dome.geometry = skyGeometry();
    this.veil = new THREE.Mesh(
      dome.geometry,
      new THREE.MeshBasicMaterial({
        side: THREE.BackSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
      }),
    );
    this.veil.name = "VillaSkyNextHour";
    this.veil.renderOrder = dome.renderOrder + 1;
    this.veil.frustumCulled = false;
    this.veil.raycast = () => {};
    dome.add(this.veil);
  }

  /** `stops`: display colours from the bottom row to the zenith, equally spaced. */
  register(name, stops) {
    const data = new Uint8Array(stops.length * 4);
    stops.forEach((rgb, i) => data.set([...rgb.map((c) => Math.round(c * 255)), 255], i * 4));
    const gradient = new THREE.DataTexture(data, 1, stops.length);
    this.pictures.set(name, { gradient: this.setup(gradient), texture: null, loading: null });
  }

  setup(texture) {
    texture.colorSpace = this.colorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
  }

  load(name) {
    const picture = this.pictures.get(name);
    picture.loading ??= new THREE.TextureLoader()
      .loadAsync(`${SKY_URL}/${name}${this.compact ? "_2k" : ""}.webp`)
      .then((texture) => {
        if (this.disposed) return texture.dispose();
        picture.texture = this.setup(texture);
        this.show(...this.shown);
        this.onChange();
      })
      .catch((err) => console.warn(`[VillaSky] ${name} unavailable:`, err));
    return picture.loading;
  }

  /** Sky at `k` of the way from one hour to the next. */
  show(from, to, k) {
    this.shown = [from, to, k];
    this.put(this.dome.material, from);
    this.veil.visible = k > 0.002;
    if (this.veil.visible) this.put(this.veil.material, to);
    this.veil.material.opacity = k;
  }

  put(material, name) {
    const picture = this.pictures.get(name);
    if (!picture.texture) this.load(name);
    const map = picture.texture || picture.gradient;
    if (material.map === map) return;
    const first = !material.map;
    material.map = map;
    if (first) material.needsUpdate = true;
  }

  dispose() {
    this.disposed = true;
    for (const { gradient, texture } of this.pictures.values()) {
      gradient.dispose();
      texture?.dispose();
    }
    this.veil.material.dispose();
    this.dome.remove(this.veil);
  }
}
