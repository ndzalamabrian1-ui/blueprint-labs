import {
  beamMomentOfInertia,
  criticalBeamDisplacement,
  validateBeamParams,
  type BeamParams,
  type ExperimentType,
} from './beam';

export type FemNodeResult = {
  index: number;
  x: number;
  displacementM: number;
  rotationRad: number;
};

export type FemSimulationResult = {
  solver: '1D Euler-Bernoulli Hermite FEM';
  experimentType: ExperimentType;
  elementCount: number;
  nodeCount: number;
  nodes: FemNodeResult[];
  criticalDisplacementM: number;
  criticalDisplacementMm: number;
  maxResidual: number;
  analyticalDisplacementM: number;
  absErrorM: number;
  relativeErrorPct: number;
};

export const MIN_FEM_ELEMENTS = 2;
export const MAX_FEM_ELEMENTS = 64;
export const DEFAULT_FEM_ELEMENTS = 12;

/**
 * Solve linear system A * x = b using Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const A = matrix.map((row) => [...row]);
  const b = [...rhs];

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const candidate = Math.abs(A[row][col]);
      if (candidate > pivotAbs) {
        pivotAbs = candidate;
        pivotRow = row;
      }
    }

    if (pivotAbs < 1e-18) {
      throw new Error('Stiffness matrix is singular or ill-conditioned');
    }

    if (pivotRow !== col) {
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }

    const pivot = A[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = A[row][col] / pivot;
      if (factor === 0) continue;
      A[row][col] = 0;
      for (let k = col + 1; k < n; k++) {
        A[row][k] -= factor * A[col][k];
      }
      b[row] -= factor * b[col];
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = b[row];
    for (let col = row + 1; col < n; col++) {
      sum -= A[row][col] * x[col];
    }
    x[row] = sum / A[row][row];
  }

  return x;
}

/**
 * Assemble the 4x4 Euler-Bernoulli Hermite beam element stiffness matrix
 * for local DOFs [v1, theta1, v2, theta2].
 */
function elementStiffnessMatrix(E: number, I: number, le: number): number[][] {
  const c = (E * I) / Math.pow(le, 3);
  const le2 = le * le;
  return [
    [12 * c, 6 * le * c, -12 * c, 6 * le * c],
    [6 * le * c, 4 * le2 * c, -6 * le * c, 2 * le2 * c],
    [-12 * c, -6 * le * c, 12 * c, -6 * le * c],
    [6 * le * c, 2 * le2 * c, -6 * le * c, 4 * le2 * c],
  ];
}

/**
 * Hermite cubic shape functions evaluated at xi in [0, 1].
 */
function hermiteShapeFunctions(xi: number, le: number): [number, number, number, number] {
  const xi2 = xi * xi;
  const xi3 = xi2 * xi;
  return [
    1 - 3 * xi2 + 2 * xi3,
    le * (xi - 2 * xi2 + xi3),
    3 * xi2 - 2 * xi3,
    le * (-xi2 + xi3),
  ];
}

/**
 * Run a 1D Euler-Bernoulli finite element analysis using 2-node Hermite beam elements.
 * Uses consistent nodal load vectors for distributed and interior point loads so
 * nodal solutions match the analytical baseline across both even and odd meshes.
 */
export function runFemBeamSolver(
  params: BeamParams,
  experimentType: ExperimentType = 'cantilever-point',
  elementCount = DEFAULT_FEM_ELEMENTS
): FemSimulationResult {
  const validationError = validateBeamParams(params);
  if (validationError) {
    throw new Error(validationError);
  }

  const nElem = Math.min(Math.max(Math.round(elementCount), MIN_FEM_ELEMENTS), MAX_FEM_ELEMENTS);
  const nNodes = nElem + 1;
  const totalDofs = 2 * nNodes;
  const le = params.length / nElem;
  const E = params.youngsModulus;
  const I = beamMomentOfInertia(params.width, params.height);

  const K: number[][] = Array.from({ length: totalDofs }, () => new Array<number>(totalDofs).fill(0));
  const F = new Array<number>(totalDofs).fill(0);
  const ke = elementStiffnessMatrix(E, I, le);

  for (let e = 0; e < nElem; e++) {
    const dofMap = [2 * e, 2 * e + 1, 2 * (e + 1), 2 * (e + 1) + 1];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        K[dofMap[i]][dofMap[j]] += ke[i][j];
      }
    }

    if (experimentType === 'cantilever-udl') {
      const fe = [
        (params.load * le) / 2,
        (params.load * le * le) / 12,
        (params.load * le) / 2,
        -(params.load * le * le) / 12,
      ];
      for (let i = 0; i < 4; i++) {
        F[dofMap[i]] += fe[i];
      }
    }
  }

  // Apply concentrated point loads via consistent Hermite shape functions
  if (experimentType === 'cantilever-point') {
    F[2 * (nNodes - 1)] += params.load;
  } else if (experimentType === 'simply-supported-point') {
    const xLoad = params.length / 2;
    const elemIdx = Math.min(Math.floor(xLoad / le), nElem - 1);
    const xi = (xLoad - elemIdx * le) / le;
    const N = hermiteShapeFunctions(xi, le);
    const dofMap = [2 * elemIdx, 2 * elemIdx + 1, 2 * (elemIdx + 1), 2 * (elemIdx + 1) + 1];
    for (let i = 0; i < 4; i++) {
      F[dofMap[i]] += params.load * N[i];
    }
  }

  // Essential boundary conditions (constrained DOFs = 0)
  const fixedDofs = new Set<number>();
  if (experimentType === 'cantilever-point' || experimentType === 'cantilever-udl') {
    fixedDofs.add(0); // v(0) = 0
    fixedDofs.add(1); // theta(0) = 0
  } else {
    fixedDofs.add(0); // v(0) = 0
    fixedDofs.add(2 * (nNodes - 1)); // v(L) = 0
  }

  const freeDofs: number[] = [];
  for (let d = 0; d < totalDofs; d++) {
    if (!fixedDofs.has(d)) freeDofs.push(d);
  }

  const Kff = freeDofs.map((row) => freeDofs.map((col) => K[row][col]));
  const Ff = freeDofs.map((row) => F[row]);
  const uf = solveLinearSystem(Kff, Ff);

  const u = new Array<number>(totalDofs).fill(0);
  freeDofs.forEach((dof, idx) => {
    u[dof] = uf[idx];
  });

  // Compute infinity-norm residual on free DOFs
  let maxResidual = 0;
  for (let r = 0; r < freeDofs.length; r++) {
    let Ku = 0;
    for (let c = 0; c < freeDofs.length; c++) {
      Ku += Kff[r][c] * uf[c];
    }
    maxResidual = Math.max(maxResidual, Math.abs(Ku - Ff[r]));
  }

  const nodes: FemNodeResult[] = [];
  for (let i = 0; i < nNodes; i++) {
    nodes.push({
      index: i,
      x: i * le,
      displacementM: u[2 * i],
      rotationRad: u[2 * i + 1],
    });
  }

  let criticalDisplacementM: number;
  if (experimentType === 'simply-supported-point') {
    // Evaluate exact Hermite interpolation at x = L/2 for odd or even meshes
    const xCrit = params.length / 2;
    const elemIdx = Math.min(Math.floor(xCrit / le), nElem - 1);
    const xi = (xCrit - elemIdx * le) / le;
    const N = hermiteShapeFunctions(xi, le);
    const dofMap = [2 * elemIdx, 2 * elemIdx + 1, 2 * (elemIdx + 1), 2 * (elemIdx + 1) + 1];
    criticalDisplacementM =
      N[0] * u[dofMap[0]] + N[1] * u[dofMap[1]] + N[2] * u[dofMap[2]] + N[3] * u[dofMap[3]];
  } else {
    criticalDisplacementM = u[2 * (nNodes - 1)];
  }

  const analyticalDisplacementM = criticalBeamDisplacement(params, experimentType);
  const absErrorM = Math.abs(criticalDisplacementM - analyticalDisplacementM);
  const relativeErrorPct =
    Math.abs(analyticalDisplacementM) > 1e-18
      ? (absErrorM / Math.abs(analyticalDisplacementM)) * 100
      : 0;

  return {
    solver: '1D Euler-Bernoulli Hermite FEM',
    experimentType,
    elementCount: nElem,
    nodeCount: nNodes,
    nodes,
    criticalDisplacementM,
    criticalDisplacementMm: criticalDisplacementM * 1000,
    maxResidual,
    analyticalDisplacementM,
    absErrorM,
    relativeErrorPct,
  };
}
