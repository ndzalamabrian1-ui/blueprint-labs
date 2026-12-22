import baselineConfig from '../../../experiments/cantilever-beam/baseline.json';

export type ExperimentType =
  | 'cantilever-point'
  | 'cantilever-udl'
  | 'simply-supported-point';

export type BeamParams = {
  length: number;
  width: number;
  height: number;
  youngsModulus: number;
  load: number;
};

export type MaterialPreset = {
  id: string;
  name: string;
  youngsModulus: number;
  yieldStrengthPa: number;
  densityKgM3: number;
};

export type ExperimentDefinition = {
  id: ExperimentType;
  label: string;
  shortLabel: string;
  description: string;
  model: string;
  loadLabel: string;
  loadUnit: string;
  loadType: string;
  loadStep: number;
  defaultLoad: number;
  formula: string;
  boundaryConditions: {
    left: 'fixed' | 'pinned';
    right: 'free' | 'roller';
  };
  criticalLocationLabel: string;
  assumptions: string[];
};

export const MATERIAL_PRESETS: MaterialPreset[] = [
  {
    id: 'steel',
    name: 'Steel',
    youngsModulus: baselineConfig.material.youngsModulus,
    yieldStrengthPa: 250e6,
    densityKgM3: 7850,
  },
  {
    id: 'aluminum',
    name: 'Aluminum 6061-T6',
    youngsModulus: 69e9,
    yieldStrengthPa: 276e6,
    densityKgM3: 2700,
  },
  {
    id: 'titanium',
    name: 'Titanium Ti-6Al-4V',
    youngsModulus: 114e9,
    yieldStrengthPa: 880e6,
    densityKgM3: 4430,
  },
  {
    id: 'concrete',
    name: 'Concrete (ref.)',
    youngsModulus: 30e9,
    yieldStrengthPa: 4e6,
    densityKgM3: 2400,
  },
];

export const EXPERIMENT_DEFINITIONS: Record<ExperimentType, ExperimentDefinition> = {
  'cantilever-point': {
    id: 'cantilever-point',
    label: 'Cantilever — Point Load',
    shortLabel: 'Cantilever (tip load)',
    description: 'Fixed-free beam subjected to a concentrated point load at the free end.',
    model: 'Euler-Bernoulli cantilever',
    loadLabel: 'Point load',
    loadUnit: 'N',
    loadType: 'point_load',
    loadStep: 10,
    defaultLoad: baselineConfig.loading.value,
    formula: 'δ = F L³ / (3 E I)',
    boundaryConditions: { left: 'fixed', right: 'free' },
    criticalLocationLabel: 'Free end (x = L)',
    assumptions: baselineConfig.assumptions,
  },
  'cantilever-udl': {
    id: 'cantilever-udl',
    label: 'Cantilever — Distributed Load',
    shortLabel: 'Cantilever (UDL)',
    description: 'Fixed-free beam subjected to a uniformly distributed load along its full span.',
    model: 'Euler-Bernoulli cantilever (UDL)',
    loadLabel: 'Distributed load',
    loadUnit: 'N/m',
    loadType: 'uniform_distributed_load',
    loadStep: 10,
    defaultLoad: 500,
    formula: 'δ = w L⁴ / (8 E I)',
    boundaryConditions: { left: 'fixed', right: 'free' },
    criticalLocationLabel: 'Free end (x = L)',
    assumptions: [
      'Linear elastic, homogeneous, isotropic material',
      'Small deflections and rotations (Euler-Bernoulli beam theory)',
      'Uniform rectangular cross-section',
      'Uniform downward load per unit length along the entire span',
      'Negligible shear deformation and beam self-weight',
      'Rigidly clamped fixed end at x = 0',
    ],
  },
  'simply-supported-point': {
    id: 'simply-supported-point',
    label: 'Simply Supported — Center Load',
    shortLabel: 'Simply supported (center)',
    description: 'Pinned-roller beam subjected to a concentrated point load at mid-span.',
    model: 'Euler-Bernoulli simply supported',
    loadLabel: 'Center load',
    loadUnit: 'N',
    loadType: 'center_point_load',
    loadStep: 10,
    defaultLoad: 2000,
    formula: 'δ = F L³ / (48 E I)',
    boundaryConditions: { left: 'pinned', right: 'roller' },
    criticalLocationLabel: 'Mid-span (x = L/2)',
    assumptions: [
      'Linear elastic, homogeneous, isotropic material',
      'Small deflections and rotations (Euler-Bernoulli beam theory)',
      'Uniform rectangular cross-section',
      'Concentrated downward point load applied at mid-span (x = L/2)',
      'Negligible shear deformation and beam self-weight',
      'Pinned support at x = 0 and roller support at x = L',
    ],
  },
};

export type SimulationResult = {
  experimentType: ExperimentType;
  tipDisplacementM: number;
  tipDisplacementMm: number;
  maxAbsDisplacementM: number;
  maxAbsDisplacementLocationM: number;
  momentOfInertiaM4: number;
  maxMomentNm: number;
  maxMomentLocationM: number;
  maxShearN: number;
  maxStressPa: number;
  yieldStrengthPa: number | null;
  safetyFactor: number | null;
  calculatedAt: string;
};

export type FemExportSummary = {
  solver: string;
  elementCount: number;
  nodeCount: number;
  criticalDisplacementM: number;
  criticalDisplacementMm: number;
  absErrorM: number;
  relativeErrorPct: number;
  maxResidual: number;
};

export type ExportVisualizationOptions = {
  deformationScale: number;
  showReferenceBeam: boolean;
  showFemNodes: boolean;
  showStressHeatmap: boolean;
};

/**
 * Load the baseline experiment configuration from JSON.
 * This is the single source of truth for default parameters.
 */
export function loadBaselineConfig() {
  return baselineConfig;
}

/**
 * Convert experiment configuration to beam parameters.
 */
export function configToBeamParams(config: typeof baselineConfig): BeamParams {
  return {
    length: config.geometry.length,
    width: config.geometry.width,
    height: config.geometry.height,
    youngsModulus: config.material.youngsModulus,
    load: config.loading.value,
  };
}

/**
 * Match a Young's modulus value to a known material preset if close.
 */
export function findMaterialPresetByModulus(youngsModulus: number): MaterialPreset | null {
  return (
    MATERIAL_PRESETS.find(
      (preset) => Math.abs(preset.youngsModulus - youngsModulus) / preset.youngsModulus < 1e-6
    ) ?? null
  );
}

/**
 * Validate beam parameters.
 * Returns null if valid, error message if invalid.
 */
export function validateBeamParams(params: BeamParams): string | null {
  if (!Number.isFinite(params.length)) {
    return 'Length must be a finite number';
  }
  if (!Number.isFinite(params.width)) {
    return 'Width must be a finite number';
  }
  if (!Number.isFinite(params.height)) {
    return 'Height must be a finite number';
  }
  if (!Number.isFinite(params.youngsModulus)) {
    return "Young's modulus must be a finite number";
  }
  if (!Number.isFinite(params.load)) {
    return 'Load must be a finite number';
  }

  if (params.length <= 0) {
    return 'Length must be positive';
  }
  if (params.width <= 0) {
    return 'Width must be positive';
  }
  if (params.height <= 0) {
    return 'Height must be positive';
  }
  if (params.youngsModulus <= 0) {
    return "Young's modulus must be positive";
  }

  return null;
}

/**
 * Calculate second moment of inertia for a rectangular cross-section.
 * I = b*h³/12
 */
export function beamMomentOfInertia(width: number, height: number): number {
  return (width * Math.pow(height, 3)) / 12;
}

/**
 * Euler-Bernoulli analytical critical displacement (tip for cantilever, mid-span for simply supported).
 *
 * Sign convention: positive load acts downward and yields positive downward
 * displacement magnitude; negative load acts upward and yields negative values.
 *
 * Throws error if parameters are invalid.
 */
export function criticalBeamDisplacement(
  params: BeamParams,
  experimentType: ExperimentType = 'cantilever-point'
): number {
  const validationError = validateBeamParams(params);
  if (validationError) {
    throw new Error(validationError);
  }

  const I = beamMomentOfInertia(params.width, params.height);
  const L = params.length;
  const E = params.youngsModulus;
  let displacement: number;

  switch (experimentType) {
    case 'cantilever-point':
      displacement = (params.load * Math.pow(L, 3)) / (3 * E * I);
      break;
    case 'cantilever-udl':
      displacement = (params.load * Math.pow(L, 4)) / (8 * E * I);
      break;
    case 'simply-supported-point':
      displacement = (params.load * Math.pow(L, 3)) / (48 * E * I);
      break;
  }

  if (!Number.isFinite(displacement)) {
    throw new Error('Calculation resulted in non-finite value');
  }

  return displacement;
}

/**
 * Euler-Bernoulli analytical solution for cantilever tip displacement.
 * δ = F*L³/(3*E*I)
 *
 * Sign convention: positive load acts downward and yields positive downward
 * displacement magnitude; negative load acts upward and yields negative values.
 */
export function cantileverTipDisplacement(params: BeamParams): number {
  return criticalBeamDisplacement(params, 'cantilever-point');
}

/**
 * Euler-Bernoulli deflection shape along the beam for the given experiment type.
 *
 * Uses the same sign convention as criticalDisplacement (positive = downward).
 * Defaults to 'cantilever-point': y(x) = δ_tip * (3*ξ² - ξ³) / 2
 */
export function calculateBeamDisplacementAtX(
  x: number,
  beamLength: number,
  criticalDisplacement: number,
  experimentType: ExperimentType = 'cantilever-point'
): number {
  if (beamLength <= 0) return 0;

  const clampedX = Math.min(Math.max(x, 0), beamLength);
  const xi = clampedX / beamLength;

  switch (experimentType) {
    case 'cantilever-point': {
      const shape = (3 * xi * xi - xi * xi * xi) / 2;
      return criticalDisplacement * shape;
    }
    case 'cantilever-udl': {
      const shape = (6 * xi * xi - 4 * xi * xi * xi + xi * xi * xi * xi) / 3;
      return criticalDisplacement * shape;
    }
    case 'simply-supported-point': {
      const s = Math.min(xi, 1 - xi);
      // At s = 0.5: 2 * s * (3 - 4*s^2) = 1 * (3 - 1) = 2 -> divide by 2
      const shape = s * (3 - 4 * s * s);
      return criticalDisplacement * shape;
    }
  }
}

/**
 * Analytical shear force V(x) in Newtons for the given experiment type.
 */
export function calculateShearForceAtX(
  x: number,
  params: BeamParams,
  experimentType: ExperimentType = 'cantilever-point'
): number {
  const L = params.length;
  const clampedX = Math.min(Math.max(x, 0), L);

  switch (experimentType) {
    case 'cantilever-point':
      return params.load;
    case 'cantilever-udl':
      return params.load * (L - clampedX);
    case 'simply-supported-point': {
      const half = L / 2;
      if (Math.abs(clampedX - half) < 1e-12 * L) return 0;
      return clampedX < half ? params.load / 2 : -params.load / 2;
    }
  }
}

/**
 * Analytical bending moment M(x) in N·m for the given experiment type.
 * Cantilever root is hogging (negative for downward load); simply supported
 * mid-span is sagging (positive for downward load).
 */
export function calculateBendingMomentAtX(
  x: number,
  params: BeamParams,
  experimentType: ExperimentType = 'cantilever-point'
): number {
  const L = params.length;
  const clampedX = Math.min(Math.max(x, 0), L);

  switch (experimentType) {
    case 'cantilever-point':
      return -params.load * (L - clampedX);
    case 'cantilever-udl': {
      const dist = L - clampedX;
      return -(params.load * dist * dist) / 2;
    }
    case 'simply-supported-point': {
      const s = Math.min(clampedX, L - clampedX);
      return (params.load * s) / 2;
    }
  }
}

/**
 * Run the analytical solver with given parameters and experiment type.
 * Returns a committed simulation result with bending stress and safety factor.
 */
export function runAnalyticalSolver(
  params: BeamParams,
  experimentType: ExperimentType = 'cantilever-point',
  yieldStrengthPa?: number | null
): SimulationResult {
  const criticalDisplacement = criticalBeamDisplacement(params, experimentType);
  const momentOfInertiaM4 = beamMomentOfInertia(params.width, params.height);
  const L = params.length;

  let maxMomentNm: number;
  let maxMomentLocationM: number;
  let maxShearN: number;
  let maxAbsDisplacementLocationM: number;

  switch (experimentType) {
    case 'cantilever-point':
      maxMomentNm = Math.abs(params.load) * L;
      maxMomentLocationM = 0;
      maxShearN = Math.abs(params.load);
      maxAbsDisplacementLocationM = L;
      break;
    case 'cantilever-udl':
      maxMomentNm = (Math.abs(params.load) * L * L) / 2;
      maxMomentLocationM = 0;
      maxShearN = Math.abs(params.load) * L;
      maxAbsDisplacementLocationM = L;
      break;
    case 'simply-supported-point':
      maxMomentNm = (Math.abs(params.load) * L) / 4;
      maxMomentLocationM = L / 2;
      maxShearN = Math.abs(params.load) / 2;
      maxAbsDisplacementLocationM = L / 2;
      break;
  }

  const maxStressPa = (maxMomentNm * (params.height / 2)) / momentOfInertiaM4;
  const resolvedYield =
    yieldStrengthPa !== undefined
      ? yieldStrengthPa
      : findMaterialPresetByModulus(params.youngsModulus)?.yieldStrengthPa ?? null;
  const safetyFactor =
    resolvedYield !== null && maxStressPa > 0 ? resolvedYield / maxStressPa : null;

  return {
    experimentType,
    tipDisplacementM: criticalDisplacement,
    tipDisplacementMm: criticalDisplacement * 1000,
    maxAbsDisplacementM: Math.abs(criticalDisplacement),
    maxAbsDisplacementLocationM,
    momentOfInertiaM4,
    maxMomentNm,
    maxMomentLocationM,
    maxShearN,
    maxStressPa,
    yieldStrengthPa: resolvedYield,
    safetyFactor,
    calculatedAt: new Date().toISOString(),
  };
}

/**
 * Sample analytical deflection, shear force, and bending moment along [0, L].
 */
export function sampleBeamDiagrams(
  params: BeamParams,
  experimentType: ExperimentType,
  numSamples = 49
): Array<{
  x: number;
  displacementM: number;
  shearN: number;
  momentNm: number;
}> {
  const count = Math.max(2, Math.floor(numSamples));
  const critical = criticalBeamDisplacement(params, experimentType);
  const samples = [];

  for (let i = 0; i < count; i++) {
    const x = (i / (count - 1)) * params.length;
    samples.push({
      x,
      displacementM: calculateBeamDisplacementAtX(x, params.length, critical, experimentType),
      shearN: calculateShearForceAtX(x, params, experimentType),
      momentNm: calculateBendingMomentAtX(x, params, experimentType),
    });
  }

  return samples;
}

/**
 * Export experiment state as JSON.
 * Clearly distinguishes committed inputs from analytical/numerical results and visualization settings.
 */
export function exportExperimentState(
  config: typeof baselineConfig,
  params: BeamParams,
  result: SimulationResult | null,
  visualScale: number,
  options?: {
    experimentType?: ExperimentType;
    femSummary?: FemExportSummary | null;
    visualization?: ExportVisualizationOptions;
  }
): string {
  const experimentType = options?.experimentType ?? result?.experimentType ?? 'cantilever-point';
  const def = EXPERIMENT_DEFINITIONS[experimentType];
  const matchedMaterial = findMaterialPresetByModulus(params.youngsModulus);

  const exportData = {
    experiment: {
      id: def.id,
      name: experimentType === 'cantilever-point' ? config.name : def.label,
      description: experimentType === 'cantilever-point' ? config.description : def.description,
      version: config.version,
      model: def.model,
      formula: def.formula,
    },
    units: {
      ...config.units,
      load: def.loadUnit,
      moment: 'N*m',
      stress: 'Pa',
    },
    assumptions: def.assumptions,
    inputs: {
      geometry: {
        length: params.length,
        width: params.width,
        height: params.height,
      },
      material: {
        name: matchedMaterial ? matchedMaterial.name : 'Custom',
        youngsModulus: params.youngsModulus,
        yieldStrengthPa: matchedMaterial?.yieldStrengthPa ?? null,
      },
      loading: {
        type: def.loadType,
        value: params.load,
        unit: def.loadUnit,
      },
      boundaryConditions: def.boundaryConditions,
    },
    result: result
      ? {
          tipDisplacementM: result.tipDisplacementM,
          tipDisplacementMm: result.tipDisplacementMm,
          maxAbsDisplacementM: result.maxAbsDisplacementM,
          maxAbsDisplacementLocationM: result.maxAbsDisplacementLocationM,
          momentOfInertiaM4: result.momentOfInertiaM4,
          maxMomentNm: result.maxMomentNm,
          maxMomentLocationM: result.maxMomentLocationM,
          maxShearN: result.maxShearN,
          maxStressPa: result.maxStressPa,
          yieldStrengthPa: result.yieldStrengthPa,
          safetyFactor: result.safetyFactor,
          calculatedAt: result.calculatedAt,
          model: def.model,
        }
      : null,
    numericalComparison: options?.femSummary ?? null,
    visualization: {
      deformationScale: visualScale,
      showReferenceBeam: options?.visualization?.showReferenceBeam ?? false,
      showFemNodes: options?.visualization?.showFemNodes ?? false,
      showStressHeatmap: options?.visualization?.showStressHeatmap ?? false,
      note: 'Visual deformation is exaggerated for visibility. Actual displacement is in result.tipDisplacementM',
    },
  };

  return JSON.stringify(exportData, null, 2);
}
