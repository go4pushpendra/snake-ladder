import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { io } from 'socket.io-client';

// ─── Board constants ──────────────────────────────────────────────────────────

const SNAKES = {
  99: 78, 95: 75, 93: 73, 87: 24,
  64: 60, 62: 19, 54: 34, 17: 7,
};
const LADDERS = {
  4: 14, 9: 31, 20: 38, 28: 84,
  40: 59, 51: 67, 63: 81, 71: 91,
};

const CELL_SIZE = 52;
const BOARD_PX = CELL_SIZE * 10;

const DICE_FACES = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

// ─── Geometry helpers ─────────────────────────────────────────────────────────

function gridPos(num) {
  if (!num || num < 1 || num > 100) return null;
  const idx = num - 1;
  const logRow = Math.floor(idx / 10);
  const logCol = idx % 10;
  return {
    r: 9 - logRow,
    c: logRow % 2 === 0 ? logCol : 9 - logCol,
  };
}

function cellCenter(num) {
  const p = gridPos(num);
  if (!p) return null;
  return { x: p.c * CELL_SIZE + CELL_SIZE / 2, y: p.r * CELL_SIZE + CELL_SIZE / 2 };
}

// Quadratic bezier control point (perpendicular offset)
function ctrlPoint(ax, ay, bx, by, bend = 0.35) {
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  const dx = bx - ax, dy = by - ay;
  return { cx: mx - dy * bend, cy: my + dx * bend };
}

// ─── Board component ──────────────────────────────────────────────────────────

function Board({ players }) {
  // Build cell data
  const cells = [];
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 10; c++) {
      const logRow = 9 - r;
      const logCol = logRow % 2 === 0 ? c : 9 - c;
      const num = logRow * 10 + logCol + 1;
      const isSnake = SNAKES[num] !== undefined;
      const isLadder = LADDERS[num] !== undefined;
      const here = players.filter((p) => p.position === num);
      cells.push({ r, c, num, isSnake, isLadder, here });
    }
  }

  const cellColor = (r, c, isSnake, isLadder) => {
    if (isSnake)  return '#fff0c8';
    if (isLadder) return '#d4f5e2';
    const light = (r + c) % 2 === 0;
    return light ? '#fef9ee' : '#f5ede0';
  };

  return (
    <div style={{
      position: 'relative',
      width: BOARD_PX,
      height: BOARD_PX,
      border: '4px solid #5c3d1e',
      borderRadius: 10,
      overflow: 'hidden',
      flexShrink: 0,
      boxShadow: '0 8px 40px rgba(0,0,0,0.5)',
    }}>
      {/* Cells */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: `repeat(10, ${CELL_SIZE}px)`,
        gridTemplateRows: `repeat(10, ${CELL_SIZE}px)`,
      }}>
        {cells.map(({ r, c, num, isSnake, isLadder, here }) => (
          <div key={num} style={{
            width: CELL_SIZE,
            height: CELL_SIZE,
            background: cellColor(r, c, isSnake, isLadder),
            border: '1px solid rgba(140,90,40,0.2)',
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}>
            {/* Cell number */}
            <span style={{
              position: 'absolute', top: 2, left: 3,
              fontSize: 9, fontWeight: 700,
              color: isSnake ? '#b45309' : isLadder ? '#15803d' : '#a16207',
              lineHeight: 1, userSelect: 'none',
            }}>{num}</span>

            {/* Snake/ladder indicator */}
            {isSnake && (
              <span style={{ position: 'absolute', bottom: 1, right: 2, fontSize: 11 }}>🐍</span>
            )}
            {isLadder && (
              <span style={{ position: 'absolute', bottom: 1, right: 2, fontSize: 11 }}>🪜</span>
            )}

            {/* Special cells */}
            {num === 100 && (
              <span style={{ fontSize: 18, position: 'absolute' }}>🏆</span>
            )}

            {/* Player tokens */}
            {here.length > 0 && (
              <div style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 2,
                padding: 2,
                maxWidth: CELL_SIZE - 4,
                justifyContent: 'center',
              }}>
                {here.map((p) => (
                  <div key={p.id} title={p.name} style={{
                    width: here.length > 2 ? 13 : 16,
                    height: here.length > 2 ? 13 : 16,
                    borderRadius: '50%',
                    background: p.color,
                    border: '2px solid #fff',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 7, fontWeight: 800, color: '#fff',
                    flexShrink: 0,
                    zIndex: 2,
                  }}>
                    {p.name[0].toUpperCase()}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* SVG snakes & ladders overlay */}
      <svg
        style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none', overflow: 'visible' }}
        width={BOARD_PX}
        height={BOARD_PX}
        viewBox={`0 0 ${BOARD_PX} ${BOARD_PX}`}
      >
        {/* Ladders – two green rails + rungs */}
        {Object.entries(LADDERS).map(([from, to]) => {
          const f = cellCenter(+from), t = cellCenter(+to);
          if (!f || !t) return null;
          const dx = t.x - f.x, dy = t.y - f.y;
          const len = Math.hypot(dx, dy);
          const ox = (-dy / len) * 5, oy = (dx / len) * 5;
          const steps = Math.max(2, Math.floor(len / 16));
          return (
            <g key={`lad-${from}`} opacity={0.82}>
              <line x1={f.x-ox} y1={f.y-oy} x2={t.x-ox} y2={t.y-oy} stroke="#16a34a" strokeWidth={3} strokeLinecap="round" />
              <line x1={f.x+ox} y1={f.y+oy} x2={t.x+ox} y2={t.y+oy} stroke="#16a34a" strokeWidth={3} strokeLinecap="round" />
              {Array.from({ length: steps }, (_, i) => {
                const frac = (i + 1) / (steps + 1);
                const rx = f.x + dx * frac, ry = f.y + dy * frac;
                return (
                  <line key={i}
                    x1={rx - ox} y1={ry - oy} x2={rx + ox} y2={ry + oy}
                    stroke="#15803d" strokeWidth={2} strokeLinecap="round" />
                );
              })}
            </g>
          );
        })}

        {/* Snakes – curved bezier path with head circle */}
        {Object.entries(SNAKES).map(([from, to]) => {
          const f = cellCenter(+from), t = cellCenter(+to);
          if (!f || !t) return null;
          const { cx, cy } = ctrlPoint(f.x, f.y, t.x, t.y, 0.4);
          return (
            <g key={`sna-${from}`} opacity={0.82}>
              <path
                d={`M ${f.x} ${f.y} Q ${cx} ${cy} ${t.x} ${t.y}`}
                fill="none" stroke="#dc2626" strokeWidth={5} strokeLinecap="round"
              />
              <circle cx={f.x} cy={f.y} r={7} fill="#dc2626" />
              <text x={f.x} y={f.y + 4} textAnchor="middle" fontSize={8} fill="#fff" fontWeight="bold">S</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ─── Main game page ───────────────────────────────────────────────────────────

let socketSingleton = null;

export default function GamePage() {
  const router = useRouter();
  const { roomId } = router.query;

  const [room, setRoom] = useState(null);
  const [myId, setMyId] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [diceAnim, setDiceAnim] = useState(null);
  const socketRef = useRef(null);
  const logRef = useRef(null);

  // Connect and join room
  useEffect(() => {
    if (!roomId) return;

    if (!socketSingleton) socketSingleton = io({ autoConnect: true });
    const socket = socketSingleton;
    socketRef.current = socket;

    const savedName = sessionStorage.getItem('playerName');
    const isCreator = sessionStorage.getItem('isCreator') === 'true';

    if (!savedName) { router.replace('/'); return; }

    setMyId(socket.id || null);

    socket.on('connect', () => {
      setMyId(socket.id);
      if (isCreator) {
        socket.emit('create-room', { playerName: savedName }, ({ roomId: rid, room: r, error: err }) => {
          if (err || rid !== roomId) {
            // Room already exists or mismatch – just join instead
            socket.emit('join-room', { roomId, playerName: savedName }, ({ room: r2, error: e2 }) => {
              if (e2) { setError(e2); return; }
              setRoom(r2);
            });
            return;
          }
          setRoom(r);
        });
        sessionStorage.removeItem('isCreator');
      } else {
        socket.emit('join-room', { roomId, playerName: savedName }, ({ room: r, error: err }) => {
          if (err) { setError(err); return; }
          setRoom(r);
        });
      }
    });

    socket.on('room-update', (updatedRoom) => {
      setRoom({ ...updatedRoom });
    });

    socket.on('disconnect', () => setMyId(null));

    // If already connected
    if (socket.connected) {
      setMyId(socket.id);
      if (isCreator) {
        socket.emit('create-room', { playerName: savedName }, ({ roomId: rid, room: r, error: err }) => {
          if (err) {
            socket.emit('join-room', { roomId, playerName: savedName }, ({ room: r2, error: e2 }) => {
              if (e2) { setError(e2); return; }
              setRoom(r2);
            });
            return;
          }
          setRoom(r);
        });
        sessionStorage.removeItem('isCreator');
      } else {
        socket.emit('join-room', { roomId, playerName: savedName }, ({ room: r, error: err }) => {
          if (err) { setError(err); return; }
          setRoom(r);
        });
      }
    }

    return () => {
      socket.off('room-update');
      socket.off('connect');
      socket.off('disconnect');
    };
  }, [roomId]);

  const myPlayer = room?.players.find((p) => p.id === myId);
  const isHost = myPlayer?.isHost;
  const currentPlayer = room?.players[room.currentPlayerIndex];
  const isMyTurn = currentPlayer?.id === myId;

  function rollDice() {
    if (!isMyTurn || rolling || room.gameState !== 'playing') return;
    setRolling(true);
    // Quick animation cycle
    let count = 0;
    const interval = setInterval(() => {
      setDiceAnim(Math.ceil(Math.random() * 6));
      if (++count >= 8) {
        clearInterval(interval);
        socketRef.current.emit('roll-dice', { roomId });
        setTimeout(() => setRolling(false), 300);
      }
    }, 80);
  }

  function copyLink() {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function startGame() {
    socketRef.current.emit('start-game', { roomId });
  }

  function playAgain() {
    socketRef.current.emit('play-again', { roomId });
  }

  // Sync dice display with server roll
  useEffect(() => {
    if (room?.lastDiceRoll && !rolling) {
      setDiceAnim(room.lastDiceRoll);
    }
  }, [room?.lastDiceRoll]);

  // Scroll log to top when new entry
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = 0;
  }, [room?.log?.length]);

  // ── Loading / error states ──────────────────────────────────────────────────

  if (error) return (
    <div style={s.centered}>
      <p style={{ color: '#f87171', fontSize: 18, marginBottom: 20 }}>{error}</p>
      <button style={s.btn} onClick={() => router.push('/')}>← Back to Home</button>
    </div>
  );

  if (!room) return (
    <div style={s.centered}>
      <div style={s.spinner} />
      <p style={{ marginTop: 20, color: 'rgba(255,255,255,0.5)' }}>Connecting…</p>
    </div>
  );

  // ── Lobby (waiting) state ───────────────────────────────────────────────────

  if (room.gameState === 'waiting') return (
    <>
      <Head><title>Room {roomId} · Snake & Ladder</title></Head>
      <div style={s.centered}>
        <div style={s.lobby}>
          <h2 style={{ fontSize: 24, fontWeight: 800, marginBottom: 4 }}>🎮 Lobby</h2>
          <p style={{ color: 'rgba(255,255,255,0.45)', fontSize: 13, marginBottom: 28 }}>
            Share the link below so others can join
          </p>

          {/* Share link */}
          <div style={s.shareRow}>
            <code style={s.shareCode}>{typeof window !== 'undefined' ? window.location.href : ''}</code>
            <button style={s.copyBtn} onClick={copyLink}>
              {copied ? '✓ Copied' : '📋 Copy'}
            </button>
          </div>

          <p style={{ color: 'rgba(255,255,255,0.35)', fontSize: 12, marginBottom: 24 }}>
            Room code: <strong style={{ color: '#a5b4fc', letterSpacing: 2 }}>{roomId}</strong>
          </p>

          {/* Player list */}
          <div style={{ marginBottom: 28 }}>
            <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>
              Players ({room.players.length}/4)
            </p>
            {room.players.map((p) => (
              <div key={p.id} style={s.playerRow}>
                <div style={{ ...s.dot, background: p.color }} />
                <span style={{ fontWeight: 600 }}>{p.name}</span>
                {p.isHost && <span style={s.hostBadge}>Host</span>}
                {p.id === myId && <span style={s.meBadge}>You</span>}
              </div>
            ))}
          </div>

          {isHost ? (
            room.players.length < 2 ? (
              <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13 }}>
                Waiting for at least 1 more player…
              </p>
            ) : (
              <button style={s.bigBtn} onClick={startGame}>
                🚀 Start Game ({room.players.length} players)
              </button>
            )
          ) : (
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13 }}>
              Waiting for host to start…
            </p>
          )}
        </div>
      </div>
    </>
  );

  // ── Playing / finished ──────────────────────────────────────────────────────

  const diceDisplay = rolling ? (diceAnim ? DICE_FACES[diceAnim] : '🎲') : (diceAnim ? DICE_FACES[diceAnim] : '🎲');

  return (
    <>
      <Head><title>Room {roomId} · Snake & Ladder</title></Head>
      <div style={s.gameLayout}>

        {/* ── Board side ── */}
        <div style={s.boardSide}>
          {/* Top bar */}
          <div style={s.topBar}>
            <button style={s.backBtn} onClick={() => router.push('/')}>← Home</button>
            <div style={s.roomCode}>
              Room <strong style={{ color: '#a5b4fc', letterSpacing: 1 }}>{roomId}</strong>
            </div>
            <button style={s.copyBtn} onClick={copyLink}>
              {copied ? '✓ Copied' : '🔗 Share'}
            </button>
          </div>

          <Board players={room.players} />
        </div>

        {/* ── Right panel ── */}
        <div style={s.panel}>

          {/* Winner banner */}
          {room.gameState === 'finished' && room.winner && (
            <div style={s.winnerBanner}>
              <div style={{ fontSize: 40 }}>🏆</div>
              <div style={{ fontWeight: 800, fontSize: 20 }}>{room.winner.name} wins!</div>
              {isHost && (
                <button style={{ ...s.bigBtn, marginTop: 16, width: '100%' }} onClick={playAgain}>
                  🔄 Play Again
                </button>
              )}
              {!isHost && (
                <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, marginTop: 12 }}>
                  Waiting for host to restart…
                </p>
              )}
            </div>
          )}

          {/* Players */}
          <div style={s.section}>
            <h3 style={s.sectionTitle}>Players</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {room.players.map((p, i) => {
                const isCurrent = room.gameState === 'playing' && room.players[room.currentPlayerIndex]?.id === p.id;
                return (
                  <div key={p.id} style={{
                    ...s.playerCard,
                    border: isCurrent ? `2px solid ${p.color}` : '2px solid rgba(255,255,255,0.06)',
                    background: isCurrent ? `${p.color}18` : 'rgba(255,255,255,0.04)',
                    animation: isCurrent ? 'pulse-glow 2s ease-in-out infinite' : 'none',
                  }}>
                    <div style={{ ...s.token, background: p.color }}>
                      {p.name[0].toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                        {p.name}
                        {p.id === myId && <span style={s.meBadge}>You</span>}
                        {p.isHost && <span style={s.hostBadge}>Host</span>}
                      </div>
                      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 1 }}>
                        {p.position === 0 ? 'Start' : p.position === 100 ? '🏁 Finished' : `Square ${p.position}`}
                      </div>
                    </div>
                    {isCurrent && (
                      <div style={{ fontSize: 18 }}>🎲</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Dice & turn */}
          {room.gameState === 'playing' && (
            <div style={s.diceSection}>
              <div style={{
                fontSize: 72,
                lineHeight: 1,
                animation: rolling ? 'spin 0.4s linear' : 'none',
                transition: 'transform 0.1s',
              }}>
                {diceDisplay}
              </div>

              {isMyTurn ? (
                <button
                  style={{
                    ...s.rollBtn,
                    ...(rolling ? { opacity: 0.6, transform: 'scale(0.97)' } : {}),
                  }}
                  onClick={rollDice}
                  disabled={rolling}
                >
                  {rolling ? 'Rolling…' : '🎲 Roll Dice'}
                </button>
              ) : (
                <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, marginTop: 8 }}>
                  {currentPlayer?.name}'s turn
                </p>
              )}
            </div>
          )}

          {/* Log */}
          <div style={s.section}>
            <h3 style={s.sectionTitle}>Game Log</h3>
            <div ref={logRef} style={s.log}>
              {room.log.length === 0 && (
                <p style={{ color: 'rgba(255,255,255,0.25)', fontSize: 13 }}>No moves yet</p>
              )}
              {room.log.map((line, i) => (
                <div key={i} style={{
                  ...s.logLine,
                  opacity: 1 - i * 0.06,
                  animation: i === 0 ? 'fadeIn 0.3s ease' : 'none',
                }}>
                  {line}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = {
  centered: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  spinner: {
    width: 40,
    height: 40,
    border: '3px solid rgba(255,255,255,0.1)',
    borderTop: '3px solid #6366f1',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },
  lobby: {
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: 24,
    padding: '36px 32px',
    width: '100%',
    maxWidth: 440,
  },
  shareRow: {
    display: 'flex',
    gap: 8,
    alignItems: 'center',
    background: 'rgba(255,255,255,0.06)',
    borderRadius: 10,
    padding: '10px 12px',
    marginBottom: 10,
  },
  shareCode: {
    flex: 1,
    fontSize: 12,
    color: '#a5b4fc',
    wordBreak: 'break-all',
    fontFamily: 'monospace',
  },
  copyBtn: {
    padding: '8px 14px',
    borderRadius: 8,
    border: '1px solid rgba(255,255,255,0.15)',
    background: 'rgba(255,255,255,0.08)',
    color: '#fff',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    flexShrink: 0,
  },
  playerRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '10px 14px',
    background: 'rgba(255,255,255,0.04)',
    borderRadius: 10,
    marginBottom: 6,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: '50%',
    flexShrink: 0,
  },
  hostBadge: {
    fontSize: 10,
    padding: '2px 7px',
    borderRadius: 99,
    background: 'rgba(99,102,241,0.3)',
    color: '#a5b4fc',
    fontWeight: 700,
  },
  meBadge: {
    fontSize: 10,
    padding: '2px 7px',
    borderRadius: 99,
    background: 'rgba(34,197,94,0.2)',
    color: '#86efac',
    fontWeight: 700,
  },
  bigBtn: {
    padding: '13px 24px',
    borderRadius: 12,
    border: 'none',
    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
    color: '#fff',
    fontSize: 15,
    fontWeight: 700,
    cursor: 'pointer',
  },
  btn: {
    padding: '10px 20px',
    borderRadius: 10,
    border: '1px solid rgba(255,255,255,0.15)',
    background: 'rgba(255,255,255,0.08)',
    color: '#fff',
    fontSize: 14,
    cursor: 'pointer',
  },
  // ── Game layout ──────────────────────────────────────────────────────────────
  gameLayout: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'row',
    gap: 0,
    alignItems: 'flex-start',
    padding: '20px',
    gap: 20,
    '@media (max-width: 800px)': {
      flexDirection: 'column',
    },
  },
  boardSide: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    alignItems: 'flex-start',
    flexShrink: 0,
  },
  topBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    width: BOARD_PX,
  },
  backBtn: {
    padding: '7px 14px',
    borderRadius: 9,
    border: '1px solid rgba(255,255,255,0.12)',
    background: 'rgba(255,255,255,0.06)',
    color: '#fff',
    fontSize: 13,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  roomCode: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    color: 'rgba(255,255,255,0.5)',
  },
  // ── Right panel ──────────────────────────────────────────────────────────────
  panel: {
    flex: 1,
    minWidth: 0,
    maxWidth: 320,
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingTop: 44, // align with board (topBar height + gap)
  },
  winnerBanner: {
    background: 'linear-gradient(135deg, rgba(99,102,241,0.2), rgba(139,92,246,0.2))',
    border: '1px solid rgba(99,102,241,0.4)',
    borderRadius: 16,
    padding: '20px 24px',
    textAlign: 'center',
  },
  section: {
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.07)',
    borderRadius: 16,
    padding: '16px',
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: 700,
    color: 'rgba(255,255,255,0.35)',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 12,
  },
  playerCard: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '10px 12px',
    borderRadius: 12,
    transition: 'border-color 0.3s',
  },
  token: {
    width: 32,
    height: 32,
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 14,
    fontWeight: 800,
    color: '#fff',
    flexShrink: 0,
  },
  diceSection: {
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.07)',
    borderRadius: 16,
    padding: '20px 16px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 12,
  },
  rollBtn: {
    width: '100%',
    padding: '13px',
    borderRadius: 12,
    border: 'none',
    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
    color: '#fff',
    fontSize: 16,
    fontWeight: 700,
    cursor: 'pointer',
    transition: 'opacity 0.15s, transform 0.1s',
  },
  log: {
    maxHeight: 220,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  logLine: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.7)',
    lineHeight: 1.5,
    padding: '4px 0',
    borderBottom: '1px solid rgba(255,255,255,0.05)',
  },
};
