import VideoMapLayer from '../../../src/mapboxgl/mapping/layers/VideoMapLayer';
import { VideoLayerRenderer } from '@supermapgis/iclient-common/overlay/video/VideoLayerRenderer';
import { createVideojsPlayer } from '../../tool/VideoPlayerMock';

function createVideoMap() {
  return {
    loop: false,
    autoplay: false,
    width: 400,
    height: 300,
    map: {
      getSource: jasmine.createSpy('getSource'),
      getStyle: jasmine.createSpy('getStyle').and.returnValue({ layers: [{ id: 'base-layer' }] }),
      unproject: jasmine.createSpy('unproject').and.callFake((point) => ({ lng: point[0], lat: point[1] })),
      addSource: jasmine.createSpy('addSource'),
      addLayer: jasmine.createSpy('addLayer'),
      fitBounds: jasmine.createSpy('fitBounds'),
      triggerRepaint: jasmine.createSpy('triggerRepaint'),
      removeLayer: jasmine.createSpy('removeLayer'),
      removeSource: jasmine.createSpy('removeSource')
    }
  };
}

describe('VideoMapLayer', () => {
  [false, true].forEach((useVideojs) => {
    it('loads a preloaded external player exactly once: videojs=' + useVideojs, async () => {
      const external = createVideojsPlayer();
      const videoMap = createVideoMap();
      videoMap.player = useVideojs ? external.player : external.video;
      const layer = new VideoMapLayer(videoMap);
      const loaded = jasmine.createSpy('loaded');
      layer.on('loaded', loaded);
      layer.add();
      expect(loaded).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(layer.renderer.isExternal).toBe(true);
      expect(layer.video.tech().el()).toBe(external.video);
      expect(loaded.calls.count()).toBe(1);
      expect(layer.videoWidth).toBe(320);
      expect(layer.videoHeight).toBe(180);
      external.events.dispatchEvent(new Event('canplay'));
      external.video.dispatchEvent(new Event('canplay'));
      expect(loaded.calls.count()).toBe(1);
      layer.remove();
      expect(external.player.dispose).not.toHaveBeenCalled();
      expect(external.video.cancelVideoFrameCallback).not.toHaveBeenCalled();
    });
  });

  it('returns early for an empty address and an already registered source', () => {
    const videoMap = createVideoMap();
    const layer = new VideoMapLayer(videoMap);
    spyOn(VideoLayerRenderer.prototype, 'createVideo');
    layer.add('');
    expect(layer.renderer).toBeUndefined();

    videoMap.map.getSource.and.returnValue({});
    layer.videoWidth = 640;
    layer.videoHeight = 360;
    layer._addVideoLayer(videoMap.map);
    expect(videoMap.map.addSource).not.toHaveBeenCalled();
    expect(videoMap.map.addLayer).not.toHaveBeenCalled();
  });

  it('adds video layers on canplay and forwards playback events', () => {
    const videoMap = createVideoMap();
    const oneHandlers = {};
    const eventHandlers = {};
    const video = {
      off: jasmine.createSpy('off'),
      one: jasmine.createSpy('one').and.callFake((name, handler) => { oneHandlers[name] = handler; }),
      on: jasmine.createSpy('on').and.callFake((name, handler) => { eventHandlers[name] = handler; }),
      videoWidth: () => 640,
      videoHeight: () => 360,
      currentTime: () => 0,
      duration: () => 5,
      tech: () => ({ el: () => ({}) }),
      play: jasmine.createSpy('play')
    };
    spyOn(VideoLayerRenderer.prototype, 'createVideo').and.callFake(function () { this.video = video; return video; });
    spyOn(VideoLayerRenderer.prototype, 'getVideoDomId').and.returnValue('video-element-id');
    const layer = new VideoMapLayer(videoMap);
    const loaded = jasmine.createSpy('loaded');
    const played = jasmine.createSpy('played');
    const paused = jasmine.createSpy('paused');
    layer.on('loaded', loaded);
    layer.on('play', played);
    layer.on('pause', paused);

    layer.add('recording.mp4');
    expect(layer.renderer.options).toEqual({
      url: 'recording.mp4',
      player: undefined,
      id: layer.id,
      loop: false,
      autoplay: false
    });
    expect(oneHandlers.firstplay).toEqual(jasmine.any(Function));
    oneHandlers.firstplay();
    expect(video.play).not.toHaveBeenCalled();
    eventHandlers.canplay();

    expect(layer.videoWidth).toBe(640);
    expect(layer.videoHeight).toBe(360);
    expect(videoMap.map.addSource).toHaveBeenCalledWith(layer.id, jasmine.objectContaining({
      type: 'video',
      urls: ['video-element-id']
    }));
    expect(videoMap.map.addLayer).toHaveBeenCalledWith(jasmine.objectContaining({ id: layer.id }), 'base-layer');
    expect(videoMap.map.fitBounds).toHaveBeenCalled();
    expect(loaded).toHaveBeenCalledWith(jasmine.objectContaining({ videoWidth: 640, videoHeight: 360 }));

    eventHandlers.play();
    eventHandlers.pause();
    expect(played).toHaveBeenCalled();
    expect(paused).toHaveBeenCalled();
    expect(video.on).not.toHaveBeenCalledWith('timeupdate', jasmine.any(Function));
  });

  it('autoplays after firstplay and after adding the video source', () => {
    const videoMap = createVideoMap();
    videoMap.autoplay = true;
    const onceHandlers = {};
    const video = {
      off: jasmine.createSpy('off'),
      one: jasmine.createSpy('one').and.callFake((name, handler) => { onceHandlers[name] = handler; }),
      on: jasmine.createSpy('on').and.callFake((name, handler) => { onceHandlers[name] = handler; }),
      videoWidth: () => 320,
      videoHeight: () => 240,
      tech: () => ({ el: () => ({}) }),
      play: jasmine.createSpy('play')
    };
    spyOn(VideoLayerRenderer.prototype, 'createVideo').and.callFake(function () { this.video = video; return video; });
    spyOn(VideoLayerRenderer.prototype, 'getVideoDomId').and.returnValue('video-element-id');
    const layer = new VideoMapLayer(videoMap);

    layer.add('recording.mp4');
    onceHandlers.firstplay();
    expect(video.play).toHaveBeenCalledTimes(1);
    onceHandlers.canplay();
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it('creates a hidden video element with cross-origin enabled', () => {
    const layer = new VideoMapLayer(createVideoMap());

    layer._createVideoElement();
    const element = document.getElementById(layer.id);
    expect(element).not.toBeNull();
    expect(element.className).toBe('video-js');
    expect(element.style.visibility).toBe('hidden');
    expect(element.style.display).toBe('none');
    expect(element.getAttribute('crossorigin')).toBe('anonymous');
    document.body.removeChild(element);
  });

  it('returns early when no video element is available', () => {
    const layer = new VideoMapLayer(createVideoMap());
    layer.video = {};

    layer._bindTimeUpdates();

    expect(layer.timeUpdateHandler).toBeUndefined();
    expect(layer.frameCallbackId).toBeUndefined();
  });

  it('binds timeupdate fallback and emits stats every thirtieth frame', () => {
    const layer = new VideoMapLayer(createVideoMap());
    const videoElement = { webkitDecodedFrameCount: 32, webkitDroppedFrameCount: 3 };
    const video = {
      tech: () => ({ el: () => videoElement }),
      currentTime: jasmine.createSpy('currentTime').and.returnValue(12.5),
      duration: jasmine.createSpy('duration').and.returnValue(60),
      on: jasmine.createSpy('on')
    };
    layer.video = video;
    spyOn(layer, '_fireVideoStats');
    spyOn(layer, 'fire');
    layer.on('timeupdate', () => {});
    layer.on('videostats', () => {});

    layer._bindTimeUpdates();
    expect(video.on).toHaveBeenCalledWith('timeupdate', jasmine.any(Function));
    for (let frame = 0; frame < 30; frame++) {
      layer.timeUpdateHandler();
    }

    expect(layer.fire).toHaveBeenCalledWith('timeupdate', { time: 12.5 });
    expect(layer._fireVideoStats).toHaveBeenCalledWith(videoElement, 12.5);
    expect(video.currentTime).toHaveBeenCalled();
  });

  it('uses requestVideoFrameCallback and schedules the next frame', () => {
    const layer = new VideoMapLayer(createVideoMap());
    let frameCallback;
    let callbackId = 0;
    const videoElement = {
      requestVideoFrameCallback: jasmine.createSpy('requestVideoFrameCallback').and.callFake((callback) => {
        frameCallback = callback;
        callbackId++;
        return callbackId;
      })
    };
    layer.video = { tech: () => ({ el: () => videoElement }) };
    spyOn(layer, '_fireVideoStats');
    spyOn(layer, 'fire');
    layer.on('timeupdate', () => {});
    layer.on('videostats', () => {});

    layer._bindTimeUpdates();
    expect(layer.frameCallbackId).toBe(1);
    for (let frame = 1; frame <= 30; frame++) {
      frameCallback(0, { mediaTime: frame });
    }

    expect(videoElement.requestVideoFrameCallback).toHaveBeenCalledTimes(31);
    expect(layer.fire).toHaveBeenCalledWith('timeupdate', { time: 30 });
    expect(layer._fireVideoStats).toHaveBeenCalledWith(videoElement, 30);
  });

  it('repaints the map only for decoded source frames and restores source behavior on removal', () => {
    const videoMap = createVideoMap();
    const layer = new VideoMapLayer(videoMap);
    let frameCallback;
    let callbackId = 0;
    const videoElement = {
      requestVideoFrameCallback: jasmine.createSpy('requestVideoFrameCallback').and.callFake((callback) => {
        frameCallback = callback;
        return ++callbackId;
      }),
      cancelVideoFrameCallback: jasmine.createSpy('cancelVideoFrameCallback')
    };
    const hasTransition = jasmine.createSpy('hasTransition').and.returnValue(true);
    const source = {
      getVideo: () => videoElement,
      hasTransition,
      on: jasmine.createSpy('on'),
      off: jasmine.createSpy('off')
    };

    layer._bindSourceFrameRendering(source, videoMap.map);

    expect(source.hasTransition()).toBe(false);
    frameCallback();
    expect(videoMap.map.triggerRepaint).toHaveBeenCalledTimes(1);
    expect(videoElement.requestVideoFrameCallback).toHaveBeenCalledTimes(2);

    layer._stopSourceFrameRendering();

    expect(videoElement.cancelVideoFrameCallback).toHaveBeenCalledWith(2);
    expect(source.hasTransition).toBe(hasTransition);
  });

  it('uses one video frame callback for source repaint and time updates', () => {
    const videoMap = createVideoMap();
    const layer = new VideoMapLayer(videoMap);
    let frameCallback;
    let callbackId = 0;
    const videoElement = {
      requestVideoFrameCallback: jasmine.createSpy('requestVideoFrameCallback').and.callFake((callback) => {
        frameCallback = callback;
        return ++callbackId;
      }),
      cancelVideoFrameCallback: jasmine.createSpy('cancelVideoFrameCallback')
    };
    layer.video = { tech: () => ({ el: () => videoElement }) };
    const source = {
      getVideo: () => videoElement,
      hasTransition: () => true,
      on: jasmine.createSpy('on'),
      off: jasmine.createSpy('off')
    };
    spyOn(layer, 'fire');

    layer._bindSourceFrameRendering(source, videoMap.map);
    layer.on('timeupdate', () => {});

    expect(videoElement.requestVideoFrameCallback).toHaveBeenCalledTimes(1);
    frameCallback(0, { mediaTime: 1 });
    expect(videoMap.map.triggerRepaint).toHaveBeenCalledTimes(1);
    expect(layer.fire).toHaveBeenCalledWith('timeupdate', { time: 1 });
    expect(videoElement.requestVideoFrameCallback).toHaveBeenCalledTimes(2);

    layer.remove();
  });

  it('removes pending source listeners when removed before the source video is ready', () => {
    const layer = new VideoMapLayer(createVideoMap());
    let sourceDataHandler;
    const source = {
      getVideo: () => null,
      hasTransition: () => true,
      on: jasmine.createSpy('on').and.callFake((type, handler) => { sourceDataHandler = handler; }),
      off: jasmine.createSpy('off')
    };

    layer._bindSourceFrameRendering(source, layer.map);
    layer._stopSourceFrameRendering();

    expect(sourceDataHandler).toEqual(jasmine.any(Function));
    expect(source.off).toHaveBeenCalledWith('data', sourceDataHandler);
  });

  it('keeps Mapbox repaint behavior when decoded frame callbacks are unavailable', () => {
    const layer = new VideoMapLayer(createVideoMap());
    const hasTransition = jasmine.createSpy('hasTransition').and.returnValue(true);
    const source = {
      getVideo: () => ({}),
      hasTransition,
      on: jasmine.createSpy('on'),
      off: jasmine.createSpy('off')
    };

    layer._bindSourceFrameRendering(source, layer.map);

    expect(source.hasTransition).toBe(hasTransition);
    expect(source.on).not.toHaveBeenCalled();
  });

  it('does not install a per-frame callback when no time or stats events are observed', () => {
    const layer = new VideoMapLayer(createVideoMap());
    const videoElement = {
      requestVideoFrameCallback: jasmine.createSpy('requestVideoFrameCallback')
    };
    layer.video = { tech: () => ({ el: () => videoElement }) };

    layer._bindTimeUpdates();

    expect(videoElement.requestVideoFrameCallback).not.toHaveBeenCalled();
    expect(layer.frameCallbackId).toBeUndefined();
  });

  it('starts time updates when a listener is added after the video is ready', () => {
    const layer = new VideoMapLayer(createVideoMap());
    const videoElement = {
      requestVideoFrameCallback: jasmine.createSpy('requestVideoFrameCallback').and.returnValue(1)
    };
    layer.video = { tech: () => ({ el: () => videoElement }) };
    layer._bindTimeUpdates();

    layer.on('timeupdate', () => {});

    expect(videoElement.requestVideoFrameCallback).toHaveBeenCalledTimes(1);
  });

  it('reports playback quality or falls back to webkit counters', () => {
    const layer = new VideoMapLayer(createVideoMap());
    layer.video = { duration: () => 20 };
    layer.videoWidth = 1920;
    layer.videoHeight = 1080;
    layer._statsStartTime = performance.now();
    layer._statsFrameCount = 10;
    spyOn(layer, 'fire');
    const qualityElement = {
      getVideoPlaybackQuality: () => ({ totalVideoFrames: 100, droppedVideoFrames: 4 })
    };
    const webkitElement = { webkitDecodedFrameCount: 50, webkitDroppedFrameCount: 2 };

    layer._fireVideoStats(qualityElement, 3);
    layer._fireVideoStats(webkitElement, 4);

    expect(layer.fire.calls.argsFor(0)[1]).toEqual(jasmine.objectContaining({
      mediaTime: 3,
      decodedFrames: 100,
      droppedFrames: 4,
      videoWidth: 1920,
      videoHeight: 1080,
      duration: 20
    }));
    expect(layer.fire.calls.argsFor(1)[1]).toEqual(jasmine.objectContaining({
      mediaTime: 4,
      decodedFrames: 50,
      droppedFrames: 2
    }));
  });

  it('plays and pauses both the video and available map source', () => {
    const videoMap = createVideoMap();
    const source = { play: jasmine.createSpy('sourcePlay'), pause: jasmine.createSpy('sourcePause') };
    videoMap.map.getSource.and.returnValue(source);
    const layer = new VideoMapLayer(videoMap);
    layer.video = {
      play: jasmine.createSpy('videoPlay'),
      pause: jasmine.createSpy('videoPause'),
      paused: () => false
    };
    layer.id = 'video-layer';

    layer.play();
    layer.pause();

    expect(layer.video.play).toHaveBeenCalled();
    expect(layer.video.pause).toHaveBeenCalled();
    expect(source.play).toHaveBeenCalled();
    expect(source.pause).toHaveBeenCalled();
    expect(layer.paused()).toBe(false);
  });

  it('returns safe defaults when no playback target is present', () => {
    const layer = new VideoMapLayer(createVideoMap());
    expect(layer.paused()).toBe(true);
    expect(layer._getVideoSource()).toBeNull();
    layer.map = null;
    expect(layer._getVideoSource()).toBeNull();
    layer.video = null;
    layer.play();
    layer.pause();
    layer.id = null;
    expect(layer._getVideoSource()).toBeNull();
    layer.remove();
  });

  it('removes the layer, source, video element and active callbacks', () => {
    const videoMap = createVideoMap();
    videoMap.map.getLayer = jasmine.createSpy('getLayer').and.returnValue({});
    videoMap.map.getSource.and.returnValue({});
    const layer = new VideoMapLayer(videoMap);
    const videoElement = document.createElement('video');
    videoElement.id = layer.id;
    videoElement.cancelVideoFrameCallback = jasmine.createSpy('cancelVideoFrameCallback');
    document.body.appendChild(videoElement);
    const timeUpdateHandler = jasmine.createSpy('timeUpdateHandler');
    layer._frameCallbackId = 7;
    layer._frameCallbackElement = videoElement;
    layer.timeUpdateHandler = timeUpdateHandler;
    layer.video = {
      tech: () => ({ el: () => videoElement }),
      off: jasmine.createSpy('off')
    };

    const video = layer.video;
    layer.remove();

    expect(videoElement.cancelVideoFrameCallback).toHaveBeenCalledWith(7);
    expect(video.off).toHaveBeenCalledWith('timeupdate', timeUpdateHandler);
    expect(videoMap.map.removeLayer).toHaveBeenCalledWith(layer.id);
    expect(videoMap.map.removeSource).toHaveBeenCalledWith(layer.id);
    expect(document.getElementById(layer.id)).toBeNull();
  });

  it('does not restart frame callbacks when a timeupdate listener removes the layer', () => {
    const layer = new VideoMapLayer(createVideoMap());
    const videoElement = document.createElement('video');
    let update;
    videoElement.requestVideoFrameCallback = jasmine.createSpy('requestVideoFrameCallback').and.callFake((callback) => { update = callback; return 1; });
    videoElement.cancelVideoFrameCallback = jasmine.createSpy('cancelVideoFrameCallback');
    layer.video = { tech: () => ({ el: () => videoElement }) };
    layer.on('timeupdate', () => layer.remove());
    layer._bindTimeUpdates();
    layer._statsFrameCount = 29;
    update(0, { mediaTime: 1 });
    expect(videoElement.requestVideoFrameCallback.calls.count()).toBe(1);
    expect(videoElement.cancelVideoFrameCallback).not.toHaveBeenCalled();
    expect(layer.video).toBeNull();
  });

  it('stops the timeupdate fallback before reading statistics after removal', () => {
    const layer = new VideoMapLayer(createVideoMap());
    const element = document.createElement('video');
    element.requestVideoFrameCallback = undefined;
    let update;
    const video = {
      tech: () => ({ el: () => element }),
      currentTime: () => 1,
      on: (type, callback) => { update = callback; },
      off: jasmine.createSpy('off'),
      duration: jasmine.createSpy('duration')
    };
    layer.video = video;
    layer.on('timeupdate', () => layer.remove());
    layer._bindTimeUpdates();
    layer._statsFrameCount = 29;
    update();
    expect(video.duration).not.toHaveBeenCalled();
    expect(video.off).toHaveBeenCalledWith('timeupdate', update);
  });
});
