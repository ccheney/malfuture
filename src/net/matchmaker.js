/**
 * Client-side helper for the `/api/matchmake` public room bulletin board.
 * Coordinates Quick Match, Open Lobbies listing, 15s host heartbeats, and tab-close cleanup.
 */

export const MATCHMAKE_ENDPOINT = '/api/matchmake';
export const HEARTBEAT_INTERVAL_MS = 15000;
export const STALE_JOIN_TIMEOUT_MS = 8000;

export class MatchmakerClient {
  constructor(opts = {}) {
    this.endpoint = opts.endpoint || MATCHMAKE_ENDPOINT;
    this.heartbeatIntervalMs = Number(opts.heartbeatIntervalMs) || HEARTBEAT_INTERVAL_MS;
    this.onStateChange = opts.onStateChange || (() => {});

    this.activeCode = '';
    this.hostSecret = '';
    this.isListed = false;

    this._lastPayload = null;
    this._heartbeatTimer = null;
    this._syncDebounceTimer = null;
    this._beaconBound = false;
    this._onPageHideBound = () => this._handlePageHide();
  }

  getState() {
    return {
      activeCode: this.activeCode,
      isListed: this.isListed,
      isPublicMode: Boolean(this.activeCode && this.hostSecret),
    };
  }

  async _post(body, { keepalive = false } = {}) {
    const resp = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive,
    });
    let data = null;
    try {
      data = await resp.json();
    } catch {
      data = null;
    }
    if (!resp.ok || !data?.ok) {
      const err = new Error(data?.error || `Matchmaker HTTP ${resp.status}`);
      err.status = resp.status;
      throw err;
    }
    return data;
  }

  async listRooms() {
    try {
      const resp = await fetch(this.endpoint, {
        method: 'GET',
        cache: 'no-store',
      });
      let data = null;
      try {
        data = await resp.json();
      } catch {
        data = null;
      }
      if (!resp.ok || !data?.ok) {
        return {
          ok: false,
          rooms: [],
          unavailable: resp.status === 503,
          error: data?.error || `HTTP ${resp.status}`,
        };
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
        error: err?.message || 'Network error',
      };
    }
  }

  async quickMatch({
    callsign,
    desiredPlayers = 0,
    defaultPlayers = 2,
    mapId = 'rustbasin',
    mapName = 'Rustbasin Gulch',
    exclude = [],
  } = {}) {
    await this.closeRoom();
    const res = await this._post({
      action: 'quickmatch',
      callsign,
      desiredPlayers: Number(desiredPlayers) || 0,
      defaultPlayers: Number(defaultPlayers) || 2,
      mapId,
      mapName,
      exclude: Array.isArray(exclude) ? exclude : [],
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
        },
        true
      );
    }
    return res;
  }

  async publishRoom({ roomCode, hostName, players, maxPlayers, mapId, mapName } = {}) {
    const existingCode = this.activeCode;
    const existingSecret = existingCode === roomCode ? this.hostSecret : '';
    if (existingCode && existingCode !== roomCode) {
      await this.closeRoom();
    }
    const payload = {
      hostName: hostName || 'Commander',
      players: Math.max(1, Number(players) || 1),
      maxPlayers: Math.max(2, Math.min(6, Number(maxPlayers) || 2)),
      mapId: mapId || 'rustbasin',
      mapName: mapName || 'Rustbasin Gulch',
    };
    const res = await this._post({
      action: 'register',
      roomCode,
      hostSecret: existingSecret || undefined,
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

  syncRoom({ hostName, players, maxPlayers, mapId, mapName } = {}) {
    if (!this.activeCode || !this.hostSecret) return Promise.resolve(null);

    const p = Math.max(1, Number(players) || 1);
    const m = Math.max(2, Math.min(6, Number(maxPlayers) || 2));
    this._lastPayload = {
      hostName: hostName || this._lastPayload?.hostName || 'Commander',
      players: p,
      maxPlayers: m,
      mapId: mapId || this._lastPayload?.mapId || 'rustbasin',
      mapName: mapName || this._lastPayload?.mapName || 'Rustbasin Gulch',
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

  async closeRoom() {
    if (this._syncDebounceTimer) {
      clearTimeout(this._syncDebounceTimer);
      this._syncDebounceTimer = null;
    }
    this._stopHeartbeat();
    this._unbindPageHide();

    const code = this.activeCode;
    const secret = this.hostSecret;
    const wasPublic = Boolean(code && secret);

    this.activeCode = '';
    this.hostSecret = '';
    this.isListed = false;
    this._lastPayload = null;

    if (wasPublic) {
      this.onStateChange(this.getState());
      try {
        await this._post({ action: 'close', roomCode: code, hostSecret: secret }, { keepalive: true });
      } catch {
        // Ignore network errors when closing; TTL handles fallback
      }
    }
  }

  _activatePublicHost(roomCode, hostSecret, payload, listed) {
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

  async _sendHeartbeat() {
    if (!this.activeCode || !this.hostSecret || !this._lastPayload) return null;
    const code = this.activeCode;
    const secret = this.hostSecret;
    try {
      const res = await this._post({
        action: 'heartbeat',
        roomCode: code,
        hostSecret: secret,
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

  _startHeartbeat() {
    if (this._heartbeatTimer) return;
    this._heartbeatTimer = setInterval(() => {
      if (!this.activeCode || !this.hostSecret) {
        this._stopHeartbeat();
        return;
      }
      this._sendHeartbeat();
    }, this.heartbeatIntervalMs);
  }

  _stopHeartbeat() {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  }

  _bindPageHide() {
    if (this._beaconBound || typeof window === 'undefined') return;
    this._beaconBound = true;
    window.addEventListener('pagehide', this._onPageHideBound);
  }

  _unbindPageHide() {
    if (!this._beaconBound || typeof window === 'undefined') return;
    this._beaconBound = false;
    window.removeEventListener('pagehide', this._onPageHideBound);
  }

  _handlePageHide() {
    if (!this.activeCode || !this.hostSecret) return;
    const payload = JSON.stringify({
      action: 'close',
      roomCode: this.activeCode,
      hostSecret: this.hostSecret,
    });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        navigator.sendBeacon(this.endpoint, payload);
        return;
      } catch {
        // Fall through to keepalive fetch
      }
    }
    try {
      fetch(this.endpoint, {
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
