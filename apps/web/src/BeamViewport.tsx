import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  calculateBeamDisplacementAtX,
  calculateBendingMomentAtX,
  type BeamParams,
  type ExperimentType,
  type SimulationResult,
} from './beam';
import type { FemSimulationResult } from './fem';

const SUPPORT_WIDTH = 0.28;
const BEAM_SEGMENTS = 32;

type BeamViewportProps = {
  params: BeamParams;
  result: SimulationResult | null;
  femResult: FemSimulationResult | null;
  experimentType: ExperimentType;
  visualScale: number;
  showReferenceBeam: boolean;
  showFemNodes: boolean;
  showStressHeatmap: boolean;
  resetViewSignal: number;
};

type SceneObjects = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  supportGroup: THREE.Group;
  referenceGroup: THREE.Group;
  beamGroup: THREE.Group;
  loadGroup: THREE.Group;
  femNodesGroup: THREE.Group;
};

function disposeGroup(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  while (group.children.length > 0) {
    const child = group.children[0];
    child.traverse((obj) => {
      if (obj instanceof THREE.ArrowHelper) {
        obj.dispose();
        return;
      }
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
        if (obj.geometry instanceof THREE.BufferGeometry) {
          geometries.add(obj.geometry);
        }
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => materials.add(m));
        } else if (obj.material instanceof THREE.Material) {
          materials.add(obj.material);
        }
      }
    });
    group.remove(child);
  }

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
}

/**
 * Map normalized stress ratio [0, 1] to a clean engineering blue-cyan-yellow-red color.
 */
function stressRatioToColor(ratio: number): THREE.Color {
  const t = Math.min(Math.max(ratio, 0), 1);
  // Hue from 0.62 (blue) down to 0.0 (red)
  const color = new THREE.Color();
  color.setHSL((1 - t) * 0.62, 0.85, 0.5);
  return color;
}

function frameCamera(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  beamLength: number,
  beamHeight: number,
  minBeamY: number,
  maxBeamY: number,
  arrowLength: number,
  hasLoad: boolean
): void {
  const minX = -SUPPORT_WIDTH - 0.15;
  const maxX = beamLength + 0.25;
  const halfHeight = beamHeight / 2;
  const extraArrow = hasLoad ? arrowLength + halfHeight : halfHeight;
  const minY = Math.min(-0.4, minBeamY - extraArrow);
  const maxY = Math.max(0.4, maxBeamY + extraArrow);

  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const aspect = Math.max(camera.aspect, 0.5);
  const fitHeightDist = (spanY * 1.25) / (2 * Math.tan(vFov / 2));
  const fitWidthDist = (spanX * 1.25) / (2 * Math.tan(vFov / 2) * aspect);
  const distance = Math.max(fitHeightDist, fitWidthDist, 1.5);

  camera.position.set(centerX, centerY + spanY * 0.1, distance);
  controls.target.set(centerX, centerY, 0);
  controls.update();
}

export function BeamViewport({
  params,
  result,
  femResult,
  experimentType,
  visualScale,
  showReferenceBeam,
  showFemNodes,
  showStressHeatmap,
  resetViewSignal,
}: BeamViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SceneObjects | null>(null);
  const lastFramedExperimentRef = useRef<string | null>(null);
  const lastResetSignalRef = useRef<number>(resetViewSignal);
  const frameBoundsRef = useRef({
    length: params.length,
    height: params.height,
    minBeamY: 0,
    maxBeamY: 0,
    arrowLength: Math.max(0.45, params.length * 0.3),
    hasLoad: params.load !== 0,
  });

  // Initialize Three.js scene and OrbitControls once on mount
  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl || sceneRef.current) return;

    const initialWidth = Math.max(mountEl.clientWidth, 1);
    const initialHeight = Math.max(mountEl.clientHeight, 360);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef2ff');

    const camera = new THREE.PerspectiveCamera(35, initialWidth / initialHeight, 0.05, 1000);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(initialWidth, initialHeight);
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.5;
    controls.maxDistance = 120;

    // Subtle lighting
    const ambient = new THREE.AmbientLight(0xffffff, 1.15);
    scene.add(ambient);

    const directional = new THREE.DirectionalLight(0xffffff, 1.15);
    directional.position.set(3, 5, 4);
    scene.add(directional);

    const experimentRoot = new THREE.Group();
    experimentRoot.name = 'experimentRoot';
    scene.add(experimentRoot);

    const supportGroup = new THREE.Group();
    supportGroup.name = 'supportGroup';
    experimentRoot.add(supportGroup);

    const referenceGroup = new THREE.Group();
    referenceGroup.name = 'referenceGroup';
    experimentRoot.add(referenceGroup);

    const beamGroup = new THREE.Group();
    beamGroup.name = 'beamGroup';
    experimentRoot.add(beamGroup);

    const loadGroup = new THREE.Group();
    loadGroup.name = 'loadGroup';
    experimentRoot.add(loadGroup);

    const femNodesGroup = new THREE.Group();
    femNodesGroup.name = 'femNodesGroup';
    experimentRoot.add(femNodesGroup);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const observeResize = () => {
      const width = Math.max(mountEl.clientWidth, 1);
      const height = Math.max(mountEl.clientHeight, 360);
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };

    const observer = new ResizeObserver(observeResize);
    observer.observe(mountEl);

    sceneRef.current = {
      scene,
      camera,
      renderer,
      controls,
      supportGroup,
      referenceGroup,
      beamGroup,
      loadGroup,
      femNodesGroup,
    };

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      controls.dispose();
      disposeGroup(supportGroup);
      disposeGroup(referenceGroup);
      disposeGroup(beamGroup);
      disposeGroup(loadGroup);
      disposeGroup(femNodesGroup);
      renderer.dispose();
      if (renderer.domElement.parentNode === mountEl) {
        mountEl.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
    };
  }, []);

  // Update geometry, supports, loads, overlays, and camera framing
  useEffect(() => {
    if (!sceneRef.current || !result) return;

    const { camera, controls, supportGroup, referenceGroup, beamGroup, loadGroup, femNodesGroup } =
      sceneRef.current;

    disposeGroup(supportGroup);
    disposeGroup(referenceGroup);
    disposeGroup(beamGroup);
    disposeGroup(loadGroup);
    disposeGroup(femNodesGroup);

    // 1. Supports matching boundary conditions
    const supportMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.7 });
    if (experimentType === 'cantilever-point' || experimentType === 'cantilever-udl') {
      const supportH = Math.max(0.6, params.height * 2.5);
      const supportD = Math.max(0.5, params.width * 1.5);
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(SUPPORT_WIDTH, supportH, supportD),
        supportMat
      );
      wall.position.set(-SUPPORT_WIDTH / 2, 0, 0);
      supportGroup.add(wall);
    } else {
      const supportH = Math.max(0.24, params.height * 1.8);
      const supportD = Math.max(0.24, params.width * 1.4);
      const coneGeo = new THREE.ConeGeometry(supportH * 0.6, supportH, 4);
      coneGeo.rotateY(Math.PI / 4);

      // Left pinned support touching underside of beam at x = 0
      const pin = new THREE.Mesh(coneGeo, supportMat);
      pin.position.set(0, -params.height / 2 - supportH / 2, 0);
      supportGroup.add(pin);

      // Right roller support touching underside of beam at x = L
      const rollerCone = new THREE.Mesh(coneGeo, supportMat);
      rollerCone.position.set(params.length, -params.height / 2 - supportH / 2, 0);
      supportGroup.add(rollerCone);

      const rollerRadius = supportH * 0.18;
      const rollerGeo = new THREE.CylinderGeometry(rollerRadius, rollerRadius, supportD * 0.9, 12);
      rollerGeo.rotateX(Math.PI / 2);
      const roller = new THREE.Mesh(rollerGeo, supportMat);
      roller.position.set(params.length, -params.height / 2 - supportH - rollerRadius, 0);
      supportGroup.add(roller);
    }

    // 2. Optional undeformed reference wireframe
    if (showReferenceBeam) {
      const refBox = new THREE.BoxGeometry(params.length, params.height, params.width);
      const edges = new THREE.EdgesGeometry(refBox);
      refBox.dispose();
      const lineMat = new THREE.LineBasicMaterial({ color: '#64748b', transparent: true, opacity: 0.55 });
      const refLines = new THREE.LineSegments(edges, lineMat);
      refLines.position.set(params.length / 2, 0, 0);
      referenceGroup.add(refLines);
    }

    // 3. Deflected beam segments (positive analytical displacement is -Y in Three.js)
    const scaledCrit = result.tipDisplacementM * visualScale;
    const defaultBeamMat = new THREE.MeshStandardMaterial({
      color: '#2563eb',
      metalness: 0.2,
      roughness: 0.4,
    });
    const maxAbsMoment = Math.max(result.maxMomentNm, 1e-12);

    let minBeamY = 0;
    let maxBeamY = 0;

    for (let i = 0; i < BEAM_SEGMENTS; i++) {
      const xStart = (i / BEAM_SEGMENTS) * params.length;
      const xEnd = ((i + 1) / BEAM_SEGMENTS) * params.length;
      const xMid = (xStart + xEnd) / 2;

      const yStart = -calculateBeamDisplacementAtX(xStart, params.length, scaledCrit, experimentType);
      const yEnd = -calculateBeamDisplacementAtX(xEnd, params.length, scaledCrit, experimentType);
      minBeamY = Math.min(minBeamY, yStart, yEnd);
      maxBeamY = Math.max(maxBeamY, yStart, yEnd);

      const dx = xEnd - xStart;
      const dy = yEnd - yStart;
      const segLen = Math.hypot(dx, dy);

      let material = defaultBeamMat;
      if (showStressHeatmap) {
        const localMoment = Math.abs(calculateBendingMomentAtX(xMid, params, experimentType));
        const ratio = localMoment / maxAbsMoment;
        material = new THREE.MeshStandardMaterial({
          color: stressRatioToColor(ratio),
          metalness: 0.15,
          roughness: 0.45,
        });
      }

      const segGeo = new THREE.BoxGeometry(segLen, params.height, params.width);
      const segment = new THREE.Mesh(segGeo, material);
      segment.position.set(xMid, (yStart + yEnd) / 2, 0);
      segment.rotation.z = Math.atan2(dy, dx);
      beamGroup.add(segment);
    }

    if (showStressHeatmap) {
      defaultBeamMat.dispose();
    }

    // 4. Load indicator matching experiment type
    const hasLoad = params.load !== 0;
    const isDownward = params.load > 0;
    const arrowLength = Math.max(0.4, params.length * 0.25);

    if (hasLoad) {
      const markerMat = new THREE.MeshStandardMaterial({ color: '#ef4444' });
      const markerGeo = new THREE.SphereGeometry(Math.max(0.045, params.height * 0.55), 16, 16);

      if (experimentType === 'cantilever-point' || experimentType === 'simply-supported-point') {
        const xLoad = experimentType === 'cantilever-point' ? params.length : params.length / 2;
        const yLoad = -calculateBeamDisplacementAtX(xLoad, params.length, scaledCrit, experimentType);
        const marker = new THREE.Mesh(markerGeo, markerMat);
        marker.position.set(xLoad, yLoad, 0);
        loadGroup.add(marker);

        const offset = arrowLength + params.height / 2;
        const arrow = new THREE.ArrowHelper(
          new THREE.Vector3(0, isDownward ? -1 : 1, 0),
          new THREE.Vector3(xLoad, isDownward ? yLoad + offset : yLoad - offset, 0),
          arrowLength,
          0xdc2626
        );
        loadGroup.add(arrow);
      } else {
        // Uniformly distributed load: array of arrows connected by a top bar
        const udlCount = 7;
        const udlArrowLen = arrowLength * 0.72;
        const barPoints: THREE.Vector3[] = [];
        for (let i = 0; i < udlCount; i++) {
          const x = (i / (udlCount - 1)) * params.length;
          const yBeam = -calculateBeamDisplacementAtX(x, params.length, scaledCrit, experimentType);
          const offset = udlArrowLen + params.height / 2;
          const tailY = isDownward ? yBeam + offset : yBeam - offset;
          barPoints.push(new THREE.Vector3(x, tailY, 0));
          const arrow = new THREE.ArrowHelper(
            new THREE.Vector3(0, isDownward ? -1 : 1, 0),
            new THREE.Vector3(x, tailY, 0),
            udlArrowLen,
            0xdc2626
          );
          loadGroup.add(arrow);
        }
        const barGeo = new THREE.BufferGeometry().setFromPoints(barPoints);
        const barMat = new THREE.LineBasicMaterial({ color: '#dc2626' });
        loadGroup.add(new THREE.Line(barGeo, barMat));
        markerGeo.dispose();
        markerMat.dispose();
      }
    }

    // 5. Optional FE node overlay
    if (showFemNodes && femResult) {
      const nodeGeo = new THREE.SphereGeometry(Math.max(0.03, params.height * 0.32), 12, 12);
      const nodeMat = new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.3 });
      for (const node of femResult.nodes) {
        const sphere = new THREE.Mesh(nodeGeo, nodeMat);
        sphere.position.set(node.x, -node.displacementM * visualScale, params.width / 2 + 0.015);
        femNodesGroup.add(sphere);
      }
    }

    frameBoundsRef.current = {
      length: params.length,
      height: params.height,
      minBeamY,
      maxBeamY,
      arrowLength,
      hasLoad,
    };

    const shouldFrame =
      lastFramedExperimentRef.current !== `${experimentType}-${params.length}` ||
      lastResetSignalRef.current !== resetViewSignal;

    if (shouldFrame) {
      frameCamera(camera, controls, params.length, params.height, minBeamY, maxBeamY, arrowLength, hasLoad);
      lastFramedExperimentRef.current = `${experimentType}-${params.length}`;
      lastResetSignalRef.current = resetViewSignal;
    }
  }, [
    params,
    result,
    femResult,
    experimentType,
    visualScale,
    showReferenceBeam,
    showFemNodes,
    showStressHeatmap,
    resetViewSignal,
  ]);

  return (
    <div className="viewport-wrapper">
      <div ref={mountRef} className="viewport-canvas" />
      {showStressHeatmap && result && (
        <div className="stress-legend" aria-label="Bending stress scale">
          <span>0 MPa</span>
          <div className="stress-gradient" />
          <span>{(result.maxStressPa / 1e6).toFixed(2)} MPa</span>
        </div>
      )}
    </div>
  );
}
