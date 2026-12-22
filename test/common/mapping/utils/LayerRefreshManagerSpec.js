import { LayerRefreshManager, REFRESH_KIND, getTileServiceKey } from '../../../../src/common/mapping/utils/LayerRefreshManager';

describe('LayerRefreshManager', () => {
  let manager;

  function createUtil(isL7 = false) {
    return {
      isL7Layer: jasmine.createSpy('isL7Layer').and.returnValue(isL7),
      getFeaturesByWebMap: jasmine.createSpy('getFeaturesByWebMap').and.resolveTo({ type: 'FeatureCollection', features: [] })
    };
  }

  function createManager({ map, layers = [], sources = {}, options = {}, descriptors = {}, util, projectInfo } = {}) {
    manager = new LayerRefreshManager({
      map: map || {},
      layers,
      sources,
      options,
      l7LayerUtil: util || createUtil(),
      descriptors,
      projectInfo
    });
    return manager;
  }

  function layer(id, sourceId, intervalMin) {
    return { id, source: sourceId, metadata: { refreshInterval: intervalMin } };
  }

  afterEach(() => {
    if (manager) {
      manager.destroy();
      manager = null;
    }
    jasmine.clock().uninstall();
  });

  describe('REFRESH_KIND', () => {
    it('should expose six frozen refresh kinds', () => {
      expect(Object.isFrozen(REFRESH_KIND)).toBe(true);
      expect(REFRESH_KIND).toEqual({
        L7_RASTER_TILES: 'l7-raster-tiles',
        L7_VECTOR_TILES: 'l7-vector-tiles',
        MAPBOX_RASTER_TILES: 'mapbox-raster-tiles',
        MAPBOX_VECTOR_TILES: 'mapbox-vector-tiles',
        L7_GEOJSON: 'l7-geojson',
        MAPBOX_GEOJSON: 'mapbox-geojson'
      });
    });
  });

  describe('getTileServiceKey', () => {
    it('should strip restjsr / restmap tile suffixes and queries', () => {
      expect(getTileServiceKey('http://h/map/restjsr/v1/vectortile/maps/World/tiles/{z}/{x}/{y}.mvt'))
        .toBe('http://h/map/restjsr/v1/vectortile/maps/World');
      expect(getTileServiceKey('http://h/map/rest/maps/World/tileFeature.mvt?returnAttributes=true'))
        .toBe('http://h/map/rest/maps/World');
      expect(getTileServiceKey('http://h/map/rest/maps/World/tileFeature/vectorstyles.json?type=MapBox_GL'))
        .toBe('http://h/map/rest/maps/World');
      expect(getTileServiceKey('http://h/map/rest/maps/World/tileimage.png?transparent=true'))
        .toBe('http://h/map/rest/maps/World');
    });

    it('should cut the layer segment for WMTS RESTful urls and strip the query for KVP urls', () => {
      expect(getTileServiceKey('http://h/iserver/services/wmts100/wmts100/World/default/ChinaPublicServices_mercator/{z}/{y}/{x}.png'))
        .toBe('http://h/iserver/services/wmts100/wmts100');
      expect(getTileServiceKey('http://h/wmts100?SERVICE=WMTS&REQUEST=GetTile&layer=World'))
        .toBe('http://h/wmts100');
    });
  });

  describe('constructor', () => {
    it('should default missing collections to empty values', () => {
      const instance = new LayerRefreshManager({});

      expect(instance.layers).toEqual([]);
      expect(instance.sources).toEqual({});
      expect(instance.options).toEqual({});
      expect(instance.descriptors).toEqual({});
      expect(instance.entries).toEqual([]);
      expect(instance.destroyed).toBe(false);
    });
  });

  describe('_getRefreshKind', () => {
    it('should map mapbox source types when layer is not L7', () => {
      const instance = createManager();
      const source = { type: 'raster' };

      expect(instance._getRefreshKind(source, {})).toBe(REFRESH_KIND.MAPBOX_RASTER_TILES);
      source.type = 'vector';
      expect(instance._getRefreshKind(source, {})).toBe(REFRESH_KIND.MAPBOX_VECTOR_TILES);
      source.type = 'geojson';
      expect(instance._getRefreshKind(source, {})).toBe(REFRESH_KIND.MAPBOX_GEOJSON);
    });

    it('should map L7 source types when isL7Layer returns true', () => {
      const instance = createManager({ util: createUtil(true) });
      const source = { type: 'raster' };

      expect(instance._getRefreshKind(source, { id: 'l7' })).toBe(REFRESH_KIND.L7_RASTER_TILES);
      source.type = 'vector';
      expect(instance._getRefreshKind(source, { id: 'l7' })).toBe(REFRESH_KIND.L7_VECTOR_TILES);
      source.type = 'geojson';
      expect(instance._getRefreshKind(source, { id: 'l7' })).toBe(REFRESH_KIND.L7_GEOJSON);
      expect(instance.l7LayerUtil.isL7Layer).toHaveBeenCalledWith({ id: 'l7' });
    });

    it('should return undefined for unknown types or a missing L7 util', () => {
      const instance = createManager();

      expect(instance._getRefreshKind({ type: 'mvt' }, {})).toBeUndefined();

      instance.l7LayerUtil = undefined;
      expect(instance._getRefreshKind({ type: 'raster' }, {})).toBe(REFRESH_KIND.MAPBOX_RASTER_TILES);

      instance.l7LayerUtil = { isL7Layer: undefined };
      expect(instance._getRefreshKind({ type: 'raster' }, {})).toBe(REFRESH_KIND.MAPBOX_RASTER_TILES);
    });
  });

  describe('_collectTargets', () => {
    it('should skip layers without a valid interval, source, or refresh kind', () => {
      const instance = createManager({
        layers: [
          { id: 'no-metadata', source: 's1' },
          { id: 'no-source', metadata: { refreshInterval: 1 } },
          { id: 'zero-interval', source: 's1', metadata: { refreshInterval: 0 } },
          { id: 'negative-interval', source: 's1', metadata: { refreshInterval: -1 } },
          { id: 'missing-source', source: 'unknown', metadata: { refreshInterval: 1 } },
          { id: 'unknown-type', source: 'unknown-type', metadata: { refreshInterval: 1 } }
        ],
        sources: {
          s1: { type: 'raster' },
          'unknown-type': { type: 'mvt' }
        }
      });

      expect(instance._collectTargets()).toEqual([]);
    });

    it('should convert minutes to milliseconds and require descriptors for GeoJSON', () => {
      const geojsonDescriptor = { type: 'supermap-rest-data', url: 'http://x/rest' };
      const instance = createManager({
        layers: [
          layer('raster', 'raster-source', 2),
          layer('vector', 'vector-source', 0.5),
          layer('inline-geojson', 'inline-source', 1),
          layer('rest-geojson', 'rest-source', 3),
          layer('l7-geojson', 'l7-source', 4)
        ],
        sources: {
          'raster-source': { type: 'raster' },
          'vector-source': { type: 'vector' },
          'inline-source': { type: 'geojson' },
          'rest-source': { type: 'geojson' },
          'l7-source': { type: 'geojson' }
        },
        descriptors: {
          'rest-source': geojsonDescriptor,
          'l7-source': { type: 'supermap-structured-data', dataId: '1' }
        },
        util: createUtil(true)
      });
      instance.l7LayerUtil.isL7Layer.and.callFake((item) => item.id === 'l7-geojson');

      expect(instance._collectTargets()).toEqual([
        { layerId: 'raster', sourceId: 'raster-source', kind: REFRESH_KIND.MAPBOX_RASTER_TILES, intervalMs: 120000 },
        { layerId: 'vector', sourceId: 'vector-source', kind: REFRESH_KIND.MAPBOX_VECTOR_TILES, intervalMs: 30000 },
        { layerId: 'rest-geojson', sourceId: 'rest-source', kind: REFRESH_KIND.MAPBOX_GEOJSON, intervalMs: 180000 },
        { layerId: 'l7-geojson', sourceId: 'l7-source', kind: REFRESH_KIND.L7_GEOJSON, intervalMs: 240000 }
      ]);
    });
  });

  describe('_getSourceKeys / _isSameSource', () => {
    it('should append the render layer source-layer to the service key', () => {
      const instance = createManager({
        layers: [{ id: 'a', source: 's1', 'source-layer': 'LayerA' }],
        sources: { s1: { type: 'raster', tiles: ['http://h/wms?LAYERS=LayerA'] } }
      });
      instance._collectSourceBoundsInfo();
      expect(instance._getSourceKeys('s1')).toEqual(['service:http://h/wms?layer=LayerA']);
    });

    it('should read serviceLayerId from projectInfo layers or catalogs', () => {
      const fromProjectLayer = createManager({
        layers: [{ id: 'a', source: 's1' }],
        sources: { s1: { type: 'raster', tiles: ['http://h/wms'] } },
        projectInfo: { layers: [{ id: 'a', serviceLayerId: 'CatLayer' }] }
      });
      fromProjectLayer._collectSourceBoundsInfo();
      expect(fromProjectLayer._getSourceKeys('s1')).toEqual(['service:http://h/wms?layer=CatLayer']);

      const fromCatalog = createManager({
        layers: [{ id: 'a', source: 's2' }],
        sources: { s2: { type: 'raster', tiles: ['http://h/wmts100/L/default/EPSG:3857/{z}/{y}/{x}.png'] } },
        projectInfo: { catalogs: [{ catalogType: 'layer', id: 'cat', layersContent: ['a'], serviceLayerId: 'L' }] }
      });
      fromCatalog._collectSourceBoundsInfo();
      expect(fromCatalog._getSourceKeys('s2')).toEqual(['service:http://h/wmts100?layer=L']);
    });

    it('should degrade to the plain service address without a sub-layer identity', () => {
      const instance = createManager({
        layers: [{ id: 'a', source: 's1' }],
        sources: { s1: { type: 'raster', tiles: ['http://h/wms?LAYERS=A'] } }
      });
      instance._collectSourceBoundsInfo();
      expect(instance._getSourceKeys('s1')).toEqual(['service:http://h/wms']);
    });

    it('should group duplicate sources of one sub-layer, but not different sub-layers of one endpoint', () => {
      const instance = createManager({
        layers: [
          { id: 'a1', source: 'sA1', 'source-layer': 'A' },
          { id: 'a2', source: 'sA2', 'source-layer': 'A' },
          { id: 'b1', source: 'sB1', 'source-layer': 'B' }
        ],
        sources: {
          sA1: { type: 'raster', tiles: ['http://h/wms?LAYERS=A'] },
          sA2: { type: 'raster', tiles: ['http://h/wms?LAYERS=A&t=2'] },
          sB1: { type: 'raster', tiles: ['http://h/wms?LAYERS=B'] }
        }
      });
      instance._collectSourceBoundsInfo();

      expect(instance._isSameSource('sA1', 'sA2')).toBe(true);
      expect(instance._isSameSource('sA1', 'sB1')).toBe(false);
    });

    it('should still match duplicate sources by service address when no sub-layer identity exists', () => {
      const instance = createManager({
        layers: [{ id: 'a1', source: 's1' }, { id: 'a2', source: 's2' }],
        sources: {
          s1: { type: 'raster', tiles: ['http://h/rest/maps/World/tileimage.png?t=1'] },
          s2: { type: 'raster', tiles: ['http://h/rest/maps/World/tileimage.png?t=2'] }
        }
      });
      instance._collectSourceBoundsInfo();
      expect(instance._isSameSource('s1', 's2')).toBe(true);
    });
  });

  describe('same-source refresh cycle', () => {
    function setupCycleManager() {
      const instance = createManager({
        layers: [
          { id: 'a1', source: 'sA1', 'source-layer': 'A' },
          { id: 'a2', source: 'sA2', 'source-layer': 'A' },
          { id: 'b1', source: 'sB1', 'source-layer': 'B' }
        ],
        sources: {
          sA1: { type: 'raster', tiles: ['http://h/wms?LAYERS=A'] },
          sA2: { type: 'raster', tiles: ['http://h/wms?LAYERS=A&t=2'] },
          sB1: { type: 'raster', tiles: ['http://h/wms?LAYERS=B'] }
        }
      });
      instance._collectSourceBoundsInfo();
      return instance;
    }

    function newCycle() {
      return { bounds: new Map(), features: new Map(), dispatched: new Set() };
    }

    it('should request bounds once for duplicate sources of the same service sub-layer', async () => {
      const instance = setupCycleManager();
      const getBounds = spyOn(instance, '_getRefreshBounds').and.resolveTo([1, 2, 3, 4]);
      const cycle = newCycle();

      await instance._getBoundsForSource('sA1', cycle);
      await instance._getBoundsForSource('sA2', cycle);

      expect(getBounds).toHaveBeenCalledTimes(1);
    });

    it('should request bounds separately for different sub-layers of the same endpoint', async () => {
      const instance = setupCycleManager();
      const getBounds = spyOn(instance, '_getRefreshBounds').and.resolveTo([1, 2, 3, 4]);
      const cycle = newCycle();

      await instance._getBoundsForSource('sA1', cycle);
      await instance._getBoundsForSource('sB1', cycle);

      expect(getBounds).toHaveBeenCalledTimes(2);
    });

    it('should fan out only to the same service sub-layer and give duplicates the shared bounds', async () => {
      const instance = setupCycleManager();
      spyOn(instance, '_getRefreshBounds').and.callFake((sourceId) => Promise.resolve(`bounds-${sourceId}`));
      const repaint = spyOn(instance, '_repaintMapboxRasterTilesSource');

      await instance._refresh({ sourceId: 'sA1', layerId: 'a1', kind: REFRESH_KIND.MAPBOX_RASTER_TILES });

      const targets = repaint.calls.allArgs().map(([, target]) => target);
      expect(targets.map((target) => target.sourceId)).toEqual(['sA1', 'sA2']);
      expect(targets.every((target) => target.bounds === 'bounds-sA1')).toBe(true);
    });

    it('should request DataService dataset bounds once for duplicate vector-tile sources', async () => {
      const datasetUrl = 'http://h/iserver/rest/data/datasources/Population/datasets/Country_R';
      const instance = createManager({
        layers: [{ id: 'l1', source: 's1' }, { id: 'l2', source: 's2' }],
        sources: {
          s1: { type: 'vector', tiles: [`${datasetUrl}/tileFeature.mvt?x={x}`] },
          s2: { type: 'vector', tiles: [`${datasetUrl}/tileFeature.mvt?x={x}&t=2`] }
        },
        projectInfo: {
          layers: [
            { id: 'l1', layerSourceType: 'DataService', msDatasetId: 'ds1' },
            { id: 'l2', layerSourceType: 'DataService', msDatasetId: 'ds1' }
          ],
          datas: [{
            url: 'http://h/iserver/rest/data/datasources/Population',
            datasets: [{ msDatasetId: 'ds1', datasetName: 'Country_R' }]
          }]
        }
      });
      instance._collectSourceBoundsInfo();
      const getBounds = spyOn(instance, '_getRefreshBounds').and.resolveTo([1, 2, 3, 4]);
      const cycle = newCycle();

      await instance._getBoundsForSource('s1', cycle);
      await instance._getBoundsForSource('s2', cycle);

      expect(getBounds).toHaveBeenCalledTimes(1);
    });
  });

  describe('updateSource', () => {
    ['raster', 'vector'].forEach((type) => {
      it(`should refresh only the requested ${type} source with supplied bounds and no interval`, async () => {
        const bounds = [10, 20, 30, 40];
        const tiles = ['http://h/{z}/{x}/{y}'];
        const source = {
          type, tiles, _options: {},
          setTiles: jasmine.createSpy('setTiles'),
          tileBounds: { constructor: function (value) { this.bounds = value; } }
        };
        const cache = { clearTiles: jasmine.createSpy('clearTiles'), update: jasmine.createSpy('update') };
        const map = {
          getSource: jasmine.createSpy('getSource').and.returnValue(source),
          style: { sourceCaches: { s1: cache } },
          transform: {},
          triggerRepaint: jasmine.createSpy('triggerRepaint')
        };
        const instance = createManager({
          map,
          layers: [{ id: 'a', source: 's1' }, { id: 'b', source: 's1' }, { id: 'other', source: 's2' }],
          sources: { s1: { type, tiles }, s2: { type, tiles } }
        });
        const getBounds = spyOn(instance, '_getRefreshBounds');

        await instance.updateSource('s1', bounds);

        expect(source.bounds).toEqual(bounds);
        expect(source._options.bounds).toEqual(bounds);
        expect(source.tileBounds.bounds).toEqual(bounds);
        expect(cache.clearTiles).toHaveBeenCalledTimes(1);
        expect(cache.update).toHaveBeenCalledWith(map.transform);
        expect(map.getSource.calls.allArgs().every(([id]) => id === 's1')).toBe(true);
        expect(getBounds).not.toHaveBeenCalled();
        expect(instance.entries).toEqual([]);
        if (type === 'vector') {
          expect(source.setTiles).toHaveBeenCalledWith(tiles);
        }
      });
    });

    it('should refresh both native and L7 layers sharing a source', async () => {
      const bounds = [10, 20, 30, 40];
      const tiles = ['http://h/{z}/{x}/{y}.mvt'];
      const nativeSource = { type: 'vector', tiles, setTiles: jasmine.createSpy('setTiles') };
      const parser = { type: 'mvt' };
      const l7Source = { parser, tileset: { reloadAll: jasmine.createSpy('reloadAll') } };
      const l7Layer = { setData: jasmine.createSpy('setData'), getSource: () => l7Source };
      const util = createUtil();
      util.isL7Layer.and.callFake((item) => item.id === 'l7');
      const instance = createManager({
        map: { getSource: () => nativeSource, getLayer: () => ({ l7layer: l7Layer }) },
        layers: [{ id: 'native', source: 's1' }, { id: 'l7', source: 's1' }],
        sources: { s1: { type: 'vector', tiles } },
        util
      });

      await instance.updateSource('s1', bounds);

      expect(nativeSource.bounds).toEqual(bounds);
      expect(nativeSource.setTiles).toHaveBeenCalledTimes(1);
      expect(l7Layer.setData).toHaveBeenCalledWith(tiles[0], { parser: { ...parser, extent: bounds } });
      expect(l7Source.tileset.reloadAll).toHaveBeenCalledTimes(1);
    });

    it('should await GeoJSON updates and share one request between native and L7 layers', async () => {
      let resolveFeatures;
      const features = { type: 'FeatureCollection', features: [] };
      const bounds = [10, 20, 30, 40];
      const nativeSource = { type: 'geojson', setData: jasmine.createSpy('nativeSetData') };
      const l7Layer = {
        setData: jasmine.createSpy('l7SetData'),
        getSource: () => ({ parser: { type: 'geojson' } })
      };
      const util = createUtil();
      util.isL7Layer.and.callFake((item) => item.id === 'l7');
      util.getFeaturesByWebMap.and.returnValue(new Promise((resolve) => { resolveFeatures = resolve; }));
      const instance = createManager({
        map: { getSource: () => nativeSource, getLayer: () => ({ l7layer: l7Layer }) },
        layers: [{ id: 'native', source: 's1' }, { id: 'l7', source: 's1' }],
        sources: { s1: { type: 'geojson' } },
        descriptors: { s1: { type: 'supermap-structured-data', dataId: '1' } },
        util
      });

      const pending = instance.updateSource('s1', bounds);
      expect(nativeSource.setData).not.toHaveBeenCalled();
      resolveFeatures(features);
      await pending;

      expect(util.getFeaturesByWebMap).toHaveBeenCalledTimes(1);
      expect(nativeSource.bounds).toEqual(bounds);
      expect(nativeSource.setData).toHaveBeenCalledWith(features);
      expect(l7Layer.setData).toHaveBeenCalledWith(features, { parser: { type: 'geojson', extent: bounds } });
    });

    it('should ignore unknown sources and destroyed managers', async () => {
      const instance = createManager({ sources: { s1: { type: 'raster' } } });
      const dispatch = spyOn(instance, '_dispatchRefresh');

      await instance.updateSource('missing', [1, 2, 3, 4]);
      instance.destroy();
      await instance.updateSource('s1', [1, 2, 3, 4]);

      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  describe('start / stop / destroy', () => {
    it('should schedule one timer per target and clear them on stop', async () => {
      jasmine.clock().install();
      const instance = createManager({
        layers: [layer('l1', 's1', 1), layer('l2', 's2', 2)],
        sources: { s1: { type: 'raster' }, s2: { type: 'vector' } }
      });
      manager = instance;
      const refresh = spyOn(instance, '_refresh');

      instance.start();
      expect(instance.entries.length).toBe(2);
      expect(instance.entries[0].intervalMs).toBe(60000);
      expect(instance.entries[1].intervalMs).toBe(120000);

      jasmine.clock().tick(60000);
      expect(refresh.calls.count()).toBe(1);
      expect(refresh.calls.first().args[0].layerId).toBe('l1');

      // 同一数据源的刷新承诺完成后再推进时钟，避免被并发去重跳过另一个定时器
      await Promise.resolve();
      await Promise.resolve();
      jasmine.clock().tick(60000);
      expect(refresh.calls.count()).toBe(3);
      expect(refresh.calls.mostRecent().args[0].layerId).toBe('l1');

      instance.stop();
      expect(instance.entries).toEqual([]);
      jasmine.clock().tick(120000);
      expect(refresh.calls.count()).toBe(3);
    });

    it('should clear existing timers when start is called again', () => {
      jasmine.clock().install();
      const instance = createManager({ layers: [layer('l1', 's1', 1)], sources: { s1: { type: 'raster' } } });
      manager = instance;
      const refresh = spyOn(instance, '_refresh');

      instance.start();
      const previousTimer = instance.entries[0].timer;
      instance.start();

      expect(instance.entries[0].timer).not.toBe(previousTimer);
      jasmine.clock().tick(60000);
      expect(refresh.calls.count()).toBe(1);
    });

    it('should schedule one timer for layers sharing one source identity and interval', () => {
      jasmine.clock().install();
      const instance = createManager({
        layers: [layer('l1', 's1', 1), layer('l2', 's2', 1), layer('l3', 's3', 2)],
        sources: { s1: { type: 'raster' }, s2: { type: 'raster' }, s3: { type: 'raster' } },
        descriptors: {
          s1: { type: 'supermap-structured-data', dataId: 'd1' },
          s2: { type: 'supermap-structured-data', dataId: 'd1' },
          s3: { type: 'supermap-structured-data', dataId: 'd2' }
        }
      });
      manager = instance;
      const refresh = spyOn(instance, '_refresh');

      instance.start();

      expect(instance.entries.length).toBe(2);
      expect(instance.entries.map((entry) => entry.sourceId)).toEqual(['s1', 's3']);
      jasmine.clock().tick(60000);
      expect(refresh.calls.count()).toBe(1);
      expect(refresh.calls.mostRecent().args[0].sourceId).toBe('s1');
      jasmine.clock().tick(60000);
      expect(refresh.calls.count()).toBe(2);
      expect(refresh.calls.allArgs().map((args) => args[0].sourceId)).toEqual(['s1', 's3']);
    });

    it('should request DataService dataset bounds once for two vector-tile layers at the same interval', async () => {
      jasmine.clock().install();
      const datasetUrl = 'http://h/iserver/rest/data/datasources/Population/datasets/Country_R';
      const instance = createManager({
        layers: [layer('l1', 's1', 1), layer('l2', 's2', 1)],
        sources: {
          s1: { type: 'vector', tiles: [`${datasetUrl}/tileFeature.mvt?x={x}`] },
          s2: { type: 'vector', tiles: [`${datasetUrl}/tileFeature.mvt?x={x}&t=2`] }
        },
        projectInfo: {
          layers: [
            { id: 'l1', layerSourceType: 'DataService', msDatasetId: 'ds1' },
            { id: 'l2', layerSourceType: 'DataService', msDatasetId: 'ds1' }
          ],
          datas: [{
            url: 'http://h/iserver/rest/data/datasources/Population',
            datasets: [{ msDatasetId: 'ds1', datasetName: 'Country_R' }]
          }]
        }
      });
      manager = instance;
      const getBounds = spyOn(instance, '_getRefreshBounds').and.resolveTo([1, 2, 3, 4]);
      const repaint = spyOn(instance, '_repaintMapboxVectorTilesSource');

      instance.start();
      expect(instance.entries.length).toBe(1);

      jasmine.clock().tick(60000);
      await Promise.resolve();
      await Promise.resolve();

      expect(getBounds).toHaveBeenCalledTimes(1);
      expect(repaint.calls.count()).toBe(2);
    });

    it('should reuse an in-flight refresh for the same source identity', async () => {
      let resolveRefresh;
      const instance = createManager();
      manager = instance;
      const refresh = spyOn(instance, '_refresh').and.callFake(() => new Promise((resolve) => {
        resolveRefresh = resolve;
      }));

      const first = instance._refreshOnce({ sourceId: 's1', layerId: 'l1', groupKey: 'data:d1' });
      const second = instance._refreshOnce({ sourceId: 's2', layerId: 'l2', groupKey: 'data:d1' });

      expect(second).toBe(first);
      expect(refresh.calls.count()).toBe(1);
      resolveRefresh();
      await first;
      expect(instance.activeRefreshes.size).toBe(0);
    });

    it('should mark destroyed, stop timers, and ignore queued callbacks', () => {
      let callback;
      const clearIntervalSpy = spyOn(window, 'clearInterval');
      spyOn(window, 'setInterval').and.callFake((fn) => {
        callback = fn;
        return 42;
      });
      const instance = createManager({ layers: [layer('l1', 's1', 1)], sources: { s1: { type: 'raster' } } });
      manager = instance;
      const refresh = spyOn(instance, '_refresh');

      instance.start();
      instance.destroy();

      expect(instance.destroyed).toBe(true);
      expect(clearIntervalSpy).toHaveBeenCalledWith(42);
      expect(instance.entries).toEqual([]);
      callback();
      expect(refresh).not.toHaveBeenCalled();
    });
  });

  describe('_refresh', () => {
    it('should resolve bounds once and dispatch every kind with the same target', async () => {
      const instance = createManager();
      const getRefreshBounds = spyOn(instance, '_getRefreshBounds').and.resolveTo([1, 2, 3, 4]);
      const handlers = {
        _refreshL7Tiles: spyOn(instance, '_refreshL7Tiles'),
        _repaintMapboxRasterTilesSource: spyOn(instance, '_repaintMapboxRasterTilesSource'),
        _repaintMapboxVectorTilesSource: spyOn(instance, '_repaintMapboxVectorTilesSource'),
        _refreshL7GeoJSON: spyOn(instance, '_refreshL7GeoJSON'),
        _refreshMapboxGeoJSON: spyOn(instance, '_refreshMapboxGeoJSON')
      };
      const map = instance.map;

      const cases = [
        [REFRESH_KIND.L7_RASTER_TILES, '_refreshL7Tiles'],
        [REFRESH_KIND.L7_VECTOR_TILES, '_refreshL7Tiles'],
        [REFRESH_KIND.MAPBOX_RASTER_TILES, '_repaintMapboxRasterTilesSource'],
        [REFRESH_KIND.MAPBOX_VECTOR_TILES, '_repaintMapboxVectorTilesSource'],
        [REFRESH_KIND.L7_GEOJSON, '_refreshL7GeoJSON'],
        [REFRESH_KIND.MAPBOX_GEOJSON, '_refreshMapboxGeoJSON']
      ];
      for (const [kind, handler] of cases) {
        const target = { kind, sourceId: 's1', layerId: 'l1' };
        await instance._refresh(target);
        let expectedArgs;
        if (handler.startsWith('_repaint')) {
          expectedArgs = [map, target];
        } else if (/GeoJSON$/.test(handler)) {
          // GeoJSON 刷新在一轮内共享要素 Promise，第二个参数为 cycle
          expectedArgs = [target, jasmine.any(Object)];
        } else {
          expectedArgs = [target];
        }
        expect(handlers[handler]).toHaveBeenCalledWith(...expectedArgs);
        expect(target.bounds).toEqual([1, 2, 3, 4]);
      }
      expect(getRefreshBounds.calls.count()).toBe(cases.length);

      await instance._refresh({ kind: 'unsupported', sourceId: 's1' });
      expect(handlers._refreshL7Tiles.calls.count()).toBe(2);
      expect(handlers._refreshMapboxGeoJSON.calls.count()).toBe(1);
    });

    it('should fetch bounds once and refresh every dataset layer by its own render kind', async () => {
      // 一份数据生成的 mapbox 基本样式 + 两个 L7 图层：同一 msDatasetId 拆成不同 sourceId。
      // bounds 只请求一次，但三个图层都要按各自 kind 刷新（瓦片/要素分别走对应 handler）。
      const tileUrl = 'http://h/iserver/rest/data/datasources/ds/datasets/pt/tileFeature.mvt';
      const layers = [
        { id: 'base', type: 'circle', source: 'srcBase', 'source-layer': 'pt', metadata: { refreshInterval: 0.1 } },
        { id: 'anim', type: 'circle', source: 'srcAnim', 'source-layer': 'pt', layout: { 'circle-animate-rings': 3 }, metadata: {} },
        { id: 'column', type: 'point-extrusion', source: 'srcColumn', 'source-layer': 'pt', layout: { 'point-extrusion-shape': 'cylinder' }, metadata: {} }
      ];
      const sources = {
        srcBase: { type: 'vector', tiles: [tileUrl] },
        srcAnim: { type: 'vector', tiles: [tileUrl] },
        srcColumn: { type: 'vector', tiles: [tileUrl] }
      };
      const projectInfo = {
        layers: layers.map((item) => ({ id: item.id, layerSourceType: 'Data', msDatasetId: 'ds-1' })),
        datas: [{ url: 'http://h/iportal/', datasets: [{ msDatasetId: 'ds-1', datasetId: 100 }] }]
      };
      const setTiles = jasmine.createSpy('setTiles').and.stub();
      const map = {
        getSource: jasmine.createSpy('getSource').and.callFake(() => ({ type: 'vector', tiles: [tileUrl], setTiles })),
        getLayer: jasmine.createSpy('getLayer').and.returnValue(undefined),
        triggerRepaint: jasmine.createSpy('triggerRepaint'),
        style: { sourceCaches: {} }
      };
      const util = createUtil(true);
      util.isL7Layer.and.callFake((item) => !!(item.layout && (item.layout['circle-animate-rings'] || item.layout['point-extrusion-shape'])));
      const instance = createManager({ map, layers, sources, util, projectInfo });
      manager = instance;
      const getBounds = spyOn(instance, '_getRefreshBounds').and.resolveTo([1, 2, 3, 4]);
      const repaint = spyOn(instance, '_repaintMapboxVectorTilesSource').and.callThrough();
      const l7Tiles = spyOn(instance, '_refreshL7Tiles');

      instance._collectSourceBoundsInfo();
      const targets = instance._collectTargets();
      expect(targets.length).toBe(1);

      await instance._refresh(targets[0]);

      expect(getBounds.calls.count()).toBe(1);
      expect(repaint.calls.count()).toBe(1);
      expect(repaint.calls.mostRecent().args[1].layerId).toBe('base');
      expect(l7Tiles.calls.count()).toBe(2);
      expect(l7Tiles.calls.allArgs().map(([target]) => target.layerId)).toEqual(['anim', 'column']);
      expect(setTiles).toHaveBeenCalledWith([tileUrl]);
    });

    it('should reach the features request for L7 geojson via the map layer info object', async () => {
      const descriptor = { dataId: '1684503840', type: 'supermap-structured-data' };
      const featureCollection = { type: 'FeatureCollection', features: [] };
      const setData = jasmine.createSpy('setData');
      const l7Layer = { setData, getSource: () => ({ parser: { type: 'geojson' } }) };
      const instance = createManager({
        layers: [{ id: 'l1', source: 's1', metadata: { refreshInterval: 1 } }],
        sources: { s1: { type: 'geojson' } },
        descriptors: { s1: descriptor },
        util: createUtil(true)
      });
      instance.map = { getLayer: () => ({ id: 'l1', l7layer: l7Layer }) };
      instance.l7LayerUtil.isL7Layer.and.callFake((item) => item.id === 'l1');
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(featureCollection);

      await instance._refresh({ sourceId: 's1', layerId: 'l1', kind: REFRESH_KIND.L7_GEOJSON });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(instance.l7LayerUtil.getFeaturesByWebMap).toHaveBeenCalledTimes(1);
      expect(setData).toHaveBeenCalledWith(featureCollection);
    });

    it('should trigger a real mapbox raster repaint through the scheduled timer', async () => {
      jasmine.clock().install();
      const sourceCache = {
        clearTiles: jasmine.createSpy('clearTiles'),
        update: jasmine.createSpy('update')
      };
      const triggerRepaint = jasmine.createSpy('triggerRepaint');
      const map = {
        transform: { zoom: 3 },
        triggerRepaint,
        getSource: jasmine.createSpy('getSource').and.returnValue({ type: 'raster' }),
        style: { sourceCaches: { s1: sourceCache } }
      };
      const instance = createManager({ map, layers: [layer('l1', 's1', 1)], sources: { s1: { type: 'raster' } } });
      manager = instance;
      spyOn(instance, '_getRefreshBounds').and.resolveTo(undefined);

      instance.start();
      jasmine.clock().tick(60000);
      await Promise.resolve();

      expect(sourceCache.clearTiles).toHaveBeenCalled();
      expect(sourceCache.update).toHaveBeenCalledWith(map.transform);
      expect(triggerRepaint).toHaveBeenCalled();
    });
  });

  describe('same-data layers across mapbox and L7', () => {
    const descriptor = { type: 'supermap-structured-data', dataId: '1900801909' };
    const projectInfo = {
      layers: [
        { id: 'bar', layerSourceType: 'Data' },
        { id: 'basic', layerSourceType: 'Data', msDatasetId: 'ds1' },
        { id: 'animate', layerSourceType: 'Data', msDatasetId: 'ds1' }
      ],
      datas: [{ url: 'http://h/iportal/', datasets: [{ msDatasetId: 'ds1', datasetId: '1900801909' }] }]
    };

    function createCrossEngineManager() {
      const instance = createManager({
        map: { getLayer: () => undefined, getSource: () => ({ setData: jasmine.createSpy('setData') }) },
        layers: [
          { id: 'bar', source: 's-bar', type: 'point-extrusion', metadata: { refreshInterval: 1 } },
          { id: 'basic', source: 's-basic', type: 'circle', metadata: { refreshInterval: 1 } },
          {
            id: 'animate', source: 's-animate', type: 'circle',
            layout: { 'circle-animate-rings': 3 }, metadata: { refreshInterval: 1 }
          }
        ],
        sources: {
          's-bar': { type: 'geojson' },
          // MapStudio 保存的基本样式图层可能已经是 FeatureCollection，WebMapV3 不会为它保存 descriptor
          's-basic': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
          's-animate': { type: 'geojson' }
        },
        descriptors: { 's-bar': descriptor, 's-animate': descriptor },
        projectInfo,
        util: createUtil(true)
      });
      instance.l7LayerUtil.isL7Layer.and.callFake((item) => item.id === 'bar' || item.id === 'animate');
      instance._collectSourceBoundsInfo();
      spyOn(instance, '_getRefreshBounds').and.resolveTo(undefined);
      return instance;
    }

    it('should restore a missing descriptor from projectInfo so the basic-style layer can refresh too', async () => {
      const instance = createCrossEngineManager();
      expect(instance._getDescriptor('s-basic')).toEqual(descriptor);
      expect(instance._getSourceKeys('s-basic')).toEqual(['data:1900801909']);
    });

    it('should refresh the mapbox basic-style layer when the L7 animated point is the refresh target', async () => {
      const instance = createCrossEngineManager();
      const mapboxGeoJSON = spyOn(instance, '_refreshMapboxGeoJSON').and.resolveTo();
      const l7GeoJSON = spyOn(instance, '_refreshL7GeoJSON').and.resolveTo();

      await instance._refresh({ sourceId: 's-animate', layerId: 'animate', kind: REFRESH_KIND.L7_GEOJSON });

      expect(mapboxGeoJSON).toHaveBeenCalled();
      expect(mapboxGeoJSON.calls.mostRecent().args[0].layerId).toBe('basic');
      expect(l7GeoJSON.calls.count()).toBe(2);
      expect(l7GeoJSON.calls.allArgs().map(([target]) => target.layerId)).toEqual(['bar', 'animate']);
    });

    it('should fan out to all three layers from the basic-style target regardless of layer order', async () => {
      const instance = createCrossEngineManager();
      const mapboxGeoJSON = spyOn(instance, '_refreshMapboxGeoJSON').and.resolveTo();
      const l7GeoJSON = spyOn(instance, '_refreshL7GeoJSON').and.resolveTo();

      await instance._refresh({ sourceId: 's-basic', layerId: 'basic', kind: REFRESH_KIND.MAPBOX_GEOJSON });

      expect(mapboxGeoJSON.calls.count()).toBe(1);
      expect(mapboxGeoJSON.calls.mostRecent().args[0].layerId).toBe('basic');
      expect(l7GeoJSON.calls.allArgs().map(([target]) => target.layerId)).toEqual(['bar', 'animate']);
    });

    it('should re-request features and setData on the basic-style source with the restored descriptor', async () => {
      const instance = createCrossEngineManager();
      const featureCollection = { type: 'FeatureCollection', features: [{ id: 1 }] };
      const setData = jasmine.createSpy('setData');
      instance.map.getSource = () => ({ setData });
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(featureCollection);

      await instance._refreshMapboxGeoJSON({ sourceId: 's-basic', layerId: 'basic' });

      expect(instance.l7LayerUtil.getFeaturesByWebMap).toHaveBeenCalledWith(descriptor, jasmine.any(Object));
      expect(setData).toHaveBeenCalledWith(featureCollection);
    });

    it('should map datas.withCredential into the restored DataService descriptor credential', () => {
      const credential = { key: 'token', value: 'abc' };
      const instance = createManager({
        layers: [{ id: 'basic', source: 's-basic', type: 'circle' }],
        sources: { 's-basic': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
        projectInfo: {
          layers: [{ id: 'basic', layerSourceType: 'DataService', msDatasetId: 'ds2' }],
          datas: [{
            url: 'http://h/iserver/rest/data/datasources/Source',
            withCredential: credential,
            datasets: [{ msDatasetId: 'ds2', dataSourceName: 'Source', datasetName: 'Roads' }]
          }]
        }
      });
      instance._collectSourceBoundsInfo();

      const restored = instance._getDescriptor('s-basic');
      expect(restored.type).toBe('supermap-rest-data');
      expect(restored.credential).toEqual(credential);
    });
  });

  describe('_repaintMapboxRasterTilesSource', () => {
    it('should return when source is missing or not raster', () => {
      const sourceCache = { clearTiles: jasmine.createSpy('clearTiles') };
      const map = {
        getSource: jasmine.createSpy('getSource').and.returnValue(undefined),
        style: { sourceCaches: { s1: sourceCache } }
      };
      const instance = createManager({ map });

      instance._repaintMapboxRasterTilesSource(map, { sourceId: 's1' });
      expect(sourceCache.clearTiles).not.toHaveBeenCalled();

      map.getSource.and.returnValue({ type: 'vector' });
      instance._repaintMapboxRasterTilesSource(map, { sourceId: 's1' });
      expect(sourceCache.clearTiles).not.toHaveBeenCalled();
    });

    it('should return when sourceCache is missing', () => {
      const triggerRepaint = jasmine.createSpy('triggerRepaint');
      const map = {
        getSource: () => ({ type: 'raster' }),
        style: { sourceCaches: {} },
        triggerRepaint
      };
      const instance = createManager({ map });

      expect(() => instance._repaintMapboxRasterTilesSource(map, { sourceId: 's1' })).not.toThrow();
      expect(triggerRepaint).not.toHaveBeenCalled();
    });

    it('should write bounds and rebuild tileBounds in the same repaint', () => {
      const sourceCache = {
        clearTiles: jasmine.createSpy('clearTiles'),
        update: jasmine.createSpy('update')
      };
      const source = { type: 'raster', _options: {} };
      const map = {
        transform: { zoom: 3 },
        triggerRepaint: jasmine.createSpy('triggerRepaint'),
        getSource: () => source,
        style: { sourceCaches: { s1: sourceCache } }
      };
      const instance = createManager({ map });

      instance._repaintMapboxRasterTilesSource(map, { sourceId: 's1', bounds: [10, 20, 30, 40] });

      expect(source.bounds).toEqual([10, 20, 30, 40]);
      expect(source._options.bounds).toEqual([10, 20, 30, 40]);
      expect(sourceCache.clearTiles).toHaveBeenCalled();
      expect(map.triggerRepaint).toHaveBeenCalled();
    });
  });

  describe('_repaintMapboxVectorTilesSource', () => {
    it('should skip sources without any tile urls', () => {
      const map = { getSource: jasmine.createSpy('getSource').and.returnValue(undefined) };
      const instance = createManager({ map });

      instance._repaintMapboxVectorTilesSource(map, { sourceId: 's1' });

      map.getSource.and.returnValue({ type: 'vector' });
      instance._repaintMapboxVectorTilesSource(map, { sourceId: 's1' });

      map.getSource.and.returnValue({ tiles: 'not-an-array' });
      instance._repaintMapboxVectorTilesSource(map, { sourceId: 's1' });
    });

    it('should call setTiles with a copied tiles array', () => {
      const tiles = ['http://x/{z}/{x}/{y}.mvt'];
      const setTiles = jasmine.createSpy('setTiles');
      const map = { getSource: () => ({ tiles, setTiles }) };
      const instance = createManager({ map });

      instance._repaintMapboxVectorTilesSource(map, { sourceId: 's1' });

      expect(setTiles).toHaveBeenCalledWith(tiles);
      expect(setTiles.calls.first().args[0]).not.toBe(tiles);
    });

    it('should write bounds to the source before setTiles', () => {
      const tiles = ['http://x/{z}/{x}/{y}.mvt'];
      const source = { tiles, setTiles: jasmine.createSpy('setTiles'), _options: {} };
      const map = { getSource: () => source };
      const instance = createManager({ map });

      instance._repaintMapboxVectorTilesSource(map, { sourceId: 's1', bounds: [10, 20, 30, 40] });

      expect(source.bounds).toEqual([10, 20, 30, 40]);
      expect(source._options.bounds).toEqual([10, 20, 30, 40]);
      expect(source.setTiles).toHaveBeenCalled();
    });

    it('should refresh through sourceCache._source when getSource returns a plain object without tiles', () => {
      // WebMap/增强版 mapbox 下 map.getSource 可能返回普通对象，真正的 VectorTileSource 在 sourceCache._source 上
      const tiles = ['http://x/dataset/tileFeature.mvt?x={x}&y={y}&z={z}'];
      const cachedSource = {
        tiles,
        setTiles: jasmine.createSpy('setTiles'),
        _options: {},
        tileBounds: { constructor: function (bounds) { this.bounds = bounds; } }
      };
      const clearTiles = jasmine.createSpy('clearTiles');
      const update = jasmine.createSpy('update');
      const map = {
        transform: { zoom: 3 },
        getSource: () => ({ type: 'vector' }),
        style: { sourceCaches: { s1: { _source: cachedSource, clearTiles, update } } },
        triggerRepaint: jasmine.createSpy('triggerRepaint')
      };
      const instance = createManager({ map, sources: { s1: { type: 'vector', tiles } } });

      instance._repaintMapboxVectorTilesSource(map, { sourceId: 's1', bounds: [10, 20, 30, 40] });

      expect(cachedSource.setTiles).toHaveBeenCalledWith(tiles);
      expect(cachedSource.bounds).toEqual([10, 20, 30, 40]);
      expect(clearTiles).toHaveBeenCalled();
      expect(update).toHaveBeenCalledWith(map.transform);
      expect(map.triggerRepaint).toHaveBeenCalled();
    });
  });

  describe('_getL7Layer', () => {
    it('should return undefined when the map layer is unavailable', () => {
      const instance = createManager({ map: {} });

      expect(instance._getL7Layer({ layerId: 'l1' })).toBeUndefined();

      instance.map = { getLayer: () => undefined };
      expect(instance._getL7Layer({ layerId: 'l1' })).toBeUndefined();

      instance.map = { getLayer: () => ({}) };
      expect(instance._getL7Layer({ layerId: 'l1' })).toBeUndefined();
    });

    it('should return the native L7 layer', () => {
      const l7Layer = { setData: jasmine.createSpy('setData') };
      const instance = createManager({ map: { getLayer: () => ({ getL7Layer: () => l7Layer }) } });

      expect(instance._getL7Layer({ layerId: 'l1' })).toBe(l7Layer);
    });

    it('should read l7layer from the info object returned by L7LayerBase.getLayer', () => {
      const l7Layer = { setData: jasmine.createSpy('setData') };
      const instance = createManager({ map: { getLayer: () => ({ id: 'l1', l7layer: l7Layer, reRender: () => {} }) } });

      expect(instance._getL7Layer({ layerId: 'l1' })).toBe(l7Layer);
    });
  });

  describe('_refreshL7Tiles', () => {
    it('should do nothing without an L7 layer', () => {
      const instance = createManager();
      spyOn(instance, '_getL7Layer').and.returnValue(undefined);

      expect(() => instance._refreshL7Tiles({ sourceId: 's1' })).not.toThrow();
    });

    it('should set the first tile url and reload the tileset', () => {
      const setData = jasmine.createSpy('setData');
      const reloadAll = jasmine.createSpy('reloadAll');
      const l7Layer = { setData, getSource: () => ({ tileset: { reloadAll } }) };
      const instance = createManager({ sources: { s1: { type: 'vector', tiles: ['http://x/1.mvt', 'http://x/2.mvt'] } } });
      spyOn(instance, '_getL7Layer').and.returnValue(l7Layer);

      instance._refreshL7Tiles({ sourceId: 's1' });

      expect(setData).toHaveBeenCalledWith('http://x/1.mvt');
      expect(reloadAll).toHaveBeenCalled();
    });

    it('should reload the tileset even without a tile url and tolerate missing tileset', () => {
      const setData = jasmine.createSpy('setData');
      const reloadAll = jasmine.createSpy('reloadAll');
      const l7Layer = { setData, getSource: () => ({ tileset: { reloadAll } }) };
      const instance = createManager({ sources: { s1: { type: 'raster' } } });
      spyOn(instance, '_getL7Layer').and.returnValue(l7Layer);

      instance._refreshL7Tiles({ sourceId: 's1' });
      expect(setData).not.toHaveBeenCalled();
      expect(reloadAll).toHaveBeenCalled();

      l7Layer.getSource = () => undefined;
      expect(() => instance._refreshL7Tiles({ sourceId: 's1' })).not.toThrow();
    });

    it('should set the tile url with parser extent in one call when bounds are present', () => {
      const setData = jasmine.createSpy('setData');
      const reloadAll = jasmine.createSpy('reloadAll');
      const parser = { type: 'json', x: 'x', y: 'y', xIndex: 0, yIndex: 1 };
      const l7Layer = { setData, getSource: () => ({ parser, tileset: { reloadAll } }) };
      const instance = createManager({ sources: { s1: { type: 'raster', tiles: ['http://x/1.png'] } } });
      spyOn(instance, '_getL7Layer').and.returnValue(l7Layer);

      instance._refreshL7Tiles({ sourceId: 's1', bounds: [10, 20, 30, 40] });

      expect(setData.calls.count()).toBe(1);
      expect(setData.calls.first().args[0]).toBe('http://x/1.png');
      expect(setData.calls.first().args[1].parser.extent).toEqual([10, 20, 30, 40]);
      expect(setData.calls.first().args[1].parser.type).toBe('json');
      expect(reloadAll.calls.count()).toBe(1);
    });

    it('should reload the tileset from the source rebuilt by setData', () => {
      const setData = jasmine.createSpy('setData');
      const oldReloadAll = jasmine.createSpy('oldReloadAll');
      const newReloadAll = jasmine.createSpy('newReloadAll');
      let source = { parser: { type: 'mvt' }, tileset: { reloadAll: oldReloadAll } };
      setData.and.callFake(() => {
        source = { parser: { type: 'mvt' }, tileset: { reloadAll: newReloadAll } };
      });
      const l7Layer = { setData, getSource: () => source };
      const instance = createManager({ sources: { s1: { type: 'vector', tiles: ['http://x/{z}/{x}/{y}.mvt'] } } });
      // 真实 map.getLayer 返回 L7LayerBase.getLayer() 的信息对象
      instance.map = { getLayer: () => ({ id: 'l1', l7layer: l7Layer }) };

      instance._refreshL7Tiles({ sourceId: 's1', layerId: 'l1', bounds: [10, 20, 30, 40] });

      expect(setData).toHaveBeenCalledWith('http://x/{z}/{x}/{y}.mvt', {
        parser: { type: 'mvt', extent: [10, 20, 30, 40] }
      });
      expect(newReloadAll).toHaveBeenCalled();
      expect(oldReloadAll).not.toHaveBeenCalled();
    });
  });

  describe('_refreshL7GeoJSON', () => {
    it('should skip when L7 layer, descriptor, or request method is missing', async () => {
      const instance = createManager();
      const getL7Layer = spyOn(instance, '_getL7Layer').and.returnValue(undefined);
      await instance._refreshL7GeoJSON({ sourceId: 's1' });
      expect(instance.l7LayerUtil.getFeaturesByWebMap).not.toHaveBeenCalled();

      const setData = jasmine.createSpy('setData');
      getL7Layer.and.returnValue({ setData });
      await instance._refreshL7GeoJSON({ sourceId: 's1' });
      expect(instance.l7LayerUtil.getFeaturesByWebMap).not.toHaveBeenCalled();

      instance.descriptors.s1 = { type: 'supermap-rest-data' };
      instance.l7LayerUtil = {};
      await instance._refreshL7GeoJSON({ sourceId: 's1' });
      expect(setData).not.toHaveBeenCalled();
    });

    it('should reuse the descriptor and pass feature request options', async () => {
      const descriptor = { type: 'supermap-rest-data', url: 'http://x' };
      const featureCollection = { type: 'FeatureCollection', features: [{ id: 1 }] };
      const setData = jasmine.createSpy('setData');
      const instance = createManager({
        options: { server: 'http://localhost:8190/iportal/', withCredentials: true },
        descriptors: { s1: descriptor }
      });
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(featureCollection);
      spyOn(instance, '_getL7Layer').and.returnValue({ setData });

      await instance._refreshL7GeoJSON({ sourceId: 's1', layerId: 'l1' });

      expect(instance.l7LayerUtil.getFeaturesByWebMap).toHaveBeenCalledWith(descriptor, {
        server: 'http://localhost:8190/iportal/',
        withCredentials: true,
        iportalServiceProxyUrlPrefix: 'http://localhost:8190/iportal/',
        withoutFormatSuffix: true
      });
      expect(setData).toHaveBeenCalledWith(featureCollection);
    });

    it('should request features through the WebMapV3 request method for L7 info objects', async () => {
      const descriptor = { dataId: '1684503840', type: 'supermap-structured-data' };
      const featureCollection = { type: 'FeatureCollection', features: [{ id: 1 }] };
      const setData = jasmine.createSpy('setData');
      const l7Layer = { setData, getSource: () => ({ parser: { type: 'geojson' } }) };
      const instance = createManager({
        options: { server: 'http://172.16.14.12:8190/iportal/' },
        descriptors: { s1: descriptor }
      });
      // 真实 map.getLayer 返回 L7LayerBase.getLayer() 组装的对象，原生图层在 l7layer 字段
      instance.map = { getLayer: () => ({ id: 'l1', l7layer: l7Layer }) };
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(featureCollection);

      await instance._refreshL7GeoJSON({ sourceId: 's1', layerId: 'l1' });

      expect(instance.l7LayerUtil.getFeaturesByWebMap).toHaveBeenCalledWith(descriptor, jasmine.objectContaining({
        server: 'http://172.16.14.12:8190/iportal/',
        withoutFormatSuffix: true
      }));
      expect(setData).toHaveBeenCalledWith(featureCollection);
    });

    it('should not write empty data and should log request failures', async () => {
      const setData = jasmine.createSpy('setData');
      const error = new Error('network');
      const consoleError = spyOn(console, 'error');
      const instance = createManager({ descriptors: { s1: { type: 'supermap-rest-data' } } });
      spyOn(instance, '_getL7Layer').and.returnValue({ setData });

      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(undefined);
      await instance._refreshL7GeoJSON({ sourceId: 's1', layerId: 'l1' });
      expect(setData).not.toHaveBeenCalled();

      instance.l7LayerUtil.getFeaturesByWebMap.and.rejectWith(error);
      await instance._refreshL7GeoJSON({ sourceId: 's1', layerId: 'l2' });
      expect(consoleError).toHaveBeenCalledWith('refresh l7 layer failed', 'l2', error);
    });

    it('should re-request features and rebuild a chart marker layer missing from map.getLayer', async () => {
      const descriptor = { dataId: '1900801909', type: 'supermap-structured-data' };
      const featureCollection = { type: 'FeatureCollection', features: [{ id: 1 }] };
      const instance = createManager({ descriptors: { s1: descriptor } });
      instance.map = { getLayer: () => undefined };
      instance.l7LayerUtil.getSceneChartLayer = jasmine.createSpy('getSceneChartLayer')
        .and.returnValue({ id: 'chart-1', type: 'chart' });
      instance.l7LayerUtil.refreshChartMarkerLayer = jasmine.createSpy('refreshChartMarkerLayer').and.resolveTo(true);
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(featureCollection);

      await instance._refreshL7GeoJSON({ sourceId: 's1', layerId: 'chart-1' });

      expect(instance.l7LayerUtil.getSceneChartLayer).toHaveBeenCalledWith('chart-1');
      expect(instance.l7LayerUtil.getFeaturesByWebMap).toHaveBeenCalledTimes(1);
      expect(instance.l7LayerUtil.getFeaturesByWebMap).toHaveBeenCalledWith(descriptor, jasmine.any(Object));
      expect(instance.l7LayerUtil.refreshChartMarkerLayer).toHaveBeenCalledWith({
        map: instance.map,
        layerId: 'chart-1',
        data: featureCollection
      });
    });

    it('should skip feature requests when neither an L7 layer nor a chart layer exists', async () => {
      const instance = createManager({ descriptors: { s1: { type: 'supermap-structured-data' } } });
      instance.map = { getLayer: () => undefined };
      instance.l7LayerUtil.getSceneChartLayer = () => undefined;

      await instance._refreshL7GeoJSON({ sourceId: 's1', layerId: 'chart-1' });

      expect(instance.l7LayerUtil.getFeaturesByWebMap).not.toHaveBeenCalled();
    });

    it('should refresh an OD layer with properties data and keep its od parser', async () => {
      const descriptor = { type: 'supermap-rest-data', url: 'http://x/rest' };
      const properties = { originX: 1, originY: 2, destinationX: 3, destinationY: 4 };
      const featureCollection = {
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties }]
      };
      const parser = { type: 'json', x: 'originX', y: 'originY', x1: 'destinationX', y1: 'destinationY' };
      const transforms = [{ type: 'cluster', field: 'value' }];
      const setData = jasmine.createSpy('setData');
      const l7Layer = { setData, getSource: () => ({ parser, transforms }) };
      const instance = createManager({
        layers: [{ id: 'od-1', source: 's1', type: 'line-curve' }],
        sources: { s1: { type: 'geojson' } },
        descriptors: { s1: descriptor },
        util: createUtil(true)
      });
      instance.map = { getLayer: () => ({ id: 'od-1', l7layer: l7Layer }) };
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(featureCollection);

      await instance._refreshL7GeoJSON({ sourceId: 's1', layerId: 'od-1', bounds: [10, 20, 30, 40] });

      expect(instance.l7LayerUtil.getFeaturesByWebMap).toHaveBeenCalledTimes(1);
      expect(setData).toHaveBeenCalledWith([properties], { parser, transforms });
      expect(setData.calls.first().args[1].parser.extent).toBeUndefined();
    });

    it('should detect a 3D OD layer from the native parser when the webmap type is missing', async () => {
      const featureCollection = {
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { x: 0, y: 0, x1: 1, y1: 1 } }]
      };
      const parser = { type: 'json', x: 'x', y: 'y', x1: 'x1', y1: 'y1' };
      const setData = jasmine.createSpy('setData');
      const instance = createManager({ descriptors: { s1: { type: 'supermap-structured-data', dataId: '1' } } });
      instance.map = { getLayer: () => ({ l7layer: { setData, getSource: () => ({ parser }) } }) };
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(featureCollection);

      await instance._refreshL7GeoJSON({ sourceId: 's1', layerId: 'od-3d' });

      expect(setData).toHaveBeenCalledWith([featureCollection.features[0].properties], { parser });
    });
  });

  describe('_refreshMapboxGeoJSON', () => {
    it('should skip without a descriptor or request method', async () => {
      const instance = createManager();
      const getSource = jasmine.createSpy('getSource');
      instance.map = { getSource };

      await instance._refreshMapboxGeoJSON({ sourceId: 's1' });
      expect(instance.l7LayerUtil.getFeaturesByWebMap).not.toHaveBeenCalled();

      instance.descriptors.s1 = { type: 'supermap-rest-data' };
      instance.l7LayerUtil = {};
      await instance._refreshMapboxGeoJSON({ sourceId: 's1' });
      expect(getSource).not.toHaveBeenCalled();
    });

    it('should write the fresh FeatureCollection into the mapbox source', async () => {
      const featureCollection = { type: 'FeatureCollection', features: [] };
      const setData = jasmine.createSpy('setData');
      const descriptor = { type: 'supermap-rest-data' };
      const instance = createManager({
        options: { server: '/iportal/', token: 't' },
        descriptors: { s1: descriptor }
      });
      instance.map.getSource = () => ({ setData });
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(featureCollection);

      await instance._refreshMapboxGeoJSON({ sourceId: 's1' });

      expect(instance.l7LayerUtil.getFeaturesByWebMap).toHaveBeenCalledWith(descriptor, {
        server: '/iportal/',
        token: 't',
        iportalServiceProxyUrlPrefix: '/iportal/',
        withoutFormatSuffix: true
      });
      expect(setData).toHaveBeenCalledWith(featureCollection);
    });

    it('should tolerate missing source setData, empty data, and request failures', async () => {
      const consoleError = spyOn(console, 'error');
      const error = new Error('failed');
      const instance = createManager({ descriptors: { s1: { type: 'supermap-rest-data' } } });
      instance.map.getSource = () => undefined;

      await expectAsync(instance._refreshMapboxGeoJSON({ sourceId: 's1' })).toBeResolved();

      const source = { setData: jasmine.createSpy('setData') };
      instance.map.getSource = () => source;
      instance.l7LayerUtil.getFeaturesByWebMap.and.resolveTo(undefined);
      await instance._refreshMapboxGeoJSON({ sourceId: 's1' });
      expect(source.setData).not.toHaveBeenCalled();

      instance.l7LayerUtil.getFeaturesByWebMap.and.rejectWith(error);
      await instance._refreshMapboxGeoJSON({ sourceId: 's1' });
      expect(consoleError).toHaveBeenCalledWith('refresh geojson source failed', 's1', error);
    });
  });

  describe('_featureOptions', () => {
    it('should derive the proxy prefix from options.server and force withoutFormatSuffix', () => {
      const instance = createManager({ options: { server: 'http://x/iportal/', withCredentials: false } });

      expect(instance._featureOptions()).toEqual({
        server: 'http://x/iportal/',
        withCredentials: false,
        iportalServiceProxyUrlPrefix: 'http://x/iportal/',
        withoutFormatSuffix: true
      });
    });
  });
});
