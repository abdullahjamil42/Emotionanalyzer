interface EngagementChartProps {
  data: { day: string; value: number }[];
}

export default function EngagementChart({ data }: EngagementChartProps) {
  const width = 540;
  const height = 160;
  const paddingX = 36;
  const paddingY = 20;
  const chartW = width - paddingX * 2;
  const chartH = height - paddingY * 2;

  const minVal = 40;
  const maxVal = 100;
  const range = maxVal - minVal;

  const getX = (i: number) => paddingX + (i / (data.length - 1)) * chartW;
  const getY = (v: number) => paddingY + chartH - ((v - minVal) / range) * chartH;

  const pathD = data
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${getX(i)} ${getY(d.value)}`)
    .join(' ');

  const areaD = `${pathD} L ${getX(data.length - 1)} ${height - paddingY} L ${getX(0)} ${height - paddingY} Z`;

  // Y axis labels
  const yLabels = [100, 85, 70, 55, 40];

  return (
    <svg viewBox={`0 0 ${width} ${height + 24}`} width="100%" style={{ overflow: 'visible' }}>
      <defs>
        {/* Line Gradient */}
        <linearGradient id="chart-line-grad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#a855f7" />
          <stop offset="100%" stopColor="#db2777" />
        </linearGradient>
        {/* Area Gradient */}
        <linearGradient id="chart-area-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#a855f7" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#a855f7" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Grid lines */}
      {yLabels.map((v) => (
        <g key={v}>
          <line
            x1={paddingX}
            y1={getY(v)}
            x2={width - paddingX}
            y2={getY(v)}
            stroke="rgba(168, 85, 247, 0.12)"
            strokeWidth="1"
            strokeDasharray="4 3"
          />
          <text
            x={paddingX - 10}
            y={getY(v) + 4}
            textAnchor="end"
            fontSize="10"
            fontWeight="500"
            fill={v === 85 ? '#f59e0b' : v === 40 ? '#ef4444' : 'var(--text-muted)'}
          >
            {v}%
          </text>
        </g>
      ))}

      {/* Area under the line */}
      <path d={areaD} fill="url(#chart-area-grad)" />

      {/* Trend line */}
      <path d={pathD} fill="none" stroke="url(#chart-line-grad)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />

      {/* Data points */}
      {data.map((d, i) => (
        <g key={i}>
          {/* Outer glow ring */}
          <circle cx={getX(i)} cy={getY(d.value)} r="6" fill="#a855f7" fillOpacity="0.2" />
          {/* Inner point */}
          <circle cx={getX(i)} cy={getY(d.value)} r="3" fill="#ffffff" />
        </g>
      ))}

      {/* X axis labels */}
      {data.map((d, i) => (
        <text
          key={d.day}
          x={getX(i)}
          y={height + 16}
          textAnchor="middle"
          fontSize="10"
          fontWeight="600"
          fill="var(--text-secondary)"
        >
          {d.day}
        </text>
      ))}
    </svg>
  );
}
