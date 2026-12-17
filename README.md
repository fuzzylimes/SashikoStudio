# Sashiko Studio

A small browser app for designing sashiko stitch patterns and turning them into 3D-printable
tracing templates.

- **Design:** draw lines, arcs and curves that snap to a square or triangle/isometric grid. The
  dashed box is one repeating tile; faded copies around it show how it joins its neighbours.
  Built for Apple Pencil (fingers are ignored once a pencil touches the canvas), and works with a
  mouse too.
- **Sewn preview:** the tile repeated across fabric and drawn as running stitches. Tiling (straight,
  brick, half-drop, mirroring, rotation, spacing, scale) and stitch length/gap/colours are
  adjustable.
- **Template:** a top-down view of the exact plate that will be exported. Defaults: 150 × 150 mm,
  5 mm solid border, 1.2 mm thick, 1.5 mm slots, pattern centred and repeating out to the border.
  Two slot styles:
  - *Solid lines + bridges*: continuous slots with small solid bridges at corners, crossings and
    along long lines so no piece falls out.
  - *Dashed*: each stitch is its own slot.

  Any piece that would still fall out is shown in red, and you're warned before exporting. That
  includes pieces held on only by walls thinner than your printer's nozzle (**Nozzle width**,
  0.4 mm by default), which the slicer would drop; a wider bridge width usually fixes them.
- **Remove excess plastic** (on by default): solid areas that are at least 1 cm from every line
  and from the border, and at least 1 cm² in size, are cut out of the plate. If a cut-out would
  surround part of the plate, 4 mm ribs are left across it so nothing comes loose.
- **Saving:** designs save automatically in the browser (**My designs**). **Save file** downloads a
  `.sashiko.json` design file that can be opened again later (or on another device).
- **Export STL:** a binary STL in millimetres, ready for a slicer.

## Running locally

Requires Node.js 20+.

```bash
npm install
npm run dev        # http://localhost:5173 (also listens on your local network for iPad testing)
npm test           # vitest: geometry, template and storage tests (src/**/*.test.ts)
npm run build      # static site in dist/
```

To try it on an iPad, open the "Network" URL that `npm run dev` prints, from a device on the same
Wi-Fi.

## How it's built

- [Vite](https://vite.dev) + React + TypeScript; drawing and previews are plain SVG.
- [Manifold](https://github.com/elalish/manifold) (`manifold-3d`, WebAssembly) does the 2D
  booleans, extrusion and guarantees a watertight mesh. It is only loaded when the template is
  first viewed or exported.

| Path | What it does |
| --- | --- |
| `src/model/` | Design document types, grid snapping, shape maths, presets, browser storage/files |
| `src/geometry/layout.ts` | Tiling: places every repeat of the tile, clips to the area |
| `src/geometry/stitches.ts` | Finds line ends/crossings, lays out stitches and template slots |
| `src/geometry/template.ts` | Builds the plate with Manifold, cuts out excess plastic, detects loose and thinly held pieces |
| `src/geometry/stl.ts` | Binary STL writer |
| `src/components/` | Design canvas, previews, settings, design library |

The build is a fully static site (`base: './'`), so `dist/` can be hosted on GitHub Pages or
Cloudflare Pages as-is.

## CI and releases

- **CI** (`.github/workflows/ci.yml`): every push to `main` and every pull request runs lint,
  tests and a production build.
- **Release** (`.github/workflows/release.yml`): pushing a `v*` tag builds the site, publishes a
  GitHub release with the built site attached as a zip, and deploys it to GitHub Pages. The tag
  must match the `version` in `package.json`; 0.x versions are marked as pre-releases. It can also
  be run by hand from the Actions tab to redeploy the site without a release.

One-time GitHub setup for Pages:

1. **Settings → Pages → Build and deployment → Source:** choose **GitHub Actions**.
2. **Settings → Environments → github-pages → Deployment branches and tags:** add a tag rule `v*`
   (by default only the default branch may deploy, which blocks tag deployments).

The site is then served at `https://<user>.github.io/<repo>/`.

```bash
npm version 0.0.2 --no-git-tag-version   # bump package.json (+ lockfile)
git commit -am "Release v0.0.2"
git tag v0.0.2
git push origin main v0.0.2
```
