import { MAPS } from '../game/config.js';
import { encodeBase64 } from '../game/storageManager.js';
import type { ReplayData } from '../game/replayManager.js';
import { t } from '../i18n/format.js';
import { localizeNetApiError } from '../net/matchmaker.js';
import { getApiFetch } from '../net/tauriRuntime.js';
import { type GameBindings, getErrMsg } from './mount.js';

export async function publishReplayToServer(
  bindings: GameBindings,
  source: 'current' | string,
  customTitle: string,
  scope: 'endgame' | 'saves'
): Promise<void> {
  const { live, netSession, replayManager, storage } = bindings;

  live.dialogs.setPublishReplayState(scope, {
    busy: true,
    status: t('uiFront.main.publishCompressing', undefined, 'Compressing .malfreplay...'),
  });
  try {
    let data: ReplayData;
    if (source === 'current') {
      if (replayManager.playback) {
        data = replayManager.playback.replay;
      } else if (replayManager.isRecording() || replayManager.getCommandCount() > 0) {
        data = replayManager.getReplayData();
        if (live.sim) data.totalTicks = Math.max(data.totalTicks || 0, live.sim.tick || 0);
      } else if (live.lastFinalizedReplay) {
        data = live.lastFinalizedReplay;
      } else {
        const asked = netSession.isGuest() && netSession.requestReplayFromHost();
        live.dialogs.setPublishReplayState(scope, {
          busy: false,
          error: asked
            ? t(
                'uiFront.main.publishAskedHost',
                undefined,
                'Waiting for the host to send the replay. Select Publish again when it arrives.'
              )
            : t('uiFront.main.publishNoneAvailable', undefined, 'There’s no replay to publish yet.'),
        });
        return;
      }
    } else {
      const storedBytes = await storage.loadReplay(source);
      if (!storedBytes) {
        live.dialogs.setPublishReplayState(scope, {
          busy: false,
          error: t('uiFront.main.publishArchiveNotFound', undefined, 'Archived replay not found.'),
        });
        return;
      }
      data = await replayManager.importReplayData(storedBytes);
    }

    if (customTitle.trim()) {
      data.header.title = customTitle.trim().slice(0, 80);
    }
    const bytes = await replayManager.exportReplayBytes(data);
    const kb = (bytes.byteLength / 1024).toFixed(1);
    live.dialogs.setPublishReplayState(scope, {
      busy: true,
      status: t('uiFront.main.publishUploading', { kb }, `Uploading ${kb} KB...`),
    });
    const resp = await getApiFetch()('/api/replays', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blob: encodeBase64(bytes),
        title: data.header.title || '',
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      url?: string;
      id?: string;
      error?: string;
      code?: string;
    };
    if (!resp.ok || !body.ok || !body.url) {
      live.dialogs.setPublishReplayState(scope, {
        busy: false,
        error: localizeNetApiError(
          body.code,
          body.error ||
            t('uiFront.main.publishUploadFailed', { status: resp.status }, `Upload failed (HTTP ${resp.status})`)
        ),
      });
      return;
    }
    live.dialogs.setPublishReplayState(scope, {
      busy: false,
      url: body.url,
      status: t('uiFront.main.publishDoneStatus', { id: body.id ?? '' }, `Published (${body.id})`),
    });
    live.hudRef?.showToast?.(
      t('uiFront.main.publishDoneToast', undefined, 'Replay published & share link copied!'),
      2800
    );
  } catch (err) {
    live.dialogs.setPublishReplayState(scope, {
      busy: false,
      error: getErrMsg(err) || t('uiFront.main.publishFailed', undefined, 'Failed to publish replay.'),
    });
  }
}
export async function exportCurrentReplay(bindings: GameBindings): Promise<void> {
  const { live, netSession, refreshSavesDialog, replayManager, storage } = bindings;

  const canExport = Boolean(
    replayManager.playback ||
    live.lastFinalizedReplay ||
    (!netSession.isGuest() && (replayManager.isRecording() || replayManager.getCommandCount() > 0))
  );
  if (!canExport) {
    if (netSession.isGuest() && netSession.requestReplayFromHost()) {
      live.hudRef?.showToast?.(
        t(
          'uiFront.main.exportAskedHost',
          undefined,
          'Waiting for the host to send the replay. Try exporting it again when it arrives.'
        ),
        2600
      );
    } else {
      live.hudRef?.showToast?.(
        t('uiFront.main.exportNoneAvailable', undefined, 'No match recording available yet'),
        2200
      );
    }
    return;
  }
  try {
    const data = replayManager.playback
      ? replayManager.playback.replay
      : live.lastFinalizedReplay && (!replayManager.isRecording() || netSession.isGuest())
        ? live.lastFinalizedReplay
        : replayManager.getReplayData();
    if (live.sim && !replayManager.playback && replayManager.isRecording()) {
      data.totalTicks = Math.max(data.totalTicks || 0, live.sim.tick || 0);
    }
    const bytes =
      live.lastFinalizedReplayBytes && data === live.lastFinalizedReplay
        ? live.lastFinalizedReplayBytes
        : await replayManager.exportReplayBytes(data);
    const blobBytes = new Uint8Array(bytes.byteLength);
    blobBytes.set(bytes);
    const blob = new Blob([blobBytes], { type: 'application/gzip' });
    const mapId = data.header?.mapId || 'skirmish';
    const replayId = `replay-${mapId}-${Date.now()}`;
    const saveRes = await storage.saveReplay(replayId, bytes, {
      mapName: MAPS[mapId]?.name || mapId,
      totalTicks: data.totalTicks || 0,
      commandCount: data.commands?.length || 0,
    });
    if (saveRes && !saveRes.ok) {
      live.hudRef?.showToast?.(
        saveRes.errorCode === 'QuotaExceededError'
          ? t(
              'uiFront.main.exportQuotaSkippedArchive',
              undefined,
              'Replay downloaded. Local storage is full, so there’s no copy in the archive.'
            )
          : saveRes.error || t('uiFront.main.exportArchiveFailed', undefined, 'Failed to archive replay locally'),
        3400
      );
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `malfuture-${mapId}-${new Date().toISOString().slice(0, 10)}.malfreplay`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (!saveRes || saveRes.ok) {
      const kb = (bytes.byteLength / 1024).toFixed(1);
      live.hudRef?.showToast?.(t('uiFront.main.exportedReplay', { kb }, `Exported .malfreplay (${kb} KB)`), 2600);
    }
    void refreshSavesDialog();
  } catch (err) {
    live.hudRef?.showToast?.(
      t('uiFront.main.exportFailed', { err: getErrMsg(err) }, `Replay export failed: ${getErrMsg(err)}`),
      3200
    );
  }
}
