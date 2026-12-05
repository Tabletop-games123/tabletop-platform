import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

import type { CodenamesView } from '@tabletop/game-codenames/core';
import type {
  ChatMessageDTO,
  GameAction,
  HostAction,
  IdleWarningEvent,
  MemberUpdate,
  RoomMigrateEvent,
  RoomStateMessage,
  SeatChange,
  SystemNoticeEvent,
  UpdateSettings,
} from '@tabletop/shared';

const PROTOCOL_VERSION = 1;

/** UUID v4, работающий и вне secure-context (http по LAN/ZeroTier, без localhost). */
function newCommandId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

interface CommandAckLike {
  status?: 'accepted' | 'duplicate' | 'rejected';
  errorCode?: string;
}

export interface RoomState {
  state: RoomStateMessage<CodenamesView> | null;
  chat: ChatMessageDTO[];
  /** Общая отсечка /fullclear: сообщения с seq <= значения скрыты у всех. */
  clearedBeforeSeq: number | null;
  errorCode: string | null;
  removed: 'kicked' | 'banned' | null;
  connected: boolean;
  connectionError: boolean;
  idleWarning: IdleWarningEvent | null;
  migrateTo: RoomMigrateEvent | null;
  notice: SystemNoticeEvent | null;
  clearMigrate: () => void;
  serverTimeOffset: number;
  pingMs: number | null;
  sendGameAction: (action: GameAction) => void;
  sendSeat: (change: SeatChange) => void;
  sendMemberUpdate: (update: MemberUpdate) => void;
  sendSettings: (update: UpdateSettings) => void;
  sendHostAction: (action: HostAction) => void;
  sendChat: (text: string) => Promise<{ ok: boolean; message?: string }>;
  sendClaim: (matchId: string, cardIds: readonly string[], messageId?: string) => void;
  sendRoll: (sides: import('@tabletop/shared').DiceSides, count: number) => Promise<{ ok: boolean; message?: string }>;
  sendFlip: () => Promise<{ ok: boolean; message?: string }>;
  sendFullClear: () => void;
  sendExtendIdle: () => void;
  reconnect: () => void;
  clearError: () => void;
}

const PING_DOUBLE_CLICK_GUARD_MS = 300;

interface OptimisticSelection {
  commandId: string;
  matchId: string | null;
  turn: number;
  pingCardId: string | null;
  endTurnVoted: boolean;
}

export function useRoom(code: string | null): RoomState {
  const [state, setState] = useState<RoomStateMessage<CodenamesView> | null>(null);
  const [optimistic, setOptimistic] = useState<OptimisticSelection | null>(null);
  const optimisticRef = useRef<OptimisticSelection | null>(null);
  optimisticRef.current = optimistic;
  const lastPingAtRef = useRef(0);
  const [chat, setChat] = useState<ChatMessageDTO[]>([]);
  const [clearedBeforeSeq, setClearedBeforeSeq] = useState<number | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [removed, setRemoved] = useState<'kicked' | 'banned' | null>(null);
  const [connected, setConnected] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  const [idleWarning, setIdleWarning] = useState<IdleWarningEvent | null>(null);
  const [migrateTo, setMigrateTo] = useState<RoomMigrateEvent | null>(null);
  const [notice, setNotice] = useState<SystemNoticeEvent | null>(null);
  const [serverTimeOffset, setServerTimeOffset] = useState(0);
  const [pingMs, setPingMs] = useState<number | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const stateRef = useRef<RoomStateMessage<CodenamesView> | null>(null);
  stateRef.current = state;
  const codeRef = useRef<string | null>(code);
  codeRef.current = code;
  const revisionRef = useRef(-1);

  useEffect(() => {
    setChat([]);
    setClearedBeforeSeq(null);
    setErrorCode(null);
    setRemoved(null);
    setIdleWarning(null);
    setMigrateTo(null);
    setConnectionError(false);
    setPingMs(null);
    setOptimistic(null);
  }, [code]);

  useEffect(() => {
    if (!code) {
      return;
    }

    revisionRef.current = -1;
    const socket = io({
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 400,
      reconnectionDelayMax: 4000,
      timeout: 12_000,
    });
    socketRef.current = socket;

    let ntpSamples: Array<{ rtt: number; offset: number }> = [];
    let smoothedOffset: number | null = null;
    let burstTimers: number[] = [];
    let periodicTimer: number | null = null;

    const sendTimePing = () => {
      if (!socket.connected) return;
      const t0 = Date.now();
      socket.emit('time:ping', { clientSentAt: t0 }, (pong?: { clientSentAt: number; serverReceivedAt: number; serverSentAt: number }) => {
        if (!pong || typeof pong.serverReceivedAt !== 'number' || typeof pong.serverSentAt !== 'number') {
          return;
        }
        const t3 = Date.now();
        const rtt = Math.max(0, (t3 - t0) - (pong.serverSentAt - pong.serverReceivedAt));
        const offset = ((pong.serverReceivedAt - t0) + (pong.serverSentAt - t3)) / 2;
        ntpSamples = [...ntpSamples.slice(-6), { rtt, offset }];
        const lowestRtt = [...ntpSamples].sort((a, b) => a.rtt - b.rtt).slice(0, Math.min(3, ntpSamples.length));
        const offsets = lowestRtt.map((s) => s.offset).sort((a, b) => a - b);
        const medianOffset = offsets[Math.floor(offsets.length / 2)] ?? offset;
        smoothedOffset = smoothedOffset === null
          ? medianOffset
          : smoothedOffset * 0.8 + medianOffset * 0.2;
        setServerTimeOffset(Math.round(smoothedOffset));
        setPingMs(Math.round(lowestRtt[0]?.rtt ?? rtt));
      });
    };

    const startTimeSync = () => {
      for (const id of burstTimers) window.clearTimeout(id);
      burstTimers = [];
      if (periodicTimer !== null) {
        window.clearInterval(periodicTimer);
      }
      // Серия из 5 быстрых замеров для точной начальной синхронизации (NTP-подобное усреднение).
      for (let i = 0; i < 5; i += 1) {
        burstTimers.push(window.setTimeout(sendTimePing, i * 250));
      }
      periodicTimer = window.setInterval(sendTimePing, 45_000);
    };

    const applyState = (next: RoomStateMessage<CodenamesView>) => {
      if (next.revision < revisionRef.current) {
        return;
      }
      const previousMatchId = stateRef.current?.matchId ?? null;
      revisionRef.current = next.revision;
      // При смене доски сервер удаляет клеймы прошлой игры; страхуемся от
      // пропущенного события chat:claims_removed прямо по room:state.
      if (previousMatchId !== null && next.matchId !== previousMatchId) {
        setChat((current) => current.filter((message) => (
          message.kind !== 'claim' || message.matchId === next.matchId
        )));
      }
      setState(next);
      if (smoothedOffset === null) {
        setServerTimeOffset(next.serverNow - Date.now());
      }
    };

    const join = () => {
      socket.emit('room:join', { code }, (result: { ok: boolean; data?: RoomStateMessage; code?: string }) => {
        if (result?.ok && result.data) {
          applyState(result.data as RoomStateMessage<CodenamesView>);
          setErrorCode(null);
        } else if (result?.code === 'ERR_BANNED') {
          setRemoved('banned');
        } else {
          setErrorCode(result?.code ?? 'ERR_ROOM_NOT_FOUND');
        }
      });
    };

    let failedAttempts = 0;

    socket.on('connect', () => {
      failedAttempts = 0;
      setConnected(true);
      setConnectionError(false);
      join();
      startTimeSync();
    });
    socket.on('room:state', (message: RoomStateMessage) => {
      if (revisionRef.current >= 0 && message.revision > revisionRef.current + 1) {
        join();
        return;
      }
      applyState(message as RoomStateMessage<CodenamesView>);
    });
    socket.on('room:idle_warning', (event) => {
      setIdleWarning(event);
    });
    socket.on('room:migrate', (event) => {
      setMigrateTo(event);
    });
    socket.on('system:notice', (event) => {
      setNotice(event);
    });
    socket.on('chat:message', (message: ChatMessageDTO) => {
      setChat((current) => {
        const index = current.findIndex((entry) => entry.id === message.id);
        if (index === -1) {
          return [...current, message];
        }
        const next = [...current];
        next[index] = message;
        return next;
      });
    });
    socket.on('chat:claims_removed', (event) => {
      setChat((current) => current.filter((message) => !event.ids.includes(message.id)));
    });
    socket.on('chat:cleared', (event) => {
      setChat([event.systemMessage]);
      setClearedBeforeSeq(event.clearedBeforeSeq);
    });
    socket.on('system:error', (error: { code: string; message?: string }) => {
      if (error.code === 'ERR_SESSION_TAKEN_OVER') {
        setErrorCode('ERR_SESSION_TAKEN_OVER');
        socket.disconnect();
        return;
      }
      if (error.code === 'ERR_BANNED' || error.code === 'ERR_KICKED') {
        setRemoved(error.code === 'ERR_BANNED' ? 'banned' : 'kicked');
        socket.disconnect();
        return;
      }
      setErrorCode(error.code);
    });
    socket.on('connect_error', (err: Error) => {
      setConnected(false);
      if (err?.message === 'ERR_USER_BANNED') {
        setRemoved('banned');
        socket.disconnect();
        return;
      }
      if (err?.message === 'AUTH_REQUIRED') {
        setErrorCode('AUTH_REQUIRED');
        return;
      }
      failedAttempts += 1;
      if (failedAttempts >= 2) {
        setConnectionError(true);
      }
    });
    socket.on('disconnect', (reason: string) => {
      setConnected(false);
      if (reason === 'io server disconnect') {
        // Сервер закрыл соединение (рестарт/деплой) — пробуем мягко переподключиться.
        window.setTimeout(() => {
          if (socketRef.current === socket && !socket.connected) {
            socket.connect();
          }
        }, 1500);
      }
    });

    const resync = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      if (!socket.connected) {
        socket.connect();
      }
    };
    document.addEventListener('visibilitychange', resync);

    return () => {
      for (const id of burstTimers) window.clearTimeout(id);
      if (periodicTimer !== null) window.clearInterval(periodicTimer);
      document.removeEventListener('visibilitychange', resync);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [code]);

  const send = useCallback((
    event: string,
    payload: unknown,
    withMatchId: boolean,
    onSettled?: (commandId: string) => void,
  ): string | null => {
    const socket = socketRef.current;
    const roomCode = codeRef.current;
    if (!socket || !roomCode) {
      return null;
    }
    const matchId = stateRef.current?.matchId;
    const commandId = newCommandId();
    const envelope = {
      protocolVersion: PROTOCOL_VERSION,
      commandId,
      roomCode,
      ...(withMatchId && matchId ? { matchId } : {}),
      payload,
    };
    socket.emit(event, envelope, (ack: CommandAckLike | undefined) => {
      onSettled?.(commandId);
      if (ack?.status === 'rejected' && ack.errorCode && ack.errorCode !== 'ERR_RATE_LIMITED') {
        setErrorCode(ack.errorCode);
      } else if (ack?.status === 'accepted' || ack?.status === 'duplicate') {
        setErrorCode(null);
      }
    });
    return commandId;
  }, []);

  const sendGameAction = useCallback((action: GameAction) => {
    if (action.type === 'toggle_ping' || action.type === 'ping_card') {
      const now = Date.now();
      if (now - lastPingAtRef.current < PING_DOUBLE_CLICK_GUARD_MS) {
        return;
      }
      lastPingAtRef.current = now;
    }

    const current = stateRef.current;
    const game = current?.room.gameId === 'cluekeys' ? current.gameView : null;
    const you = current?.members.find((m) => m.playerId === current.you.playerId);
    const canOptimistic = Boolean(
      current
      && game
      && you
      && game.phase === 'guess'
      && you.role === 'operative'
      && you.team === game.activeTeam
      && !game.timer.manualPaused
      && !game.timer.pausedByDispute,
    );

    if (canOptimistic && current && game && you && (action.type === 'toggle_ping' || action.type === 'end_turn')) {
      const activeOpt = optimisticRef.current
        && optimisticRef.current.matchId === current.matchId
        && optimisticRef.current.turn === game.turn
        ? optimisticRef.current
        : null;
      const curPing = activeOpt ? activeOpt.pingCardId : (game.pings[you.playerId] ?? null);
      const curVote = activeOpt ? activeOpt.endTurnVoted : game.endTurnVotes.includes(you.playerId);

      let nextPing = curPing;
      let nextVote = curVote;
      if (action.type === 'toggle_ping') {
        const card = game.cards.find((c) => c.id === action.cardId);
        if (!card || card.revealed) {
          send('game:action', action, true);
          return;
        }
        nextPing = curPing === action.cardId ? null : action.cardId;
        if (nextPing !== null) nextVote = false;
      } else {
        nextVote = !curVote;
        if (nextVote) nextPing = null;
      }

      const commandId = send('game:action', action, true, (settledId) => {
        setOptimistic((prev) => (prev?.commandId === settledId ? null : prev));
      });
      if (commandId) {
        setOptimistic({
          commandId,
          matchId: current.matchId,
          turn: game.turn,
          pingCardId: nextPing,
          endTurnVoted: nextVote,
        });
      }
      return;
    }

    send('game:action', action, true);
  }, [send]);

  const sendSeat = useCallback((change: SeatChange) => {
    send('room:seat_change', change, false);
  }, [send]);

  const sendMemberUpdate = useCallback((update: MemberUpdate) => {
    send('room:member_update', update, false);
  }, [send]);

  const sendSettings = useCallback((update: UpdateSettings) => {
    send('room:update_settings', update, false);
  }, [send]);

  const sendHostAction = useCallback((action: HostAction) => {
    send('room:host_action', action, false);
  }, [send]);

  const sendChat = useCallback((text: string): Promise<{ ok: boolean; message?: string }> => {
    const socket = socketRef.current;
    if (!socket) {
      return Promise.resolve({ ok: false, message: 'Нет соединения с сервером' });
    }
    return new Promise((resolve) => {
      socket.emit('chat:send', { text }, (result: { ok: boolean; code?: string; message?: string }) => {
        if (result && !result.ok) {
          if (result.code && result.code !== 'ERR_RATE_LIMITED') {
            setErrorCode(result.code);
          }
          resolve({ ok: false, ...(result.message ? { message: result.message } : {}) });
          return;
        }
        resolve({ ok: true });
      });
    });
  }, []);

  const sendRoll = useCallback((
    sides: import('@tabletop/shared').DiceSides,
    count: number,
  ): Promise<{ ok: boolean; message?: string }> => {
    const socket = socketRef.current;
    if (!socket) {
      return Promise.resolve({ ok: false, message: 'Нет соединения с сервером' });
    }
    return new Promise((resolve) => {
      socket.emit('chat:roll', { sides, count }, (result: { ok: boolean; code?: string; message?: string }) => {
        if (result && !result.ok) {
          resolve({ ok: false, ...(result.message ? { message: result.message } : {}) });
          return;
        }
        resolve({ ok: true });
      });
    });
  }, []);

  const sendFlip = useCallback((): Promise<{ ok: boolean; message?: string }> => {
    const socket = socketRef.current;
    if (!socket) {
      return Promise.resolve({ ok: false, message: 'Нет соединения с сервером' });
    }
    return new Promise((resolve) => {
      socket.emit('chat:flip', (result: { ok: boolean; code?: string; message?: string }) => {
        if (result && !result.ok) {
          resolve({ ok: false, ...(result.message ? { message: result.message } : {}) });
          return;
        }
        resolve({ ok: true });
      });
    });
  }, []);

  const sendClaim = useCallback((matchId: string, cardIds: readonly string[], messageId?: string) => {
    const socket = socketRef.current;
    if (!socket) {
      return;
    }
    socket.emit('chat:claim', {
      commandId: newCommandId(),
      matchId,
      cardIds,
      ...(messageId ? { messageId } : {}),
    }, (result: { ok: boolean; code?: string }) => {
        if (result && !result.ok && result.code && result.code !== 'ERR_RATE_LIMITED') {
        setErrorCode(result.code);
      }
    });
  }, []);

  const sendFullClear = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) {
      return;
    }
    socket.emit('chat:fullclear', { commandId: newCommandId() }, (result: { ok: boolean; code?: string }) => {
        if (result && !result.ok && result.code && result.code !== 'ERR_RATE_LIMITED') {
        setErrorCode(result.code);
      }
    });
  }, []);

  const sendExtendIdle = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;
    socket.emit('room:extend_idle', (result: { ok: boolean; code?: string }) => {
      if (result?.ok) {
        setIdleWarning(null);
      } else if (result?.code && result.code !== 'ERR_RATE_LIMITED') {
        setErrorCode(result.code);
      }
    });
  }, []);

  const reconnect = useCallback(() => {
    setErrorCode(null);
    setConnectionError(false);
    const socket = socketRef.current;
    if (socket && !socket.connected) {
      socket.connect();
    }
  }, []);

  const clearError = useCallback(() => setErrorCode(null), []);
  const clearMigrate = useCallback(() => setMigrateTo(null), []);

  const effectiveState = useMemo(() => {
    if (!state || state.room.gameId !== 'cluekeys' || !state.gameView || !optimistic) {
      return state;
    }
    if (
      optimistic.matchId !== state.matchId
      || optimistic.turn !== state.gameView.turn
      || state.gameView.phase !== 'guess'
    ) {
      return state;
    }
    const playerId = state.you.playerId;
    const nextPings = { ...state.gameView.pings };
    if (optimistic.pingCardId) {
      nextPings[playerId] = optimistic.pingCardId;
    } else {
      delete nextPings[playerId];
    }
    const hasVote = state.gameView.endTurnVotes.includes(playerId);
    const nextVotes = optimistic.endTurnVoted
      ? (hasVote ? state.gameView.endTurnVotes : [...state.gameView.endTurnVotes, playerId])
      : (hasVote ? state.gameView.endTurnVotes.filter((id) => id !== playerId) : state.gameView.endTurnVotes);

    return {
      ...state,
      gameView: {
        ...state.gameView,
        pings: nextPings,
        endTurnVotes: nextVotes,
      },
    };
  }, [state, optimistic]);

  return {
    state: effectiveState,
    chat,
    clearedBeforeSeq,
    errorCode,
    removed,
    connected,
    connectionError,
    idleWarning,
    migrateTo,
    notice,
    clearMigrate,
    serverTimeOffset,
    pingMs,
    sendGameAction,
    sendSeat,
    sendMemberUpdate,
    sendSettings,
    sendHostAction,
    sendChat,
    sendClaim,
    sendRoll,
    sendFlip,
    sendFullClear,
    sendExtendIdle,
    reconnect,
    clearError,
  };
}
