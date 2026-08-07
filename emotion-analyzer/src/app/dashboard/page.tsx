'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import EngagementChart from '@/components/EngagementChart';
import EmotionBreakdown from '@/components/EmotionBreakdown';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://127.0.0.1:8000';

type SessionData = {
  session_id: string;
  original_filename?: string;
  status: string;
  face_emotion_summary?: {
    dominant: string | null;
    percentages: Record<string, number>;
    avg_scores: Record<string, number>;
    frames_analyzed: number;
  };
  voice_emotion_summary?: {
    dominant: string | null;
    percentages: Record<string, number>;
    avg_scores: Record<string, number>;
    chunks_analyzed: number;
  };
};

function fmtDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h}h ${rm}m`;
}

export default function DashboardPage() {
  const [sessions, setSessions] = useState<SessionData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${BACKEND_URL}/sessions`)
      .then((r) => r.json())
      .then((data: SessionData[]) => {
        setSessions(data || []);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to fetch dashboard sessions:', err);
        setLoading(false);
      });
  }, []);

  // 1. Calculate dynamic statistics
  const totalSessions = sessions.length;

  const totalFramesAnalyzed = sessions.reduce(
    (sum, s) => sum + (s.face_emotion_summary?.frames_analyzed || 0),
    0
  );
  // Estimate duration (1 frame per second)
  const totalDurationStr = fmtDuration(totalFramesAnalyzed);

  // Compute average emotion breakdown
  const aggregatedEmotions: Record<string, number> = {
    happy: 0,
    neutral: 0,
    surprise: 0,
    angry: 0,
    sad: 0,
    fear: 0,
    disgust: 0,
  };

  let sessionsWithFaceData = 0;
  sessions.forEach((s) => {
    if (s.face_emotion_summary?.percentages) {
      sessionsWithFaceData++;
      Object.entries(s.face_emotion_summary.percentages).forEach(([emotion, pct]) => {
        const key = emotion.toLowerCase();
        if (key in aggregatedEmotions) {
          aggregatedEmotions[key] += pct;
        }
      });
    }
  });

  const avgEmotions = Object.fromEntries(
    Object.entries(aggregatedEmotions).map(([key, val]) => [
      key,
      sessionsWithFaceData > 0 ? Math.round(val / sessionsWithFaceData) : 0,
    ])
  );

  // Engagement index calculation: % of Happy + Neutral + Surprised
  const avgEngagement =
    sessionsWithFaceData > 0
      ? Math.round(
          (avgEmotions.happy || 0) +
            (avgEmotions.neutral || 0) +
            (avgEmotions.surprise || 0)
        )
      : 0;

  // Find dominant emotion across all sessions
  const dominantEmotion =
    sessionsWithFaceData > 0
      ? Object.entries(avgEmotions).sort((a, b) => b[1] - a[1])[0][0]
      : 'neutral';

  const stats = [
    {
      label: 'TOTAL SESSIONS',
      value: String(totalSessions),
      change: `${sessions.filter(s => s.status === 'complete').length} complete`,
      iconColor: '#6366f1',
      iconBg: 'rgba(99, 102, 241, 0.12)',
      icon: (
        <svg width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="2" y="4" width="10" height="8" rx="1"/>
          <path d="M5 7l2 1.5L9 7"/>
        </svg>
      ),
    },
    {
      label: 'AVG ENGAGEMENT',
      value: `${avgEngagement || 0}%`,
      change: 'Happy + Neutral + Surprised',
      iconColor: '#10b981',
      iconBg: 'rgba(16, 185, 129, 0.12)',
      icon: (
        <svg width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2 10l3-4 3 2 3-6"/>
        </svg>
      ),
    },
    {
      label: 'TOTAL DURATION',
      value: totalDurationStr,
      change: 'Estimated active run time',
      changeNeutral: true,
      iconColor: '#06b6d4',
      iconBg: 'rgba(6, 182, 212, 0.12)',
      icon: (
        <svg width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="7" cy="7" r="5"/>
          <path d="M7 4v3l2 1"/>
        </svg>
      ),
    },
    {
      label: 'DOMINANT EMOTION',
      value: dominantEmotion.charAt(0).toUpperCase() + dominantEmotion.slice(1),
      change: `${avgEmotions[dominantEmotion] || 0}% avg prevalence`,
      iconColor: '#8b5cf6',
      iconBg: 'rgba(139, 92, 246, 0.12)',
      icon: (
        <svg width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="7" cy="7" r="5"/>
          <path d="M4.5 8.5 Q7 10.5 9.5 8.5"/>
          <circle cx="5" cy="6" r="0.75" fill="currentColor"/>
          <circle cx="9" cy="6" r="0.75" fill="currentColor"/>
        </svg>
      ),
    },
  ];

  // Dynamic charts data mapping
  const activeEmotionData = [
    { emotion: 'Happy', value: avgEmotions.happy || 0 },
    { emotion: 'Neutral', value: avgEmotions.neutral || 0 },
    { emotion: 'Surprised', value: avgEmotions.surprise || 0 },
    { emotion: 'Sad', value: avgEmotions.sad || 0 },
    { emotion: 'Angry', value: avgEmotions.angry || 0 },
  ];

  // Map last 7 sessions for engagement trend chart with unique keys
  const last7Sessions = [...sessions].slice(-7);
  const engagementTrend = Array.from({ length: 7 }, (_, i) => {
    const s = last7Sessions[i];
    if (!s) return { day: `Run #${i + 1}`, value: 70 };
    const happy = s.face_emotion_summary?.percentages?.happy || 0;
    const neutral = s.face_emotion_summary?.percentages?.neutral || 0;
    const surprise = s.face_emotion_summary?.percentages?.surprise || 0;
    const val = Math.max(40, Math.round(happy + neutral + surprise));
    return { day: `Run #${i + 1}`, value: val || 70 };
  });

  // Get most recent 4 sessions
  const recentSessions = [...sessions].slice(-4).reverse();

  return (
    <div className="page-container">
      {/* Telemetry Badge */}
      <div 
        className="page-badge" 
        style={{ 
          gap: '8px', 
          color: 'var(--accent)', 
          background: 'var(--accent-light)', 
          borderColor: 'rgba(99, 102, 241, 0.2)',
          display: 'inline-flex',
          alignItems: 'center'
        }}
      >
        <span>ANALYTICS ENGINE v2.5</span>
      </div>

      {/* Header */}
      <div className="page-header" style={{ marginBottom: '32px' }}>
        <div>
          <h1 className="page-title" style={{ marginBottom: '6px' }}>Overview</h1>
          <p className="page-subtitle" style={{ marginBottom: 0 }}>
            Your emotion analysis summary and{' '}
            <span style={{ color: 'var(--accent)', fontWeight: '600' }}>quick actions</span>.
          </p>
        </div>
        <div className="header-actions">
          <Link href="/live-screen" className="btn btn-primary">
            <svg width="14" height="14" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="1" y="2" width="11" height="8" rx="1"/>
              <path d="M4.5 11h4M6.5 10v1"/>
            </svg>
            Live Screen
          </Link>
        </div>
      </div>

      {loading ? (
        <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--text-secondary)' }}>
          Loading dashboard telemetry...
        </div>
      ) : (
        <>
          {/* Stat Cards */}
          <div className="grid-4" style={{ marginBottom: '24px' }}>
            {stats.map((s) => (
              <div key={s.label} className="card stat-card" style={{ overflow: 'hidden' }}>
                <div className="stat-card-header">
                  <span className="stat-label" style={{ fontSize: '10.5px' }}>{s.label}</span>
                  <div 
                    className="stat-icon" 
                    style={{ 
                      color: s.iconColor, 
                      background: s.iconBg, 
                      borderColor: `${s.iconColor}22`,
                      boxShadow: `0 0 10px ${s.iconColor}15`
                    }}
                  >
                    {s.icon}
                  </div>
                </div>
                <div className="stat-value" style={{ fontSize: '28px', color: 'white', fontWeight: '800' }}>{s.value}</div>
                <div 
                  className={`stat-change ${s.changeNeutral ? 'neutral' : ''}`}
                  style={{
                    fontSize: '11.5px',
                    fontWeight: '600',
                    color: s.changeNeutral ? 'var(--text-muted)' : 'var(--success)'
                  }}
                >
                  {s.change}
                </div>
              </div>
            ))}
          </div>

          {/* Charts */}
          <div className="grid-2" style={{ marginBottom: '24px' }}>
            <div className="card chart-card" style={{ padding: '24px' }}>
              <div className="chart-card-header" style={{ marginBottom: '20px' }}>
                <span className="chart-title" style={{ fontSize: '15px', fontWeight: '700', color: 'white' }}>Engagement Trend (Last 7 Runs)</span>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="var(--accent)" strokeWidth="2" className="chart-icon">
                  <path d="M2 10 Q5 4 8 8 Q11 12 14 6"/>
                </svg>
              </div>
              <EngagementChart data={engagementTrend} />
            </div>

            <div className="card chart-card" style={{ padding: '24px' }}>
              <div className="chart-card-header" style={{ marginBottom: '20px' }}>
                <span className="chart-title" style={{ fontSize: '15px', fontWeight: '700', color: 'white' }}>Emotion Breakdown</span>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#8b5cf6" strokeWidth="2" className="chart-icon">
                  <circle cx="8" cy="8" r="6"/>
                  <path d="M5 9 Q8 11 11 9"/>
                  <circle cx="5.5" cy="6.5" r="1" fill="currentColor"/>
                  <circle cx="10.5" cy="6.5" r="1" fill="currentColor"/>
                </svg>
              </div>
              <EmotionBreakdown data={activeEmotionData} />
            </div>
          </div>

          {/* Recent Runs List */}
          <div className="card" style={{ padding: '20px', border: '1px solid rgba(255,255,255,0.08)' }}>
            <div style={{ fontSize: '13px', fontWeight: '700', color: 'white', marginBottom: '14px' }}>Recent Uploaded Sessions</div>
            {recentSessions.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {recentSessions.map((s) => (
                  <Link 
                    key={s.session_id} 
                    href={`/my-sessions?session_id=${s.session_id}`}
                    style={{ 
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '12px 16px', background: 'rgba(255,255,255,0.02)', borderRadius: '8px',
                      border: '1px solid rgba(255,255,255,0.04)', textDecoration: 'none', transition: 'all 0.15s ease'
                    }}
                    className="session-list-item"
                  >
                    <div>
                      <div style={{ color: 'white', fontWeight: '600', fontSize: '13px' }}>{s.original_filename || `Session ${s.session_id.slice(0, 8)}`}</div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '2px' }}>ID: {s.session_id}</div>
                    </div>
                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                      <span style={{ 
                        fontSize: '11px', padding: '2px 8px', borderRadius: '999px', fontWeight: '700',
                        background: s.status === 'complete' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(245, 158, 11, 0.1)',
                        color: s.status === 'complete' ? '#10b981' : '#f59e0b'
                      }}>
                        {s.status.toUpperCase()}
                      </span>
                      {s.face_emotion_summary && (
                        <span style={{ fontSize: '12px', fontWeight: '700', color: '#a855f7' }}>
                          Dominant: {s.face_emotion_summary.dominant}
                        </span>
                      )}
                      <span style={{ fontSize: '12px', color: 'var(--accent)' }}>View Report →</span>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)', fontSize: '13px' }}>
                No uploaded sessions found. Upload a video file or record a session to see it here!
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
