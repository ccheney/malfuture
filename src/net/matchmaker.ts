/**
 * Client-side helper for the `/api/matchmake` public room bulletin board.
 * Coordinates Quick Match, Open Lobbies listing, 15s host heartbeats, tab-close cleanup,
 * and NIST Post-Quantum Cryptography (ML-KEM-768 / X25519-ML-KEM-768 + ML-DSA-65).
 */

import { hasKey, t } from '../i18n/format.js';
import {
  detectWebCryptoPqcSupport,
  generateHostKemKeyPair,
  generateHostPqcIdentity,
  openResponseEnvelope,
  sealRequestEnvelope,
  signHostAction,
  verifyServerKeyBundle,
  verifySignedResponsePayload,
} from './pqc.js';
import type {
  PqcHostIdentity,
  PqcHostKemKeyPair,
  PqcPublicKeyBundle,
  PqcResponseEnvelope,
  PqcResponseSignature,
} from './pqc.js';
import { getApiFetch, isTauriRuntime } from './tauriRuntime.js';

export const MATCHMAKE_ENDPOINT = '/api/matchmake';
export const HEARTBEAT_INTERVAL_MS = 15000;
export const STALE_JOIN_TIMEOUT_MS = 8000;

export type MatchmakerPqcMode = 'auto' | 'required' | 'off';

export interface MatchmakerRoomPqcInfo {
  kemAlg?: string;
  kemPublicKey?: string;
  dsaAlg?: string;
  dsaPublicKey?: string;
}

export interface MatchmakerRoomInfo {
  code?: string;
  roomCode?: string;
  hostName?: string;
  players?: number;
  maxPlayers?: number;
  mapId?: string;
  mapName?: string;
  gameMode?: string;
  createdAt?: number;
  pqc?: MatchmakerRoomPqcInfo;
  [key: string]: unknown;
}

export interface MatchmakerState {
  activeCode: string;
  isListed: boolean;
  isPublicMode: boolean;
  pqcActive: boolean;
  pqcAlg: string | null;
  pqcKeyId: string | null;
}

export interface MatchmakerClientOptions {
  endpoint?: string;
  heartbeatIntervalMs?: number;
  pqcMode?: MatchmakerPqcMode;
  usePqcHostAuth?: boolean;
  onStateChange?: (state: MatchmakerState) => void;
  fetchImpl?: typeof fetch;
}

export interface MatchmakerRoomPayload {
  hostName: string;
  players: number;
  maxPlayers: number;
  mapId: string;
  mapName: string;
  gameMode: string;
}

export interface MatchmakerApiResponse {
  ok?: boolean;
  error?: string;
  code?: string;
  mode?: string;
  roomCode?: string;
  hostSecret?: string;
  listed?: boolean;
  rooms?: MatchmakerRoomInfo[];
  room?: MatchmakerRoomInfo;
  pqc?: unknown;
  pqcSignature?: PqcResponseSignature;
  [key: string]: unknown;
}

export interface MatchmakerError extends Error {
  status?: number;
  code?: string;
}

export function localizeNetApiError(code: string | undefined, fallback: string): string {
  if (code) {
    const key = `uiFront.net.api.${code}`;
    if (hasKey(key)) return t(key, undefined, fallback);
  }
  return fallback;
}

function makeMatchmakerError(message: string, status?: number, code?: string): MatchmakerError {
  const err: MatchmakerError = new Error(localizeNetApiError(code, message));
  if (status !== undefined) err.status = status;
  if (code !== undefined) err.code = code;
  return err;
}

/**
 * Human players in a listed room. A spectator host with no guests lists 0; only a missing or
 * non-numeric value falls back to 1 (the host itself).
 */
export function normalizePlayerCount(players: unknown): number {
  const n = Number(players);
  if (players === undefined || players === null || players === '' || !Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(6, Math.floor(n)));
}

export class MatchmakerClient {
  endpoint: string;
  heartbeatIntervalMs: number;
  pqcMode: MatchmakerPqcMode;
  usePqcHostAuth: boolean;
  onStateChange: (state: MatchmakerState) => void;
  activeCode: string;
  hostSecret: string;
  isListed: boolean;
  pqcActive: boolean;
  pqcAlg: string | null;
  pqcKeyId: string | null;
  private _lastPayload: MatchmakerRoomPayload | null;
  private _heartbeatTimer: ReturnType<typeof setInterval> | null;
  private _syncDebounceTimer: ReturnType<typeof setTimeout> | null;
  private _beaconBound: boolean;
  private _onPageHideBound: () => void;
  private _pqcBundle: PqcPublicKeyBundle | null;
  private _pqcUnsupported: boolean;
  private _pqcFetchPromise: Promise<PqcPublicKeyBundle | null> | null;
  private _hostPqcIdentity: PqcHostIdentity | null;
  private _hostKemKeyPair: PqcHostKemKeyPair | null;
  private _customFetch: typeof fetch | null;

  constructor(opts: MatchmakerClientOptions = {}) {
    this.endpoint = opts.endpoint || MATCHMAKE_ENDPOINT;
    this.heartbeatIntervalMs = Number(opts.heartbeatIntervalMs) || HEARTBEAT_INTERVAL_MS;
    this.pqcMode = opts.pqcMode || 'auto';
    this.usePqcHostAuth = opts.usePqcHostAuth !== false;
    this.onStateChange = opts.onStateChange || (() => {});
    this._customFetch = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : null;

    this.activeCode = '';
    this.hostSecret = '';
    this.isListed = false;
    this.pqcActive = false;
    this.pqcAlg = null;
    this.pqcKeyId = null;

    this._lastPayload = null;
    this._heartbeatTimer = null;
    this._syncDebounceTimer = null;
    this._beaconBound = false;
    this._onPageHideBound = () => this._handlePageHide();
    this._pqcBundle = null;
    this._pqcUnsupported = false;
    this._pqcFetchPromise = null;
    this._hostPqcIdentity = null;
    this._hostKemKeyPair = null;
  }

  private _doFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const fn = this._customFetch ?? getApiFetch();
    return fn(input, init);
  }

  getState(): MatchmakerState {
    return {
      activeCode: this.activeCode,
      isListed: this.isListed,
      isPublicMode: Boolean(this.activeCode && (this.hostSecret || this._hostPqcIdentity)),
      pqcActive: this.pqcActive,
      pqcAlg: this.pqcAlg,
      pqcKeyId: this.pqcKeyId,
    };
  }

  getHostKemKeyPair(): PqcHostKemKeyPair | null {
    return this._hostKemKeyPair;
  }

  getHostPqcIdentity(): PqcHostIdentity | null {
    return this._hostPqcIdentity;
  }

  async fetchPqcCapabilities(forceRefresh = false): Promise<PqcPublicKeyBundle | null> {
    if (this.pqcMode === 'off') {
      return null;
    }
    if (!forceRefresh && this._pqcBundle) {
      return this._pqcBundle;
    }
    if (!forceRefresh && this._pqcUnsupported && this.pqcMode !== 'required') {
      return null;
    }
    if (!forceRefresh && this._pqcFetchPromise) {
      return this._pqcFetchPromise;
    }

    const run = async (): Promise<PqcPublicKeyBundle | null> => {
      const caps = await detectWebCryptoPqcSupport();
      if (!caps.supported) {
        this._pqcUnsupported = true;
        this._pqcBundle = null;
        if (this.pqcMode === 'required') {
          throw makeMatchmakerError(
            t(
              'uiFront.net.matchmaker.pqcBrowserUnsupported',
              undefined,
              'Browser WebCrypto does not support ML-KEM-768 / ML-DSA-65'
            ),
            501,
            'PQC_UNSUPPORTED'
          );
        }
        return null;
      }

      const sep = this.endpoint.includes('?') ? '&' : '?';
      let resp: Response;
      try {
        resp = await this._doFetch(`${this.endpoint}${sep}pqc=1`, {
          method: 'GET',
          cache: 'no-store',
        });
      } catch (err) {
        if (this.pqcMode === 'required') {
          throw makeMatchmakerError(
            err instanceof Error
              ? err.message
              : t('uiFront.net.matchmaker.pqcFetchFailed', undefined, 'Failed to fetch PQC key bundle')
          );
        }
        return null;
      }

      let data: MatchmakerApiResponse | null = null;
      try {
        data = (await resp.json()) as MatchmakerApiResponse;
      } catch {
        data = null;
      }

      if (!resp.ok || !data?.ok || !data.pqc || typeof data.pqc !== 'object') {
        if (this.pqcMode === 'required') {
          throw makeMatchmakerError(
            data?.error ||
              t(
                'uiFront.net.matchmaker.pqcDiscoveryFailed',
                { status: resp.status },
                `PQC discovery failed (HTTP ${resp.status})`
              ),
            resp.status,
            data?.code
          );
        }
        this._pqcUnsupported = true;
        return null;
      }

      const candidate = data.pqc as Partial<PqcPublicKeyBundle>;
      if (!candidate.supported) {
        this._pqcUnsupported = true;
        this._pqcBundle = null;
        if (this.pqcMode === 'required') {
          throw makeMatchmakerError(
            t(
              'uiFront.net.matchmaker.pqcServerUnsupported',
              undefined,
              'Server does not support post-quantum cryptography'
            ),
            501,
            'PQC_UNAVAILABLE'
          );
        }
        return null;
      }

      const bundle = candidate as PqcPublicKeyBundle;
      const valid = await verifyServerKeyBundle(bundle);
      if (!valid) {
        this._pqcBundle = null;
        if (this.pqcMode === 'required') {
          throw makeMatchmakerError(
            t(
              'uiFront.net.matchmaker.pqcBadBundle',
              undefined,
              'Server PQC public key bundle signature verification failed'
            ),
            502,
            'PQC_BAD_BUNDLE'
          );
        }
        this._pqcUnsupported = true;
        return null;
      }

      this._pqcUnsupported = false;
      this._pqcBundle = bundle;
      this.pqcKeyId = bundle.keyId;
      return bundle;
    };

    const promise = run().finally(() => {
      if (this._pqcFetchPromise === promise) {
        this._pqcFetchPromise = null;
      }
    });
    this._pqcFetchPromise = promise;
    return promise;
  }

  private async _ensureHostPqcKeys(): Promise<{
    hostPqcPublicKey?: string;
    hostPqcAlg?: string;
    hostKemPublicKey?: string;
    hostKemAlg?: string;
  }> {
    if (this.pqcMode === 'off' || !this.usePqcHostAuth) {
      return {};
    }
    const caps = await detectWebCryptoPqcSupport();
    if (!caps.supported) {
      if (this.pqcMode === 'required') {
        throw makeMatchmakerError(
          t(
            'uiFront.net.matchmaker.pqcHostAuthUnavailable',
            undefined,
            'Browser WebCrypto PQC is unavailable for host authentication'
          ),
          501,
          'PQC_UNSUPPORTED'
        );
      }
      return {};
    }
    if (!this._hostPqcIdentity) {
      this._hostPqcIdentity = await generateHostPqcIdentity('ML-DSA-65');
    }
    if (!this._hostKemKeyPair) {
      this._hostKemKeyPair = await generateHostKemKeyPair('ML-KEM-768');
    }
    return {
      hostPqcPublicKey: this._hostPqcIdentity.publicKey,
      hostPqcAlg: this._hostPqcIdentity.alg,
      hostKemPublicKey: this._hostKemKeyPair.publicKey,
      hostKemAlg: this._hostKemKeyPair.alg,
    };
  }

  async _post(
    body: Record<string, unknown>,
    { keepalive = false }: { keepalive?: boolean } = {},
    _retryAttempt = 0
  ): Promise<MatchmakerApiResponse> {
    let bundle: PqcPublicKeyBundle | null = null;
    if (this.pqcMode !== 'off') {
      bundle = keepalive ? this._pqcBundle : await this.fetchPqcCapabilities(false);
    }

    if (bundle) {
      const { envelope, session } = await sealRequestEnvelope(bundle, body);
      const resp = await this._doFetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'pqc_envelope', pqc: envelope }),
        keepalive,
      });

      let rawData: MatchmakerApiResponse | null = null;
      try {
        rawData = (await resp.json()) as MatchmakerApiResponse;
      } catch {
        rawData = null;
      }

      if (resp.status === 409 && rawData?.code === 'PQC_KEY_ROTATED' && _retryAttempt === 0) {
        await this.fetchPqcCapabilities(true);
        return this._post(body, { keepalive }, 1);
      }

      if (rawData?.pqc && typeof rawData.pqc === 'object') {
        const unsealed = await openResponseEnvelope<MatchmakerApiResponse>(
          bundle,
          session,
          rawData.pqc as PqcResponseEnvelope
        );
        this.pqcActive = true;
        this.pqcAlg = session.alg;
        this.pqcKeyId = session.keyId;
        if (!resp.ok || !unsealed?.ok) {
          throw makeMatchmakerError(
            unsealed?.error ||
              t('uiFront.net.matchmaker.httpError', { status: resp.status }, `Matchmaker HTTP ${resp.status}`),
            resp.status,
            unsealed?.code
          );
        }
        return unsealed;
      }

      throw makeMatchmakerError(
        rawData?.error ||
          t('uiFront.net.matchmaker.httpError', { status: resp.status }, `Matchmaker HTTP ${resp.status}`),
        resp.status,
        rawData?.code
      );
    }

    if (this.pqcMode === 'required') {
      throw makeMatchmakerError(
        t('uiFront.net.matchmaker.pqcRequired', undefined, 'Post-quantum cryptography is required but unavailable'),
        501,
        'PQC_REQUIRED'
      );
    }

    const resp = await this._doFetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive,
    });
    let data: MatchmakerApiResponse | null = null;
    try {
      data = (await resp.json()) as MatchmakerApiResponse;
    } catch {
      data = null;
    }
    if (!resp.ok || !data?.ok) {
      throw makeMatchmakerError(
        data?.error || t('uiFront.net.matchmaker.httpError', { status: resp.status }, `Matchmaker HTTP ${resp.status}`),
        resp.status,
        data?.code
      );
    }
    return data;
  }

  async listRooms(): Promise<{
    ok: boolean;
    rooms: MatchmakerRoomInfo[];
    unavailable: boolean;
    error: string | null;
  }> {
    if (this.pqcMode === 'required') {
      try {
        const res = await this._post({ action: 'list' });
        return {
          ok: true,
          rooms: Array.isArray(res.rooms) ? res.rooms : [],
          unavailable: false,
          error: null,
        };
      } catch (err) {
        const mErr = err as MatchmakerError;
        return {
          ok: false,
          rooms: [],
          unavailable: mErr.status === 503,
          error: mErr.message || t('uiFront.net.networkError', undefined, 'Network error'),
        };
      }
    }

    return this._listRoomsHttp(0);
  }

  async _listRoomsHttp(retryAttempt: number): Promise<{
    ok: boolean;
    rooms: MatchmakerRoomInfo[];
    unavailable: boolean;
    error: string | null;
  }> {
    try {
      const signQuery = this.pqcMode !== 'off' && this._pqcBundle ? '?sign=1' : '';
      const resp = await this._doFetch(`${this.endpoint}${signQuery}`, {
        method: 'GET',
        cache: 'no-store',
      });
      let data: MatchmakerApiResponse | null = null;
      try {
        data = (await resp.json()) as MatchmakerApiResponse;
      } catch {
        data = null;
      }
      if (!resp.ok || !data?.ok) {
        return {
          ok: false,
          rooms: [],
          unavailable: resp.status === 503,
          error: localizeNetApiError(
            data?.code,
            data?.error || t('uiFront.net.httpError', { status: resp.status }, `HTTP ${resp.status}`)
          ),
        };
      }

      if (signQuery && !data.pqcSignature) {
        return {
          ok: false,
          rooms: [],
          unavailable: false,
          error: t('uiFront.net.matchmaker.missingSignature', undefined, 'Missing PQC response signature'),
        };
      }

      if (data.pqcSignature && this._pqcBundle) {
        let activeBundle = this._pqcBundle;
        if (data.pqcSignature.keyId !== activeBundle.keyId && retryAttempt === 0) {
          const refreshed = await this.fetchPqcCapabilities(true);
          if (refreshed && refreshed.keyId === data.pqcSignature.keyId) {
            activeBundle = refreshed;
          } else if (refreshed) {
            return this._listRoomsHttp(1);
          }
        }
        const { pqcSignature, ...unsignedPayload } = data;
        const validSig = await verifySignedResponsePayload(activeBundle, unsignedPayload, pqcSignature);
        if (!validSig) {
          return {
            ok: false,
            rooms: [],
            unavailable: false,
            error: t('uiFront.net.matchmaker.invalidSignature', undefined, 'Invalid PQC response signature'),
          };
        }
      }

      return {
        ok: true,
        rooms: Array.isArray(data.rooms) ? data.rooms : [],
        unavailable: false,
        error: null,
      };
    } catch (err) {
      return {
        ok: false,
        rooms: [],
        unavailable: true,
        error: err instanceof Error ? err.message : t('uiFront.net.networkError', undefined, 'Network error'),
      };
    }
  }

  async quickMatch({
    callsign,
    desiredPlayers = 0,
    defaultPlayers = 2,
    mapId = 'rustbasin',
    mapName = 'Rustbasin Gulch',
    gameMode = 'skirmish',
    exclude = [],
  }: {
    callsign?: string;
    desiredPlayers?: number;
    defaultPlayers?: number;
    mapId?: string;
    mapName?: string;
    gameMode?: string;
    exclude?: string[];
  } = {}): Promise<MatchmakerApiResponse> {
    await this.closeRoom();
    const pqcKeys = await this._ensureHostPqcKeys();
    const resolvedGameMode = gameMode || 'skirmish';
    const res = await this._post({
      action: 'quickmatch',
      callsign,
      desiredPlayers: Number(desiredPlayers) || 0,
      defaultPlayers: Number(defaultPlayers) || 2,
      mapId,
      mapName,
      gameMode: resolvedGameMode,
      exclude: Array.isArray(exclude) ? exclude : [],
      ...pqcKeys,
    });
    if (res.mode === 'host' && res.roomCode && res.hostSecret) {
      this._activatePublicHost(
        res.roomCode,
        res.hostSecret,
        {
          hostName: res.room?.hostName || callsign || 'Commander',
          players: res.room?.players ?? 1,
          maxPlayers: res.room?.maxPlayers ?? (Number(desiredPlayers) || 2),
          mapId: res.room?.mapId || mapId,
          mapName: res.room?.mapName || mapName,
          gameMode: res.room?.gameMode || resolvedGameMode,
        },
        true
      );
    }
    return res;
  }

  async publishRoom({
    roomCode = '',
    hostName,
    players,
    maxPlayers,
    mapId,
    mapName,
    gameMode,
  }: {
    roomCode?: string;
    hostName?: string;
    players?: number;
    maxPlayers?: number;
    mapId?: string;
    mapName?: string;
    gameMode?: string;
  } = {}): Promise<MatchmakerApiResponse> {
    const existingCode = this.activeCode;
    const existingSecret = existingCode === roomCode ? this.hostSecret : '';
    if (existingCode && existingCode !== roomCode) {
      await this.closeRoom();
    }
    const pqcKeys = await this._ensureHostPqcKeys();
    const pqcAuth =
      existingCode === roomCode && this._hostPqcIdentity && roomCode
        ? await signHostAction(this._hostPqcIdentity, 'register', roomCode)
        : undefined;

    const payload: MatchmakerRoomPayload = {
      hostName: hostName || 'Commander',
      players: normalizePlayerCount(players),
      maxPlayers: Math.max(2, Math.min(6, Number(maxPlayers) || 2)),
      mapId: mapId || 'rustbasin',
      mapName: mapName || 'Rustbasin Gulch',
      gameMode: gameMode || 'skirmish',
    };
    const res = await this._post({
      action: 'register',
      roomCode,
      hostSecret: existingSecret || undefined,
      ...(pqcAuth ? { pqcAuth } : {}),
      ...pqcKeys,
      ...payload,
    });
    if (res.listed && res.hostSecret) {
      this._activatePublicHost(res.roomCode || roomCode, res.hostSecret, payload, true);
    } else {
      this.isListed = false;
      this._stopHeartbeat();
      this.onStateChange(this.getState());
    }
    return res;
  }

  syncRoom({
    hostName,
    players,
    maxPlayers,
    mapId,
    mapName,
    gameMode,
  }: {
    hostName?: string;
    players?: number;
    maxPlayers?: number;
    mapId?: string;
    mapName?: string;
    gameMode?: string;
  } = {}): Promise<MatchmakerApiResponse | null> {
    if (!this.activeCode || (!this.hostSecret && !this._hostPqcIdentity)) return Promise.resolve(null);

    const p = normalizePlayerCount(players);
    const m = Math.max(2, Math.min(6, Number(maxPlayers) || 2));
    this._lastPayload = {
      hostName: hostName || this._lastPayload?.hostName || 'Commander',
      players: p,
      maxPlayers: m,
      mapId: mapId || this._lastPayload?.mapId || 'rustbasin',
      mapName: mapName || this._lastPayload?.mapName || 'Rustbasin Gulch',
      gameMode: gameMode || this._lastPayload?.gameMode || 'skirmish',
    };

    if (this._syncDebounceTimer) {
      clearTimeout(this._syncDebounceTimer);
      this._syncDebounceTimer = null;
    }

    if (p >= m) {
      return this._sendHeartbeat();
    }

    return new Promise((resolve) => {
      this._syncDebounceTimer = setTimeout(() => {
        this._syncDebounceTimer = null;
        this._sendHeartbeat()
          .then(resolve)
          .catch(() => resolve(null));
      }, 150);
    });
  }

  async closeRoom(): Promise<void> {
    if (this._syncDebounceTimer) {
      clearTimeout(this._syncDebounceTimer);
      this._syncDebounceTimer = null;
    }
    this._stopHeartbeat();
    this._unbindPageHide();

    const code = this.activeCode;
    const secret = this.hostSecret;
    const identity = this._hostPqcIdentity;
    const wasPublic = Boolean(code && (secret || identity));

    this.activeCode = '';
    this.hostSecret = '';
    this.isListed = false;
    this._lastPayload = null;

    if (wasPublic) {
      this.onStateChange(this.getState());
      try {
        const pqcAuth = identity ? await signHostAction(identity, 'close', code) : undefined;
        await this._post(
          {
            action: 'close',
            roomCode: code,
            ...(secret ? { hostSecret: secret } : {}),
            ...(pqcAuth ? { pqcAuth } : {}),
            ...(identity ? { hostPqcPublicKey: identity.publicKey, hostPqcAlg: identity.alg } : {}),
          },
          { keepalive: true }
        );
      } catch {
        // Ignore network errors when closing; TTL handles fallback
      }
    }
  }

  _activatePublicHost(roomCode: string, hostSecret: string, payload: MatchmakerRoomPayload, listed: boolean): void {
    this.activeCode = roomCode;
    this.hostSecret = hostSecret;
    this.isListed = Boolean(listed);
    this._lastPayload = { ...payload };
    this._bindPageHide();
    if (this.isListed) {
      this._startHeartbeat();
    } else {
      this._stopHeartbeat();
    }
    this.onStateChange(this.getState());
  }

  async _sendHeartbeat(): Promise<MatchmakerApiResponse | null> {
    if (!this.activeCode || (!this.hostSecret && !this._hostPqcIdentity) || !this._lastPayload) return null;
    const code = this.activeCode;
    const secret = this.hostSecret;
    try {
      const pqcAuth = this._hostPqcIdentity
        ? await signHostAction(this._hostPqcIdentity, 'heartbeat', code)
        : undefined;
      const res = await this._post({
        action: 'heartbeat',
        roomCode: code,
        ...(secret ? { hostSecret: secret } : {}),
        ...(pqcAuth ? { pqcAuth } : {}),
        ...(this._hostPqcIdentity
          ? { hostPqcPublicKey: this._hostPqcIdentity.publicKey, hostPqcAlg: this._hostPqcIdentity.alg }
          : {}),
        ...(this._hostKemKeyPair
          ? { hostKemPublicKey: this._hostKemKeyPair.publicKey, hostKemAlg: this._hostKemKeyPair.alg }
          : {}),
        ...this._lastPayload,
      });
      if (this.activeCode !== code) return res;
      const nextListed = Boolean(res.listed);
      const changed = this.isListed !== nextListed;
      this.isListed = nextListed;
      if (this.isListed) {
        this._startHeartbeat();
      } else {
        this._stopHeartbeat();
      }
      if (changed) {
        this.onStateChange(this.getState());
      }
      return res;
    } catch {
      return null;
    }
  }

  _startHeartbeat(): void {
    if (this._heartbeatTimer) return;
    this._heartbeatTimer = setInterval(() => {
      if (!this.activeCode || (!this.hostSecret && !this._hostPqcIdentity)) {
        this._stopHeartbeat();
        return;
      }
      void this._sendHeartbeat();
    }, this.heartbeatIntervalMs);
  }

  _stopHeartbeat(): void {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  }

  _bindPageHide(): void {
    if (this._beaconBound || typeof window === 'undefined') return;
    this._beaconBound = true;
    window.addEventListener('pagehide', this._onPageHideBound);
  }

  _unbindPageHide(): void {
    if (!this._beaconBound || typeof window === 'undefined') return;
    this._beaconBound = false;
    window.removeEventListener('pagehide', this._onPageHideBound);
  }

  _handlePageHide(): void {
    if (!this.activeCode || !this.hostSecret) return;
    const payload = JSON.stringify({
      action: 'close',
      roomCode: this.activeCode,
      hostSecret: this.hostSecret,
    });
    if (!isTauriRuntime() && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        navigator.sendBeacon(this.endpoint, payload);
        return;
      } catch {
        // Fall through to keepalive fetch
      }
    }
    try {
      this._doFetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Ignore
    }
  }
}
