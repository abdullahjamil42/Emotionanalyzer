interface EmotionBreakdownProps {
  data: { emotion: string; value: number }[];
}

export default function EmotionBreakdown({ data }: EmotionBreakdownProps) {
  const width = 320;
  const height = 160;
  const paddingLeft = 64;
  const paddingRight = 36;
  const paddingY = 12;
  const barH = 14;
  const gap = (height - paddingY * 2 - barH * data.length) / (data.length - 1);
  const maxVal = 40;
  const chartW = width - paddingLeft - paddingRight;

  const xLabels = [0, 10, 20, 30, 40];

  const emotionColors: Record<string, string> = {
    happy: '#10b981',
    joy: '#10b981',
    neutral: '#64748b',
    focused: '#8b5cf6',
    sad: '#3b82f6',
    surprised: '#f59e0b',
    surprise: '#f59e0b',
    anger: '#ef4444',
  };

  return (
    <svg viewBox={`0 0 ${width} ${height + 24}`} width="100%" style={{ overflow: 'visible' }}>
      {/* X grid */}
      {xLabels.map((v) => {
        const x = paddingLeft + (v / maxVal) * chartW;
        return (
          <g key={v}>
            <line x1={x} y1={paddingY} x2={x} y2={height - paddingY} stroke="rgba(255, 255, 255, 0.05)" strokeWidth="1" strokeDasharray="3 3" />
            <text x={x} y={height + 16} textAnchor="middle" fontSize="10" fontWeight="500" fill="var(--text-muted)">{v}%</text>
          </g>
        );
      })}

      {/* Bars */}
      {data.map((d, i) => {
        const y = paddingY + i * (barH + gap);
        const barW = (d.value / maxVal) * chartW;
        const color = emotionColors[d.emotion.toLowerCase()] || '#6366f1';
        return (
          <g key={d.emotion}>
            <text x={paddingLeft - 8} y={y + barH / 2 + 4} textAnchor="end" fontSize="11" fontWeight="600" fill="var(--text-secondary)">{d.emotion}</text>
            
            {/* Background track */}
            <rect x={paddingLeft} y={y} width={chartW} height={barH} rx="3.5" fill="rgba(255, 255, 255, 0.03)" />
            
            {/* Active bar */}
            <rect x={paddingLeft} y={y} width={barW} height={barH} rx="3.5" fill={color} />
          </g>
        );
      })}
    </svg>
  );
}
