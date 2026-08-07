'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://127.0.0.1:8000';

const EMOTION_METADATA: Record<string, { name: string; icon: string; color: string }> = {
  happy:    { name: 'Happy',     icon: '😊', color: '#10b981' },
  neutral:  { name: 'Neutral',   icon: '😐', color: '#64748b' },
  surprise: { name: 'Surprised', icon: '😮', color: '#f59e0b' },
  angry:    { name: 'Angry',     icon: '😡', color: '#ef4444' },
  sad:      { name: 'Sad',       icon: '😢', color: '#6366f1' },
  fear:     { name: 'Fearful',   icon: '😨', color: '#a855f7' },
  disgust:  { name: 'Disgusted', icon: '🤢', color: '#f97316' },
};

// MediaPipe landmark indices for lips
const UPPER_LIP_LM = 13;
const LOWER_LIP_LM = 14;
const LIP_SPEAK_THRESHOLD = 0.016; // normalized delta to consider "speaking"
const LIP_BUFFER_SIZE = 8;         // rolling frames to smooth isSpeaking

const VOCAL_EMOTION_METADATA: Record<string, { name: string; icon: string; color: string }> = {
  anger:    { name: 'Anger',     icon: '😡', color: '#ef4444' },
  fear:     { name: 'Fearful',   icon: '😨', color: '#a855f7' },
  happy:    { name: 'Happy',     icon: '😊', color: '#10b981' },
  neutral:  { name: 'Neutral',   icon: '😐', color: '#64748b' },
  sad:      { name: 'Sad',       icon: '😢', color: '#6366f1' },
  surprise: { name: 'Surprised', icon: '😮', color: '#f59e0b' },
};

// Helper functions for WAV encoding
function bufferToWav(buffer: AudioBuffer): Blob {
  const numOfChan = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  let result: Float32Array;
  
  if (numOfChan === 1) {
    result = buffer.getChannelData(0);
  } else {
    const c0 = buffer.getChannelData(0);
    const c1 = buffer.getChannelData(1);
    result = new Float32Array(c0.length);
    for (let i = 0; i < c0.length; i++) {
      result[i] = (c0[i] + c1[i]) / 2;
    }
  }
  
  return encodeWAV(result, sampleRate);
}

function encodeWAV(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, samples.length * 2, true);
  
  floatTo16BitPCM(view, 44, samples);
  
  return new Blob([view], { type: 'audio/wav' });
}

function floatTo16BitPCM(output: DataView, offset: number, input: Float32Array) {
  for (let i = 0; i < input.length; i++, offset += 2) {
    let s = Math.max(-1, Math.min(1, input[i]));
    output.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
  }
}

function writeString(view: DataView, offset: number, string: string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

function resampleAudioBuffer(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return samples;
  const ratio = fromRate / toRate;
  const newLength = Math.round(samples.length / ratio);
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const origIndex = i * ratio;
    const index1 = Math.floor(origIndex);
    const index2 = Math.min(index1 + 1, samples.length - 1);
    const fraction = origIndex - index1;
    result[i] = samples[index1] * (1 - fraction) + samples[index2] * fraction;
  }
  return result;
}

type StreamMode = 'single' | 'multi';

export default function LiveScreenPage() {
  const router = useRouter();
  const { session: authSession } = useAuth();
  const [micOn, setMicOn]                 = useState(true);
  const [sessionActive, setSessionActive] = useState(false);
  const [streamMode, setStreamMode]       = useState<StreamMode>('single');
  const [isSpeaking, setIsSpeaking]       = useState(false);
  const [recordingSessionId, setRecordingSessionId] = useState<string | null>(null);
  const recordingSessionIdRef = useRef<string | null>(null);
  const [emotionScores, setEmotionScores] = useState<Record<string, number>>({
    happy: 0, neutral: 1.0, surprise: 0, angry: 0, sad: 0, fear: 0, disgust: 0,
  });
  const [dominantEmotion, setDominantEmotion] = useState('neutral');
  const [vocalEmotionScores, setVocalEmotionScores] = useState<Record<string, number>>({
    anger: 0, fear: 0, happy: 0, neutral: 1.0, sad: 0, surprise: 0,
  });
  const [dominantVocalEmotion, setDominantVocalEmotion] = useState('neutral');
  const [processedFrames, setProcessedFrames] = useState(0);
  const [elapsedSeconds, setElapsedSeconds]   = useState(0);
  const [scriptsLoaded, setScriptsLoaded]     = useState(false);
  const [detectedFaces, setDetectedFaces] = useState<any[]>([]);
  const [selectedFaceId, setSelectedFaceId] = useState<number>(1);

  // Auto-select first face if current selectedFaceId is not in detectedFaces
  useEffect(() => {
    if (detectedFaces.length > 0) {
      const exists = detectedFaces.some(f => f.face_id === selectedFaceId);
      if (!exists) {
        setSelectedFaceId(detectedFaces[0].face_id);
      }
    }
  }, [detectedFaces, selectedFaceId]);

  const videoRef      = useRef<HTMLVideoElement>(null);
  const canvasRef     = useRef<HTMLCanvasElement>(null);
  const meshCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef     = useRef<MediaStream | null>(null);
  const faceMeshRef   = useRef<any>(null);
  const animationFrameId = useRef<number | null>(null);
  const detectedFacesRef = useRef<any[]>([]);

  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const pcmSamplesRef = useRef<number[]>([]);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);

  // Rolling buffer for lip distances used to smooth isSpeaking
  const lipBufferRef       = useRef<number[]>([]);
  const isSpeakingRef      = useRef(false);
  const streamModeRef      = useRef<StreamMode>('single');

  // Keep streamModeRef in sync with React state
  useEffect(() => { streamModeRef.current = streamMode; }, [streamMode]);

  const [isPaused, setIsPaused]           = useState(false);
  const isPausedRef                       = useRef(false);
  const sessionActiveRef                  = useRef(sessionActive);
  const micOnRef                          = useRef(micOn);

  useEffect(() => { isPausedRef.current = isPaused; }, [isPaused]);
  useEffect(() => { sessionActiveRef.current = sessionActive; }, [sessionActive]);
  useEffect(() => { micOnRef.current = micOn; }, [micOn]);

  // Automatically register a live session in backend DB when recording starts
  useEffect(() => {
    if (sessionActive) {
      const token = authSession?.access_token;
      const userId = authSession?.user?.id || 'guest';
      fetch(`${BACKEND_URL}/session/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ label: `Live Stream Recording (${new Date().toLocaleTimeString()})`, user_id: userId })
      })
        .then(r => r.json())
        .then(data => {
          if (data.session_id) {
            setRecordingSessionId(data.session_id);
            recordingSessionIdRef.current = data.session_id;
          }
        })
        .catch(e => console.error("Failed to start session:", e));
    }
  }, [sessionActive, authSession]);

  const handleStopSession = async () => {
    const sessId = recordingSessionIdRef.current;

    // 1. Immediately halt all recording refs to block pending frame intervals
    recordingSessionIdRef.current = null;
    sessionActiveRef.current = false;
    setSessionActive(false);

    // 2. Immediately stop audio and video tracks & animation loop synchronously
    if (audioStreamRef.current) {
      try { audioStreamRef.current.getTracks().forEach(t => t.stop()); } catch {}
      audioStreamRef.current = null;
    }
    if (streamRef.current) {
      try { streamRef.current.getTracks().forEach(t => t.stop()); } catch {}
      streamRef.current = null;
    }
    if (animationFrameId.current) {
      cancelAnimationFrame(animationFrameId.current);
      animationFrameId.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    // 3. Finalize session on backend & navigate
    if (sessId) {
      try {
        const token = authSession?.access_token;
        await fetch(`${BACKEND_URL}/session/${sessId}/stop`, {
          method: 'POST',
          headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        router.push(`/my-sessions?session_id=${sessId}`);
      } catch (e) {
        console.error("Failed to stop session:", e);
      }
    }
  };

  // ── Load MediaPipe FaceMesh scripts from CDN ──────────────────────────────
  useEffect(() => {
    const loadScript = (src: string) => new Promise<void>((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });

    Promise.all([
      loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/face_mesh.js'),
      loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/drawing_utils/drawing_utils.js'),
    ])
      .then(() => { setScriptsLoaded(true); })
      .catch(err => console.error('MediaPipe load error:', err));
  }, []);

  // ── Elapsed timer ─────────────────────────────────────────────────────────
  useEffect(() => {
    let t: NodeJS.Timeout;
    if (sessionActive) {
      setElapsedSeconds(0);
      t = setInterval(() => setElapsedSeconds(p => p + 1), 1000);
    } else {
      setElapsedSeconds(0);
    }
    return () => clearInterval(t);
  }, [sessionActive]);

  // ── Audio telemetry recording & processing loop ────────────────────────────
  useEffect(() => {
    let recordingInterval: NodeJS.Timeout;
    
    const startAudioRecording = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioStreamRef.current = stream;
        
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const audioCtx = new AudioCtx();
        audioContextRef.current = audioCtx;

        const source = audioCtx.createMediaStreamSource(stream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        scriptProcessorRef.current = processor;
        pcmSamplesRef.current = [];

        processor.onaudioprocess = (e) => {
          if (isPausedRef.current) return;
          const inputData = e.inputBuffer.getChannelData(0);
          for (let i = 0; i < inputData.length; i++) {
            pcmSamplesRef.current.push(inputData[i]);
          }
        };

        source.connect(processor);
        processor.connect(audioCtx.destination);

        recordingInterval = setInterval(async () => {
          if (isPausedRef.current || !micOnRef.current || !sessionActiveRef.current) return;
          const rawSamples = new Float32Array(pcmSamplesRef.current);
          pcmSamplesRef.current = []; // flush buffer

          if (rawSamples.length < 8000) return; // skip tiny buffers (<0.5s)

          try {
            const resampled = resampleAudioBuffer(rawSamples, audioCtx.sampleRate, 16000);
            const wavBlob = encodeWAV(resampled, 16000);

            const form = new FormData();
            form.append('file', wavBlob, 'chunk.wav');
            const sessId = recordingSessionIdRef.current;
            const query = sessId ? `?session_id=${sessId}` : '';
            const res = await fetch(`${BACKEND_URL}/analyze-audio-frame${query}`, { method: 'POST', body: form });
            if (res.ok) {
              const data = await res.json();
              if (data?.scores) {
                const shouldProcessVoice = streamModeRef.current === 'multi' || isSpeakingRef.current;
                if (shouldProcessVoice) {
                  setVocalEmotionScores(data.scores);
                  if (data.emotion && !data.emotion.includes('No Voice')) {
                    setDominantVocalEmotion(data.emotion);
                  } else {
                    setDominantVocalEmotion('No Voice Detected');
                  }
                } else {
                  setVocalEmotionScores({ anger: 0, fear: 0, happy: 0, neutral: 1.0, sad: 0, surprise: 0 });
                  setDominantVocalEmotion('neutral');
                }
              }
            }
          } catch (err: any) {
            // Log as warning to prevent Next.js dev overlay popups on transient network disconnects
            console.warn("Audio frame fetch skipped (backend offline or reloading):", err?.message || err);
          }
        }, 2500);

      } catch (err) {
        console.error("Microphone access failed:", err);
        setMicOn(false);
      }
    };

    if (sessionActive && micOn) {
      startAudioRecording();
    } else {
      if (scriptProcessorRef.current) {
        try { scriptProcessorRef.current.disconnect(); } catch {}
        scriptProcessorRef.current = null;
      }
      if (audioContextRef.current) {
        try { audioContextRef.current.close(); } catch {}
        audioContextRef.current = null;
      }
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach(t => t.stop());
        audioStreamRef.current = null;
      }
      setVocalEmotionScores({ anger: 0, fear: 0, happy: 0, neutral: 1.0, sad: 0, surprise: 0 });
      setDominantVocalEmotion('neutral');
    }

    return () => {
      clearInterval(recordingInterval);
      if (scriptProcessorRef.current) {
        try { scriptProcessorRef.current.disconnect(); } catch {}
        scriptProcessorRef.current = null;
      }
      if (audioContextRef.current) {
        try { audioContextRef.current.close(); } catch {}
        audioContextRef.current = null;
      }
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach(t => t.stop());
        audioStreamRef.current = null;
      }
    };
  }, [sessionActive, micOn]);

  // ── Main webcam + FaceMesh + backend polling loop ─────────────────────────
  useEffect(() => {
    let frameInterval: NodeJS.Timeout;
    const win = window as any;

    if (sessionActive) {
      // 1. Initialise FaceMesh
      if (scriptsLoaded && win.FaceMesh) {
        const faceMesh = new win.FaceMesh({
          locateFile: (f: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${f}`,
        });

        faceMesh.setOptions({
          maxNumFaces: streamModeRef.current === 'single' ? 1 : 3,
          refineLandmarks: false,
          minDetectionConfidence: 0.5,
          minTrackingConfidence:  0.5,
        });

        faceMesh.onResults((results: any) => {
          const canvas = meshCanvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
            for (const landmarks of results.multiFaceLandmarks) {
              // Draw ultra-fine, sparse dotted mesh on key facial features only
              ctx.save();
              ctx.fillStyle = 'rgba(234, 179, 8, 0.75)'; // Soft Metallic Gold
              ctx.shadowColor = 'rgba(234, 179, 8, 0.4)';
              ctx.shadowBlur = 3;

              const featureIndices = new Set<number>();
              const connectors = [
                win.FACEMESH_FACE_OVAL,
                win.FACEMESH_RIGHT_EYEBROW,
                win.FACEMESH_LEFT_EYEBROW,
                win.FACEMESH_RIGHT_EYE,
                win.FACEMESH_LEFT_EYE,
                win.FACEMESH_LIPS
              ];

              for (const connList of connectors) {
                if (connList) {
                  for (const pair of connList) {
                    featureIndices.add(pair[0]);
                    featureIndices.add(pair[1]);
                  }
                }
              }

              if (featureIndices.size > 0) {
                let count = 0;
                featureIndices.forEach(idx => {
                  count++;
                  if (count % 2 === 0 && landmarks[idx]) {
                    const pt = landmarks[idx];
                    const px = pt.x * canvas.width;
                    const py = pt.y * canvas.height;
                    ctx.beginPath();
                    ctx.arc(px, py, 0.8, 0, 2 * Math.PI);
                    ctx.fill();
                  }
                });
              } else {
                for (let i = 0; i < landmarks.length; i += 4) {
                  const pt = landmarks[i];
                  const px = pt.x * canvas.width;
                  const py = pt.y * canvas.height;
                  ctx.beginPath();
                  ctx.arc(px, py, 0.8, 0, 2 * Math.PI);
                  ctx.fill();
                }
              }
              ctx.restore();
            }

            // ── Lip aperture / speaking detection (all modes) ─────────────
            // Use first visible face's landmarks for speaking calculation
            const lms = results.multiFaceLandmarks[0];
            if (lms && lms[UPPER_LIP_LM] && lms[LOWER_LIP_LM]) {
              const dy = Math.abs(lms[LOWER_LIP_LM].y - lms[UPPER_LIP_LM].y);
              const buf = lipBufferRef.current;
              buf.push(dy);
              if (buf.length > LIP_BUFFER_SIZE) buf.shift();

              // Oscillation = difference between max and min in rolling window
              const oscillation = Math.max(...buf) - Math.min(...buf);
              const speaking = oscillation > LIP_SPEAK_THRESHOLD;
              if (speaking !== isSpeakingRef.current) {
                isSpeakingRef.current = speaking;
                setIsSpeaking(speaking);
              }

              // Single mode: draw SPEAKING badge at top of canvas
              if (streamModeRef.current === 'single' && speaking) {
                const cx = canvas.width / 2;
                const badgeW = 110;
                ctx.save();
                // Badge pill
                ctx.shadowColor = '#10b981';
                ctx.shadowBlur  = 12;
                ctx.fillStyle   = 'rgba(16, 185, 129, 0.18)';
                ctx.strokeStyle = '#10b981';
                ctx.lineWidth   = 1.5;
                const rx = cx - badgeW / 2, ry = 12, rh = 22;
                ctx.beginPath();
                ctx.roundRect(rx, ry, badgeW, rh, 8);
                ctx.fill();
                ctx.stroke();
                // Badge text (counter-mirror to be readable)
                ctx.translate(canvas.width, 0);
                ctx.scale(-1, 1);
                ctx.shadowBlur  = 0;
                ctx.font        = 'bold 11px system-ui, sans-serif';
                ctx.fillStyle   = '#10b981';
                ctx.textAlign   = 'center';
                ctx.fillText('● SPEAKING', canvas.width - cx, 27);
                ctx.restore();
              }
            }
          } else {
            // No face → reset speaking
            if (isSpeakingRef.current) {
              isSpeakingRef.current = false;
              setIsSpeaking(false);
              lipBufferRef.current = [];
            }
          }

          // ── Multi mode: bounding boxes from backend ───────────────────────
          if (streamModeRef.current === 'multi') {
            const detected = detectedFacesRef.current || [];
            detected.forEach((face: any) => {
              if (!face.bounding_box) return;
              const [x, y, w, h] = face.bounding_box;
              const meta = EMOTION_METADATA[face.emotion?.toLowerCase?.()] ?? { name: face.emotion, color: '#a855f7', icon: '👤' };
              const isFaceSpeaking = isSpeakingRef.current && face.face_id === 1; // first face = most visible speaker

              // Box stroke
              ctx.strokeStyle = isFaceSpeaking ? '#10b981' : meta.color;
              ctx.lineWidth   = isFaceSpeaking ? 3 : 2.5;
              ctx.strokeRect(x, y, w, h);
              if (isFaceSpeaking) {
                ctx.shadowColor = '#10b981';
                ctx.shadowBlur  = 14;
                ctx.strokeRect(x, y, w, h);
                ctx.shadowBlur = 0;
              }

              // Corner accents
              ctx.fillStyle = isFaceSpeaking ? '#10b981' : meta.color;
              const cs = 10;
              ctx.fillRect(x,         y,         cs,  3); ctx.fillRect(x,         y,         3, cs);
              ctx.fillRect(x+w-cs,    y,         cs,  3); ctx.fillRect(x+w-3,     y,         3, cs);
              ctx.fillRect(x,         y+h-3,     cs,  3); ctx.fillRect(x,         y+h-cs,    3, cs);
              ctx.fillRect(x+w-cs,    y+h-3,     cs,  3); ctx.fillRect(x+w-3,     y+h-cs,    3, cs);

              // Label text (counter-mirrored for readability)
              const scoreVal = face.scores?.[face.emotion] ?? 0;
              const speakPart = isFaceSpeaking ? ' 🎙' : '';
              const labelText = `${meta.icon} Face #${face.face_id}: ${meta.name} (${Math.round(scoreVal * 100)}%)${speakPart}`;

              ctx.save();
              ctx.translate(canvas.width, 0);
              ctx.scale(-1, 1);
              ctx.font = 'bold 11px system-ui, sans-serif';
              const tw = ctx.measureText(labelText).width;
              const fx = canvas.width - x - tw;

              ctx.fillStyle = 'rgba(7, 9, 19, 0.85)';
              ctx.fillRect(fx - 6, y - 24, tw + 12, 20);
              ctx.fillStyle = isFaceSpeaking ? '#10b981' : meta.color;
              ctx.fillRect(fx - 6, y - 24, 3, 20);
              ctx.fillStyle = 'white';
              ctx.fillText(labelText, fx, y - 9);
              ctx.restore();
            });
          }
        });

        faceMeshRef.current = faceMesh;
      }

      // 2. Access webcam
      navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } })
        .then(stream => {
          streamRef.current = stream;
          if (videoRef.current) videoRef.current.srcObject = stream;

          // 3. FaceMesh tracking loop
          const trackFace = async () => {
            const video      = videoRef.current;
            const meshCanvas = meshCanvasRef.current;
            if (video && faceMeshRef.current && video.readyState >= 2) {
              if (meshCanvas) {
                meshCanvas.width  = video.videoWidth  || 640;
                meshCanvas.height = video.videoHeight || 480;
              }
              try { await faceMeshRef.current.send({ image: video }); }
              catch (e) { console.error('FaceMesh send error:', e); }
            }
            if (sessionActive) animationFrameId.current = requestAnimationFrame(trackFace);
          };
          animationFrameId.current = requestAnimationFrame(trackFace);
        })
        .catch(err => {
          console.error('Webcam access failed:', err);
          alert('Could not access camera. Please grant camera permissions.');
          setSessionActive(false);
        });

      // 4. Backend frame analysis every 1.5 s
      frameInterval = setInterval(() => {
        if (isPausedRef.current) return;
        const video  = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.width  = video.videoWidth  || 640;
        canvas.height = video.videoHeight || 480;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        canvas.toBlob(async blob => {
          if (!blob) return;
          const form = new FormData();
          form.append('file', blob, 'frame.jpg');
          try {
            const sessId = recordingSessionIdRef.current;
            const query = sessId ? `?session_id=${sessId}` : '';
            const res = await fetch(`${BACKEND_URL}/analyze-frame${query}`, { method: 'POST', body: form });
            if (res.ok) {
              const data = await res.json();
              const facesList = data.detected_faces || [];
              detectedFacesRef.current = facesList;
              setDetectedFaces(facesList);
              if (data?.scores) {
                // Update facial emotion scores and dominant expression whenever a face is detected (silent emotions are captured)
                if (data.emotion && !data.emotion.includes('No Face')) {
                  setEmotionScores(data.scores);
                  setDominantEmotion(data.emotion);
                } else {
                  setDominantEmotion('No Face Detected');
                }
                setProcessedFrames(p => p + 1);
              }
            }
          } catch (e: any) {
            console.warn('Video frame fetch skipped (backend offline or reloading):', e?.message || e);
          }
        }, 'image/jpeg', 0.85);
      }, 1500);

    } else {
      // Cleanup
      if (animationFrameId.current) { cancelAnimationFrame(animationFrameId.current); animationFrameId.current = null; }
      streamRef.current?.getTracks().forEach(t => t.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      if (faceMeshRef.current) {
        try { faceMeshRef.current.close(); } catch (e) { /* ignore */ }
        faceMeshRef.current = null;
      }
      const c = meshCanvasRef.current;
      if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);

      setEmotionScores({ happy: 0, neutral: 1.0, surprise: 0, angry: 0, sad: 0, fear: 0, disgust: 0 });
      setDominantEmotion('neutral');
      setProcessedFrames(0);
      setIsSpeaking(false);
      isSpeakingRef.current = false;
      lipBufferRef.current  = [];
      detectedFacesRef.current = [];
      setDetectedFaces([]);
      setSelectedFaceId(1);
    }

    return () => {
      clearInterval(frameInterval);
      if (animationFrameId.current) cancelAnimationFrame(animationFrameId.current);
      streamRef.current?.getTracks().forEach(t => t.stop());
      if (faceMeshRef.current) {
        try { faceMeshRef.current.close(); } catch { /* ignore */ }
        faceMeshRef.current = null;
      }
    };
  }, [sessionActive, scriptsLoaded]);

  // ── Helpers ──────────────────────────────────────────────────────────────
  const fmtDuration = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  const getActiveFaceScores = () => {
    if (streamMode === 'single') {
      return emotionScores;
    }
    const selectedFace = detectedFaces.find(f => f.face_id === selectedFaceId);
    return selectedFace ? selectedFace.scores : { happy: 0, neutral: 1.0, surprise: 0, angry: 0, sad: 0, fear: 0, disgust: 0 };
  };

  const activeFaceScores = getActiveFaceScores();

  const getActiveFaceDominantMeta = () => {
    if (streamMode === 'single') {
      if (dominantEmotion === 'No Face Detected') return { name: 'No Face Detected', icon: '👤', color: '#94a3b8' };
      return EMOTION_METADATA[dominantEmotion] ?? { name: 'Standby', icon: '😐', color: '#64748b' };
    }
    const selectedFace = detectedFaces.find(f => f.face_id === selectedFaceId);
    if (!selectedFace) return { name: 'No Face Detected', icon: '👤', color: '#94a3b8' };
    return EMOTION_METADATA[selectedFace.emotion?.toLowerCase()] ?? { name: selectedFace.emotion, icon: '😐', color: '#64748b' };
  };

  const activeFaceDominant = getActiveFaceDominantMeta();

  // ── JSX ───────────────────────────────────────────────────────────────────
  return (
    <div style={{ padding: '12px 20px' }} className="page-container">
      {/* Hidden capture canvas */}
      <canvas ref={canvasRef} style={{ display: 'none' }} />

      {/* CSS animations */}
      <style jsx global>{`
        @keyframes scan {
          0%   { top: 0%;   }
          50%  { top: 100%; }
          100% { top: 0%;   }
        }
        .scan-laser {
          position: absolute; left: 0; width: 100%; height: 3px;
          background: linear-gradient(90deg, transparent, #6366f1, #06b6d4, #6366f1, transparent);
          box-shadow: 0 0 12px rgba(99,102,241,0.8);
          animation: scan 4s linear infinite; z-index: 4;
        }
        @keyframes speakPulse {
          0%,100% { box-shadow: 0 0 0 0 rgba(16,185,129,0.5); }
          50%      { box-shadow: 0 0 0 6px rgba(16,185,129,0);  }
        }
        .speaking-ring { animation: speakPulse 0.9s ease-out infinite; }
        .mode-btn {
          padding: 5px 14px; border-radius: 6px; font-size: 12px; font-weight: 700;
          cursor: pointer; border: 1px solid transparent; letter-spacing: 0.04em;
          transition: all 0.2s;
        }
        .mode-btn-active {
          background: rgba(99,102,241,0.18); color: #818cf8;
          border-color: rgba(99,102,241,0.35);
        }
        .mode-btn-inactive {
          background: rgba(255,255,255,0.03); color: var(--text-secondary);
          border-color: rgba(255,255,255,0.06);
        }
        .mode-btn-inactive:hover { background: rgba(255,255,255,0.07); }
      `}</style>

      {/* Live badge */}
      <div
        className="page-badge"
        style={{
          gap: '8px',
          color: sessionActive ? 'var(--success)' : 'var(--text-secondary)',
          background: sessionActive ? 'rgba(16,185,129,0.12)' : 'rgba(255,255,255,0.04)',
          borderColor: sessionActive ? 'rgba(16,185,129,0.2)' : 'var(--border)',
          display: 'inline-flex', alignItems: 'center', marginBottom: '12px',
        }}
      >
        <span className="live-dot" style={{ backgroundColor: sessionActive ? 'var(--success)' : 'var(--text-muted)', width: '6px', height: '6px', borderRadius: '50%' }} />
        <span>{sessionActive ? 'LIVE TELEMETRY BROADCAST ACTIVE' : 'STREAM ACTIVE'}</span>
      </div>

      <div className="live-layout" style={{ gridTemplateColumns: '1.2fr 1fr' }}>
        {/* ── Left: Camera + Controls + Transcription ── */}
        <div>
          <div className="card camera-card" style={{ overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
            {/* Camera Preview */}
            <div className="camera-preview" style={{ background: '#0b0f19', height: '310px', position: 'relative', overflow: 'hidden' }}>
              {/* Corner brackets */}
              {(['tl','tr','bl','br'] as const).map(c => (
                <div key={c} style={{
                  position: 'absolute', width: '16px', height: '16px', zIndex: 10,
                  top:    c.startsWith('t') ? '20px' : undefined,
                  bottom: c.startsWith('b') ? '20px' : undefined,
                  left:   c.endsWith('l')   ? '20px' : undefined,
                  right:  c.endsWith('r')   ? '20px' : undefined,
                  borderTop:    c.startsWith('t') ? '2px solid rgba(255,255,255,0.25)' : undefined,
                  borderBottom: c.startsWith('b') ? '2px solid rgba(255,255,255,0.25)' : undefined,
                  borderLeft:   c.endsWith('l')   ? '2px solid rgba(255,255,255,0.25)' : undefined,
                  borderRight:  c.endsWith('r')   ? '2px solid rgba(255,255,255,0.25)' : undefined,
                }} />
              ))}

              {/* Scan laser */}
              {sessionActive && <div className="scan-laser" />}

              {/* Face mesh overlay canvas */}
              {sessionActive && (
                <canvas
                  ref={meshCanvasRef}
                  style={{
                    position: 'absolute', top: 0, left: 0,
                    width: '100%', height: '100%',
                    objectFit: 'cover', zIndex: 5,
                    transform: 'scaleX(-1)',
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* Live video */}
              <video
                ref={videoRef}
                autoPlay playsInline muted
                style={{
                  width: '100%', height: '100%', objectFit: 'cover',
                  display: sessionActive ? 'block' : 'none',
                  transform: 'scaleX(-1)',
                }}
              />

              {/* Single mode: centre face bounding box (no text) */}
              {sessionActive && streamMode === 'single' && (
                <div style={{
                  position: 'absolute', top: '22%', left: '35%', width: '30%', height: '56%',
                  border: '1.5px dashed rgba(234,179,8,0.7)', borderRadius: '12px',
                  boxShadow: '0 0 15px rgba(234,179,8,0.25)',
                  pointerEvents: 'none', zIndex: 6,
                }} />
              )}



              {/* Speaking halo in single mode */}
              {sessionActive && streamMode === 'single' && isSpeaking && (
                <div className="speaking-ring" style={{
                  position: 'absolute', top: '22%', left: '32%', width: '36%', height: '56%',
                  border: '2px solid #10b981', borderRadius: '14px',
                  boxShadow: '0 0 18px rgba(16,185,129,0.4)',
                  zIndex: 7, pointerEvents: 'none',
                }} />
              )}

              {/* Stream Paused Indicator Overlay */}
              {sessionActive && isPaused && (
                <div style={{
                  position: 'absolute', top: '42%', left: '32%', width: '36%',
                  background: 'rgba(7,9,19,0.9)', border: '1px solid rgba(245,158,11,0.5)',
                  color: '#f59e0b', padding: '10px 16px', borderRadius: '10px',
                  fontWeight: '800', fontSize: '13px', textAlign: 'center', zIndex: 12,
                  boxShadow: '0 0 20px rgba(245,158,11,0.2)'
                }}>
                  ⏸ STREAM PAUSED
                </div>
              )}

              {/* Standby placeholder */}
              {!sessionActive && (
                <>
                  <div className="camera-placeholder-icon" style={{ zIndex: 10, background: 'rgba(255,255,255,0.02)', borderColor: 'rgba(255,255,255,0.08)' }}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" opacity="0.8"/>
                      <circle cx="12" cy="13" r="4" opacity="0.6"/>
                    </svg>
                  </div>
                  <span className="camera-placeholder-text" style={{ zIndex: 10, fontSize: '13px', color: 'var(--text-secondary)' }}>
                    Camera stream standby. Choose a mode and click Start Stream.
                  </span>
                </>
              )}
            </div>

            {/* Controls bar */}
            <div className="camera-controls" style={{ background: 'rgba(255,255,255,0.02)', padding: '14px 20px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {/* Start / Stop */}
              <button
                id="btn-toggle-stream"
                className="btn btn-primary"
                onClick={sessionActive ? handleStopSession : () => setSessionActive(true)}
                style={{
                  gap: '8px', border: 'none',
                  background: sessionActive ? 'linear-gradient(135deg,#ef4444,#dc2626)' : 'linear-gradient(135deg,#10b981,#059669)',
                  boxShadow:  sessionActive ? '0 4px 12px rgba(239,68,68,0.3)' : '0 4px 12px rgba(16,185,129,0.3)',
                }}
              >
                <span className="live-dot" style={{ backgroundColor: 'white', width: '6px', height: '6px', borderRadius: '50%' }} />
                {sessionActive ? 'End & Save Session' : 'Start Stream'}
              </button>

              {/* Pause / Resume */}
              {sessionActive && (
                <button
                  id="btn-pause-toggle"
                  className="btn"
                  onClick={() => setIsPaused(p => !p)}
                  style={{
                    gap: '6px',
                    background: isPaused ? 'rgba(245,158,11,0.2)' : 'rgba(255,255,255,0.05)',
                    color: isPaused ? '#f59e0b' : 'white',
                    borderColor: isPaused ? 'rgba(245,158,11,0.4)' : 'rgba(255,255,255,0.1)'
                  }}
                >
                  {isPaused ? '▶ Resume' : '⏸ Pause'}
                </button>
              )}

              {/* Mode toggle */}
              <div style={{ display: 'flex', gap: '6px', background: 'rgba(255,255,255,0.03)', padding: '4px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)' }}>
                <button
                  id="btn-mode-single"
                  className={`mode-btn ${streamMode === 'single' ? 'mode-btn-active' : 'mode-btn-inactive'}`}
                  onClick={() => { if (!sessionActive) setStreamMode('single'); }}
                  title={sessionActive ? 'Stop stream to switch mode' : ''}
                >
                  👤 Single
                </button>
                <button
                  id="btn-mode-multi"
                  className={`mode-btn ${streamMode === 'multi' ? 'mode-btn-active' : 'mode-btn-inactive'}`}
                  onClick={() => { if (!sessionActive) setStreamMode('multi'); }}
                  title={sessionActive ? 'Stop stream to switch mode' : ''}
                >
                  👥 Multi
                </button>
              </div>

              {/* Mic toggle */}
              <button
                id="btn-mic-toggle"
                className="btn"
                onClick={() => setMicOn(p => !p)}
                style={{ gap: '8px' }}
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="5" y="1" width="4" height="7" rx="2"/>
                  <path d="M3 7a4 4 0 0 0 8 0"/>
                  <line x1="7" y1="11" x2="7" y2="13"/>
                  <line x1="5" y1="13" x2="9" y2="13"/>
                  {!micOn && <line x1="2" y1="2" x2="12" y2="12" stroke="currentColor" strokeWidth="2"/>}
                </svg>
                {micOn ? 'Mic Active' : 'Mic Muted'}
              </button>

              {/* Live indicator + speaking badge */}
              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px' }}>
                {sessionActive && isSpeaking && streamMode === 'single' && (
                  <div style={{
                    background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.35)',
                    padding: '4px 10px', borderRadius: '6px',
                    display: 'flex', alignItems: 'center', gap: '6px',
                  }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#10b981', boxShadow: '0 0 6px #10b981', display: 'inline-block' }} />
                    <span style={{ fontWeight: '700', fontSize: '11px', color: '#10b981', letterSpacing: '0.05em' }}>SPEAKING</span>
                  </div>
                )}
                {sessionActive && (
                  <div className="live-indicator" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', padding: '4px 10px', borderRadius: '6px' }}>
                    <span className="live-dot" style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--danger)' }} />
                    <span style={{ fontWeight: '700', fontSize: '11px', letterSpacing: '0.05em' }}>LIVE</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Live Voice Tone Emotion Status */}
          <div className="card transcription-card" style={{ border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
            <div className="transcription-header" style={{ background: 'rgba(255,255,255,0.02)', padding: '14px 20px', color: 'white', borderBottom: '1px solid var(--border)' }}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="var(--accent)" strokeWidth="2">
                <rect x="1" y="1" width="4" height="4" rx="0.5"/>
                <rect x="1" y="7" width="4" height="4" rx="0.5"/>
                <line x1="7" y1="3" x2="13" y2="3"/>
                <line x1="7" y1="9" x2="13" y2="9"/>
              </svg>
              Live Voice Tone Analysis
            </div>
            <div className="transcription-body" style={{ padding: '20px', fontSize: '13.5px', color: sessionActive ? 'var(--text-primary)' : 'var(--text-muted)' }}>
              {sessionActive
                ? (dominantVocalEmotion !== 'neutral' && dominantVocalEmotion !== 'No Voice Detected'
                    ? `🎙 Vocal activity detected: ${VOCAL_EMOTION_METADATA[dominantVocalEmotion]?.icon ?? '🎙'} ${VOCAL_EMOTION_METADATA[dominantVocalEmotion]?.name ?? dominantVocalEmotion} (${Math.round((vocalEmotionScores[dominantVocalEmotion] ?? 0) * 100)}%)`
                    : (isSpeaking
                        ? '🎙 Vocal activity detected. SpeechBrain is reading acoustic tone properties in real time...'
                        : 'Listening... waiting for vocal activity to begin tone analysis.'))
                : 'Start the stream and speak to begin live vocal tone emotion analysis.'}
            </div>
          </div>
        </div>

        {/* ── Right Sidebar ── */}
        <div className="live-sidebar">
          {/* Telemetry Row */}
          <div style={{ display: 'flex', gap: '16px' }}>
            {/* Visual Emotion Cards */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {streamMode === 'multi' && detectedFaces.length > 0 ? (
                detectedFaces.map(face => {
                  const faceMeta = EMOTION_METADATA[face.emotion?.toLowerCase()] ?? { name: face.emotion, icon: '😐', color: '#64748b' };
                  return (
                    <div key={face.face_id} className="card sidebar-card" style={{ padding: '12px 14px', border: `1px solid ${faceMeta.color}35`, overflow: 'hidden' }}>
                      <div className="sidebar-card-title" style={{ fontSize: '12px', fontWeight: '700', color: 'white', marginBottom: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>👤 Face #{face.face_id} Telemetry</span>
                        <span style={{ fontSize: '10.5px', color: faceMeta.color, fontWeight: '700', background: `${faceMeta.color}15`, padding: '2px 6px', borderRadius: '4px', border: `1px solid ${faceMeta.color}30` }}>
                          {faceMeta.icon} {faceMeta.name} ({Math.round((face.scores[face.emotion] ?? 0) * 100)}%)
                        </span>
                      </div>

                      {Object.entries(EMOTION_METADATA).map(([key, meta]) => {
                        const pct = Math.round((face.scores[key] ?? 0) * 100);
                        return (
                          <div key={key} className="emotion-item" style={{ marginBottom: '6px' }}>
                            <div className="emotion-item-header" style={{ marginBottom: '3px' }}>
                              <span className="emotion-name" style={{ fontSize: '10.5px', fontWeight: '600' }}>
                                <span style={{ marginRight: '4px' }}>{meta.icon}</span>{meta.name}
                              </span>
                              <span className="emotion-pct" style={{ fontSize: '10.5px', fontWeight: '700', color: meta.color }}>{pct}%</span>
                            </div>
                            <div className="emotion-bar-track" style={{ background: 'rgba(255,255,255,0.03)', height: '4px' }}>
                              <div
                                className="emotion-bar-fill"
                                style={{
                                  width: `${pct}%`, backgroundColor: meta.color,
                                  boxShadow: `0 0 6px ${meta.color}30`,
                                  height: '100%', borderRadius: '999px',
                                  transition: 'width 0.3s cubic-bezier(0.4,0,0.2,1)',
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })
              ) : (
                <div className="card sidebar-card" style={{ padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                  <div className="sidebar-card-title" style={{ fontSize: '12px', fontWeight: '700', color: 'white', marginBottom: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>Visual Telemetry</span>
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="var(--accent)" strokeWidth="2">
                      <circle cx="8" cy="8" r="6"/>
                      <path d="M5.5 9.5 Q8 11 10.5 9.5"/>
                    </svg>
                  </div>

                  {Object.entries(EMOTION_METADATA).map(([key, meta]) => {
                    const pct = Math.round((emotionScores[key] ?? 0) * 100);
                    return (
                      <div key={key} className="emotion-item" style={{ marginBottom: '8px' }}>
                        <div className="emotion-item-header" style={{ marginBottom: '4px' }}>
                          <span className="emotion-name" style={{ fontSize: '11px', fontWeight: '600' }}>
                            <span style={{ marginRight: '4px' }}>{meta.icon}</span>{meta.name}
                          </span>
                          <span className="emotion-pct" style={{ fontSize: '11px', fontWeight: '700', color: meta.color }}>{pct}%</span>
                        </div>
                        <div className="emotion-bar-track" style={{ background: 'rgba(255,255,255,0.03)', height: '4px' }}>
                          <div
                            className="emotion-bar-fill"
                            style={{
                              width: `${pct}%`, backgroundColor: meta.color,
                              boxShadow: `0 0 6px ${meta.color}30`,
                              height: '100%', borderRadius: '999px',
                              transition: 'width 0.3s cubic-bezier(0.4,0,0.2,1)',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Vocal Emotion bars */}
            <div className="card sidebar-card" style={{ flex: 1, padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <div className="sidebar-card-title" style={{ fontSize: '12px', fontWeight: '700', color: 'white', marginBottom: '10px' }}>
                Vocal Telemetry
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="#ec4899" strokeWidth="2">
                  <path d="M2 10V6M6 12V4M10 14V2M14 9V5" />
                </svg>
              </div>
              {Object.entries(VOCAL_EMOTION_METADATA).map(([key, meta]) => {
                const pct = Math.round((vocalEmotionScores[key] ?? 0) * 100);
                return (
                  <div key={key} className="emotion-item" style={{ marginBottom: '8px' }}>
                    <div className="emotion-item-header" style={{ marginBottom: '4px' }}>
                      <span className="emotion-name" style={{ fontSize: '11px', fontWeight: '600' }}>
                        <span style={{ marginRight: '4px' }}>{meta.icon}</span>{meta.name}
                      </span>
                      <span className="emotion-pct" style={{ fontSize: '11px', fontWeight: '700', color: meta.color }}>{pct}%</span>
                    </div>
                    <div className="emotion-bar-track" style={{ background: 'rgba(255,255,255,0.03)', height: '4px' }}>
                      <div
                        className="emotion-bar-fill"
                        style={{
                          width: `${pct}%`, backgroundColor: meta.color,
                          boxShadow: `0 0 6px ${meta.color}30`,
                          height: '100%', borderRadius: '999px',
                          transition: 'width 0.3s cubic-bezier(0.4,0,0.2,1)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Split Dominant Expressions Card */}
          <div className="card dominant-emotion-card" style={{ border: '1px solid rgba(255,255,255,0.08)', padding: '12px 16px', background: 'rgba(7,9,19,0.4)' }}>
            <div className="dominant-label" style={{ letterSpacing: '0.12em', color: 'var(--text-secondary)', marginBottom: '8px', fontSize: '10px' }}>DOMINANT EXPRESSIONS</div>
            
            <div style={{ display: 'flex', gap: '12px' }}>
              {/* Face Expression */}
              <div style={{ flex: 1, textAlign: 'center', padding: '8px 10px', borderRadius: '8px', background: `linear-gradient(to bottom,${activeFaceDominant.color}0D,transparent)`, border: '1px solid rgba(255,255,255,0.03)' }}>
                <div style={{ fontSize: '9px', fontWeight: '700', color: 'var(--text-secondary)', letterSpacing: '0.05em', marginBottom: '4px' }}>
                  {streamMode === 'multi' ? `VISUAL (FACE #${selectedFaceId})` : 'VISUAL'}
                </div>
                <div style={{ fontSize: '28px', margin: '4px 0', filter: `drop-shadow(0 0 6px ${activeFaceDominant.color}40)` }}>
                  {sessionActive ? activeFaceDominant.icon : '😐'}
                </div>
                <div style={{ color: 'white', fontSize: '13px', fontWeight: '700' }}>
                  {sessionActive ? activeFaceDominant.name : 'Standby'}
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {sessionActive && (streamMode === 'single' ? dominantEmotion !== 'No Face Detected' : detectedFaces.some(f => f.face_id === selectedFaceId))
                    ? `${Math.round((activeFaceScores[streamMode === 'single' ? dominantEmotion : (detectedFaces.find(f => f.face_id === selectedFaceId)?.emotion || 'neutral')] ?? 0) * 100)}%`
                    : 'Awaiting stream'}
                </div>
              </div>

              {/* Voice Expression */}
              {(() => {
                const vocalMeta = VOCAL_EMOTION_METADATA[dominantVocalEmotion] ?? { name: dominantVocalEmotion, icon: '🎙', color: '#64748b' };
                return (
                  <div style={{ flex: 1, textAlign: 'center', padding: '8px 10px', borderRadius: '8px', background: `linear-gradient(to bottom,${vocalMeta.color}0D,transparent)`, border: '1px solid rgba(255,255,255,0.03)' }}>
                    <div style={{ fontSize: '9px', fontWeight: '700', color: 'var(--text-secondary)', letterSpacing: '0.05em', marginBottom: '4px' }}>VOCAL</div>
                    <div style={{ fontSize: '28px', margin: '4px 0', filter: `drop-shadow(0 0 6px ${vocalMeta.color}40)` }}>
                      {sessionActive && micOn && dominantVocalEmotion !== 'No Voice Detected' ? vocalMeta.icon : '🎙'}
                    </div>
                    <div style={{ color: 'white', fontSize: '13px', fontWeight: '700' }}>
                      {sessionActive && micOn ? (dominantVocalEmotion === 'No Voice Detected' ? 'No Voice' : vocalMeta.name) : 'Standby'}
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {sessionActive && micOn && dominantVocalEmotion !== 'No Voice Detected'
                        ? `${Math.round((vocalEmotionScores[dominantVocalEmotion] ?? 0) * 100)}%`
                        : 'Awaiting audio'}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Stream Status (Compact Grid Layout) */}
          <div className="card session-info-card" style={{ border: '1px solid rgba(255,255,255,0.08)', padding: '12px 14px' }}>
            <div className="sidebar-card-title" style={{ marginBottom: '8px', color: 'white', fontSize: '12px', fontWeight: '700', paddingBottom: '4px', borderBottom: '1px solid var(--border)' }}>
              Stream Status
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              {[
                { key: 'Mode',             val: streamMode === 'single' ? '👤 Single' : '👥 Multi' },
                { key: 'Telemetry',        val: sessionActive ? 'Active' : 'Standby', isStatus: true },
                { key: 'Duration',         val: fmtDuration(elapsedSeconds) },
                { key: 'Frames',           val: String(processedFrames) },
                { key: 'Inference',        val: '1.5s' },
                ...(streamMode === 'single' ? [{ key: 'Lip Activity', val: isSpeaking ? 'Speaking' : 'Silent', isSpeakStatus: true }] : []),
              ].map(r => (
                <div key={r.key} style={{ display: 'flex', flexDirection: 'column', gap: '2px', background: 'rgba(255,255,255,0.02)', padding: '4px 6px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.03)' }}>
                  <span style={{ fontSize: '8px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.key}</span>
                  <span style={{ fontSize: '10px', color: 'white', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
                    {r.isStatus && (
                      <span style={{
                        width: '4px', height: '4px', borderRadius: '50%', display: 'inline-block',
                        backgroundColor: sessionActive ? 'var(--success)' : 'var(--text-muted)',
                        boxShadow: sessionActive ? '0 0 5px var(--success)' : 'none',
                      }} />
                    )}
                    {r.isSpeakStatus && (
                      <span style={{
                        width: '4px', height: '4px', borderRadius: '50%', display: 'inline-block',
                        backgroundColor: isSpeaking ? '#10b981' : 'var(--text-muted)',
                        boxShadow: isSpeaking ? '0 0 4px #10b981' : 'none',
                      }} />
                    )}
                    {r.val}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
