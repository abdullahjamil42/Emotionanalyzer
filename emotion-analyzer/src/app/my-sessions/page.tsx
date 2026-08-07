'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://127.0.0.1:8000';

const EMOTION_COLORS: Record<string, string> = {
  happy:    '#10b981',
  neutral:  '#94a3b8',
  surprise: '#f59e0b',
  angry:    '#ef4444',
  anger:    '#ef4444',
  sad:      '#6366f1',
  fear:     '#a855f7',
  disgust:  '#f97316',
  'no face detected': '#4b5563',
  'no voice detected': '#4b5563',
};
const emotionColor = (e: string) => EMOTION_COLORS[e?.toLowerCase()] ?? '#94a3b8';

type FaceFrame      = { timestamp: number; emotion: string; scores: Record<string, number> };
type FaceSummary    = { dominant: string | null; percentages: Record<string, number>; avg_scores: Record<string, number>; frames_analyzed: number };
type VoiceFrame     = { timestamp: number; emotion: string; scores: Record<string, number> };
type VoiceSummary   = { dominant: string | null; percentages: Record<string, number>; avg_scores: Record<string, number>; chunks_analyzed: number };

type SessionData    = {
  session_id: string;
  original_filename?: string;
  status: string;
  face_emotion_frames?: FaceFrame[];
  face_emotion_summary?: FaceSummary;
  voice_emotion_frames?: VoiceFrame[];
  voice_emotion_summary?: VoiceSummary;
};

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function SessionView() {
  const params    = useSearchParams();
  const router    = useRouter();
  const sessionId = params.get('session_id');

  const [session,    setSession]    = useState<SessionData | null>(null);
  const [sessions,   setSessions]   = useState<SessionData[]>([]);
  const [loading,    setLoading]    = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [activeTab,  setActiveTab]  = useState<'facial' | 'voice'>('facial');
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const { session: authSession, user } = useAuth();

  useEffect(() => {
    if (!user) return; // wait for auth
    const uid = user.id;
    const token = authSession?.access_token;
    const authHeaders: HeadersInit = token ? { 'Authorization': `Bearer ${token}` } : {};
    setCurrentUserId(user.email || uid);
    setLoading(true);
    setFetchError('');
    if (sessionId) {
      fetch(`${BACKEND_URL}/session/${sessionId}`, { headers: authHeaders })
        .then(r => { if (!r.ok) throw new Error(`Session not found (${r.status})`); return r.json(); })
        .then((data: SessionData) => { setSession(data); setLoading(false); })
        .catch(e => { setFetchError(e.message); setLoading(false); });
    } else {
      fetch(`${BACKEND_URL}/sessions?user_id=${encodeURIComponent(uid)}`, { headers: authHeaders })
        .then(r => { if (!r.ok) throw new Error(`Failed to load sessions list`); return r.json(); })
        .then((data: SessionData[]) => { setSessions(data || []); setLoading(false); })
        .catch(e => { setFetchError(e.message); setLoading(false); });
    }
  }, [sessionId, user, authSession]);

  if (loading) {
    return (
      <div className="page-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh', color: 'var(--text-secondary)' }}>
        Loading sessions database...
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="page-container" style={{ padding: '24px' }}>
        <div style={{ padding: '14px 20px', background: 'rgba(239,68,68,0.08)', borderRadius: '10px', border: '1px solid rgba(239,68,68,0.2)', color: '#ef4444', fontSize: '13px', fontWeight: '600' }}>
          &#9888; {fetchError}
        </div>
        <div style={{ marginTop: '20px' }}>
          <Link href="/my-sessions" style={{ fontSize: '13px', fontWeight: '600', color: 'var(--accent)', textDecoration: 'none' }}>
            ← View Session History
          </Link>
        </div>
      </div>
    );
  }

  // ── Render Case 1: Session History list ────────────────────────────────────
  if (!sessionId) {
    return (
      <div className="page-container">
        {/* Badge */}
        <div className="page-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--accent)', background: 'var(--accent-light)', borderColor: 'rgba(99,102,241,0.2)' }}>
          <span>SESSION DATABASE</span>
        </div>

        {/* Header */}
        <div className="page-header" style={{ marginBottom: '32px' }}>
          <div>
            <h1 className="page-title" style={{ marginBottom: '6px' }}>Sessions History</h1>
            <p className="page-subtitle" style={{ marginBottom: '8px' }}>
              Access, search, and analyze all your previously uploaded runs.
            </p>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.25)', borderRadius: '999px', padding: '4px 12px' }}>
              <span style={{ fontSize: '11px', color: 'rgba(234,179,8,0.6)', fontWeight: '700' }}>SIGNED IN AS</span>
              <span style={{ fontSize: '12px', color: '#eab308', fontWeight: '800' }}>👤 {currentUserId}</span>
            </div>
          </div>
          <div className="header-actions">
            <Link href="/dashboard" className="btn">
              ← Dashboard
            </Link>
          </div>
        </div>

        {/* Sessions list */}
        <div className="card" style={{ padding: '20px', border: '1px solid rgba(255,255,255,0.08)' }}>
          {sessions.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {sessions.map((s) => {
                const faceDom = s.face_emotion_summary?.dominant || 'none';
                const voiceDom = s.voice_emotion_summary?.dominant || 'none';
                return (
                  <div 
                    key={s.session_id}
                    onClick={() => router.push(`/my-sessions?session_id=${s.session_id}`)}
                    style={{ 
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '14px 18px', background: 'rgba(255,255,255,0.02)', borderRadius: '8px',
                      border: '1px solid rgba(255,255,255,0.04)', cursor: 'pointer', transition: 'all 0.15s ease'
                    }}
                    className="session-list-item"
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ color: 'white', fontWeight: '700', fontSize: '14px' }}>
                        {s.original_filename || `Session Run #${s.session_id.slice(0, 5)}`}
                      </div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                        Session ID: {s.session_id}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
                      {/* Dominant face */}
                      {s.face_emotion_summary && (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                          <span style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: '600' }}>FACE</span>
                          <span style={{ fontSize: '12px', fontWeight: '700', color: emotionColor(faceDom), textTransform: 'capitalize' }}>
                            {faceDom}
                          </span>
                        </div>
                      )}

                      {/* Dominant voice */}
                      {s.voice_emotion_summary && (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                          <span style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: '600' }}>VOICE</span>
                          <span style={{ fontSize: '12px', fontWeight: '700', color: emotionColor(voiceDom), textTransform: 'capitalize' }}>
                            {voiceDom}
                          </span>
                        </div>
                      )}

                      <span style={{ 
                        fontSize: '11px', padding: '2px 8px', borderRadius: '999px', fontWeight: '700',
                        background: s.status === 'complete' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(245, 158, 11, 0.1)',
                        color: s.status === 'complete' ? '#10b981' : '#f59e0b'
                      }}>
                        {s.status.toUpperCase()}
                      </span>

                      <span style={{ fontSize: '12px', color: 'var(--accent)' }}>Analyze →</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)', fontSize: '13px' }}>
              No uploaded sessions found. Upload a video file or record a session to see it here!
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Render Case 2: Session report details ──────────────────────────────────
  const faceFrames: FaceFrame[] = session?.face_emotion_frames ?? [];
  const faceSummary: FaceSummary = session?.face_emotion_summary ?? {
    dominant: 'No Face Detected',
    percentages: {},
    avg_scores: {},
    frames_analyzed: 0,
  };

  const voiceFrames: VoiceFrame[] = session?.voice_emotion_frames ?? [];
  const voiceSummary: VoiceSummary = session?.voice_emotion_summary ?? {
    dominant: 'No Voice Detected',
    percentages: {},
    avg_scores: {},
    chunks_analyzed: 0,
  };

  const dominantFace  = faceSummary.dominant ?? 'neutral';
  const dominantVoice = voiceSummary.dominant ?? 'neutral';

  const activeFrames  = activeTab === 'facial' ? faceFrames : voiceFrames;
  const activeSummary = activeTab === 'facial' ? faceSummary.percentages : voiceSummary.percentages;
  const activeColor   = emotionColor(activeTab === 'facial' ? dominantFace : dominantVoice);

  const topEmotions = Object.entries(activeSummary)
    .filter(([, pct]) => pct > 0)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 6);

  return (
    <div className="page-container">
      {/* Badge */}
      <div className="page-badge" style={{ gap: '8px', color: activeColor, background: `${activeColor}18`, borderColor: `${activeColor}30`, display: 'inline-flex', alignItems: 'center' }}>
        <span className="live-dot" style={{ backgroundColor: activeColor, width: '6px', height: '6px', borderRadius: '50%' }} />
        <span>SESSION REPORT &#8212; {sessionId?.slice(0, 8).toUpperCase()}</span>
      </div>

      {/* Header */}
      <div className="page-header" style={{ marginBottom: '24px' }}>
        <div>
          <h1 className="page-title" style={{ marginBottom: '4px' }}>Session Analytics</h1>
          <p className="page-subtitle" style={{ marginBottom: 0 }}>
            {session?.original_filename || `Session #${sessionId?.slice(0, 8)}`}
          </p>
        </div>
        <div className="header-actions">
          <Link href="/my-sessions" className="btn">
            ← Back to Database
          </Link>
        </div>
      </div>

      {/* Overview Stats grid */}
      <div className="results-grid" style={{ marginBottom: '24px' }}>
        {[
          { label: 'Dominant Face Emotion',  value: dominantFace.charAt(0).toUpperCase() + dominantFace.slice(1),   color: emotionColor(dominantFace) },
          { label: 'Dominant Voice Emotion', value: dominantVoice.charAt(0).toUpperCase() + dominantVoice.slice(1), color: emotionColor(dominantVoice) },
          { label: 'Face Frames Analyzed',   value: String(faceSummary.frames_analyzed),                             color: '#a855f7' },
          { label: 'Voice Audio Chunks',     value: String(voiceSummary.chunks_analyzed),                            color: '#ec4899' },
        ].map(s => (
          <div key={s.label} className="card result-stat-card" style={{ padding: '16px 20px' }}>
            <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: '600', letterSpacing: '0.06em' }}>{s.label}</div>
            <div style={{ fontSize: '20px', fontWeight: '800', marginTop: '10px', color: s.color, textTransform: 'capitalize' }}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* Main 2-col layout */}
      <div className="sessions-layout">

        {/* LEFT — Timeline + Breakdown */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

          {/* Mode Selector Tabs */}
          <div style={{ display: 'flex', gap: '8px', background: 'rgba(255,255,255,0.03)', padding: '4px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <button
              onClick={() => setActiveTab('facial')}
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: '8px',
                border: 'none',
                background: activeTab === 'facial' ? 'rgba(168,85,247,0.2)' : 'transparent',
                color: activeTab === 'facial' ? '#a855f7' : 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: '700',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
            >
              Facial Emotion Timeline
            </button>
            <button
              onClick={() => setActiveTab('voice')}
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: '8px',
                border: 'none',
                background: activeTab === 'voice' ? 'rgba(236,72,153,0.2)' : 'transparent',
                color: activeTab === 'voice' ? '#ec4899' : 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: '700',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
            >
              Voice Emotion Timeline
            </button>
          </div>

          {/* Active Emotion Timeline */}
          <div className="card" style={{ padding: '20px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-secondary)', letterSpacing: '0.1em', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '3px', height: '10px', background: activeColor, borderRadius: '2px' }} />
              {activeTab === 'facial' ? 'FACIAL EMOTION TIMELINE' : 'VOICE EMOTION TIMELINE (SpeechBrain)'}
            </div>
            {activeFrames.length > 0 ? (
              <>
                <div style={{ display: 'flex', gap: '4px', alignItems: 'flex-end', height: '60px' }}>
                  {activeFrames.map((f, i) => {
                    const col   = emotionColor(f.emotion);
                    const conf  = f.scores[f.emotion] ?? 0.5;
                    const h     = Math.max(20, Math.round(conf * 56));
                    const titleText = f.emotion.toLowerCase().includes('no ') 
                      ? `${fmt(f.timestamp)} — ${f.emotion}`
                      : `${fmt(f.timestamp)} — ${f.emotion} (${Math.round(conf * 100)}%)`;
                    return (
                      <div key={i} title={titleText} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', cursor: 'default' }}>
                        <div style={{ width: '100%', height: `${h}px`, background: col, borderRadius: '3px 3px 0 0', opacity: 0.85, transition: 'height 0.4s ease' }} />
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', marginTop: '4px' }}>
                  {activeFrames.map((f, i) => (
                    <div key={i} style={{ flex: 1, height: '4px', background: emotionColor(f.emotion), opacity: 0.7 }} />
                  ))}
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '64px', background: 'rgba(255,255,255,0.02)', borderRadius: '8px', border: '1px dashed rgba(255,255,255,0.1)', color: 'var(--text-muted)', fontSize: '13px' }}>
                No {activeTab === 'facial' ? 'facial' : 'voice'} emotion data captured for this session.
              </div>
            )}
            {/* Legend */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
              {Object.entries(EMOTION_COLORS).map(([em, col]) => (
                <span key={em} style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10px', color: 'var(--text-secondary)' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: col, flexShrink: 0 }} />{em}
                </span>
              ))}
            </div>
          </div>

          {/* Active Breakdown */}
          <div className="card" style={{ padding: '20px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-secondary)', letterSpacing: '0.1em', marginBottom: '16px' }}>
              {activeTab === 'facial' ? 'FACIAL EMOTION BREAKDOWN' : 'VOICE EMOTION BREAKDOWN'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {topEmotions.map(([em, pct]) => (
                <div key={em} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px' }}>
                  <span style={{ width: '66px', fontWeight: '700', color: emotionColor(em), textTransform: 'capitalize', flexShrink: 0 }}>{em}</span>
                  <div style={{ flex: 1, background: 'rgba(255,255,255,0.04)', borderRadius: '999px', height: '6px', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: emotionColor(em), borderRadius: '999px' }} />
                  </div>
                  <span style={{ width: '36px', textAlign: 'right', fontWeight: '700', color: emotionColor(em) }}>{pct.toFixed(0)}%</span>
                </div>
              ))}
              {topEmotions.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>No emotion data yet.</div>}
            </div>
          </div>
        </div>

        {/* RIGHT — Voice Emotion Details */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="card" style={{ padding: '20px', border: '1px solid rgba(255,255,255,0.06)', maxHeight: '480px', overflowY: 'auto' }}>
            <div style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-secondary)', letterSpacing: '0.1em', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '3px', height: '10px', background: '#ec4899', borderRadius: '2px' }} />
              VOICE EMOTION DETAIL (SpeechBrain)
            </div>

            {voiceFrames.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {voiceFrames.map((frame, i) => {
                  const col  = emotionColor(frame.emotion);
                  const conf = frame.scores[frame.emotion] ?? 0;
                  return (
                    <div key={i} style={{ display: 'flex', gap: '10px', padding: '10px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.04)', alignItems: 'center' }}>
                      <span style={{ flexShrink: 0, fontSize: '10px', fontWeight: '700', color: '#ec4899', fontFamily: 'monospace', minWidth: '38px' }}>
                        {fmt(frame.timestamp)}
                      </span>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: col, flexShrink: 0 }} />
                      <span style={{ fontSize: '13px', color: 'white', fontWeight: '600', textTransform: 'capitalize', flex: 1 }}>{frame.emotion}</span>
                      <span style={{ fontSize: '11px', color: col, fontWeight: '700' }}>{Math.round(conf * 100)}%</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '20px 0', textAlign: 'center' }}>
                No voice emotion data for this session.
              </div>
            )}
          </div>

          <div style={{ textAlign: 'center' }}>
            <Link href="/my-sessions" style={{ fontSize: '13px', fontWeight: '600', color: 'var(--accent)', textDecoration: 'none' }}>
              ← Back to Sessions History
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MySessionsPage() {
  return (
    <Suspense fallback={
      <div className="page-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh', color: 'var(--text-secondary)' }}>
        Loading session database...
      </div>
    }>
      <SessionView />
    </Suspense>
  );
}
