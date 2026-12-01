import { useEffect, useRef } from 'react';
import { MobiusScene, type LightingMode } from '../city/MobiusScene';
import type { CameraPreset } from '../city/types';

interface MobiusCanvasProps {
  lightingMode: LightingMode;
  onSceneReady: (scene: MobiusScene) => void;
  onLoadProgress: (loaded: number, total: number) => void;
  onLoadError: (message: string) => void;
}

export function MobiusCanvas({
  lightingMode,
  onSceneReady,
  onLoadProgress,
  onLoadError,
}: MobiusCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<MobiusScene | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new MobiusScene(host);
    sceneRef.current = scene;

    scene
      .loadAndBuild(onLoadProgress)
      .then(() => {
        onSceneReady(scene);
      })
      .catch((err: unknown) => {
        onLoadError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
    // Run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneRef.current?.setLightingMode(lightingMode);
  }, [lightingMode]);

  return <div ref={hostRef} className="mobius-canvas-host" />;
}

export type { CameraPreset };
