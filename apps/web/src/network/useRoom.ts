import { useCallback, useEffect, useRef, useState } from 'react';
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
  clearError: () => void;
}

export function useRoom(code: string | null): RoomState {
  const [state, setState] = useState<RoomStateMessage<CodenamesView> | null>(null);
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
      setServerTimeOffset(next.serverNow - Date.now());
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

    socket.on('connect', () => {
      setConnected(true);
      setConnectionError(false);
      join();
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
    socket.on('connect_error', () => {
      setConnected(false);
      setConnectionError(true);
    });
    socket.on('disconnect', () => {
      setConnected(false);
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
      document.removeEventListener('visibilitychange', resync);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [code]);

  const send = useCallback((event: string, payload: unknown, withMatchId: boolean) => {
    const socket = socketRef.current;
    const roomCode = codeRef.current;
    if (!socket || !roomCode) {
      return;
    }
    const matchId = stateRef.current?.matchId;
    const envelope = {
      protocolVersion: PROTOCOL_VERSION,
      commandId: newCommandId(),
      roomCode,
      ...(withMatchId && matchId ? { matchId } : {}),
      payload,
    };
    socket.emit(event, envelope, (ack: CommandAckLike | undefined) => {
      if (ack?.status === 'rejected' && ack.errorCode && ack.errorCode !== 'ERR_RATE_LIMITED') {
        setErrorCode(ack.errorCode);
      } else if (ack?.status === 'accepted' || ack?.status === 'duplicate') {
        setErrorCode(null);
      }
    });
  }, []);

  const sendGameAction = useCallback((action: GameAction) => {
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

  const clearError = useCallback(() => setErrorCode(null), []);
  const clearMigrate = useCallback(() => setMigrateTo(null), []);

  return {
    state,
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
    clearError,
  };
}
