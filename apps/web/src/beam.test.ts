import { describe, expect, test } from 'vitest';
import {
  cantileverTipDisplacement,
  criticalBeamDisplacement,
  validateBeamParams,
  configToBeamParams,
  loadBaselineConfig,
  calculateBeamDisplacementAtX,
  calculateShearForceAtX,
  calculateBendingMomentAtX,
  findMaterialPresetByModulus,
  runAnalyticalSolver,
  sampleBeamDiagrams,
  exportExperimentState,
  EXPERIMENT_DEFINITIONS,
  type BeamParams,
} from './beam';

describe('Cantilever analytical reference calculations', () => {
  const baselineConfig = loadBaselineConfig();
  const baseline = configToBeamParams(baselineConfig);

  test('Default case is approximately 1.6 mm', () => {
    const displacement = cantileverTipDisplacement(baseline);
    expect(displacement).toBeCloseTo(0.0016, 3);
  });

  test('Double load doubles displacement', () => {
    const doubled = { ...baseline, load: baseline.load * 2 };
    const d1 = cantileverTipDisplacement(baseline);
    const d2 = cantileverTipDisplacement(doubled);
    expect(d2 / d1).toBeCloseTo(2, 6);
  });

  test('Double length increases displacement by about 8x', () => {
    const doubled = { ...baseline, length: baseline.length * 2 };
    const d1 = cantileverTipDisplacement(baseline);
    const d2 = cantileverTipDisplacement(doubled);
    expect(d2 / d1).toBeCloseTo(8, 6);
  });

  test('Increasing Young\'s modulus lowers displacement', () => {
    const stiffer = { ...baseline, youngsModulus: baseline.youngsModulus * 2 };
    const d1 = cantileverTipDisplacement(baseline);
    const d2 = cantileverTipDisplacement(stiffer);
    expect(d2 / d1).toBeCloseTo(0.5, 6);
  });

  test('Zero load produces zero displacement', () => {
    const noLoad = { ...baseline, load: 0 };
    const displacement = cantileverTipDisplacement(noLoad);
    expect(displacement).toBeCloseTo(0, 6);
  });

  test('Negative load produces negative displacement', () => {
    const negLoad = { ...baseline, load: -baseline.load };
    const d1 = cantileverTipDisplacement(baseline);
    const d2 = cantileverTipDisplacement(negLoad);
    expect(d2).toBeCloseTo(-d1, 6);
  });

  test('Reset returns to default state', () => {
    const defaults = configToBeamParams(baselineConfig);
    const modified: BeamParams = {
      ...defaults,
      length: 3,
      load: 5000,
      youngsModulus: 150e9,
    };
    expect(modified).not.toEqual(defaults);
    expect(configToBeamParams(baselineConfig)).toEqual(defaults);
  });

  test('Reject zero or negative length', () => {
    const invalid = { ...baseline, length: 0 };
    const error = validateBeamParams(invalid);
    expect(error).toBeTruthy();
    expect(error).toContain('positive');
  });

  test('Reject zero or negative width', () => {
    const invalid = { ...baseline, width: -0.05 };
    const error = validateBeamParams(invalid);
    expect(error).toBeTruthy();
    expect(error).toContain('positive');
  });

  test('Reject zero or negative height', () => {
    const invalid = { ...baseline, height: 0 };
    const error = validateBeamParams(invalid);
    expect(error).toBeTruthy();
    expect(error).toContain('positive');
  });

  test('Reject zero or negative Young\'s modulus', () => {
    const invalid = { ...baseline, youngsModulus: -100e9 };
    const error = validateBeamParams(invalid);
    expect(error).toBeTruthy();
    expect(error).toContain('positive');
  });

  test('Reject NaN values', () => {
    const invalid = { ...baseline, length: NaN };
    const error = validateBeamParams(invalid);
    expect(error).toBeTruthy();
    expect(error).toContain('finite');
  });

  test('Reject Infinity', () => {
    const invalid = { ...baseline, youngsModulus: Infinity };
    const error = validateBeamParams(invalid);
    expect(error).toBeTruthy();
    expect(error).toContain('finite');
  });

  test('Reject negative Infinity', () => {
    const invalid = { ...baseline, load: -Infinity };
    const error = validateBeamParams(invalid);
    expect(error).toBeTruthy();
    expect(error).toContain('finite');
  });

  test('Beam deflection shape at fixed end is zero', () => {
    const tipDisplacement = cantileverTipDisplacement(baseline);
    const deflection = calculateBeamDisplacementAtX(0, baseline.length, tipDisplacement);
    expect(deflection).toBeCloseTo(0, 6);
  });

  test('Beam deflection shape at free end matches tip displacement', () => {
    const tipDisplacement = cantileverTipDisplacement(baseline);
    const deflection = calculateBeamDisplacementAtX(baseline.length, baseline.length, tipDisplacement);
    expect(deflection).toBeCloseTo(tipDisplacement, 6);
  });

  test('Beam deflection shape matches Euler-Bernoulli curve at interior points', () => {
    const tipDisplacement = cantileverTipDisplacement(baseline);
    const quarter = calculateBeamDisplacementAtX(baseline.length * 0.25, baseline.length, tipDisplacement);
    expect(quarter / tipDisplacement).toBeCloseTo(11 / 128, 6);
    const half = calculateBeamDisplacementAtX(baseline.length * 0.5, baseline.length, tipDisplacement);
    expect(half / tipDisplacement).toBeCloseTo(0.3125, 6);
  });

  test('Beam deflection shape has zero slope at fixed end', () => {
    const tipDisplacement = cantileverTipDisplacement(baseline);
    const eps = 1e-4 * baseline.length;
    const slope = calculateBeamDisplacementAtX(eps, baseline.length, tipDisplacement) / eps;
    const normalizedSlope = slope / (tipDisplacement / baseline.length);
    expect(Math.abs(normalizedSlope)).toBeLessThan(1e-3);
  });

  test('Beam deflection shape is clamped to beam span', () => {
    const tipDisplacement = cantileverTipDisplacement(baseline);
    expect(calculateBeamDisplacementAtX(-1, baseline.length, tipDisplacement)).toBe(0);
    expect(calculateBeamDisplacementAtX(baseline.length * 2, baseline.length, tipDisplacement)).toBeCloseTo(
      tipDisplacement,
      6
    );
  });

  test('Beam deflection shape is monotonically increasing', () => {
    const tipDisplacement = cantileverTipDisplacement(baseline);
    const d0 = calculateBeamDisplacementAtX(0.0, baseline.length, tipDisplacement);
    const d1 = calculateBeamDisplacementAtX(0.5, baseline.length, tipDisplacement);
    const d2 = calculateBeamDisplacementAtX(1.0, baseline.length, tipDisplacement);
    const d3 = calculateBeamDisplacementAtX(1.5, baseline.length, tipDisplacement);
    const d4 = calculateBeamDisplacementAtX(baseline.length, baseline.length, tipDisplacement);
    expect(d0).toBeLessThan(d1);
    expect(d1).toBeLessThan(d2);
    expect(d2).toBeLessThan(d3);
    expect(d3).toBeLessThan(d4);
  });

  test('Cantilever UDL analytical displacement, shear, and moment', () => {
    const params: BeamParams = { ...baseline, load: 500 }; // 500 N/m
    const I = (params.width * Math.pow(params.height, 3)) / 12;
    const expected = (params.load * Math.pow(params.length, 4)) / (8 * params.youngsModulus * I);

    expect(criticalBeamDisplacement(params, 'cantilever-udl')).toBeCloseTo(expected, 10);
    expect(calculateBeamDisplacementAtX(0, params.length, expected, 'cantilever-udl')).toBeCloseTo(0, 10);
    expect(
      calculateBeamDisplacementAtX(params.length, params.length, expected, 'cantilever-udl')
    ).toBeCloseTo(expected, 10);
    expect(calculateShearForceAtX(0, params, 'cantilever-udl')).toBeCloseTo(1000, 8);
    expect(calculateShearForceAtX(params.length, params, 'cantilever-udl')).toBeCloseTo(0, 8);
    expect(calculateBendingMomentAtX(0, params, 'cantilever-udl')).toBeCloseTo(-1000, 8);
    expect(calculateBendingMomentAtX(params.length, params, 'cantilever-udl')).toBeCloseTo(0, 8);
  });

  test('Simply supported center load analytical displacement, shear, and moment', () => {
    const params: BeamParams = { ...baseline, load: 2000 };
    const I = (params.width * Math.pow(params.height, 3)) / 12;
    const expected = (params.load * Math.pow(params.length, 3)) / (48 * params.youngsModulus * I);

    expect(criticalBeamDisplacement(params, 'simply-supported-point')).toBeCloseTo(expected, 10);
    expect(
      calculateBeamDisplacementAtX(0, params.length, expected, 'simply-supported-point')
    ).toBeCloseTo(0, 10);
    expect(
      calculateBeamDisplacementAtX(params.length, params.length, expected, 'simply-supported-point')
    ).toBeCloseTo(0, 10);
    expect(
      calculateBeamDisplacementAtX(params.length / 2, params.length, expected, 'simply-supported-point')
    ).toBeCloseTo(expected, 10);
    expect(calculateShearForceAtX(0.25, params, 'simply-supported-point')).toBeCloseTo(1000, 8);
    expect(calculateShearForceAtX(1.75, params, 'simply-supported-point')).toBeCloseTo(-1000, 8);
    expect(calculateBendingMomentAtX(params.length / 2, params, 'simply-supported-point')).toBeCloseTo(
      1000,
      8
    );
  });

  test('Stress and safety factor match Euler-Bernoulli baseline for Steel', () => {
    const result = runAnalyticalSolver(baseline, 'cantilever-point');
    // M = 1000 * 2 = 2000 N*m, I = 0.1^4 / 12, sigma = 6*F*L/(b*h^2) = 12 MPa
    expect(result.maxMomentNm).toBeCloseTo(2000, 6);
    expect(result.maxStressPa).toBeCloseTo(12e6, 2);
    expect(result.yieldStrengthPa).toBeCloseTo(250e6, 2);
    expect(result.safetyFactor).toBeCloseTo(250 / 12, 6);
    expect(findMaterialPresetByModulus(200e9)?.id).toBe('steel');
    expect(findMaterialPresetByModulus(123e9)).toBeNull();
  });

  test('sampleBeamDiagrams returns ordered samples covering [0, L]', () => {
    const samples = sampleBeamDiagrams(baseline, 'cantilever-point', 21);
    expect(samples).toHaveLength(21);
    expect(samples[0].x).toBeCloseTo(0, 10);
    expect(samples[20].x).toBeCloseTo(baseline.length, 10);
    expect(samples[20].displacementM).toBeCloseTo(cantileverTipDisplacement(baseline), 10);
  });

  test('Export serializes committed parameters, experiment metadata, and numerical summary', () => {
    const customParams: BeamParams = {
      length: 3.5,
      width: 0.2,
      height: 0.15,
      youngsModulus: 70e9,
      load: 2500,
    };
    const result = runAnalyticalSolver(customParams, 'cantilever-udl');
    const parsed = JSON.parse(
      exportExperimentState(baselineConfig, customParams, result, 50, {
        experimentType: 'cantilever-udl',
        femSummary: {
          solver: '1D Euler-Bernoulli Hermite FEM',
          elementCount: 12,
          nodeCount: 13,
          criticalDisplacementM: result.tipDisplacementM,
          criticalDisplacementMm: result.tipDisplacementMm,
          absErrorM: 0,
          relativeErrorPct: 0,
          maxResidual: 1e-12,
        },
        visualization: {
          deformationScale: 50,
          showReferenceBeam: true,
          showFemNodes: true,
          showStressHeatmap: true,
        },
      })
    );

    expect(parsed.experiment.id).toBe('cantilever-udl');
    expect(parsed.units.load).toBe('N/m');
    expect(parsed.inputs.geometry).toEqual({
      length: customParams.length,
      width: customParams.width,
      height: customParams.height,
    });
    expect(parsed.inputs.material.name).toBe('Custom');
    expect(parsed.inputs.loading.value).toBe(customParams.load);
    expect(parsed.assumptions).toEqual(EXPERIMENT_DEFINITIONS['cantilever-udl'].assumptions);
    expect(parsed.result.tipDisplacementM).toBeCloseTo(result.tipDisplacementM, 10);
    expect(parsed.numericalComparison.elementCount).toBe(12);
    expect(parsed.visualization.showStressHeatmap).toBe(true);
  });
});
