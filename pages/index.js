import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { io } from 'socket.io-client';

let socket;

function getSocket() {
  if (!socket) socket = io({ autoConnect: true });
  return socket;
}

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [tab, setTab] = useState('create'); // create | join
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const nameRef = useRef();

  useEffect(() => { nameRef.current?.focus(); }, []);

  function handleCreate() {
    const n = name.trim();
    if (!n) { setError('Enter your name first'); return; }
    setLoading(true);
    setError('');
    const s = getSocket();
    s.emit('create-room', { playerName: n }, ({ roomId, error: err }) => {
      if (err) { setError(err); setLoading(false); return; }
      sessionStorage.setItem('playerName', n);
      sessionStorage.setItem('isCreator', 'true');
      router.push(`/game/${roomId}`);
    });
  }

  function handleJoin() {
    const n = name.trim();
    const c = code.trim().toUpperCase();
    if (!n) { setError('Enter your name'); return; }
    if (c.length !== 6) { setError('Room code must be 6 characters'); return; }
    setLoading(true);
    setError('');
    const s = getSocket();
    s.emit('join-room', { roomId: c, playerName: n }, ({ room, error: err }) => {
      if (err) { setError(err); setLoading(false); return; }
      sessionStorage.setItem('playerName', n);
      sessionStorage.removeItem('isCreator');
      router.push(`/game/${c}`);
    });
  }

  const handleKey = (e) => {
    if (e.key === 'Enter') tab === 'create' ? handleCreate() : handleJoin();
  };

  return (
    <>
      <Head>
        <title>Snake & Ladder – Multiplayer</title>
      </Head>
      <div style={s.page}>
        <div style={s.card}>
          {/* Header */}
          <div style={s.header}>
            <div style={s.emoji}>🐍</div>
            <h1 style={s.title}>Snake & Ladder</h1>
            <p style={s.sub}>Real-time multiplayer · 2–4 players</p>
          </div>

          {/* Name input */}
          <input
            ref={nameRef}
            style={s.input}
            placeholder="Your name"
            value={name}
            maxLength={16}
            onChange={(e) => { setName(e.target.value); setError(''); }}
            onKeyDown={handleKey}
          />

          {/* Tabs */}
          <div style={s.tabs}>
            <button style={tab === 'create' ? s.tabActive : s.tab} onClick={() => { setTab('create'); setError(''); }}>
              Create Room
            </button>
            <button style={tab === 'join' ? s.tabActive : s.tab} onClick={() => { setTab('join'); setError(''); }}>
              Join Room
            </button>
          </div>

          {/* Tab content */}
          {tab === 'create' ? (
            <div style={s.panel}>
              <p style={s.hint}>You'll get a shareable 6-character room code.</p>
              <button style={s.primaryBtn} onClick={handleCreate} disabled={loading}>
                {loading ? 'Creating…' : '🎮 Create New Room'}
              </button>
            </div>
          ) : (
            <div style={s.panel}>
              <input
                style={s.input}
                placeholder="Room code (e.g. ABC123)"
                value={code}
                maxLength={6}
                onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(''); }}
                onKeyDown={handleKey}
              />
              <button style={s.primaryBtn} onClick={handleJoin} disabled={loading}>
                {loading ? 'Joining…' : '🚀 Join Room'}
              </button>
            </div>
          )}

          {error && <p style={s.error}>{error}</p>}
        </div>
      </div>
    </>
  );
}

const s = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'linear-gradient(135deg, #0f0f1a 0%, #1a0a2e 50%, #0a1628 100%)',
    padding: 16,
  },
  card: {
    background: 'rgba(255,255,255,0.04)',
    backdropFilter: 'blur(24px)',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: 24,
    padding: '40px 36px',
    width: '100%',
    maxWidth: 420,
  },
  header: { textAlign: 'center', marginBottom: 32 },
  emoji: { fontSize: 56, lineHeight: 1, marginBottom: 12 },
  title: { fontSize: 32, fontWeight: 800, color: '#fff', marginBottom: 6 },
  sub: { fontSize: 14, color: 'rgba(255,255,255,0.45)' },
  input: {
    width: '100%',
    padding: '13px 16px',
    borderRadius: 12,
    border: '1px solid rgba(255,255,255,0.12)',
    background: 'rgba(255,255,255,0.06)',
    color: '#fff',
    fontSize: 15,
    marginBottom: 16,
    outline: 'none',
    transition: 'border-color 0.2s',
  },
  tabs: {
    display: 'flex',
    borderRadius: 12,
    background: 'rgba(255,255,255,0.05)',
    padding: 4,
    marginBottom: 20,
    gap: 4,
  },
  tab: {
    flex: 1,
    padding: '9px 12px',
    borderRadius: 9,
    border: 'none',
    background: 'transparent',
    color: 'rgba(255,255,255,0.5)',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all 0.2s',
  },
  tabActive: {
    flex: 1,
    padding: '9px 12px',
    borderRadius: 9,
    border: 'none',
    background: 'rgba(255,255,255,0.12)',
    color: '#fff',
    fontSize: 14,
    fontWeight: 700,
    cursor: 'pointer',
    transition: 'all 0.2s',
  },
  panel: { display: 'flex', flexDirection: 'column', gap: 0 },
  hint: { fontSize: 13, color: 'rgba(255,255,255,0.4)', marginBottom: 20 },
  primaryBtn: {
    width: '100%',
    padding: '14px',
    borderRadius: 12,
    border: 'none',
    background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
    color: '#fff',
    fontSize: 16,
    fontWeight: 700,
    cursor: 'pointer',
    transition: 'opacity 0.2s, transform 0.1s',
  },
  error: {
    marginTop: 16,
    color: '#f87171',
    fontSize: 13,
    textAlign: 'center',
    background: 'rgba(239,68,68,0.1)',
    padding: '8px 12px',
    borderRadius: 8,
  },
};
