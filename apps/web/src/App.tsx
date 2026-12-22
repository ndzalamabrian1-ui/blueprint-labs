import { useMemo, useState } from 'react';
import {
  EXPERIMENT_DEFINITIONS,
  MATERIAL_PRESETS,
  configToBeamParams,
  exportExperimentState,
  findMaterialPresetByModulus,
  loadBaselineConfig,
  runAnalyticalSolver,
  validateBeamParams,
  type BeamParams,
  type ExperimentType,
  type SimulationResult,
} from './beam';
import {
  DEFAULT_FEM_ELEMENTS,
  MAX_FEM_ELEMENTS,
  MIN_FEM_ELEMENTS,
  runFemBeamSolver,
  type FemSimulationResult,
} from './fem';
import { BeamViewport } from './BeamViewport';
import { BeamDiagrams } from './BeamDiagrams';

const BASELINE_CONFIG = loadBaselineConfig();
const BASELINE_PARAMS = configToBeamParams(BASELINE_CONFIG);
const DEFAULT_EXPERIMENT: ExperimentType = 'cantilever-point';
const DEFAULT_VISUAL_SCALE = 100;
const MIN_VISUAL_SCALE = 1;
const MAX_VISUAL_SCALE = 1000;

function clampVisualScale(value: number): number {
  if (!Number.isFinite(value)) return MIN_VISUAL_SCALE;
  return Math.min(Math.max(value, MIN_VISUAL_SCALE), MAX_VISUAL_SCALE);
}

function clampElements(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FEM_ELEMENTS;
  return Math.min(Math.max(Math.round(value), MIN_FEM_ELEMENTS), MAX_FEM_ELEMENTS);
}

function formatMeters(value: number): string {
  return `${value.toFixed(6)} m`;
}

function formatMillimeters(value: number): string {
  return `${value.toFixed(3)} mm`;
}

function formatScientific(value: number): string {
  if (value === 0) return '0';
  return value.toExponential(2);
}

export default function App() {
  const [experimentType, setExperimentType] = useState<ExperimentType>(DEFAULT_EXPERIMENT);
  const [committedExperiment, setCommittedExperiment] = useState<ExperimentType>(DEFAULT_EXPERIMENT);
  const [draftParams, setDraftParams] = useState<BeamParams>(BASELINE_PARAMS);
  const [committedParams, setCommittedParams] = useState<BeamParams>(BASELINE_PARAMS);
  const [femElements, setFemElements] = useState<number>(DEFAULT_FEM_ELEMENTS);
  const [committedResult, setCommittedResult] = useState<SimulationResult | null>(() => {
    try {
      return runAnalyticalSolver(BASELINE_PARAMS, DEFAULT_EXPERIMENT);
    } catch (err) {
      console.error('Failed to initialize baseline result:', err);
      return null;
    }
  });
  const [femResult, setFemResult] = useState<FemSimulationResult | null>(() => {
    try {
      return runFemBeamSolver(BASELINE_PARAMS, DEFAULT_EXPERIMENT, DEFAULT_FEM_ELEMENTS);
    } catch (err) {
      console.error('Failed to initialize FE solver:', err);
      return null;
    }
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [visualScale, setVisualScale] = useState<number>(DEFAULT_VISUAL_SCALE);
  const [showReferenceBeam, setShowReferenceBeam] = useState<boolean>(true);
  const [showFemNodes, setShowFemNodes] = useState<boolean>(true);
  const [showStressHeatmap, setShowStressHeatmap] = useState<boolean>(false);
  const [resetViewSignal, setResetViewSignal] = useState<number>(0);

  const effectiveVisualScale = clampVisualScale(visualScale);
  const effectiveElements = clampElements(femElements);
  const activeDraftDef = EXPERIMENT_DEFINITIONS[experimentType];
  const activeCommittedDef = EXPERIMENT_DEFINITIONS[committedExperiment];
  const matchedMaterial = findMaterialPresetByModulus(draftParams.youngsModulus);

  const runCommittedSolvers = (
    params: BeamParams,
    expType: ExperimentType,
    elements: number
  ) => {
    const analytical = runAnalyticalSolver(params, expType);
    const numerical = runFemBeamSolver(params, expType, elements);
    setCommittedParams({ ...params });
    setCommittedExperiment(expType);
    setCommittedResult(analytical);
    setFemResult(numerical);
    setValidationError(null);
  };

  const updateDraftParam = (key: keyof BeamParams, value: number) => {
    setDraftParams((prev) => ({ ...prev, [key]: value }));
    setValidationError(null);
  };

  const handleExperimentChange = (nextType: ExperimentType) => {
    const nextDef = EXPERIMENT_DEFINITIONS[nextType];
    const nextParams: BeamParams = {
      ...draftParams,
      load: nextDef.defaultLoad,
    };
    setExperimentType(nextType);
    setDraftParams(nextParams);

    const error = validateBeamParams(nextParams);
    if (error) {
      setValidationError(error);
      return;
    }

    try {
      runCommittedSolvers(nextParams, nextType, effectiveElements);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Solver error');
    }
  };

  const handleMaterialChange = (presetId: string) => {
    const preset = MATERIAL_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    updateDraftParam('youngsModulus', preset.youngsModulus);
  };

  const handleFemElementsChange = (raw: number) => {
    setFemElements(raw);
    const clamped = clampElements(raw);
    try {
      setFemResult(runFemBeamSolver(committedParams, committedExperiment, clamped));
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'FE solver error');
    }
  };

  const handleRun = () => {
    const error = validateBeamParams(draftParams);
    if (error) {
      setValidationError(error);
      return;
    }

    try {
      runCommittedSolvers(draftParams, experimentType, effectiveElements);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Unknown error');
    }
  };

  const handleReset = () => {
    setExperimentType(DEFAULT_EXPERIMENT);
    setDraftParams(BASELINE_PARAMS);
    setFemElements(DEFAULT_FEM_ELEMENTS);
    setVisualScale(DEFAULT_VISUAL_SCALE);
    setShowReferenceBeam(true);
    setShowFemNodes(true);
    setShowStressHeatmap(false);
    setResetViewSignal((n) => n + 1);
    try {
      runCommittedSolvers(BASELINE_PARAMS, DEFAULT_EXPERIMENT, DEFAULT_FEM_ELEMENTS);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Unknown error');
    }
  };

  const exportJson = useMemo(() => {
    const femSummary = femResult
      ? {
          solver: femResult.solver,
          elementCount: femResult.elementCount,
          nodeCount: femResult.nodeCount,
          criticalDisplacementM: femResult.criticalDisplacementM,
          criticalDisplacementMm: femResult.criticalDisplacementMm,
          absErrorM: femResult.absErrorM,
          relativeErrorPct: femResult.relativeErrorPct,
          maxResidual: femResult.maxResidual,
        }
      : null;

    return exportExperimentState(BASELINE_CONFIG, committedParams, committedResult, effectiveVisualScale, {
      experimentType: committedExperiment,
      femSummary,
      visualization: {
        deformationScale: effectiveVisualScale,
        showReferenceBeam,
        showFemNodes,
        showStressHeatmap,
      },
    });
  }, [
    committedParams,
    committedResult,
    committedExperiment,
    femResult,
    effectiveVisualScale,
    showReferenceBeam,
    showFemNodes,
    showStressHeatmap,
  ]);

  const handleExport = () => {
    if (!committedResult) {
      setValidationError('No result to export. Press Run first.');
      return;
    }
    try {
      const blob = new Blob([exportJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${committedExperiment}-${new Date().toISOString().split('T')[0]}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const isYielding =
    committedResult?.safetyFactor !== null &&
    committedResult?.safetyFactor !== undefined &&
    committedResult.safetyFactor < 1;

  return (
    <div className="app-shell">
      <aside className="panel">
        <h1>Blueprint Labs</h1>
        <p className="subtitle">Beam mechanics &amp; solver comparison</p>

        <div className="control-group">
          <label>
            Experiment
            <select
              value={experimentType}
              onChange={(event) => handleExperimentChange(event.target.value as ExperimentType)}
            >
              {Object.values(EXPERIMENT_DEFINITIONS).map((def) => (
                <option key={def.id} value={def.id}>
                  {def.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Material preset
            <select
              value={matchedMaterial?.id ?? 'custom'}
              onChange={(event) => handleMaterialChange(event.target.value)}
            >
              {MATERIAL_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name} ({(preset.youngsModulus / 1e9).toFixed(0)} GPa)
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          </label>

          <div className="input-row">
            <label>
              Length (m)
              <input
                type="number"
                step="0.01"
                value={draftParams.length}
                onChange={(event) => updateDraftParam('length', Number(event.target.value))}
              />
            </label>
            <label>
              Width (m)
              <input
                type="number"
                step="0.01"
                value={draftParams.width}
                onChange={(event) => updateDraftParam('width', Number(event.target.value))}
              />
            </label>
          </div>

          <div className="input-row">
            <label>
              Height (m)
              <input
                type="number"
                step="0.01"
                value={draftParams.height}
                onChange={(event) => updateDraftParam('height', Number(event.target.value))}
              />
            </label>
            <label>
              {activeDraftDef.loadLabel} ({activeDraftDef.loadUnit})
              <input
                type="number"
                step={activeDraftDef.loadStep}
                value={draftParams.load}
                onChange={(event) => updateDraftParam('load', Number(event.target.value))}
              />
            </label>
          </div>

          <label>
            Young's modulus (Pa)
            <input
              type="number"
              step="1e9"
              value={draftParams.youngsModulus}
              onChange={(event) => updateDraftParam('youngsModulus', Number(event.target.value))}
            />
          </label>

          <div className="input-row">
            <label>
              FE elements
              <input
                type="number"
                min={MIN_FEM_ELEMENTS}
                max={MAX_FEM_ELEMENTS}
                value={femElements}
                onChange={(event) => handleFemElementsChange(Number(event.target.value))}
              />
            </label>
            <label>
              Visual scale (×)
              <input
                type="number"
                min={MIN_VISUAL_SCALE}
                max={MAX_VISUAL_SCALE}
                value={visualScale}
                onChange={(event) => setVisualScale(Number(event.target.value))}
              />
            </label>
          </div>
        </div>

        <fieldset className="toggle-group">
          <legend>Viewport overlays</legend>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={showReferenceBeam}
              onChange={(event) => setShowReferenceBeam(event.target.checked)}
            />
            Undeformed reference
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={showStressHeatmap}
              onChange={(event) => setShowStressHeatmap(event.target.checked)}
            />
            Stress heatmap
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={showFemNodes}
              onChange={(event) => setShowFemNodes(event.target.checked)}
            />
            FE mesh nodes
          </label>
        </fieldset>

        {validationError && (
          <div className="error-box" role="alert">
            <p>{validationError}</p>
          </div>
        )}

        <div className="button-row">
          <button type="button" onClick={handleRun}>Run</button>
          <button type="button" className="secondary" onClick={handleReset}>Reset</button>
          <button type="button" className="secondary" onClick={handleExport}>Export</button>
        </div>

        {committedResult && (
          <div className="result-box">
            <div className="result-header">
              <h3>Analytical Reference</h3>
              <span className="formula-pill">{activeCommittedDef.formula}</span>
            </div>
            <dl className="metrics-list">
              <div>
                <dt>Displacement</dt>
                <dd>{formatMeters(committedResult.tipDisplacementM)}</dd>
              </div>
              <div>
                <dt>Displacement (mm)</dt>
                <dd>{formatMillimeters(committedResult.tipDisplacementMm)}</dd>
              </div>
              <div>
                <dt>Max bending moment</dt>
                <dd>{committedResult.maxMomentNm.toFixed(1)} N·m</dd>
              </div>
              <div>
                <dt>Max shear force</dt>
                <dd>{committedResult.maxShearN.toFixed(1)} N</dd>
              </div>
              <div>
                <dt>Max bending stress</dt>
                <dd>{(committedResult.maxStressPa / 1e6).toFixed(2)} MPa</dd>
              </div>
              {committedResult.safetyFactor !== null && (
                <div>
                  <dt>Safety factor</dt>
                  <dd className={isYielding ? 'status-danger' : 'status-ok'}>
                    {committedResult.safetyFactor.toFixed(2)}× {isYielding ? '(yields)' : '(elastic)'}
                  </dd>
                </div>
              )}
            </dl>
            <p className="visual-note">Visual scale: {effectiveVisualScale}× · {activeCommittedDef.criticalLocationLabel}</p>
            <p className="time-note">Calculated: {new Date(committedResult.calculatedAt).toLocaleTimeString()}</p>
          </div>
        )}

        {femResult && (
          <div className="result-box comparison-box">
            <h3>Analytical vs. FE Comparison</h3>
            <dl className="metrics-list">
              <div>
                <dt>Mesh</dt>
                <dd>{femResult.elementCount} elem / {femResult.nodeCount} nodes</dd>
              </div>
              <div>
                <dt>FE displacement</dt>
                <dd>{formatMillimeters(femResult.criticalDisplacementMm)}</dd>
              </div>
              <div>
                <dt>Relative error</dt>
                <dd>{formatScientific(femResult.relativeErrorPct)}%</dd>
              </div>
              <div>
                <dt>Max residual</dt>
                <dd>{formatScientific(femResult.maxResidual)} N</dd>
              </div>
            </dl>
          </div>
        )}

        <details className="json-inspector">
          <summary>Experiment JSON preview</summary>
          <pre>{exportJson}</pre>
        </details>
      </aside>

      <main className="viewport-panel">
        <div className="canvas-header">
          <div>
            <span className="viewport-title">{activeCommittedDef.shortLabel}</span>
            <span className="viewport-hint">Drag to orbit · Scroll to zoom</span>
          </div>
          <div className="canvas-header-actions">
            {committedResult && (
              <span className="displacement-badge">
                {formatMeters(committedResult.tipDisplacementM)} ({formatMillimeters(committedResult.tipDisplacementMm)})
              </span>
            )}
            <button
              type="button"
              className="secondary compact"
              onClick={() => setResetViewSignal((n) => n + 1)}
            >
              Reset view
            </button>
          </div>
        </div>

        <BeamViewport
          params={committedParams}
          result={committedResult}
          femResult={femResult}
          experimentType={committedExperiment}
          visualScale={effectiveVisualScale}
          showReferenceBeam={showReferenceBeam}
          showFemNodes={showFemNodes}
          showStressHeatmap={showStressHeatmap}
          resetViewSignal={resetViewSignal}
        />

        <BeamDiagrams
          params={committedParams}
          experimentType={committedExperiment}
          femResult={femResult}
        />
      </main>
    </div>
  );
}
