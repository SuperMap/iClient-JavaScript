import { createVideoFrameWorkerClient, VideoFrameWorkerClient } from '../../../src/common/overlay/video/VideoFrameWorkerClient';

describe('VideoFrameWorkerClient', () => {
  let script;
  let worker;
  let client;

  beforeEach(() => {
    script = document.createElement('script');
    script.src = 'opencv.js';
    document.head.appendChild(script);
    worker = {
      postMessage: jasmine.createSpy('postMessage'),
      terminate: jasmine.createSpy('terminate')
    };
    spyOn(window, 'Worker').and.returnValue(worker);
    spyOn(URL, 'createObjectURL').and.returnValue('blob:video-frame-worker');
    spyOn(URL, 'revokeObjectURL');
    client = new VideoFrameWorkerClient();
    worker.onmessage({ data: { type: 'ready' } });
  });

  afterEach(() => {
    if (client) {
      client.dispose();
    }
    if (script && script.parentNode) {
      script.parentNode.removeChild(script);
    }
  });

  it('sends an unchanged clip mask only once across pose changes', () => {
    const mask = new Uint8Array([0, 255]);
    const frame = {
      width: 1,
      height: 1,
      data: new Uint8ClampedArray(4)
    };
    const submitAndComplete = (transformKey, expectedMask) => {
      expect(client.submit(frame, {
        outputWidth: 1,
        outputHeight: 1,
        sourcePoints: [],
        targetPoints: [],
        transformKey,
        mask: expectedMask
      })).toBe(true);
      const message = worker.postMessage.calls.mostRecent().args[0];
      client._handleMessage({
        type: 'frame',
        frameId: message.frameId,
        transformKey,
        width: 1,
        height: 1,
        buffer: new ArrayBuffer(4)
      });
      return message;
    };

    const first = submitAndComplete('pose-1', mask);
    const second = submitAndComplete('pose-2', mask);
    const cleared = submitAndComplete('pose-3', null);

    expect(first.mask).toBe(mask);
    expect(Object.prototype.hasOwnProperty.call(second, 'mask')).toBe(false);
    expect(cleared.mask).toBeNull();
  });

  it('discards a completed frame after a large media-time jump', () => {
    const onFrame = jasmine.createSpy('onFrame');
    const onStale = jasmine.createSpy('onStale');
    client.onFrame = onFrame;
    client.onStale = onStale;
    const frame = {
      width: 1,
      height: 1,
      data: new Uint8ClampedArray(4)
    };

    expect(client.submit(frame, { transformKey: 'pose-a', mediaTime: 1 })).toBe(true);
    expect(client.submit(frame, { transformKey: 'pose-b', mediaTime: 3 })).toBe(false);
    const message = worker.postMessage.calls.mostRecent().args[0];
    worker.onmessage({
      data: {
        type: 'frame',
        frameId: message.frameId,
        transformKey: 'pose-a',
        mediaTime: 1,
        width: 1,
        height: 1,
        buffer: new ArrayBuffer(4)
      }
    });

    expect(onFrame).not.toHaveBeenCalled();
    expect(onStale).toHaveBeenCalledWith(message.frameId, 'pose-a', 1);
    expect(client.submit(frame, { transformKey: 'pose-b', mediaTime: 3 })).toBe(true);
  });

  it('keeps processing continuous frames across small pose updates', () => {
    const onFrame = jasmine.createSpy('onFrame');
    const onStale = jasmine.createSpy('onStale');
    client.onFrame = onFrame;
    client.onStale = onStale;
    const frame = {
      width: 1,
      height: 1,
      data: new Uint8ClampedArray(4)
    };

    client.submit(frame, { transformKey: 'pose-a', mediaTime: 1 });
    client.submit(frame, { transformKey: 'pose-b', mediaTime: 1.1 });
    const message = worker.postMessage.calls.mostRecent().args[0];
    worker.onmessage({
      data: {
        type: 'frame',
        frameId: message.frameId,
        transformKey: 'pose-a',
        mediaTime: 1,
        width: 1,
        height: 1,
        buffer: new ArrayBuffer(4)
      }
    });

    expect(onFrame).toHaveBeenCalled();
    expect(onStale).not.toHaveBeenCalled();
  });

  it('reports worker errors once and releases the worker URL on disposal', () => {
    const onError = jasmine.createSpy('onError');
    client.onError = onError;
    worker.onerror({ message: 'worker crashed' });
    worker.onmessage({ data: { type: 'error', message: 'duplicate failure' } });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(client.submit({
      width: 1,
      height: 1,
      data: new Uint8ClampedArray(4)
    }, { transformKey: 'pose-a' })).toBe(false);
    client.dispose();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video-frame-worker');
  });

  it('handles worker startup failures through the shared fallback callback', () => {
    const onError = jasmine.createSpy('onError');
    window.Worker.and.throwError('worker unavailable');

    const workerClient = createVideoFrameWorkerClient({ onError });

    expect(workerClient).toBeNull();
    expect(onError).toHaveBeenCalled();
  });

  it('disposes the worker before reporting a runtime failure to the caller', () => {
    const onError = jasmine.createSpy('onError');
    const workerClient = createVideoFrameWorkerClient({ onError });

    worker.onerror({ message: 'worker crashed' });

    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    workerClient.dispose();
  });
});
