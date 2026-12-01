import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { buildSync } from 'esbuild';

const require = createRequire(import.meta.url);

const root = process.cwd();
const out = buildSync({
  entryPoints: [path.join(root, 'src/city/cityLayout.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});

const mod = { exports: {} as Record<string, unknown> };
const fn = new Function('exports', 'require', 'module', out.outputFiles[0].text);
fn(mod.exports, require, mod);

const generateCityBlueprint = mod.exports.generateCityBlueprint as () => {
  roadNetwork: { tiles: Array<{ model: string }> };
  buildings: Array<{ model: string }>;
  terrainProps: Array<{ model: string }>;
  furniture: Array<{ model: string }>;
  trafficLights: Array<{ kind: string }>;
  vehicles: Array<{ kind: string }>;
  validation: {
    valid: boolean;
    buildingCount: number;
    roadTileCount: number;
    vehicleCount: number;
    pedestrianCount: number;
    trafficLightCount: number;
    errors: string[];
  };
};

const bp = generateCityBlueprint();
const v = bp.validation;

const referencedModels = new Set<string>();
for (const t of bp.roadNetwork.tiles) referencedModels.add(t.model);
for (const b of bp.buildings) referencedModels.add(b.model);
for (const t of bp.terrainProps) referencedModels.add(t.model);
for (const f of bp.furniture) referencedModels.add(f.model);
for (const tl of bp.trafficLights) {
  referencedModels.add(tl.kind === 'vehicle' ? 'mobiliario/semaforo' : 'mobiliario/semaforo_pedestre');
}
for (const veh of bp.vehicles) {
  referencedModels.add(veh.kind === 'policia' ? 'veiculos/carro_eletrico' : `veiculos/${veh.kind}`);
}

const missingModels: string[] = [];
for (const m of referencedModels) {
  const glbPath = path.join(root, 'public', 'models', `${m}.glb`);
  if (!fs.existsSync(glbPath)) {
    missingModels.push(m);
  }
}

console.log('MOBIUS City Layout Verification');
console.log('-------------------------------');
console.log(`Valid:             ${v.valid}`);
console.log(`Buildings:         ${v.buildingCount}`);
console.log(`Road Tiles:        ${v.roadTileCount}`);
console.log(`Vehicles:          ${v.vehicleCount}`);
console.log(`Pedestrians:       ${v.pedestrianCount}`);
console.log(`Traffic Lights:    ${v.trafficLightCount}`);
console.log(`Unique GLB Models: ${referencedModels.size}`);
console.log(`Missing GLBs:      ${missingModels.length}`);

if (v.errors.length > 0 || missingModels.length > 0 || v.buildingCount < 80) {
  if (v.errors.length > 0) console.error('Layout errors:', v.errors);
  if (missingModels.length > 0) console.error('Missing models:', missingModels);
  process.exit(1);
}
console.log('All layout & asset checks passed!');
