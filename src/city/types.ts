export type TileKind =
  | 'asphalt'
  | 'crosswalk'
  | 'bridge'
  | 'river'
  | 'bank_n'
  | 'bank_s'
  | 'viaduct_ground'
  | 'rail_crossing'
  | 'grass';

export type Direction = 'N' | 'S' | 'E' | 'W';

export type DistrictId =
  | 'overview'
  | 'downtown'
  | 'hospital'
  | 'railway'
  | 'education'
  | 'commercial'
  | 'residential'
  | 'industrial'
  | 'parks'
  | 'eco';

export interface PlacedModel {
  id: string;
  model: string; // relative to /models/ without .glb, e.g. 'publicos/hospital'
  x: number;
  y: number;
  z: number;
  ry: number; // rotation around Y in radians
  scale?: number;
  category?: string;
}

export interface BuildingPlacement extends PlacedModel {
  gx: number;
  gz: number;
  size: number; // N x N lots
  district: DistrictId;
  label?: string;
}

export interface VehiclePlacement {
  id: string;
  kind:
    | 'carro'
    | 'carro_eletrico'
    | 'taxi'
    | 'onibus'
    | 'caminhao'
    | 'caminhao_lixo'
    | 'caminhao_pipa'
    | 'ambulancia'
    | 'caminhao_bombeiros'
    | 'bicicleta'
    | 'policia';
  x: number;
  y: number;
  z: number;
  ry: number; // 0 faces -Z
  locationTag: string;
}

export interface PedestrianPlacement {
  id: string;
  variant: number; // 0..7
  x: number;
  y: number;
  z: number;
  ry: number;
  zone: string;
}

export interface TrafficLightPlacement {
  id: string;
  kind: 'vehicle' | 'pedestrian';
  gx: number;
  gz: number;
  x: number;
  y: number;
  z: number;
  ry: number;
  intersectionId: string;
}

export interface CameraPreset {
  id: DistrictId;
  label: string;
  subtitle: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface CityValidationReport {
  valid: boolean;
  buildingCount: number;
  vehicleCount: number;
  pedestrianCount: number;
  trafficLightCount: number;
  roadTileCount: number;
  errors: string[];
}
