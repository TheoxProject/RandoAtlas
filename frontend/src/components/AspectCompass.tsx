import type { AspectDirection } from '../types/route';

const DIRECTIONS: { dir: AspectDirection; angleDeg: number }[] = [
  { dir: 'N', angleDeg: 0 },
  { dir: 'NE', angleDeg: 45 },
  { dir: 'E', angleDeg: 90 },
  { dir: 'SE', angleDeg: 135 },
  { dir: 'S', angleDeg: 180 },
  { dir: 'SW', angleDeg: 225 },
  { dir: 'W', angleDeg: 270 },
  { dir: 'NW', angleDeg: 315 },
];

interface AspectCompassProps {
  selected: string[];
  onToggle?: (dir: AspectDirection) => void;
  size?: number;
  readOnly?: boolean;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function sectorPath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  centerDeg: number,
  spanDeg: number,
): string {
  const startDeg = centerDeg - spanDeg / 2;
  const endDeg = centerDeg + spanDeg / 2;
  const p1 = polarToCartesian(cx, cy, outerR, startDeg);
  const p2 = polarToCartesian(cx, cy, outerR, endDeg);
  const p3 = polarToCartesian(cx, cy, innerR, endDeg);
  const p4 = polarToCartesian(cx, cy, innerR, startDeg);

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function AspectCompass({
  selected,
  onToggle,
  size = 128,
  readOnly = false,
}: AspectCompassProps) {
  const cx = 64;
  const cy = 64;
  const normalized = new Set(selected.map((s) => s.toUpperCase()));

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      className="select-none"
      aria-label="Slope aspect compass"
    >
      <circle
        cx={cx}
        cy={cy}
        r={58}
        fill="rgba(15, 23, 42, 0.7)"
        stroke="rgba(148, 163, 184, 0.2)"
        strokeWidth={1}
      />
      {DIRECTIONS.map(({ dir, angleDeg }) => {
        const active = normalized.has(dir);
        const labelPos = polarToCartesian(cx, cy, 40, angleDeg);
        const path = sectorPath(cx, cy, 20, 56, angleDeg, 41);
        return (
          <g
            key={dir}
            onClick={() => !readOnly && onToggle?.(dir)}
            className={readOnly ? '' : 'cursor-pointer group'}
          >
            <path
              d={path}
              fill={active ? 'rgba(56, 189, 248, 0.38)' : 'rgba(30, 41, 59, 0.7)'}
              stroke={active ? '#38bdf8' : 'rgba(148, 163, 184, 0.22)'}
              strokeWidth={active ? 1.5 : 0.8}
              className={readOnly ? '' : 'transition-colors hover:fill-sky-500/25'}
            />
            <text
              x={labelPos.x}
              y={labelPos.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="10"
              fontWeight={active ? 700 : 500}
              fill={active ? '#f0f9ff' : '#94a3b8'}
              className="pointer-events-none font-mono-tabular"
            >
              {dir}
            </text>
          </g>
        );
      })}
      <circle
        cx={cx}
        cy={cy}
        r={15}
        fill="rgba(2, 6, 23, 0.9)"
        stroke="rgba(148, 163, 184, 0.28)"
        strokeWidth={1}
      />
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="8"
        fontWeight={600}
        fill="#64748b"
      >
        ASP
      </text>
    </svg>
  );
}
