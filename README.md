# MOBIUS — 3D Smart City Environment (Phase 1)

A browser-based, low-poly 3D smart city environment built with **React**, **TypeScript**, **Vite**, and **Three.js**, using the CC0 **Low Poly City Kit** (`public/models/`) alongside custom low-poly infrastructure substitutes (railway station, tracks & trains, elevated highway viaduct, police cruisers, and pedestrians).

## Quick Start

1. Open the `mobius` folder in VS Code.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the local development server:
   ```bash
   npm run dev
   ```
4. Open the URL printed in your terminal (typically `http://localhost:5173`).

## Useful Commands

- `npm run build` — Type-check (`tsc`) and create a production bundle in `dist/`
- `npm run preview` — Preview the production build locally
- `npm run verify:layout` — Validate city grid placement counts and overlap checks

## Controls

- **Left-drag**: Orbit around the city
- **Right-drag** or **WASD / Arrow keys**: Pan across districts
- **Scroll wheel**: Zoom in and out
- **Bottom dock**: Smoothly fly to districts and landmarks (`Downtown`, `Railway Hub`, `Hospital & Emergency`, `School & Campus`, `Commercial`, `Residential`, `Industrial & Port`, `Parks & River`, `Eco & Energy`)
- **Top-right controls**: Switch lighting (`Day`, `Golden`, `Dusk`), reset camera, or press `H` to hide/show the UI

## Asset Attribution

All `.glb` models in `public/models/` are from the public domain (CC0 1.0) **Low Poly City Kit** (`kit-cidade-lowpoly`), preserving original Portuguese filenames and folder structure. See `ASSETS_LICENSE.txt`.
