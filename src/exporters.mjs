/** Browser-only exports. All processing and downloads stay on this device. */

/** Trigger a download and release its object URL after the browser consumes it. */
export function downloadBlob(blob, filename) {
  if (!(blob instanceof Blob) || blob.size === 0) {
    throw new Error('O arquivo exportado está vazio.');
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = String(filename || 'materia').replace(/[\x00-\x1f/\\]/g, '_');
  anchor.hidden = true;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Immediate revocation can interrupt downloads, especially in Safari.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

/** Encode a canvas without silently accepting failed or empty image exports. */
export function canvasToBlob(canvas, type = 'image/png') {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(blob => {
        if (blob?.size) resolve(blob);
        else reject(new Error('Não foi possível gerar a imagem.'));
      }, type);
    } catch (error) {
      reject(error);
    }
  });
}

/** Pick a format actually supported by this browser, including MP4 on Safari. */
export function videoSupport() {
  if (typeof MediaRecorder === 'undefined'
    || typeof HTMLCanvasElement === 'undefined'
    || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    return { supported: false, mimeType: '', extension: '' };
  }
  const candidates = [
    ['video/webm;codecs=vp9', 'webm'],
    ['video/webm;codecs=vp8', 'webm'],
    ['video/webm', 'webm'],
    ['video/mp4', 'mp4'],
  ];
  for (const [mimeType, extension] of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mimeType)) {
        return { supported: true, mimeType, extension };
      }
    } catch {
      // Some browsers reject individual codec probes rather than returning false.
    }
  }
  return { supported: false, mimeType: '', extension: '' };
}

/**
 * Record timed square frames on the same clock used by the live preview.
 * renderFrame(ctx, progress, elapsedSeconds) must paint the whole frame.
 * The returned Blob uses the browser's real recorded MIME type and extension.
 * An AbortSignal or leaving the foreground cancels recording and releases tracks.
 */
export async function recordAnimation({
  renderFrame,
  width = 1080,
  duration = 6,
  fps = 30,
  onProgress = () => {},
  signal,
} = {}) {
  if (typeof renderFrame !== 'function') throw new TypeError('Falta o renderizador da animação.');
  if (signal?.aborted) throw new DOMException('Exportação cancelada.', 'AbortError');
  const support = videoSupport();
  if (!support.supported) throw new Error('Este navegador não oferece exportação de vídeo.');
  if (document.hidden) throw new Error('Mantenha a aba visível durante a exportação do vídeo.');
  if (!Number.isFinite(Number(width)) || Number(width) < 64 || Number(width) > 4096) {
    throw new RangeError('A resolução de vídeo deve estar entre 64 e 4096 pixels.');
  }
  width = Math.round(Number(width));
  duration = Math.max(.5, Math.min(30, Number(duration) || 6));
  fps = Math.max(1, Math.min(60, Number(fps) || 30));

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = width;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Não foi possível criar o quadro do vídeo.');
  renderFrame(ctx, 0, 0);

  let stream;
  let recorder;
  try {
    stream = canvas.captureStream(fps);
    recorder = new MediaRecorder(stream, {
      mimeType: support.mimeType,
      videoBitsPerSecond: Math.round(Math.min(24_000_000, Math.max(4_000_000, width * width * 8))),
    });
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    throw error;
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    const track = stream.getVideoTracks()[0];
    const totalMs = duration * 1000;
    const intervalMs = 1000 / fps;
    let settled = false;
    let stopping = false;
    let animationId = 0;
    let watchdogId = 0;
    let startedAt = 0;
    let lastFrameAt = -Infinity;

    function release() {
      cancelAnimationFrame(animationId);
      clearTimeout(watchdogId);
      signal?.removeEventListener('abort', cancel);
      document.removeEventListener('visibilitychange', visibilityChanged);
      recorder.ondataavailable = recorder.onerror = recorder.onstop = recorder.onstart = null;
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch { /* Already stopped by the browser. */ }
      }
      stream.getTracks().forEach(item => item.stop());
    }

    function fail(error) {
      if (settled) return;
      settled = true;
      release();
      chunks.length = 0;
      reject(error instanceof Error ? error : new Error('Não foi possível gravar o vídeo.'));
    }

    function cancel() {
      fail(new DOMException('Exportação cancelada.', 'AbortError'));
    }

    function visibilityChanged() {
      if (document.hidden) fail(new Error('A exportação foi interrompida. Mantenha a aba visível e tente novamente.'));
    }

    function tick(now) {
      if (settled || stopping) return;
      try {
        const elapsed = Math.max(0, now - startedAt);
        if (now - lastFrameAt >= intervalMs - 1 || elapsed >= totalMs) {
          renderFrame(ctx, Math.min(1, elapsed / totalMs), Math.min(duration, elapsed / 1000));
          if (settled) return;
          track?.requestFrame?.();
          lastFrameAt = now;
          onProgress(Math.min(1, elapsed / totalMs));
          if (settled) return;
        }
        if (elapsed >= totalMs) {
          stopping = true;
          recorder.stop();
        } else {
          animationId = requestAnimationFrame(tick);
        }
      } catch (error) {
        fail(error);
      }
    }

    recorder.ondataavailable = event => {
      if (!settled && event.data?.size) chunks.push(event.data);
    };
    recorder.onerror = event => fail(event.error || new Error('O navegador interrompeu a gravação.'));
    recorder.onstop = () => {
      if (settled) return;
      if (!stopping) {
        fail(new Error('A gravação terminou antes de concluir a animação.'));
        return;
      }
      const mimeType = recorder.mimeType || chunks[0]?.type || support.mimeType;
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size) {
        fail(new Error('O navegador não gerou os quadros do vídeo.'));
        return;
      }
      settled = true;
      release();
      chunks.length = 0;
      resolve({ blob, mimeType, extension: mimeType.startsWith('video/mp4') ? 'mp4' : support.extension });
    };
    recorder.onstart = () => {
      if (settled) return;
      startedAt = performance.now();
      try {
        onProgress(0);
        track?.requestFrame?.();
        animationId = requestAnimationFrame(tick);
      } catch (error) {
        fail(error);
      }
    };

    signal?.addEventListener('abort', cancel, { once: true });
    document.addEventListener('visibilitychange', visibilityChanged);
    // Also covers a stalled onstart/onstop event. No background recording can hang forever.
    watchdogId = setTimeout(() => fail(new Error('A gravação demorou demais. Tente novamente com uma resolução menor.')), totalMs + 15_000);
    try {
      if (signal?.aborted) cancel();
      else recorder.start(250);
    } catch (error) {
      fail(error);
    }
  });
}
