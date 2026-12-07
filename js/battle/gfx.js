// Graphics quality presets. "potato" is for old PCs (Core 2 era CPUs, early-DX10 graphics cards,
// 4 GB of RAM): no shadows or post-processing, reduced resolution, less vegetation, a shorter view.
const PRESETS = {
  high:   { shadows: 2048, post: 'full',  pixelRatio: 1.5,  clutter: 1,    far: 1500, fog: 1,   soldierDist: 380, normals: true },
  medium: { shadows: 2048, post: 'bloom', pixelRatio: 1.25, clutter: 1,    far: 1500, fog: 1,   soldierDist: 380, normals: true },
  low:    { shadows: 1024, post: 'none',  pixelRatio: 1.0,  clutter: 0.65, far: 1000, fog: 1.15, soldierDist: 300, normals: true },
  potato: { shadows: 0,    post: 'none',  pixelRatio: 0.7,  clutter: 0.3,  far: 650,  fog: 1.6, soldierDist: 220, normals: false },
};
export function gfx() {
  let q = 'high';
  try { q = localStorage.getItem('rtb.gfx') || 'high'; } catch (e) {}
  return { level: q, ...(PRESETS[q] || PRESETS.high) };
}
