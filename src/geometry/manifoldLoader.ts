import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';

let loading: Promise<ManifoldToplevel> | null = null;

/** Load the Manifold geometry engine (WebAssembly) once, on first use. */
export function loadManifold(): Promise<ManifoldToplevel> {
  if (!loading) {
    loading = Module({ locateFile: () => wasmUrl }).then((m) => {
      m.setup();
      return m;
    });
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}
