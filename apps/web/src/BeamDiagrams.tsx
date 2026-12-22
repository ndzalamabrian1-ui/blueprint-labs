import { useMemo } from 'react';
import { sampleBeamDiagrams, type BeamParams, type ExperimentType } from './beam';
import type { FemSimulationResult } from './fem';

type BeamDiagramsProps = {
  params: BeamParams;
  experimentType: ExperimentType;
  femResult: FemSimulationResult | null;
};

type SeriesPoint = { x: number; y: number };

const WIDTH = 320;
const HEIGHT = 148;
const PAD = { top: 18, right: 16, bottom: 26, left: 52 };

function buildPolyline(points: SeriesPoint[], mapX: (x: number) => number, mapY: (y: number) => number): string {
  return points.map((p) => `${mapX(p.x).toFixed(2)},${mapY(p.y).toFixed(2)}`).join(' ');
}

function buildAreaPath(
  points: SeriesPoint[],
  mapX: (x: number) => number,
  mapY: (y: number) => number
): string {
  if (points.length === 0) return '';
  const zeroY = mapY(0);
  const start = `M ${mapX(points[0].x).toFixed(2)} ${zeroY.toFixed(2)}`;
  const line = points.map((p) => `L ${mapX(p.x).toFixed(2)} ${mapY(p.y).toFixed(2)}`).join(' ');
  const end = `L ${mapX(points[points.length - 1].x).toFixed(2)} ${zeroY.toFixed(2)} Z`;
  return `${start} ${line} ${end}`;
}

function formatAxisValue(value: number): string {
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1000) return `${(value / 1000).toFixed(1)}k`;
  if (abs >= 1) return value.toFixed(1);
  return value.toFixed(2);
}

type ChartCardProps = {
  title: string;
  unit: string;
  color: string;
  fillColor: string;
  length: number;
  points: SeriesPoint[];
  overlayPoints?: SeriesPoint[];
  invertY?: boolean;
  subtitle?: string;
};

function DiagramChart({
  title,
  unit,
  color,
  fillColor,
  length,
  points,
  overlayPoints,
  invertY = false,
  subtitle,
}: ChartCardProps) {
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;

  let minY = 0;
  let maxY = 0;
  for (const p of points) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (overlayPoints) {
    for (const p of overlayPoints) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }

  const span = Math.max(maxY - minY, 1e-9);
  const yMin = minY - span * 0.12;
  const yMax = maxY + span * 0.12;
  const ySpan = yMax - yMin;

  const mapX = (x: number) => PAD.left + (x / Math.max(length, 1e-9)) * plotW;
  const mapY = (y: number) => {
    const t = (y - yMin) / ySpan;
    return invertY ? PAD.top + t * plotH : PAD.top + (1 - t) * plotH;
  };

  const zeroY = mapY(0);
  const peak = points.reduce((best, p) => (Math.abs(p.y) > Math.abs(best.y) ? p : best), points[0]);

  return (
    <div className="diagram-card">
      <div className="diagram-header">
        <span className="diagram-title">{title}</span>
        <span className="diagram-peak">
          peak {peak.y.toFixed(Math.abs(peak.y) >= 10 ? 1 : 3)} {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="diagram-svg" role="img" aria-label={title}>
        {/* Zero axis */}
        <line
          x1={PAD.left}
          y1={zeroY}
          x2={PAD.left + plotW}
          y2={zeroY}
          stroke="#94a3b8"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        {/* Left & bottom frame */}
        <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={PAD.top + plotH} stroke="#cbd5e1" strokeWidth="1" />
        <line
          x1={PAD.left}
          y1={PAD.top + plotH}
          x2={PAD.left + plotW}
          y2={PAD.top + plotH}
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        {/* Area + analytical curve */}
        <path d={buildAreaPath(points, mapX, mapY)} fill={fillColor} />
        <polyline
          points={buildPolyline(points, mapX, mapY)}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* Optional FE nodal markers */}
        {overlayPoints?.map((p, idx) => (
          <circle
            key={idx}
            cx={mapX(p.x)}
            cy={mapY(p.y)}
            r="2.8"
            fill="#f59e0b"
            stroke="#ffffff"
            strokeWidth="0.9"
          />
        ))}
        {/* Y-axis labels */}
        <text x={PAD.left - 6} y={PAD.top + 4} textAnchor="end" fontSize="9.5" fill="#64748b">
          {formatAxisValue(invertY ? yMin : yMax)}
        </text>
        <text x={PAD.left - 6} y={PAD.top + plotH + 3} textAnchor="end" fontSize="9.5" fill="#64748b">
          {formatAxisValue(invertY ? yMax : yMin)}
        </text>
        {/* X-axis labels */}
        <text x={PAD.left} y={HEIGHT - 7} textAnchor="start" fontSize="9.5" fill="#64748b">
          0 m
        </text>
        <text x={PAD.left + plotW} y={HEIGHT - 7} textAnchor="end" fontSize="9.5" fill="#64748b">
          {length.toFixed(2)} m
        </text>
      </svg>
      {subtitle && <p className="diagram-subtitle">{subtitle}</p>}
    </div>
  );
}

export function BeamDiagrams({ params, experimentType, femResult }: BeamDiagramsProps) {
  const samples = useMemo(() => {
    const base = sampleBeamDiagrams(params, experimentType, 65);
    // Insert exact discontinuity points around mid-span for simply supported shear diagram
    if (experimentType === 'simply-supported-point') {
      const half = params.length / 2;
      const eps = 1e-4 * params.length;
      const midIdx = Math.floor(base.length / 2);
      return base
        .filter((s) => Math.abs(s.x - half) > eps)
        .concat([
          {
            x: half - eps,
            displacementM: base[midIdx].displacementM,
            shearN: params.load / 2,
            momentNm: (params.load * half) / 2,
          },
          {
            x: half + eps,
            displacementM: base[midIdx].displacementM,
            shearN: -params.load / 2,
            momentNm: (params.load * half) / 2,
          },
        ])
        .sort((a, b) => a.x - b.x);
    }
    return base;
  }, [params, experimentType]);

  const deflectionPoints = useMemo(
    () => samples.map((s) => ({ x: s.x, y: s.displacementM * 1000 })),
    [samples]
  );
  const femDeflectionPoints = useMemo(
    () => femResult?.nodes.map((n) => ({ x: n.x, y: n.displacementM * 1000 })),
    [femResult]
  );
  const momentPoints = useMemo(() => samples.map((s) => ({ x: s.x, y: s.momentNm })), [samples]);
  const shearPoints = useMemo(() => samples.map((s) => ({ x: s.x, y: s.shearN })), [samples]);

  return (
    <section className="diagrams-grid" aria-label="Engineering diagrams">
      <DiagramChart
        title="Deflection y(x)"
        unit="mm"
        color="#2563eb"
        fillColor="rgba(37, 99, 235, 0.12)"
        length={params.length}
        points={deflectionPoints}
        overlayPoints={femDeflectionPoints}
        invertY
        subtitle="Line: analytical · Dots: FE nodes (+ downward)"
      />
      <DiagramChart
        title="Bending Moment M(x)"
        unit="N·m"
        color="#dc2626"
        fillColor="rgba(220, 38, 38, 0.11)"
        length={params.length}
        points={momentPoints}
        subtitle="Drives flexural bending stress σ = M·y / I"
      />
      <DiagramChart
        title="Shear Force V(x)"
        unit="N"
        color="#059669"
        fillColor="rgba(5, 150, 105, 0.11)"
        length={params.length}
        points={shearPoints}
        subtitle="Internal transverse force along span"
      />
    </section>
  );
}
