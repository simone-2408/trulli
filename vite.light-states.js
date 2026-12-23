/**
 * Teaches gaussian-splat-lite to read the first spherical-harmonic band as light states.
 *
 * The exterior model stores no view-dependent colour: its three degree-1 coefficients hold the
 * difference between the night colour of a splat (its base colour) and its colour at dusk, at
 * sunset and by day, baked with Cycles (tools/luci_splat.py). For a SplatMesh with
 * `lightStates = true` the shaders mix the three coefficients with the weights in
 * `mesh.recolor` instead of evaluating them along the view direction. The colour no longer
 * depends on the camera, so moving around does not regenerate it.
 *
 * Every replacement must match exactly once: after an update of the library the build stops
 * here instead of publishing a villa with the wrong colours.
 */
const LIBRARY = "gaussian-splat-lite.module.js";

const REPLACEMENTS = [
  // JavaScript: a negative degree tells the shaders that the band holds light states.
  [
    "uniforms.numSh.value = Math.min(mesh.maxSh, source.getNumSh());",
    "uniforms.numSh.value = mesh.lightStates ? -Math.min(1, source.getNumSh()) : Math.min(mesh.maxSh, source.getNumSh());",
  ],
  [
    "if (node.maxSh > 0 && ((source == null ? void 0 : source.getNumSh()) ?? 0) > 0) return true;",
    "if (!node.lightStates && node.maxSh > 0 && ((source == null ? void 0 : source.getNumSh()) ?? 0) > 0) return true;",
  ],
  // WebGPU and its WebGL fallback (TSL).
  [
    `    const result = evaluateSH1(shBlock0, direction).toVar();
    N.If(numSh.greaterThanEqual(N.int(2)), () => {`,
    `    const result = evaluateSH1(shBlock0, direction).toVar();
    N.If(numSh.lessThan(N.int(0)), () => {
      result.assign(
        decodeShRgb(shBlock0.x).mul(recolor.r).add(decodeShRgb(shBlock0.y).mul(recolor.g)).add(decodeShRgb(shBlock0.z).mul(recolor.b))
      );
    }).ElseIf(numSh.greaterThanEqual(N.int(2)), () => {`,
  ],
  [
    "    N.If(numSh.greaterThan(N.int(0)), () => {\n      const inverseObjectQuaternion",
    "    N.If(numSh.notEqual(N.int(0)), () => {\n      const inverseObjectQuaternion",
  ],
  [
    "if (!deferredColor) rgba.rgb.mulAssign(recolor.rgb);",
    "if (!deferredColor) rgba.rgb.mulAssign(N.select(numSh.lessThan(N.int(0)), N.vec3(1), recolor.rgb));",
  ],
  [
    "        rgb.mulAssign(recolor.rgb);",
    "        rgb.mulAssign(N.select(numSh.lessThan(N.int(0)), N.vec3(1), recolor.rgb));",
  ],
  // WebGL2 (GLSL, stored as an escaped string).
  [
    "    vec3 result = evaluateSH1(shBlock0, direction);\\n",
    "    if (numSh < 0) return decodeSplatShRgb(shBlock0.x) * recolor.r + decodeSplatShRgb(shBlock0.y) * recolor.g + decodeSplatShRgb(shBlock0.z) * recolor.b;\\n    vec3 result = evaluateSH1(shBlock0, direction);\\n",
  ],
  [
    "    if (numSh > 0) {\\n        vec3 worldViewDirection",
    "    if (numSh != 0) {\\n        vec3 worldViewDirection",
  ],
  [
    "    rgba.rgb *= recolor.rgb;\\n",
    "    if (numSh >= 0) rgba.rgb *= recolor.rgb;\\n",
  ],
];

export function patchLightStates(code) {
  for (const [from, to] of REPLACEMENTS) {
    const parts = code.split(from);
    if (parts.length !== 2) {
      throw new Error(`gaussian-splat-lite is not the expected version (${parts.length - 1} matches): ${from.slice(0, 90)}`);
    }
    code = parts.join(to);
  }
  return code;
}

export function lightStates() {
  return {
    name: "villa-light-states",
    enforce: "pre",
    transform(code, id) {
      if (!id.split("?")[0].endsWith(LIBRARY)) return null;
      return { code: patchLightStates(code), map: null };
    },
  };
}
