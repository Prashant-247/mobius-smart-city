import {
  BRIDGE_COLS,
  CURB_OFFSET,
  GRID_H,
  GRID_W,
  LANE_OFFSET,
  RAIL_ROW,
  RIVER_ROWS,
  VIADUCT_END_COL,
  VIADUCT_ROW,
  VIADUCT_START_COL,
  Y_ASPHALT,
  Y_SIDEWALK,
  Y_VIADUCT_SURFACE,
  buildRoadNetwork,
  cellKey,
  gridToWorldX,
  gridToWorldZ,
  lotCenterToWorld,
  type RoadNetworkData,
} from './roadNetwork';
import type {
  BuildingPlacement,
  CameraPreset,
  CityValidationReport,
  DistrictId,
  PedestrianPlacement,
  PlacedModel,
  TrafficLightPlacement,
  VehiclePlacement,
} from './types';

export interface CityBlueprint {
  roadNetwork: RoadNetworkData;
  buildings: BuildingPlacement[];
  terrainProps: PlacedModel[];
  furniture: PlacedModel[];
  vehicles: VehiclePlacement[];
  pedestrians: PedestrianPlacement[];
  trafficLights: TrafficLightPlacement[];
  cameraPresets: CameraPreset[];
  validation: CityValidationReport;
}

export function generateCityBlueprint(): CityBlueprint {
  const roadNetwork = buildRoadNetwork();
  const occupied = new Set<string>();

  // Mark roads, river, riverbanks, rail corridor, and viaduct corridor as occupied for building placement
  for (let gz = 0; gz < GRID_H; gz++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const k = cellKey(gx, gz);
      if (
        roadNetwork.asphaltMask[gz][gx] ||
        roadNetwork.riverSet.has(k) ||
        roadNetwork.bridgeSet.has(k) ||
        gz === 18 ||
        gz === 21 ||
        gz === RAIL_ROW ||
        (gz === VIADUCT_ROW && gx >= VIADUCT_START_COL && gx <= VIADUCT_END_COL)
      ) {
        occupied.add(k);
      }
    }
  }

  // Reserve Grand Central Railway Station hall & south plaza (gx=12..15, gz=13..15)
  for (let gx = 12; gx <= 15; gx++) {
    occupied.add(cellKey(gx, 13));
    occupied.add(cellKey(gx, 15));
  }

  const buildings: BuildingPlacement[] = [];
  const terrainProps: PlacedModel[] = [];
  const furniture: PlacedModel[] = [];
  const errors: string[] = [];

  const placeBuilding = (
    model: string,
    gx: number,
    gz: number,
    size: number,
    ry: number,
    district: DistrictId,
    label?: string,
    allowWater = false
  ) => {
    for (let dx = 0; dx < size; dx++) {
      for (let dz = 0; dz < size; dz++) {
        const cx = gx + dx;
        const cz = gz + dz;
        const k = cellKey(cx, cz);
        if (cx < 0 || cx >= GRID_W || cz < 0 || cz >= GRID_H) {
          errors.push(`Out-of-bounds building ${model} at (${cx},${cz})`);
          return;
        }
        if (allowWater) {
          if (!roadNetwork.riverSet.has(k)) {
            errors.push(`Water building ${model} not on water at (${cx},${cz})`);
          }
        } else if (occupied.has(k)) {
          errors.push(`Overlap for ${model} at (${cx},${cz})`);
          return;
        }
        occupied.add(k);
      }
    }

    const { x, z } = lotCenterToWorld(gx, gz, size);
    buildings.push({
      id: `b-${buildings.length + 1}-${model.replace('/', '_')}`,
      model,
      gx,
      gz,
      size,
      x,
      y: allowWater ? -0.22 : 0,
      z,
      ry,
      district,
      label,
    });

    // Place grass pad just beneath 1x1 lots that have inset bases (e.g. casa_simples 1.9x1.9)
    if (!allowWater && size === 1 && !model.startsWith('ruas/')) {
      terrainProps.push({
        id: `lotpad-${gx}-${gz}`,
        model: 'terreno/grama',
        x,
        y: -0.003,
        z,
        ry: 0,
        category: 'terrain',
      });
    }
  };

  const N = 0;
  const S = Math.PI;
  const W = Math.PI / 2;
  const E = -Math.PI / 2;

  // =========================================================================
  // 1. UNIVERSITY & SCHOOL DISTRICT
  // =========================================================================
  placeBuilding('publicos/universidade', 2, 4, 3, S, 'education', 'Mobius University');
  placeBuilding('publicos/biblioteca', 5, 4, 1, E, 'education', 'Central Library');
  placeBuilding('ruas/praca', 5, 5, 1, 0, 'education');
  placeBuilding('ruas/estacionamento', 5, 6, 1, E, 'education');

  placeBuilding('publicos/centro_pesquisa', 7, 4, 2, W, 'education', 'Urban Research Center');
  placeBuilding('publicos/centro_tecnologia', 9, 4, 1, N, 'education', 'Tech Hub');
  placeBuilding('ruas/estacionamento', 10, 4, 1, E, 'education');
  placeBuilding('parques/parede_verde', 9, 5, 1, N, 'education');
  placeBuilding('residencial/predio_apartamentos', 10, 5, 1, E, 'education');
  placeBuilding('comercial/posto_recarga', 7, 6, 1, S, 'education');
  placeBuilding('comercial/restaurante', 8, 6, 1, S, 'education');
  placeBuilding('residencial/predio_apartamentos', 9, 6, 1, S, 'education');
  placeBuilding('comercial/loja_esquina', 10, 6, 1, S, 'education');

  // Main School (2x2) fronting North Ave (gz=7) at crosswalk (8,7)
  placeBuilding('publicos/escola', 7, 8, 2, N, 'education', 'Public School');
  placeBuilding('parques/telhado_verde', 9, 8, 2, N, 'education');
  placeBuilding('ruas/estacionamento', 7, 10, 1, W, 'education');
  placeBuilding('ruas/praca', 8, 10, 1, 0, 'education');
  placeBuilding('publicos/posto_saude', 9, 10, 1, S, 'education');
  placeBuilding('residencial/casas_geminadas', 10, 10, 1, E, 'education');
  placeBuilding('comercial/loja_esquina', 7, 11, 1, S, 'education');
  placeBuilding('comercial/mercado', 8, 11, 1, S, 'education');
  placeBuilding('residencial/predio_apartamentos', 9, 11, 1, S, 'education');
  placeBuilding('comercial/banco', 10, 11, 1, S, 'education');

  // =========================================================================
  // 2. DOWNTOWN CIVIC & COMMERCIAL CORE
  // =========================================================================
  placeBuilding('publicos/prefeitura', 12, 4, 2, S, 'downtown', 'City Hall');
  placeBuilding('publicos/monumento', 14, 4, 2, S, 'downtown', 'Civic Monument');
  placeBuilding('ruas/praca', 12, 6, 1, 0, 'downtown');
  placeBuilding('ruas/calcada', 13, 6, 1, 0, 'downtown');
  placeBuilding('ruas/praca', 14, 6, 1, 0, 'downtown');
  placeBuilding('ruas/estacionamento', 15, 6, 1, S, 'downtown');

  placeBuilding('publicos/museu', 17, 4, 3, S, 'downtown', 'City Museum');
  placeBuilding('comercial/hotel', 20, 4, 1, E, 'downtown');
  placeBuilding('comercial/escritorio', 20, 5, 1, E, 'downtown');
  placeBuilding('ruas/estacionamento', 20, 6, 1, S, 'downtown');

  // Downtown West Block (gx 12..15, gz 8..11)
  placeBuilding('comercial/shopping', 12, 8, 2, N, 'commercial', 'Central Mall');
  placeBuilding('comercial/hotel', 14, 8, 1, N, 'commercial');
  placeBuilding('residencial/predio_alto', 15, 8, 1, E, 'downtown');
  placeBuilding('ruas/praca', 14, 9, 1, 0, 'downtown');
  placeBuilding('ruas/estacionamento', 15, 9, 1, E, 'commercial');
  placeBuilding('residencial/predio_alto', 12, 10, 1, W, 'downtown');
  placeBuilding('comercial/escritorio', 13, 10, 1, S, 'downtown');
  placeBuilding('comercial/hotel', 14, 10, 1, S, 'downtown');
  placeBuilding('comercial/banco', 15, 10, 1, E, 'downtown');
  placeBuilding('comercial/loja_esquina', 12, 11, 1, S, 'commercial');
  placeBuilding('comercial/restaurante', 13, 11, 1, S, 'commercial');
  placeBuilding('comercial/escritorio', 14, 11, 1, S, 'downtown');
  placeBuilding('residencial/predio_alto', 15, 11, 1, S, 'downtown');

  // Downtown East Skyline Block (gx 17..20, gz 8..11)
  placeBuilding('residencial/predio_alto', 17, 8, 1, N, 'downtown');
  placeBuilding('comercial/banco', 18, 8, 1, N, 'downtown');
  placeBuilding('comercial/escritorio', 19, 8, 1, N, 'downtown');
  placeBuilding('comercial/hotel', 20, 8, 1, N, 'downtown');
  placeBuilding('comercial/escritorio', 17, 9, 1, W, 'downtown');
  placeBuilding('ruas/praca', 18, 9, 1, 0, 'downtown');
  placeBuilding('comercial/restaurante', 19, 9, 1, E, 'commercial');
  placeBuilding('ruas/estacionamento', 20, 9, 1, E, 'commercial');
  placeBuilding('comercial/shopping', 17, 10, 2, S, 'commercial', 'Galleria Plaza');
  placeBuilding('residencial/predio_alto', 19, 10, 1, E, 'downtown');
  placeBuilding('comercial/posto_recarga', 20, 10, 1, E, 'commercial');
  placeBuilding('comercial/hotel', 19, 11, 1, S, 'commercial');
  placeBuilding('comercial/loja_esquina', 20, 11, 1, S, 'commercial');

  // =========================================================================
  // 3. HOSPITAL & EMERGENCY SERVICES DISTRICT (gx 22..25, gz 4..11)
  // =========================================================================
  // Mixed North-East Medical Offices
  placeBuilding('residencial/predio_apartamentos', 22, 4, 1, S, 'hospital');
  placeBuilding('comercial/escritorio', 23, 4, 1, S, 'hospital');
  placeBuilding('residencial/predio_alto', 24, 4, 1, S, 'hospital');
  placeBuilding('comercial/banco', 25, 4, 1, S, 'hospital');
  placeBuilding('comercial/restaurante', 22, 6, 1, S, 'commercial');
  placeBuilding('comercial/hotel', 23, 6, 1, S, 'commercial');
  placeBuilding('comercial/mercado', 24, 6, 1, S, 'commercial');
  placeBuilding('ruas/estacionamento', 25, 6, 1, S, 'commercial');

  // Hospital, Clinic, Police Station, Fire Station
  placeBuilding('publicos/hospital', 22, 8, 2, N, 'hospital', 'Mobius General Hospital');
  placeBuilding('publicos/posto_saude', 24, 8, 1, N, 'hospital', 'Urgent Care Clinic');
  placeBuilding('ruas/estacionamento', 25, 8, 1, N, 'hospital');
  placeBuilding('ruas/praca', 24, 9, 1, 0, 'hospital');
  placeBuilding('residencial/predio_apartamentos', 25, 9, 1, E, 'hospital');
  placeBuilding('residencial/predio_apartamentos', 22, 10, 1, W, 'hospital');
  placeBuilding('parques/parede_verde', 23, 10, 1, S, 'hospital');
  placeBuilding('agua/caixa_dagua', 24, 10, 1, S, 'hospital');
  placeBuilding('comercial/restaurante', 25, 10, 1, E, 'hospital');
  placeBuilding('publicos/policia', 22, 11, 1, S, 'hospital', 'Central Police Station');
  placeBuilding('publicos/bombeiros', 23, 11, 1, S, 'hospital', 'Fire Department HQ');
  placeBuilding('ruas/estacionamento', 24, 11, 1, S, 'hospital');
  placeBuilding('comercial/mercado', 25, 11, 1, S, 'hospital');

  // =========================================================================
  // 4. RESIDENTIAL NEIGHBORHOODS (West & East)
  // =========================================================================
  // West Residential around cul-de-sac gz=9
  placeBuilding('residencial/casa_simples', 2, 8, 1, S, 'residential');
  placeBuilding('residencial/casa_sobrado', 3, 8, 1, S, 'residential');
  placeBuilding('residencial/casas_geminadas', 4, 8, 1, S, 'residential');
  placeBuilding('comercial/loja_esquina', 5, 8, 1, E, 'residential');
  placeBuilding('comercial/mercado', 5, 9, 1, E, 'residential');
  placeBuilding('residencial/casa_sobrado', 2, 10, 1, N, 'residential');
  placeBuilding('residencial/casa_simples', 3, 10, 1, N, 'residential');
  placeBuilding('residencial/casas_geminadas', 4, 10, 1, N, 'residential');
  placeBuilding('residencial/predio_apartamentos', 5, 10, 1, E, 'residential');
  placeBuilding('residencial/casa_simples', 2, 11, 1, S, 'residential');
  placeBuilding('ruas/praca', 3, 11, 1, 0, 'residential');
  placeBuilding('residencial/casa_sobrado', 4, 11, 1, S, 'residential');
  placeBuilding('comercial/restaurante', 5, 11, 1, S, 'residential');

  // West Riverside Homes (gz 13, 15..16)
  placeBuilding('residencial/casa_simples', 2, 13, 1, N, 'residential');
  placeBuilding('residencial/casa_sobrado', 3, 13, 1, N, 'residential');
  placeBuilding('residencial/casas_geminadas', 4, 13, 1, N, 'residential');
  placeBuilding('residencial/predio_apartamentos', 5, 13, 1, N, 'residential');
  placeBuilding('residencial/casa_simples', 4, 15, 1, S, 'residential');
  placeBuilding('residencial/casa_sobrado', 5, 15, 1, E, 'residential');
  placeBuilding('residencial/casas_geminadas', 2, 16, 1, S, 'residential');
  placeBuilding('residencial/casa_simples', 3, 16, 1, S, 'residential');
  placeBuilding('ruas/praca', 4, 16, 1, 0, 'residential');
  placeBuilding('comercial/restaurante', 5, 16, 1, S, 'residential');

  // Station-West Residential & Commercial (gx 7..10, gz 13, 15..16)
  placeBuilding('residencial/predio_apartamentos', 7, 13, 1, N, 'railway');
  placeBuilding('comercial/hotel', 8, 13, 1, N, 'railway');
  placeBuilding('comercial/restaurante', 9, 13, 1, N, 'railway');
  placeBuilding('ruas/estacionamento', 10, 13, 1, N, 'railway');
  placeBuilding('residencial/predio_apartamentos', 7, 15, 1, W, 'residential');
  placeBuilding('residencial/casa_sobrado', 8, 15, 1, S, 'residential');
  placeBuilding('residencial/casas_geminadas', 9, 15, 1, S, 'residential');
  placeBuilding('residencial/predio_alto', 10, 15, 1, E, 'residential');
  placeBuilding('comercial/mercado', 7, 16, 1, S, 'residential');
  placeBuilding('publicos/biblioteca', 8, 16, 1, S, 'residential');
  placeBuilding('ruas/praca', 9, 16, 1, 0, 'residential');
  placeBuilding('residencial/predio_apartamentos', 10, 16, 1, S, 'residential');

  // Station South Apron (gx 12..15, gz 16)
  placeBuilding('ruas/estacionamento', 12, 16, 1, S, 'railway');
  placeBuilding('ruas/praca', 13, 16, 1, 0, 'railway');
  placeBuilding('comercial/hotel', 14, 16, 1, S, 'railway');
  placeBuilding('ruas/estacionamento', 15, 16, 1, S, 'railway');

  // Station-East Mixed Commercial (gx 17..20, gz 13, 15..16)
  placeBuilding('comercial/banco', 17, 13, 1, N, 'commercial');
  placeBuilding('comercial/escritorio', 18, 13, 1, N, 'commercial');
  placeBuilding('comercial/loja_esquina', 19, 13, 1, N, 'commercial');
  placeBuilding('comercial/mercado', 20, 13, 1, N, 'commercial');
  placeBuilding('residencial/predio_apartamentos', 17, 15, 1, W, 'residential');
  placeBuilding('residencial/casa_sobrado', 18, 15, 1, S, 'residential');
  placeBuilding('residencial/casas_geminadas', 19, 15, 1, S, 'residential');
  placeBuilding('publicos/centro_tecnologia', 20, 15, 1, E, 'commercial');
  placeBuilding('comercial/restaurante', 17, 16, 1, S, 'commercial');
  placeBuilding('ruas/praca', 18, 16, 1, 0, 'commercial');
  placeBuilding('residencial/predio_apartamentos', 19, 16, 1, S, 'residential');
  placeBuilding('comercial/posto_recarga', 20, 16, 1, S, 'commercial');

  // East Residential Neighborhood (gx 22..25, gz 13, 15..16)
  placeBuilding('residencial/casa_sobrado', 22, 13, 1, N, 'residential');
  placeBuilding('residencial/casas_geminadas', 23, 13, 1, N, 'residential');
  placeBuilding('residencial/casa_simples', 24, 13, 1, N, 'residential');
  placeBuilding('residencial/predio_apartamentos', 25, 13, 1, N, 'residential');
  placeBuilding('residencial/casa_simples', 22, 15, 1, W, 'residential');
  placeBuilding('residencial/casa_sobrado', 23, 15, 1, S, 'residential');
  placeBuilding('residencial/casas_geminadas', 24, 15, 1, S, 'residential');
  placeBuilding('residencial/casa_simples', 25, 15, 1, E, 'residential');
  placeBuilding('comercial/loja_esquina', 22, 16, 1, S, 'residential');
  placeBuilding('ruas/praca', 23, 16, 1, 0, 'residential');
  placeBuilding('residencial/predio_apartamentos', 24, 16, 1, S, 'residential');
  placeBuilding('comercial/mercado', 25, 16, 1, S, 'residential');

  // =========================================================================
  // 5. INDUSTRIAL, LOGISTICS & PORT DISTRICT (gx 27..29)
  // =========================================================================
  placeBuilding('energia/poste_energia', 27, 4, 1, N, 'industrial');
  placeBuilding('agua/bomba_agua', 28, 4, 1, N, 'industrial');
  placeBuilding('agua/estacao_monitoramento', 29, 4, 1, N, 'industrial');
  placeBuilding('residuos/cooperativa_reciclagem', 27, 5, 2, S, 'industrial');
  placeBuilding('residuos/ponto_coleta', 29, 5, 1, E, 'industrial');
  placeBuilding('industrial/galpao', 29, 6, 1, S, 'industrial');

  placeBuilding('industrial/fabrica', 27, 8, 2, N, 'industrial', 'Industrial Plant North');
  placeBuilding('industrial/galpao', 29, 8, 1, N, 'industrial');
  placeBuilding('industrial/oficina', 29, 9, 1, E, 'industrial');
  placeBuilding('ruas/estacionamento', 27, 10, 1, W, 'industrial');
  placeBuilding('industrial/galpao', 28, 10, 1, S, 'industrial');
  placeBuilding('industrial/galpao', 29, 10, 1, E, 'industrial');
  placeBuilding('comercial/posto_recarga', 27, 11, 1, S, 'industrial');
  placeBuilding('industrial/oficina', 28, 11, 1, S, 'industrial');
  placeBuilding('residuos/ponto_coleta', 29, 11, 1, S, 'industrial');

  placeBuilding('industrial/galpao', 27, 13, 1, N, 'industrial');
  placeBuilding('industrial/galpao', 28, 13, 1, N, 'industrial');
  placeBuilding('agua/estacao_filtragem', 29, 13, 1, N, 'industrial');
  placeBuilding('industrial/fabrica', 27, 15, 2, S, 'industrial', 'Industrial Plant South');
  placeBuilding('agua/reservatorio', 29, 15, 1, E, 'industrial');
  placeBuilding('ruas/estacionamento', 29, 16, 1, S, 'industrial');

  // Water structures on river (gx 2..3 & gx 27..28, gz 19..20)
  placeBuilding('energia/usina_mare', 2, 19, 2, W, 'eco', 'Tidal Power Station', true);
  placeBuilding('industrial/porto', 27, 19, 2, S, 'industrial', 'River Container Port', true);

  // =========================================================================
  // 6. SOUTH BANK PARKS, ECO, WATER & RENEWABLE ENERGY (gz 23..26)
  // =========================================================================
  placeBuilding('energia/usina_solar', 3, 23, 3, N, 'eco', 'Solar Array');
  placeBuilding('agua/poco_artesiano', 3, 26, 1, S, 'eco');
  placeBuilding('agua/monitor_qualidade_agua', 4, 26, 1, S, 'eco');
  placeBuilding('residuos/ponto_coleta', 5, 26, 1, S, 'eco');

  placeBuilding('parques/ecoparque', 7, 23, 3, N, 'parks', 'Eco Park');
  placeBuilding('agua/eta', 10, 23, 2, N, 'eco', 'Water Treatment Plant');
  placeBuilding('agua/ete', 10, 25, 2, S, 'eco', 'Wastewater Treatment');
  placeBuilding('parques/parque_linear', 12, 23, 3, N, 'parks', 'Linear Park');
  placeBuilding('agua/estacao_monitoramento', 7, 26, 1, S, 'eco');
  placeBuilding('ruas/praca', 8, 26, 1, 0, 'parks');
  placeBuilding('agua/caixa_dagua', 15, 23, 1, E, 'eco');
  placeBuilding('ruas/estacionamento', 15, 24, 1, E, 'parks');
  placeBuilding('residuos/ponto_coleta', 15, 25, 1, E, 'eco');
  placeBuilding('parques/parede_verde', 15, 26, 1, S, 'parks');

  // Grand 4x4 Tourist Park!
  placeBuilding('parques/parque', 17, 23, 4, N, 'parks', 'Central Tourist Park');

  // East South-Bank Wind Farm, Rain Garden, Biodigester & Utilities
  placeBuilding('energia/parque_eolico', 21, 23, 2, N, 'eco', 'Wind Farm');
  placeBuilding('agua/jardim_chuva', 23, 23, 2, N, 'parks', 'Rain Garden');
  placeBuilding('ruas/estacionamento', 25, 23, 1, E, 'eco');
  placeBuilding('energia/poste_energia', 25, 24, 1, E, 'eco');
  placeBuilding('energia/biodigestor', 21, 25, 2, S, 'eco', 'Biodigester');
  placeBuilding('residuos/patio_compostagem', 23, 25, 2, S, 'eco');
  placeBuilding('agua/bomba_agua', 25, 25, 1, E, 'eco');
  placeBuilding('residencial/casa_sobrado', 25, 26, 1, S, 'residential');

  placeBuilding('agua/centro_controle_perdas', 27, 23, 2, N, 'eco');
  placeBuilding('energia/usina_biomassa', 27, 25, 2, S, 'eco');

  // =========================================================================
  // 7. REMAINING FREE TERRAIN: GRASS, HILLS, FORESTS, POCKET PARKS
  // =========================================================================
  const customDecor: Record<string, Array<{ model: string; dx?: number; dz?: number; ry?: number }>> = {
    '2,15': [{ model: 'mobiliario/parquinho', dx: 0, dz: 0, ry: 0 }],
    '3,15': [
      { model: 'vegetacao/horta', dx: -0.25, dz: 0.15, ry: 0 },
      { model: 'vegetacao/composteira', dx: 0.4, dz: -0.4, ry: 0 },
    ],
    '9,26': [{ model: 'vegetacao/ipe_amarelo', dx: 0, dz: 0, ry: 0 }],
    '12,26': [{ model: 'vegetacao/araucaria', dx: 0, dz: 0, ry: 0 }],
    '13,26': [{ model: 'vegetacao/buriti', dx: 0, dz: 0, ry: 0 }],
    '14,26': [
      { model: 'mobiliario/quiosque', dx: -0.25, dz: 0, ry: 0 },
      { model: 'mobiliario/banco_praca', dx: 0.45, dz: -0.2, ry: 0 },
    ],
  };

  for (let gz = 0; gz < GRID_H; gz++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const k = cellKey(gx, gz);
      if (occupied.has(k)) continue;

      const x = gridToWorldX(gx);
      const z = gridToWorldZ(gz);

      // Outer perimeter hills & forest framing (gz=0, gz=28, gx=0, gx=31, north greenbelt)
      const isOuterEdge = gx === 0 || gx === GRID_W - 1 || gz === 0 || gz === GRID_H - 1;
      const isHillBand =
        (gz === 0 && (gx <= 9 || gx >= 22)) ||
        (gz === GRID_H - 1 && (gx <= 10 || gx >= 21)) ||
        (gx === 0 && (gz <= 6 || gz >= 22));

      if (isHillBand && (gx + gz) % 3 !== 0) {
        terrainProps.push({
          id: `hill-${gx}-${gz}`,
          model: 'terreno/morro',
          x,
          y: 0,
          z,
          ry: ((gx * 7 + gz) % 4) * (Math.PI / 2),
          category: 'terrain',
        });
        continue;
      }

      if (isOuterEdge && (gx + gz) % 2 === 0) {
        terrainProps.push({
          id: `forest-${gx}-${gz}`,
          model: 'terreno/arvores_mata',
          x,
          y: 0,
          z,
          ry: ((gx + gz) % 4) * (Math.PI / 2),
          category: 'terrain',
        });
        continue;
      }

      // Base grass tile
      terrainProps.push({
        id: `grass-${gx}-${gz}`,
        model: 'terreno/grama',
        x,
        y: 0,
        z,
        ry: 0,
        category: 'terrain',
      });

      // Custom pocket decor or trees
      const extras = customDecor[k];
      if (extras) {
        extras.forEach((ex, idx) => {
          furniture.push({
            id: `decor-${gx}-${gz}-${idx}`,
            model: ex.model,
            x: x + (ex.dx ?? 0),
            y: 0,
            z: z + (ex.dz ?? 0),
            ry: ex.ry ?? 0,
            category: 'furniture',
          });
        });
      } else if (gz === VIADUCT_ROW && gx >= VIADUCT_START_COL && gx <= VIADUCT_END_COL) {
        // Parkway greenbelt under viaduct (only away from piers)
        if (gx % 2 === 0) {
          furniture.push({
            id: `viaduct-shrub-${gx}`,
            model: 'vegetacao/arbustos',
            x,
            y: 0,
            z: z + 0.55,
            ry: 0,
            category: 'vegetation',
          });
        }
      } else {
        const hash = (gx * 31 + gz * 17) % 11;
        if (hash === 0 || hash === 3) {
          furniture.push({
            id: `tree-ipe-${gx}-${gz}`,
            model: 'vegetacao/ipe_amarelo',
            x,
            y: 0,
            z,
            ry: (hash * Math.PI) / 3,
            category: 'vegetation',
          });
        } else if (hash === 5 || hash === 8) {
          furniture.push({
            id: `tree-arau-${gx}-${gz}`,
            model: 'vegetacao/araucaria',
            x,
            y: 0,
            z,
            ry: (hash * Math.PI) / 4,
            category: 'vegetation',
          });
        } else if (hash === 2) {
          furniture.push({
            id: `shrub-${gx}-${gz}`,
            model: 'vegetacao/arbustos',
            x,
            y: 0,
            z,
            ry: 0,
            category: 'vegetation',
          });
        }
      }
    }
  }

  // =========================================================================
  // 8. RIVERSIDE PROPS (boats, buoys, piers, capybaras, egrets, signs)
  // =========================================================================
  const riverZ0 = gridToWorldZ(RIVER_ROWS[0]);
  const riverZ1 = gridToWorldZ(RIVER_ROWS[1]);
  const bankNZ = gridToWorldZ(18);
  const bankSZ = gridToWorldZ(21);

  const riversideItems: Array<{ model: string; x: number; y: number; z: number; ry: number }> = [
    { model: 'beira_rio/canoa', x: gridToWorldX(8), y: 0, z: riverZ0 + 0.3, ry: 0.4 },
    { model: 'beira_rio/boia_rio', x: gridToWorldX(11), y: 0, z: (riverZ0 + riverZ1) / 2, ry: 0 },
    { model: 'beira_rio/barco_pesca', x: gridToWorldX(13.5), y: 0, z: riverZ1 - 0.2, ry: -1.35 },
    { model: 'beira_rio/boia_rio', x: gridToWorldX(19), y: 0, z: (riverZ0 + riverZ1) / 2, ry: 0.6 },
    { model: 'beira_rio/canoa', x: gridToWorldX(22.5), y: 0, z: riverZ0 + 0.4, ry: -0.5 },
    { model: 'beira_rio/barco_pesca', x: gridToWorldX(24.5), y: 0, z: riverZ1 - 0.1, ry: 1.4 },
    // Piers on riverbanks
    { model: 'beira_rio/trapiche', x: gridToWorldX(10), y: 0, z: bankNZ + 0.5, ry: Math.PI },
    { model: 'beira_rio/trapiche', x: gridToWorldX(20), y: 0, z: bankSZ - 0.5, ry: 0 },
    // Wildlife & riverside vegetation
    { model: 'beira_rio/capivara', x: gridToWorldX(12), y: 0, z: bankSZ - 0.15, ry: 0.5 },
    { model: 'beira_rio/garca', x: gridToWorldX(18), y: 0, z: bankNZ + 0.2, ry: -0.6 },
    { model: 'beira_rio/capivara', x: gridToWorldX(22), y: 0, z: bankSZ - 0.1, ry: -0.4 },
    { model: 'vegetacao/buriti', x: gridToWorldX(9), y: 0, z: bankNZ - 0.3, ry: 0 },
    { model: 'vegetacao/buriti', x: gridToWorldX(19), y: 0, z: bankSZ + 0.35, ry: 1.1 },
    { model: 'vegetacao/pedras', x: gridToWorldX(14), y: 0, z: bankNZ + 0.15, ry: 0 },
    { model: 'mobiliario/placa_educativa', x: gridToWorldX(18.5), y: 0, z: bankSZ + 0.3, ry: Math.PI },
  ];

  riversideItems.forEach((item, idx) => {
    furniture.push({
      id: `riverside-${idx}`,
      model: item.model,
      x: item.x,
      y: item.y,
      z: item.z,
      ry: item.ry,
      category: 'riverside',
    });
  });

  // =========================================================================
  // 9. TRAFFIC LIGHTS, PEDESTRIAN SIGNALS, STOP SIGNS, STREETLIGHTS, BUS STOPS
  // =========================================================================
  const trafficLights: TrafficLightPlacement[] = [];

  // Signalized arterial intersections
  const signalIntersections: Array<[number, number]> = [
    [6, 7],
    [11, 7],
    [16, 7],
    [21, 7],
    [26, 7],
    [6, 12],
    [11, 12],
    [16, 12],
    [21, 12],
    [26, 12],
    [6, 17],
    [11, 17],
    [16, 17],
    [21, 17],
    [26, 17],
    [6, 22],
    [16, 22],
    [26, 22],
  ];

  for (const [gx, gz] of signalIntersections) {
    const node = roadNetwork.intersections.find((n) => n.gx === gx && n.gz === gz);
    if (!node) continue;
    const { x, z, connections } = node;
    const intId = `int-${gx}-${gz}`;

    // Place vehicle traffic light at right-hand corner facing each incoming direction
    // Semaforo unrotated (ry=0): pole at 0, arm extends +X, faces -Z (for southbound +Z drivers)
    if (connections.includes('N')) {
      trafficLights.push({
        id: `tl-${gx}-${gz}-N`,
        kind: 'vehicle',
        gx,
        gz,
        x: x - CURB_OFFSET,
        y: Y_SIDEWALK,
        z: z - CURB_OFFSET,
        ry: 0,
        intersectionId: intId,
      });
    }
    if (connections.includes('S')) {
      trafficLights.push({
        id: `tl-${gx}-${gz}-S`,
        kind: 'vehicle',
        gx,
        gz,
        x: x + CURB_OFFSET,
        y: Y_SIDEWALK,
        z: z + CURB_OFFSET,
        ry: Math.PI,
        intersectionId: intId,
      });
    }
    if (connections.includes('W')) {
      trafficLights.push({
        id: `tl-${gx}-${gz}-W`,
        kind: 'vehicle',
        gx,
        gz,
        x: x - CURB_OFFSET,
        y: Y_SIDEWALK,
        z: z + CURB_OFFSET,
        ry: Math.PI / 2,
        intersectionId: intId,
      });
    }
    if (connections.includes('E')) {
      trafficLights.push({
        id: `tl-${gx}-${gz}-E`,
        kind: 'vehicle',
        gx,
        gz,
        x: x + CURB_OFFSET,
        y: Y_SIDEWALK,
        z: z - CURB_OFFSET,
        ry: -Math.PI / 2,
        intersectionId: intId,
      });
    }

    // Pedestrian signals at core downtown/hospital/school/station intersections
    if (gx >= 6 && gx <= 26 && (gz === 7 || gz === 12 || gz === 17)) {
      trafficLights.push({
        id: `pedsig-${gx}-${gz}-1`,
        kind: 'pedestrian',
        gx,
        gz,
        x: x - CURB_OFFSET,
        y: Y_SIDEWALK,
        z: z + CURB_OFFSET - 0.14,
        ry: -Math.PI / 2,
        intersectionId: intId,
      });
      trafficLights.push({
        id: `pedsig-${gx}-${gz}-2`,
        kind: 'pedestrian',
        gx,
        gz,
        x: x + CURB_OFFSET,
        y: Y_SIDEWALK,
        z: z - CURB_OFFSET + 0.14,
        ry: Math.PI / 2,
        intersectionId: intId,
      });
    }
  }

  // Stop signs at unsignalized secondary junctions
  const stopSigns: Array<{ gx: number; gz: number; dx: number; dz: number; ry: number }> = [
    { gx: 1, gz: 9, dx: CURB_OFFSET, dz: -CURB_OFFSET, ry: -Math.PI / 2 },
    { gx: 21, gz: 5, dx: CURB_OFFSET, dz: -CURB_OFFSET, ry: -Math.PI / 2 },
    { gx: 26, gz: 5, dx: -CURB_OFFSET, dz: CURB_OFFSET, ry: Math.PI / 2 },
    { gx: 11, gz: 1, dx: -CURB_OFFSET, dz: CURB_OFFSET, ry: Math.PI / 2 },
    { gx: 21, gz: 1, dx: CURB_OFFSET, dz: -CURB_OFFSET, ry: -Math.PI / 2 },
    { gx: 6, gz: 27, dx: -CURB_OFFSET, dz: -CURB_OFFSET, ry: 0 },
    { gx: 26, gz: 27, dx: CURB_OFFSET, dz: -CURB_OFFSET, ry: 0 },
  ];
  stopSigns.forEach((s, idx) => {
    furniture.push({
      id: `stop-${idx}`,
      model: 'mobiliario/placa_pare',
      x: gridToWorldX(s.gx) + s.dx,
      y: Y_SIDEWALK,
      z: gridToWorldZ(s.gz) + s.dz,
      ry: s.ry,
      category: 'furniture',
    });
  });

  // Streetlights along main avenues (skipped under viaduct gz=3 to avoid clipping!)
  for (let gx = 2; gx <= 29; gx += 3) {
    if ((BRIDGE_COLS as readonly number[]).includes(gx) || gx === 11 || gx === 21) continue;
    for (const gz of [7, 12, 17, 22]) {
      const solar = gz === 17 || gz === 22;
      furniture.push({
        id: `light-${gx}-${gz}`,
        model: solar ? 'mobiliario/poste_solar' : 'mobiliario/poste_luz',
        x: gridToWorldX(gx),
        y: Y_SIDEWALK,
        z: gridToWorldZ(gz) + (gz === 17 ? -CURB_OFFSET : CURB_OFFSET),
        ry: gz === 17 ? 0 : Math.PI,
        category: 'furniture',
      });
    }
  }
  for (let gz = 8; gz <= 25; gz += 3) {
    if (gz === 12 || gz === 14 || gz === 17 || gz === 19 || gz === 20 || gz === 22) continue;
    for (const gx of [6, 16, 26]) {
      furniture.push({
        id: `light-ns-${gx}-${gz}`,
        model: 'mobiliario/poste_luz',
        x: gridToWorldX(gx) + CURB_OFFSET,
        y: Y_SIDEWALK,
        z: gridToWorldZ(gz),
        ry: -Math.PI / 2,
        category: 'furniture',
      });
    }
  }

  // Bus Stops (ponto_onibus) at key transit corridors (School, Downtown, Station, Hospital, Park, Residential)
  const busStops: Array<{ gx: number; gz: number; dx: number; dz: number; ry: number }> = [
    { gx: 9, gz: 7, dx: 0, dz: CURB_OFFSET + 0.04, ry: Math.PI }, // School / Green Roof
    { gx: 13, gz: 12, dx: 0, dz: CURB_OFFSET + 0.04, ry: Math.PI }, // Central Station North Entrance
    { gx: 19, gz: 12, dx: 0, dz: -CURB_OFFSET - 0.04, ry: 0 }, // Downtown Galleria
    { gx: 23, gz: 7, dx: 0, dz: CURB_OFFSET + 0.04, ry: Math.PI }, // Hospital Entrance
    { gx: 4, gz: 12, dx: 0, dz: -CURB_OFFSET - 0.04, ry: 0 }, // West Residential
    { gx: 18, gz: 22, dx: 0, dz: CURB_OFFSET + 0.04, ry: Math.PI }, // Central Tourist Park
    { gx: 6, gz: 15, dx: -CURB_OFFSET - 0.04, dz: 0, ry: Math.PI / 2 }, // West Blvd Transit
  ];
  busStops.forEach((b, idx) => {
    furniture.push({
      id: `busstop-${idx}`,
      model: 'mobiliario/ponto_onibus',
      x: gridToWorldX(b.gx) + b.dx,
      y: Y_SIDEWALK,
      z: gridToWorldZ(b.gz) + b.dz,
      ry: b.ry,
      category: 'furniture',
    });
  });

  // Hydrants, trash bins, recycling bins, bike racks, phone booths, planters, benches
  const extraProps: Array<{ model: string; gx: number; gz: number; dx: number; dz: number; ry: number }> = [
    { model: 'mobiliario/hidrante', gx: 23, gz: 12, dx: -0.5, dz: -CURB_OFFSET, ry: 0 }, // near Fire Station
    { model: 'mobiliario/hidrante', gx: 22, gz: 7, dx: 0.6, dz: CURB_OFFSET, ry: 0 }, // near Hospital
    { model: 'mobiliario/hidrante', gx: 12, gz: 7, dx: 0.4, dz: CURB_OFFSET, ry: 0 }, // near Mall
    { model: 'mobiliario/hidrante', gx: 3, gz: 12, dx: 0.4, dz: -CURB_OFFSET, ry: 0 },
    { model: 'mobiliario/bicicletario', gx: 5, gz: 7, dx: 0.2, dz: -CURB_OFFSET, ry: Math.PI }, // University
    { model: 'mobiliario/bicicletario', gx: 7, gz: 7, dx: 0.2, dz: CURB_OFFSET, ry: 0 }, // School
    { model: 'mobiliario/bicicletario', gx: 14, gz: 12, dx: 0.5, dz: CURB_OFFSET, ry: 0 }, // Railway Station
    { model: 'mobiliario/bicicletario', gx: 19, gz: 22, dx: -0.4, dz: CURB_OFFSET, ry: 0 }, // Tourist Park
    { model: 'mobiliario/orelhao', gx: 15, gz: 12, dx: 0.3, dz: -CURB_OFFSET, ry: 0 },
    { model: 'mobiliario/orelhao', gx: 12, gz: 12, dx: -0.4, dz: CURB_OFFSET, ry: Math.PI },
    { model: 'mobiliario/lixeira_seletiva', gx: 13, gz: 7, dx: -0.3, dz: -CURB_OFFSET, ry: 0 },
    { model: 'mobiliario/lixeira_seletiva', gx: 14, gz: 12, dx: -0.3, dz: CURB_OFFSET, ry: Math.PI },
    { model: 'mobiliario/lixeira_seletiva', gx: 17, gz: 22, dx: 0.4, dz: CURB_OFFSET, ry: Math.PI },
    { model: 'mobiliario/lixeira', gx: 8, gz: 7, dx: -0.6, dz: CURB_OFFSET, ry: 0 },
    { model: 'mobiliario/lixeira', gx: 19, gz: 7, dx: 0.5, dz: CURB_OFFSET, ry: 0 },
    { model: 'mobiliario/lixeira', gx: 23, gz: 7, dx: -0.5, dz: CURB_OFFSET, ry: 0 },
    { model: 'mobiliario/vaso_planta', gx: 12, gz: 6, dx: -0.7, dz: 0.7, ry: 0 },
    { model: 'mobiliario/vaso_planta', gx: 14, gz: 6, dx: 0.7, dz: 0.7, ry: 0 },
    { model: 'mobiliario/vaso_planta', gx: 18, gz: 9, dx: 0.7, dz: -0.7, ry: 0 },
    { model: 'mobiliario/bebedouro', gx: 13, gz: 16, dx: -0.5, dz: 0.5, ry: 0 },
    { model: 'mobiliario/banco_praca', gx: 13, gz: 6, dx: 0, dz: 0.4, ry: 0 },
    { model: 'mobiliario/banco_praca', gx: 13, gz: 16, dx: 0.3, dz: -0.3, ry: Math.PI },
  ];
  extraProps.forEach((p, idx) => {
    furniture.push({
      id: `prop-${idx}`,
      model: p.model,
      x: gridToWorldX(p.gx) + p.dx,
      y: Y_SIDEWALK,
      z: gridToWorldZ(p.gz) + p.dz,
      ry: p.ry,
      category: 'furniture',
    });
  });

  // =========================================================================
  // 10. VEHICLES (right-hand traffic on road lanes, parking lots & emergency bays)
  // Unrotated vehicle faces -Z (N). Ry: N=0, S=Math.PI, W=Math.PI/2, E=-Math.PI/2
  // Right-hand lane offsets:
  //   Heading N (-Z): x + LANE_OFFSET
  //   Heading S (+Z): x - LANE_OFFSET
  //   Heading E (+X): z + LANE_OFFSET
  //   Heading W (-X): z - LANE_OFFSET
  // =========================================================================
  const vehicles: VehiclePlacement[] = [];
  let vId = 1;

  const addLaneVehicle = (
    kind: VehiclePlacement['kind'],
    gx: number,
    gz: number,
    dir: 'N' | 'S' | 'E' | 'W',
    alongOffset = 0,
    tag = 'lane',
    elevated = false
  ) => {
    const cx = gridToWorldX(gx);
    const cz = gridToWorldZ(gz);
    const y = elevated ? Y_VIADUCT_SURFACE : Y_ASPHALT;

    let x = cx;
    let z = cz;
    let ry = 0;

    if (dir === 'N') {
      x += LANE_OFFSET;
      z += alongOffset;
      ry = 0;
    } else if (dir === 'S') {
      x -= LANE_OFFSET;
      z += alongOffset;
      ry = Math.PI;
    } else if (dir === 'E') {
      z += LANE_OFFSET;
      x += alongOffset;
      ry = -Math.PI / 2;
    } else {
      z -= LANE_OFFSET;
      x += alongOffset;
      ry = Math.PI / 2;
    }

    vehicles.push({
      id: `veh-${vId++}`,
      kind,
      x,
      y,
      z,
      ry,
      locationTag: tag,
    });
  };

  // --- Road Lane Vehicles across Arterials, Bridges, Crosswalks & Viaduct ---
  // North Ave (gz = 7)
  addLaneVehicle('onibus', 9, 7, 'E', 0.1, 'school-bus-stop');
  addLaneVehicle('carro', 12, 7, 'E', -0.2, 'north-ave');
  addLaneVehicle('taxi', 15, 7, 'E', -0.35, 'intersection-wait');
  addLaneVehicle('carro_eletrico', 18, 7, 'W', 0.2, 'north-ave');
  addLaneVehicle('ambulancia', 22, 7, 'W', 0.1, 'hospital-approach');
  addLaneVehicle('carro', 25, 7, 'W', -0.2, 'north-ave');
  addLaneVehicle('caminhao', 28, 7, 'E', 0, 'industrial-corridor');

  // Midtown / Station Blvd (gz = 12)
  addLaneVehicle('carro', 4, 12, 'E', 0, 'west-residential');
  addLaneVehicle('onibus', 13, 12, 'E', 0.1, 'station-bus-stop');
  addLaneVehicle('taxi', 14, 12, 'E', -0.2, 'station-taxi-queue');
  addLaneVehicle('taxi', 15, 12, 'W', 0.3, 'station-taxi-queue');
  addLaneVehicle('onibus', 19, 12, 'W', 0, 'downtown-bus-stop');
  addLaneVehicle('policia', 22, 12, 'W', -0.1, 'police-station-front');
  addLaneVehicle('caminhao_bombeiros', 23, 12, 'E', 0.15, 'fire-station-front');
  addLaneVehicle('caminhao_lixo', 28, 12, 'W', 0, 'industrial-east');

  // Riverside Parkway (gz = 17)
  addLaneVehicle('carro_eletrico', 3, 17, 'E', 0.2, 'riverside');
  addLaneVehicle('carro', 9, 17, 'W', 0, 'riverside');
  addLaneVehicle('taxi', 14, 17, 'E', -0.1, 'station-south');
  addLaneVehicle('caminhao_pipa', 20, 17, 'W', 0.1, 'riverside');
  addLaneVehicle('caminhao', 28, 17, 'W', 0.2, 'port-approach');

  // Bridges (gz = 19, 20 at gx = 6, 16, 26)
  addLaneVehicle('carro', 6, 19, 'S', 0, 'west-bridge');
  addLaneVehicle('onibus', 6, 20, 'N', 0, 'west-bridge');
  addLaneVehicle('ambulancia', 16, 19, 'S', 0.2, 'central-bridge');
  addLaneVehicle('carro_eletrico', 16, 20, 'N', -0.2, 'central-bridge');
  addLaneVehicle('taxi', 16, 19, 'N', 0.1, 'central-bridge');
  addLaneVehicle('caminhao', 26, 19, 'S', 0, 'east-bridge');
  addLaneVehicle('caminhao_pipa', 26, 20, 'N', 0, 'east-bridge');

  // North-South Avenues
  addLaneVehicle('carro', 6, 10, 'S', 0, 'west-blvd');
  addLaneVehicle('onibus', 6, 15, 'N', 0, 'west-blvd-stop');
  addLaneVehicle('carro_eletrico', 11, 6, 'S', 0, 'univ-ave');
  addLaneVehicle('taxi', 11, 10, 'N', 0.2, 'univ-ave');
  addLaneVehicle('policia', 16, 6, 'S', 0, 'downtown-patrol');
  addLaneVehicle('carro', 16, 9, 'N', 0.1, 'grand-ave');
  addLaneVehicle('taxi', 16, 11, 'S', -0.2, 'grand-ave');
  addLaneVehicle('onibus', 16, 15, 'N', 0, 'grand-ave');
  addLaneVehicle('ambulancia', 21, 9, 'S', 0.1, 'hospital-ave');
  addLaneVehicle('policia', 21, 11, 'N', -0.1, 'hospital-ave');
  addLaneVehicle('caminhao_bombeiros', 26, 9, 'S', 0, 'east-blvd');
  addLaneVehicle('caminhao', 26, 15, 'N', 0, 'east-blvd');

  // South Bank Roads (gz = 22, 27)
  addLaneVehicle('onibus', 18, 22, 'E', 0, 'park-bus-stop');
  addLaneVehicle('carro_eletrico', 12, 22, 'W', 0.2, 'eco-road');
  addLaneVehicle('caminhao_lixo', 22, 22, 'E', -0.1, 'eco-road');
  addLaneVehicle('carro', 8, 27, 'E', 0, 'south-perimeter');
  addLaneVehicle('caminhao', 24, 27, 'W', 0, 'south-perimeter');

  // Elevated Viaduct Overpass (gz = 3, y = Y_VIADUCT_SURFACE)
  addLaneVehicle('carro', 10, VIADUCT_ROW, 'E', 0, 'viaduct-eastbound', true);
  addLaneVehicle('caminhao', 14, VIADUCT_ROW, 'E', 0.2, 'viaduct-eastbound', true);
  addLaneVehicle('carro_eletrico', 19, VIADUCT_ROW, 'E', -0.2, 'viaduct-eastbound', true);
  addLaneVehicle('taxi', 22, VIADUCT_ROW, 'W', 0, 'viaduct-westbound', true);
  addLaneVehicle('onibus', 17, VIADUCT_ROW, 'W', 0.1, 'viaduct-westbound', true);
  addLaneVehicle('carro', 12, VIADUCT_ROW, 'W', -0.2, 'viaduct-westbound', true);

  // Cul-de-sac West Residential (gz = 9, gx = 2..4)
  addLaneVehicle('carro', 3, 9, 'E', 0, 'residential-street');

  // --- Parked Vehicles in Parking Lots (estacionamento) ---
  // Note: estacionamento unrotated (ry=0) opens -Z (N) with bays along top (+Z) and bottom (-Z)
  const addParkedInLot = (
    kind: VehiclePlacement['kind'],
    gx: number,
    gz: number,
    lotRy: number,
    localX: number,
    localZ: number,
    facingOut: boolean,
    tag: string
  ) => {
    const cx = gridToWorldX(gx);
    const cz = gridToWorldZ(gz);
    const cos = Math.cos(lotRy);
    const sin = Math.sin(lotRy);
    const wx = cx + localX * cos + localZ * sin;
    const wz = cz - localX * sin + localZ * cos;
    vehicles.push({
      id: `veh-${vId++}`,
      kind,
      x: wx,
      y: Y_ASPHALT,
      z: wz,
      ry: lotRy + (facingOut ? 0 : Math.PI),
      locationTag: tag,
    });
  };

  // Hospital Ambulance & Staff Parking (25, 8, ry = N = 0)
  addParkedInLot('ambulancia', 25, 8, N, -0.45, 0.35, true, 'hospital-parking-ambulance');
  addParkedInLot('ambulancia', 25, 8, N, 0.18, 0.35, true, 'hospital-parking-ambulance');
  addParkedInLot('carro_eletrico', 25, 8, N, -0.15, -0.5, false, 'hospital-parking');

  // Police & Fire Support Parking (24, 11, ry = S = Math.PI)
  addParkedInLot('policia', 24, 11, S, -0.45, 0.35, true, 'police-parking');
  addParkedInLot('policia', 24, 11, S, 0.18, 0.35, true, 'police-parking');
  addParkedInLot('carro', 24, 11, S, 0.45, -0.5, false, 'emergency-parking');

  // Railway Station Parking Lots (10, 13 ry=N; 12, 16 ry=S; 15, 16 ry=S)
  addParkedInLot('taxi', 10, 13, N, -0.45, 0.35, true, 'station-parking');
  addParkedInLot('carro', 10, 13, N, 0.18, 0.35, true, 'station-parking');
  addParkedInLot('carro_eletrico', 12, 16, S, -0.15, 0.35, true, 'station-south-parking');
  addParkedInLot('taxi', 15, 16, S, 0.18, 0.35, true, 'station-south-parking');

  // University & School Parking (5, 6 ry=E; 7, 10 ry=W)
  addParkedInLot('carro_eletrico', 5, 6, E, -0.15, 0.35, true, 'university-parking');
  addParkedInLot('carro', 5, 6, E, 0.45, 0.35, true, 'university-parking');
  addParkedInLot('carro', 7, 10, W, -0.45, 0.35, true, 'school-parking');

  // Commercial & Downtown Parking (15, 9 ry=E; 20, 9 ry=E)
  addParkedInLot('carro', 15, 9, E, -0.15, 0.35, true, 'downtown-parking');
  addParkedInLot('taxi', 15, 9, E, 0.45, -0.5, false, 'downtown-parking');
  addParkedInLot('carro_eletrico', 20, 9, E, 0.18, 0.35, true, 'commercial-parking');

  // Industrial Parking (27, 10 ry=W)
  addParkedInLot('caminhao', 27, 10, W, -0.15, 0.35, true, 'industrial-parking');

  // Bicycles near University, School, Railway Station & Parks
  const bikes: Array<{ gx: number; gz: number; dx: number; dz: number; ry: number }> = [
    { gx: 5, gz: 7, dx: 0.45, dz: -CURB_OFFSET, ry: 0.4 },
    { gx: 7, gz: 7, dx: 0.45, dz: CURB_OFFSET, ry: -0.3 },
    { gx: 14, gz: 12, dx: 0.72, dz: CURB_OFFSET, ry: 0.2 },
    { gx: 19, gz: 22, dx: -0.65, dz: CURB_OFFSET, ry: 0.8 },
    { gx: 13, gz: 6, dx: -0.5, dz: 0.3, ry: 1.1 },
  ];
  bikes.forEach((b) => {
    vehicles.push({
      id: `veh-${vId++}`,
      kind: 'bicicleta',
      x: gridToWorldX(b.gx) + b.dx,
      y: Y_SIDEWALK,
      z: gridToWorldZ(b.gz) + b.dz,
      ry: b.ry,
      locationTag: 'bike-rack',
    });
  });

  // =========================================================================
  // 11. PEDESTRIANS (~96 intact low-poly people across sidewalks, parks, crossings, station)
  // =========================================================================
  const pedestrians: PedestrianPlacement[] = [];
  let pId = 1;
  const addPed = (gx: number, gz: number, dx: number, dz: number, y: number, ry: number, zone: string) => {
    pedestrians.push({
      id: `ped-${pId}`,
      variant: (pId - 1) % 8,
      x: gridToWorldX(gx) + dx,
      y,
      z: gridToWorldZ(gz) + dz,
      ry,
      zone,
    });
    pId++;
  };

  // School & University area (gx 5..9, gz 5..7)
  addPed(8, 7, -0.15, 0, Y_ASPHALT, 0, 'school-crosswalk');
  addPed(8, 7, 0.15, 0.2, Y_ASPHALT, Math.PI, 'school-crosswalk');
  addPed(8, 7, -0.35, CURB_OFFSET, Y_SIDEWALK, 0.4, 'school-entrance');
  addPed(9, 7, -0.2, CURB_OFFSET, Y_SIDEWALK, -0.2, 'school-busstop');
  addPed(9, 7, 0.25, CURB_OFFSET + 0.05, Y_SIDEWALK, Math.PI, 'school-busstop');
  addPed(5, 5, -0.3, 0.25, Y_SIDEWALK, 0.8, 'university-plaza');
  addPed(5, 5, 0.2, -0.3, Y_SIDEWALK, -1.2, 'university-plaza');
  addPed(6, 5, -CURB_OFFSET, 0.2, Y_SIDEWALK, 0, 'university-sidewalk');

  // Downtown & Civic Plaza (gx 12..19, gz 6..12)
  addPed(12, 6, -0.42, 0.04, Y_SIDEWALK, 0.6, 'civic-plaza');
  addPed(12, 6, 0.42, -0.04, Y_SIDEWALK, -0.8, 'civic-plaza');
  addPed(13, 6, -0.1, -0.25, Y_SIDEWALK, 1.5, 'civic-plaza');
  addPed(14, 6, 0.04, 0.45, Y_SIDEWALK, 2.2, 'civic-plaza');
  addPed(14, 7, 0.08, -0.15, Y_ASPHALT, Math.PI, 'downtown-crosswalk');
  addPed(14, 7, -0.12, 0.15, Y_ASPHALT, 0, 'downtown-crosswalk');
  addPed(18, 7, 0.05, 0.1, Y_ASPHALT, 0, 'museum-crosswalk');
  addPed(14, 9, -0.45, 0.02, Y_SIDEWALK, 0.3, 'mall-plaza');
  addPed(14, 9, 0.04, 0.45, Y_SIDEWALK, -1.4, 'mall-plaza');
  addPed(18, 9, -0.42, 0.02, Y_SIDEWALK, 0.9, 'galleria-plaza');
  addPed(18, 9, 0.04, -0.42, Y_SIDEWALK, -0.5, 'galleria-plaza');
  addPed(19, 12, -0.15, -CURB_OFFSET, Y_SIDEWALK, 0.1, 'commercial-busstop');
  addPed(19, 12, 0.22, -CURB_OFFSET, Y_SIDEWALK, 3.0, 'commercial-busstop');
  addPed(16, 9, CURB_OFFSET, 0.1, Y_SIDEWALK, 0, 'grand-ave-sidewalk');
  addPed(16, 9, -CURB_OFFSET, -0.15, Y_SIDEWALK, Math.PI, 'grand-ave-sidewalk');

  // Railway Station Concourse, Platforms & Crosswalks (gx 12..15, gz 12..16)
  addPed(13, 12, 0.12, 0.08, Y_ASPHALT, Math.PI, 'station-crosswalk');
  addPed(13, 12, -0.14, -0.15, Y_ASPHALT, 0, 'station-crosswalk');
  addPed(13, 12, -0.2, CURB_OFFSET, Y_SIDEWALK, 0, 'station-busstop');
  addPed(13, 12, 0.18, CURB_OFFSET, Y_SIDEWALK, -0.4, 'station-busstop');
  // Passengers on raised North & South station platforms (y = 0.16)
  for (const px of [-2.4, -1.1, 0.2, 1.4, 2.6]) {
    const baseGx = 13.5;
    pedestrians.push({
      id: `ped-${pId}`,
      variant: (pId - 1) % 8,
      x: gridToWorldX(baseGx) + px,
      y: 0.16,
      z: gridToWorldZ(RAIL_ROW) - 0.85,
      ry: Math.PI,
      zone: 'station-platform-north',
    });
    pId++;
    pedestrians.push({
      id: `ped-${pId}`,
      variant: (pId - 1) % 8,
      x: gridToWorldX(baseGx) + px * 0.9,
      y: 0.16,
      z: gridToWorldZ(15) - 0.3,
      ry: 0,
      zone: 'station-platform-south',
    });
    pId++;
  }
  addPed(13, 16, -0.45, 0.02, Y_SIDEWALK, 0.4, 'station-south-plaza');
  addPed(13, 16, 0.45, -0.02, Y_SIDEWALK, -2.0, 'station-south-plaza');

  // Hospital & Emergency District (gx 21..24, gz 7..12)
  addPed(23, 7, 0.05, 0.15, Y_ASPHALT, 0, 'hospital-crosswalk');
  addPed(23, 7, -0.25, CURB_OFFSET, Y_SIDEWALK, 0.2, 'hospital-entrance');
  addPed(23, 7, 0.2, CURB_OFFSET, Y_SIDEWALK, -0.5, 'hospital-busstop');
  addPed(24, 9, -0.42, 0.02, Y_SIDEWALK, 0.9, 'hospital-courtyard');
  addPed(24, 9, 0.02, -0.42, Y_SIDEWALK, -1.1, 'hospital-courtyard');
  addPed(21, 9, CURB_OFFSET, 0.1, Y_SIDEWALK, -Math.PI / 2, 'hospital-ave-sidewalk');

  // Parks, Pocket Plazas & Riverside Promenade (gz 16..26)
  addPed(4, 17, 0.08, -0.1, Y_ASPHALT, Math.PI, 'riverside-crosswalk');
  addPed(14, 17, -0.1, 0.12, Y_ASPHALT, 0, 'riverside-crosswalk');
  addPed(19, 17, 0.1, 0.05, Y_ASPHALT, 0, 'riverside-crosswalk');
  addPed(4, 16, -0.42, 0.02, Y_SIDEWALK, 1.0, 'west-pocket-park');
  addPed(9, 16, 0.42, -0.02, Y_SIDEWALK, -0.4, 'midwest-park');
  addPed(18, 16, -0.42, -0.02, Y_SIDEWALK, 0.7, 'east-plaza');
  addPed(23, 16, 0.42, 0.02, Y_SIDEWALK, -1.5, 'east-res-plaza');
  addPed(8, 26, -0.42, 0.02, Y_SIDEWALK, 0.2, 'south-plaza');
  addPed(18, 22, -0.25, CURB_OFFSET, Y_SIDEWALK, 0, 'tourist-park-busstop');
  addPed(18, 22, 0.15, CURB_OFFSET, Y_SIDEWALK, Math.PI, 'tourist-park-busstop');
  addPed(16, 23, 0.12, -0.1, Y_ASPHALT, 0, 'south-park-crosswalk');
  addPed(16, 23, -CURB_OFFSET, 0.25, Y_SIDEWALK, 0.4, 'south-park-entrance');
  addPed(16, 23, CURB_OFFSET, -0.2, Y_SIDEWALK, -0.6, 'south-park-entrance');
  addPed(3, 11, 0.42, 0.02, Y_SIDEWALK, 1.2, 'west-res-plaza');
  addPed(3, 11, -0.02, -0.42, Y_SIDEWALK, -0.7, 'west-res-plaza');

  // =========================================================================
  // 12. CAMERA PRESETS FOR EXPLORING DISTRICTS & LANDMARKS
  // =========================================================================
  const cameraPresets: CameraPreset[] = [
    {
      id: 'overview',
      label: 'City Overview',
      subtitle: 'Full metropolitan aerial showcase',
      position: [-34, 28, 36],
      target: [0, 0.5, -2],
    },
    {
      id: 'downtown',
      label: 'Downtown',
      subtitle: 'City Hall, Museum, Financial Core & Viaduct',
      position: [-14, 13, 12],
      target: [0, 1.0, -10],
    },
    {
      id: 'railway',
      label: 'Railway Hub',
      subtitle: 'Grand Central Station, Platforms & Grade Crossings',
      position: [-14, 9.5, 13],
      target: [-4, 0.6, 1],
    },
    {
      id: 'hospital',
      label: 'Hospital & Emergency',
      subtitle: 'General Hospital, Police HQ & Fire Station',
      position: [26, 11, 10],
      target: [15, 0.8, -7],
    },
    {
      id: 'education',
      label: 'School & Campus',
      subtitle: 'Mobius University, Library & Public School',
      position: [-26, 11.5, 8],
      target: [-16, 0.8, -11],
    },
    {
      id: 'commercial',
      label: 'Commercial',
      subtitle: 'Central Mall, Galleria Plaza & High-Density Retail',
      position: [12, 10.5, 11],
      target: [2, 0.8, -6],
    },
    {
      id: 'residential',
      label: 'Residential',
      subtitle: 'Suburban Cul-de-sac & Riverside Apartments',
      position: [-30, 9.5, 12],
      target: [-21, 0.5, -4],
    },
    {
      id: 'industrial',
      label: 'Industrial & Port',
      subtitle: 'River Container Port, Rail Freight & Factories',
      position: [34, 13, 21],
      target: [24, 0.8, 3],
    },
    {
      id: 'parks',
      label: 'Parks & River',
      subtitle: 'Central Tourist Park, Linear Park & Concrete Bridges',
      position: [-6, 12, 31],
      target: [4, 0.5, 17],
    },
    {
      id: 'eco',
      label: 'Eco & Energy',
      subtitle: 'Solar Farm, Wind Turbines, Water Treatment & Tidal Dam',
      position: [14, 13, 34],
      target: [10, 0.8, 21],
    },
  ];

  // Validation checks
  if (buildings.length < 80) {
    errors.push(`Expected >= 80 buildings, got ${buildings.length}`);
  }

  return {
    roadNetwork,
    buildings,
    terrainProps,
    furniture,
    vehicles,
    pedestrians,
    trafficLights,
    cameraPresets,
    validation: {
      valid: errors.length === 0,
      buildingCount: buildings.length,
      vehicleCount: vehicles.length,
      pedestrianCount: pedestrians.length,
      trafficLightCount: trafficLights.length,
      roadTileCount: roadNetwork.tiles.filter((t) => t.category === 'road').length,
      errors,
    },
  };
}
