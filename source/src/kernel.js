// Noyau géométrique Manifold (WASM), partagé par tous les modules
import Module from 'manifold-3d/manifold.js';
import wasmBin from 'manifold-3d/manifold.wasm';

export let M = null;
export async function initKernel() {
  if (M) return M;
  const w = await Module({ wasmBinary: wasmBin });
  w.setup();
  M = w;
  return w;
}
