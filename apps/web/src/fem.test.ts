import { describe, expect, test } from 'vitest';
import {
  calculateBeamDisplacementAtX,
  configToBeamParams,
  loadBaselineConfig,
  type BeamParams,
} from './beam';
import { runFemBeamSolver } from './fem';

describe('1D Euler-Bernoulli Hermite FE solver', () => {
  const baseline = configToBeamParams(loadBaselineConfig());

  test('Matches analytical cantilever tip point load across all nodes', () => {
    const fem = runFemBeamSolver(baseline, 'cantilever-point', 10);
    expect(fem.elementCount).toBe(10);
    expect(fem.nodeCount).toBe(11);
    expect(fem.relativeErrorPct).toBeLessThan(1e-8);

    for (const node of fem.nodes) {
      const exact = calculateBeamDisplacementAtX(
        node.x,
        baseline.length,
        fem.analyticalDisplacementM,
        'cantilever-point'
      );
      expect(node.displacementM).toBeCloseTo(exact, 10);
    }
  });

  test('Matches analytical cantilever UDL across all nodes', () => {
    const params: BeamParams = { ...baseline, load: 750 };
    const fem = runFemBeamSolver(params, 'cantilever-udl', 8);
    expect(fem.relativeErrorPct).toBeLessThan(1e-8);

    for (const node of fem.nodes) {
      const exact = calculateBeamDisplacementAtX(
        node.x,
        params.length,
        fem.analyticalDisplacementM,
        'cantilever-udl'
      );
      expect(node.displacementM).toBeCloseTo(exact, 10);
    }
  });

  test('Matches analytical simply supported center load exactly on even meshes', () => {
    const params: BeamParams = { ...baseline, load: 2400 };
    for (const nElem of [4, 12]) {
      const fem = runFemBeamSolver(params, 'simply-supported-point', nElem);
      expect(fem.relativeErrorPct).toBeLessThan(1e-8);
      expect(fem.nodes[0].displacementM).toBeCloseTo(0, 12);
      expect(fem.nodes[fem.nodeCount - 1].displacementM).toBeCloseTo(0, 12);

      for (const node of fem.nodes) {
        const exact = calculateBeamDisplacementAtX(
          node.x,
          params.length,
          fem.analyticalDisplacementM,
          'simply-supported-point'
        );
        expect(node.displacementM).toBeCloseTo(exact, 10);
      }
    }
  });

  test('Converges monotonically on odd simply supported meshes where load falls inside an element', () => {
    const params: BeamParams = { ...baseline, load: 2400 };
    const coarse = runFemBeamSolver(params, 'simply-supported-point', 3);
    const medium = runFemBeamSolver(params, 'simply-supported-point', 7);
    const fine = runFemBeamSolver(params, 'simply-supported-point', 15);

    expect(medium.relativeErrorPct).toBeLessThan(coarse.relativeErrorPct);
    expect(fine.relativeErrorPct).toBeLessThan(medium.relativeErrorPct);
    expect(medium.relativeErrorPct).toBeLessThan(0.1);
    expect(fine.relativeErrorPct).toBeLessThan(0.02);
  });

  test('Handles zero and negative loads accurately', () => {
    const zero = runFemBeamSolver({ ...baseline, load: 0 }, 'cantilever-point', 6);
    expect(zero.criticalDisplacementM).toBeCloseTo(0, 12);
    expect(zero.relativeErrorPct).toBe(0);

    const neg = runFemBeamSolver({ ...baseline, load: -baseline.load }, 'cantilever-point', 6);
    expect(neg.criticalDisplacementM).toBeCloseTo(-0.0016, 6);
    expect(neg.relativeErrorPct).toBeLessThan(1e-8);
  });

  test('Rejects invalid beam parameters', () => {
    expect(() => runFemBeamSolver({ ...baseline, length: -1 }, 'cantilever-point', 8)).toThrow(
      'positive'
    );
  });
});
