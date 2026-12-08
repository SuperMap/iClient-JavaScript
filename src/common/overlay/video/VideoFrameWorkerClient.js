/* Copyright© 2000 - 2026 SuperMap Software Co.Ltd. All rights reserved.
 * This program are made available under the terms of the Apache License, Version 2.0
 * which accompanies this distribution. */

function getOpenCVUrl() {
  if (typeof document === 'undefined') {
    return null;
  }
  const scripts = document.getElementsByTagName('script');
  for (let i = 0; i < scripts.length; i++) {
    const src = scripts[i].getAttribute('src') || '';
    if (/opencv(?:\.min)?\.js(?:[?#]|$)/i.test(src)) {
      return new URL(src, document.baseURI).href;
    }
  }
  return null;
}

function buildWorkerSource() {
  return `
    var cvReady = null;
    var matrices = {};
    var currentMask = null;
    var activeFrameId = 0;

    function fail(message) {
      self.postMessage({ type: 'error', message: message });
    }

    function init(url) {
      if (!url || typeof importScripts !== 'function') {
        return Promise.reject(new Error('OpenCV worker URL is unavailable.'));
      }
      try {
        importScripts(url);
      } catch (error) {
        return Promise.reject(error);
      }
      if (!self.cv) {
        return Promise.reject(new Error('OpenCV is unavailable in the worker.'));
      }
      return Promise.resolve(self.cv).then(function () {
        return self.cv;
      });
    }

    function disposeMatrix(matrix) {
      if (matrix && typeof matrix.delete === 'function') {
        matrix.delete();
      }
    }

    function updateTransform(message) {
      var key = message.transformKey || 'default';
      var cached = matrices[key];
      if (cached) {
        return cached;
      }
      var source = null;
      var target = null;
      var transform = null;
      try {
        source = self.cv.matFromArray(4, 1, self.cv.CV_32FC2, message.sourcePoints);
        target = self.cv.matFromArray(4, 1, self.cv.CV_32FC2, message.targetPoints);
        transform = self.cv.findHomography(source, target);
        if (!transform || !transform.rows || !transform.cols) {
          disposeMatrix(transform);
          throw new Error('findHomography failed in the worker.');
        }
        matrices[key] = transform;
        Object.keys(matrices).forEach(function (name) {
          if (name !== key) {
            disposeMatrix(matrices[name]);
            delete matrices[name];
          }
        });
        return transform;
      } finally {
        disposeMatrix(source);
        disposeMatrix(target);
      }
    }

    function applyMask(data, mask) {
      if (!mask || !mask.length) {
        return;
      }
      for (var i = 0, pixel = 0; i < data.length && pixel < mask.length; i += 4, pixel++) {
        if (!mask[pixel]) {
          data[i + 3] = 0;
        }
      }
    }

    self.onmessage = function (event) {
      var message = event.data || {};
      if (message.type === 'init') {
        cvReady = init(message.opencvUrl).then(function () {
          self.postMessage({ type: 'ready' });
        }).catch(function (error) {
          fail(error && error.message ? error.message : String(error));
        });
        return;
      }
      if (message.type === 'dispose') {
        Object.keys(matrices).forEach(function (key) {
          disposeMatrix(matrices[key]);
        });
        matrices = {};
        currentMask = null;
        self.close();
        return;
      }
      if (message.type !== 'frame') {
        return;
      }
      var frameId = message.frameId;
      if (frameId < activeFrameId) {
        return;
      }
      activeFrameId = frameId;
      Promise.resolve(cvReady).then(function () {
        var src = null;
        var dst = null;
        try {
          if (Object.prototype.hasOwnProperty.call(message, 'mask')) {
            currentMask = message.mask;
          }
          var transform = updateTransform(message);
          var source = new ImageData(new Uint8ClampedArray(message.buffer), message.width, message.height);
          src = self.cv.matFromImageData(source);
          dst = new self.cv.Mat();
          var size = new self.cv.Size(message.outputWidth, message.outputHeight);
          self.cv.warpPerspective(src, dst, transform, size);
          var output = new Uint8ClampedArray(dst.data);
          applyMask(output, currentMask);
          self.postMessage({
            type: 'frame',
            frameId: frameId,
            transformKey: message.transformKey || 'default',
            mediaTime: message.mediaTime,
            width: message.outputWidth,
            height: message.outputHeight,
            buffer: output.buffer
          }, [output.buffer]);
        } finally {
          disposeMatrix(src);
          disposeMatrix(dst);
        }
      }).catch(function (error) {
        fail(error && error.message ? error.message : String(error));
      });
    };
  `;
}

const MAX_WORKER_FRAME_LAG = 0.25;

export function getVideoFrameWorkerSupport() {
  return typeof Worker === 'function' &&
    typeof Blob === 'function' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    !!getOpenCVUrl();
}

export class VideoFrameWorkerClient {
  constructor(options = {}) {
    this.onFrame = options.onFrame;
    this.onReady = options.onReady;
    this.onStale = options.onStale;
    this.onError = options.onError;
    this._worker = null;
    this._objectUrl = null;
    this._frameId = 0;
    this._requestedMediaTime = null;
    this._pending = false;
    this._pendingFrameId = null;
    this._pendingTimeout = null;
    this._lastMask = null;
    this._hasLastMask = false;
    this._disposed = false;
    this._failed = false;
    this._ready = false;
    if (!getVideoFrameWorkerSupport()) {
      throw new Error('Video frame worker is unavailable.');
    }
    const opencvUrl = getOpenCVUrl();
    const blob = new Blob([buildWorkerSource()], { type: 'application/javascript' });
    this._objectUrl = URL.createObjectURL(blob);
    try {
      this._worker = new Worker(this._objectUrl);
      this._worker.onmessage = (event) => this._handleMessage(event.data || {});
      this._worker.onerror = (event) => this._handleError(event && event.message);
      this._initTimeout = setTimeout(() => this._handleError('Video frame worker initialization timed out.'), 15000);
      this._worker.postMessage({ type: 'init', opencvUrl });
    } catch (error) {
      if (this._initTimeout) {
        clearTimeout(this._initTimeout);
        this._initTimeout = null;
      }
      if (this._worker) {
        this._worker.terminate();
        this._worker = null;
      }
      URL.revokeObjectURL(this._objectUrl);
      this._objectUrl = null;
      throw error;
    }
  }

  isReady() {
    return this._ready && !this._failed && !this._disposed;
  }

  submit(frame, options) {
    if (this._disposed || this._failed || !this._worker || !frame || !frame.data) {
      return false;
    }
    const config = options || {};
    const transformKey = config.transformKey || 'default';
    this._requestedMediaTime = Number.isFinite(config.mediaTime) ? config.mediaTime : null;
    if (!this._ready || this._pending) {
      return false;
    }
    const frameId = ++this._frameId;
    const data = frame.data.slice();
    const mask = config.mask || null;
    const maskChanged = !this._hasLastMask || mask !== this._lastMask;
    this._pending = true;
    try {
      const message = {
        type: 'frame',
        frameId,
        mediaTime: this._requestedMediaTime,
        width: frame.width,
        height: frame.height,
        outputWidth: config.outputWidth,
        outputHeight: config.outputHeight,
        sourcePoints: config.sourcePoints,
        targetPoints: config.targetPoints,
        transformKey,
        buffer: data.buffer
      };
      if (maskChanged) {
        message.mask = mask;
      }
      this._worker.postMessage(message, [data.buffer]);
      this._lastMask = mask;
      this._hasLastMask = true;
      this._pendingFrameId = frameId;
      this._pendingTimeout = setTimeout(() => {
        this._handleError('Video frame worker timed out.');
      }, 10000);
    } catch (error) {
      this._handleError(error && error.message ? error.message : String(error));
    }
    return true;
  }

  _handleMessage(message) {
    if (this._disposed || this._failed) {
      return;
    }
    if (message.type === 'ready') {
      if (this._ready) {
        return;
      }
      this._ready = true;
      if (this._initTimeout) {
        clearTimeout(this._initTimeout);
        this._initTimeout = null;
      }
      if (this.onReady) {
        this.onReady();
      }
      return;
    }
    if (message.type === 'error') {
      this._handleError(message.message);
      return;
    }
    if (message.type !== 'frame' || !this._pending || message.frameId !== this._pendingFrameId) {
      return;
    }
    this._pending = false;
    this._pendingFrameId = null;
    if (this._pendingTimeout) {
      clearTimeout(this._pendingTimeout);
      this._pendingTimeout = null;
    }
    const requestedMediaTime = this._requestedMediaTime;
    if (Number.isFinite(message.mediaTime) && Number.isFinite(requestedMediaTime) &&
      Math.abs(requestedMediaTime - message.mediaTime) > MAX_WORKER_FRAME_LAG) {
      if (this.onStale) {
        this.onStale(message.frameId, message.transformKey, message.mediaTime);
      }
      return;
    }
    const data = new Uint8ClampedArray(message.buffer);
    if (this.onFrame) {
      this.onFrame(new ImageData(data, message.width, message.height), message.frameId, message.transformKey, message.mediaTime);
    }
  }

  _handleError(message) {
    if (this._disposed || this._failed) {
      return;
    }
    this._failed = true;
    this._ready = false;
    if (this._initTimeout) {
      clearTimeout(this._initTimeout);
      this._initTimeout = null;
    }
    this._pending = false;
    this._pendingFrameId = null;
    if (this._pendingTimeout) {
      clearTimeout(this._pendingTimeout);
      this._pendingTimeout = null;
    }
    if (this.onError) {
      this.onError(new Error(message || 'Video frame worker failed.'));
    }
  }

  dispose() {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    if (this._pendingTimeout) {
      clearTimeout(this._pendingTimeout);
      this._pendingTimeout = null;
    }
    if (this._initTimeout) {
      clearTimeout(this._initTimeout);
      this._initTimeout = null;
    }
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
    this._lastMask = null;
    this._hasLastMask = false;
    if (this._objectUrl) {
      URL.revokeObjectURL(this._objectUrl);
      this._objectUrl = null;
    }
  }
}

export function createVideoFrameWorkerClient(options = {}) {
  if (typeof options.onError !== 'function') {
    throw new TypeError('onError callback must be provided for video frame worker fallback.');
  }
  let client = null;
  const handleError = (error) => {
    if (client) {
      client.dispose();
      client = null;
    }
    options.onError(error);
  };
  try {
    client = new VideoFrameWorkerClient({
      ...options,
      onError: handleError
    });
    return client;
  } catch (error) {
    handleError(error);
    return null;
  }
}
