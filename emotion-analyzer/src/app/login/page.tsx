'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.replace('/');
    });
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);

    try {
      if (mode === 'signup') {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setInfo('Account created! Check your email to confirm, then log in.');
        setMode('login');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace('/');
      }
    } catch (err: any) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
      position: 'relative',
    }}>
      {/* Background glow orbs */}
      <div style={{
        position: 'fixed', top: '20%', left: '10%', width: '500px', height: '500px',
        background: 'radial-gradient(circle, rgba(234,179,8,0.08) 0%, transparent 70%)',
        borderRadius: '50%', pointerEvents: 'none', zIndex: 0,
        animation: 'ambientOrb1 8s ease-in-out infinite'
      }} />
      <div style={{
        position: 'fixed', bottom: '15%', right: '10%', width: '400px', height: '400px',
        background: 'radial-gradient(circle, rgba(99,102,241,0.07) 0%, transparent 70%)',
        borderRadius: '50%', pointerEvents: 'none', zIndex: 0,
        animation: 'ambientOrb2 10s ease-in-out infinite'
      }} />

      {/* Card */}
      <div style={{
        position: 'relative', zIndex: 1,
        width: '100%', maxWidth: '420px',
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(234,179,8,0.15)',
        borderRadius: '20px',
        padding: '40px 36px',
        backdropFilter: 'blur(20px)',
        boxShadow: '0 0 60px rgba(234,179,8,0.06), 0 24px 48px rgba(0,0,0,0.4)',
      }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: '32px' }}>
          <div style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: '52px', height: '52px', borderRadius: '14px', marginBottom: '16px',
            background: 'linear-gradient(135deg, rgba(234,179,8,0.2), rgba(234,179,8,0.05))',
            border: '1px solid rgba(234,179,8,0.3)',
            boxShadow: '0 0 20px rgba(234,179,8,0.15)'
          }}>
            <svg width="24" height="24" viewBox="0 0 16 16" fill="none">
              <path d="M2 8 Q4 2 8 8 Q12 14 14 8" stroke="#eab308" strokeWidth="2" strokeLinecap="round" fill="none"/>
            </svg>
          </div>
          <h1 style={{
            fontSize: '22px', fontWeight: '800', color: 'white',
            marginBottom: '6px', letterSpacing: '-0.5px'
          }}>
            Emotion Analysis System
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>
            {mode === 'login' ? 'Sign in to access your session history' : 'Create your account to get started'}
          </p>
        </div>

        {/* Mode toggle */}
        <div style={{
          display: 'flex', background: 'rgba(255,255,255,0.04)',
          borderRadius: '10px', padding: '3px', marginBottom: '28px',
          border: '1px solid rgba(255,255,255,0.06)'
        }}>
          {(['login', 'signup'] as const).map(m => (
            <button
              key={m}
              onClick={() => { setMode(m); setError(''); setInfo(''); }}
              style={{
                flex: 1, padding: '8px',
                borderRadius: '8px', border: 'none',
                fontSize: '13px', fontWeight: '700',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                background: mode === m ? 'rgba(234,179,8,0.15)' : 'transparent',
                color: mode === m ? '#eab308' : 'var(--text-muted)',
                boxShadow: mode === m ? '0 0 12px rgba(234,179,8,0.1)' : 'none',
              }}
            >
              {m === 'login' ? 'Log In' : 'Sign Up'}
            </button>
          ))}
        </div>

        {/* Alerts */}
        {error && (
          <div style={{
            padding: '12px 16px', borderRadius: '10px', marginBottom: '20px',
            background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
            color: '#f87171', fontSize: '13px', fontWeight: '600'
          }}>
            ⚠ {error}
          </div>
        )}
        {info && (
          <div style={{
            padding: '12px 16px', borderRadius: '10px', marginBottom: '20px',
            background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)',
            color: '#34d399', fontSize: '13px', fontWeight: '600'
          }}>
            ✓ {info}
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: 'var(--text-muted)', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Email Address
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              style={{
                width: '100%', padding: '11px 14px', borderRadius: '10px',
                background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)',
                color: 'white', fontSize: '14px', outline: 'none',
                transition: 'border-color 0.2s ease', boxSizing: 'border-box',
                fontFamily: 'inherit'
              }}
              onFocus={e => e.target.style.borderColor = 'rgba(234,179,8,0.5)'}
              onBlur={e => e.target.style.borderColor = 'rgba(255,255,255,0.1)'}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: 'var(--text-muted)', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              placeholder={mode === 'signup' ? 'At least 6 characters' : '••••••••'}
              style={{
                width: '100%', padding: '11px 14px', borderRadius: '10px',
                background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)',
                color: 'white', fontSize: '14px', outline: 'none',
                transition: 'border-color 0.2s ease', boxSizing: 'border-box',
                fontFamily: 'inherit'
              }}
              onFocus={e => e.target.style.borderColor = 'rgba(234,179,8,0.5)'}
              onBlur={e => e.target.style.borderColor = 'rgba(255,255,255,0.1)'}
            />
          </div>

          <button
            id="auth-submit"
            type="submit"
            disabled={loading}
            style={{
              marginTop: '8px',
              padding: '13px',
              borderRadius: '10px',
              border: '1px solid rgba(234,179,8,0.4)',
              background: loading ? 'rgba(234,179,8,0.05)' : 'linear-gradient(135deg, rgba(234,179,8,0.2), rgba(234,179,8,0.08))',
              color: loading ? 'var(--text-muted)' : '#eab308',
              fontSize: '14px', fontWeight: '800',
              cursor: loading ? 'not-allowed' : 'pointer',
              transition: 'all 0.2s ease',
              letterSpacing: '0.04em',
              boxShadow: loading ? 'none' : '0 0 20px rgba(234,179,8,0.12)',
              fontFamily: 'inherit'
            }}
          >
            {loading ? 'Please wait...' : mode === 'login' ? '→ Sign In' : '→ Create Account'}
          </button>
        </form>

        <p style={{ textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)', marginTop: '24px', marginBottom: 0 }}>
          {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
          <button
            onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); setInfo(''); }}
            style={{ background: 'none', border: 'none', color: '#eab308', fontWeight: '700', cursor: 'pointer', fontSize: '12px', padding: 0 }}
          >
            {mode === 'login' ? 'Sign Up' : 'Log In'}
          </button>
        </p>
      </div>
    </div>
  );
}
