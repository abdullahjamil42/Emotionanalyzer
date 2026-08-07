'use client';

import Link from 'next/link';
import { useRef, useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://127.0.0.1:8000';

type UploadState = 'idle' | 'uploading' | 'success' | 'error';

export default function HomePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [filename, setFilename] = useState('');
  const [recentSessions, setRecentSessions] = useState<any[]>([]);

  useEffect(() => {
    fetch(`${BACKEND_URL}/sessions`)
      .then(r => r.json())
      .then(data => {
        if (data) {
          // Sort or take recent complete sessions
          setRecentSessions(data.slice(-3).reverse());
        }
      })
      .catch(e => console.error('Failed to load recent sessions:', e));
  }, []);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFilename(file.name);
    setUploadState('uploading');
    setUploadProgress(0);
    setErrorMsg('');

    const formData = new FormData();
    formData.append('file', file);

    try {
      const progressInterval = setInterval(() => {
        setUploadProgress(prev => (prev < 85 ? prev + 10 : prev));
      }, 300);

      const res = await fetch(`${BACKEND_URL}/analyze`, {
        method: 'POST',
        body: formData,
      });

      clearInterval(progressInterval);
      setUploadProgress(100);

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Upload failed');
      }

      const data = await res.json();
      setSessionId(data.session_id);
      setUploadState('success');

      setTimeout(() => {
        router.push(`/my-sessions?session_id=${data.session_id}`);
      }, 1500);

    } catch (err: unknown) {
      setUploadState('error');
      const msg = err instanceof Error ? err.message : 'Connection failed. Is the backend running?';
      setErrorMsg(msg);
      setUploadProgress(0);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const triggerUpload = () => {
    if (uploadState === 'uploading') return;
    fileInputRef.current?.click();
  };

  const resetUpload = () => {
    setUploadState('idle');
    setUploadProgress(0);
    setErrorMsg('');
    setFilename('');
    setSessionId(null);
  };

  return (
    <div className="page-container">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*"
        style={{ display: 'none' }}
        onChange={handleFileSelected}
      />

      {/* Telemetry Badge */}
      <div
        className="page-badge"
        style={{
          gap: '8px',
          color: 'var(--success)',
          background: 'rgba(16, 185, 129, 0.12)',
          borderColor: 'rgba(16, 185, 129, 0.2)',
          display: 'inline-flex',
          alignItems: 'center'
        }}
      >
        <span className="live-dot" style={{ backgroundColor: 'var(--success)', width: '6px', height: '6px', borderRadius: '50%' }} />
        <span>SYSTEM OPERATIONAL — AI COGNITIVE CORE ON</span>
      </div>

      {/* Title */}
      <h1 className="page-title">AI Emotion Intelligence Platform</h1>
      <p className="page-subtitle">Real-time sentiment tracking, facial expression telemetry, and deep behavioral analytics.</p>

      {/* Upload status banner */}
      {uploadState === 'error' && (
        <div style={{
          marginBottom: '20px',
          padding: '14px 20px',
          borderRadius: '10px',
          background: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.2)',
          color: '#ef4444',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          fontSize: '13px',
          fontWeight: '600'
        }}>
          <span>&#9888; {errorMsg}</span>
          <button onClick={resetUpload} style={{ cursor: 'pointer', background: 'none', border: 'none', color: '#ef4444', fontWeight: '700', fontSize: '18px' }}>&#215;</button>
        </div>
      )}

      {uploadState === 'success' && (
        <div style={{
          marginBottom: '20px',
          padding: '14px 20px',
          borderRadius: '10px',
          background: 'rgba(16, 185, 129, 0.08)',
          border: '1px solid rgba(16, 185, 129, 0.2)',
          color: '#10b981',
          fontSize: '13px',
          fontWeight: '600',
          display: 'flex',
          alignItems: 'center',
          gap: '10px'
        }}>
          <span className="live-dot" style={{ backgroundColor: '#10b981', width: '6px', height: '6px', borderRadius: '50%', flexShrink: 0 }} />
          <span>
            &#10003; {filename} uploaded &#8212; Session{' '}
            <code style={{ background: 'rgba(16, 185, 129, 0.1)', padding: '1px 6px', borderRadius: '4px' }}>{sessionId}</code>{' '}
            created. Redirecting&#8230;
          </span>
        </div>
      )}

      {/* Quick Nav Cards */}
      <div className="grid-2" style={{ marginBottom: '24px' }}>
        <div className="card">
          <Link href="/dashboard" className="home-nav-card" style={{ padding: '18px 22px' }}>
            <div className="home-nav-card-left">
              <div className="home-nav-icon" style={{ background: 'rgba(219, 39, 119, 0.10)', color: 'var(--accent)', borderColor: 'rgba(219, 39, 119, 0.2)' }}>
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="2" y="2" width="6" height="6" rx="1.5"/>
                  <rect x="10" y="2" width="6" height="6" rx="1.5"/>
                  <rect x="2" y="10" width="6" height="6" rx="1.5"/>
                  <rect x="10" y="10" width="6" height="6" rx="1.5"/>
                </svg>
              </div>
              <div>
                <div className="home-nav-title" style={{ fontSize: '14.5px', fontWeight: '700' }}>Dashboard Hub</div>
                <div className="home-nav-sub">Stats, trends &amp; session history</div>
              </div>
            </div>
            <span className="chevron" style={{ color: 'var(--accent)', fontSize: '20px', fontWeight: '700' }}>&#8250;</span>
          </Link>
        </div>

        <div className="card">
          <Link href="/live-screen" className="home-nav-card" style={{ padding: '18px 22px' }}>
            <div className="home-nav-card-left">
              <div className="home-nav-icon" style={{ background: 'rgba(168, 85, 247, 0.1)', color: 'var(--color-focused)', borderColor: 'rgba(168, 85, 247, 0.2)' }}>
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="2" y="3" width="14" height="10" rx="1.5"/>
                  <path d="M6 15h6M9 13v2"/>
                </svg>
              </div>
              <div>
                <div className="home-nav-title" style={{ fontSize: '14.5px', fontWeight: '700' }}>Live Screen</div>
                <div className="home-nav-sub">Real-time emotion tracking + transcription</div>
              </div>
            </div>
            <span className="chevron" style={{ color: 'var(--color-focused)', fontSize: '20px', fontWeight: '700' }}>&#8250;</span>
          </Link>
        </div>
      </div>

      {/* Action Cards */}
      <div className="grid-2" style={{ marginBottom: '40px' }}>
        {/* Record New Session */}
        <div className="card" style={{ overflow: 'hidden' }}>
          <Link href="/live-screen" className="action-card" style={{ display: 'flex', textDecoration: 'none', color: 'inherit', padding: '48px 32px' }}>
            <div className="action-icon-wrap" style={{ background: 'rgba(219, 39, 119, 0.06)', borderColor: 'rgba(219, 39, 119, 0.2)', color: 'var(--accent)', borderRadius: '16px' }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                <circle cx="12" cy="13" r="4"/>
              </svg>
            </div>
            <div className="action-title" style={{ fontSize: '17px', fontWeight: '700', marginTop: '12px' }}>Record New Session</div>
            <div className="action-sub" style={{ color: 'var(--text-secondary)' }}>Use your webcam to analyze facial expressions live</div>
            <span className="action-link" style={{ color: 'var(--accent)', fontWeight: '600', marginTop: '8px' }}>
              Launch Recorder &#8250;
            </span>
          </Link>
        </div>

        {/* Upload Recording — wired to FastAPI backend */}
        <div className="card" style={{ overflow: 'hidden' }}>
          <div
            className="action-card"
            onClick={triggerUpload}
            style={{
              padding: '48px 32px',
              cursor: uploadState === 'uploading' ? 'not-allowed' : 'pointer',
              opacity: uploadState === 'uploading' ? 0.8 : 1,
            }}
          >
            <div className="action-icon-wrap" style={{ background: 'rgba(168, 85, 247, 0.07)', borderColor: 'rgba(168, 85, 247, 0.2)', color: 'var(--color-focused)', borderRadius: '16px' }}>
              {uploadState === 'uploading' ? (
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: 'spin 1s linear infinite' }}>
                  <circle cx="12" cy="12" r="10" strokeOpacity="0.2"/>
                  <path d="M22 12a10 10 0 0 1-10 10"/>
                </svg>
              ) : (
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>
                </svg>
              )}
            </div>

            <div className="action-title" style={{ fontSize: '17px', fontWeight: '700', marginTop: '12px' }}>
              {uploadState === 'uploading' ? 'Analyzing&#8230;' : 'Upload Recording'}
            </div>
            <div className="action-sub" style={{ color: 'var(--text-secondary)' }}>
              {uploadState === 'uploading'
                ? `Processing ${filename}`
                : 'Import and analyze an existing video file'}
            </div>

            {uploadState === 'uploading' && (
              <div style={{ width: '100%', marginTop: '14px', background: 'rgba(168,85,247,0.1)', borderRadius: '999px', height: '5px', overflow: 'hidden' }}>
                <div style={{
                  height: '100%',
                  borderRadius: '999px',
                  background: 'linear-gradient(90deg, #a855f7, #db2777)',
                  width: `${uploadProgress}%`,
                  transition: 'width 0.3s ease'
                }} />
              </div>
            )}

            {uploadState === 'idle' && (
              <span className="action-link" style={{ color: 'var(--color-focused)', fontWeight: '600', marginTop: '8px' }}>
                Browse Files &#8250;
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Recent Sessions */}
      <div className="section-title" style={{ fontSize: '16px', fontWeight: '700', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{ width: '4px', height: '14px', background: 'var(--accent)', borderRadius: '2px', display: 'inline-block' }} />
        Recent Telemetry Sessions
      </div>
      <div className="card" style={{ overflow: 'hidden' }}>
        {recentSessions.length > 0 ? (
          recentSessions.map((s, i) => {
            const faceDom = s.face_emotion_summary?.dominant || 'neutral';
            return (
              <Link href={`/my-sessions?session_id=${s.session_id}`} key={s.session_id} className="session-row" style={{ textDecoration: 'none', color: 'inherit', padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: i < recentSessions.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none' }}>
                <div className="session-row-left">
                  <div className="session-thumb" style={{ background: 'rgba(168, 85, 247, 0.04)', borderColor: 'var(--border)' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2">
                      <polygon points="23 7 16 12 23 17 23 7"/>
                      <rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
                    </svg>
                  </div>
                  <div>
                    <div className="session-name" style={{ fontSize: '14px', fontWeight: '600' }}>{s.original_filename || `Session Run #${s.session_id.slice(0, 5)}`}</div>
                    <div className="session-meta" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>ID: {s.session_id}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  {s.face_emotion_summary && (
                    <div className="session-score" style={{ color: '#a855f7', fontSize: '14px', fontWeight: '700', background: 'rgba(168, 85, 247, 0.15)', padding: '4px 10px', borderRadius: '6px', border: '1px solid rgba(168, 85, 247, 0.3)' }}>
                      Dominant: {faceDom.toUpperCase()}
                    </div>
                  )}
                  <span style={{ color: 'var(--text-muted)' }}>&#8250;</span>
                </div>
              </Link>
            );
          })
        ) : (
          <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted)', fontSize: '13px' }}>
            No recent sessions found. Upload a video above to begin!
          </div>
        )}
      </div>

      <style jsx global>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
