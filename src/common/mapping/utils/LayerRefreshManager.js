/**
 * 图层自动刷新管理器。
 * 读取 webmap 图层 metadata.refreshInterval（单位：分钟），为设置了该参数的图层建立定时任务：
 * 按 REFRESH_KIND 定义的六类（L7 / Mapbox × 栅格瓦片 / 矢量瓦片 / GeoJSON）分别刷新：
 * - Mapbox 栅格瓦片：清 sourceCache 后 update + triggerRepaint，强制重新请求瓦片；
 * - Mapbox 矢量瓦片：传入新的 tiles 数组调用 setTiles，触发瓦片重载；
 * - L7 瓦片：source 重新 setData(tileUrl) 并 reloadAll；
 * - GeoJSON：复用上图时的请求方法重新取数后 setData。
 * 每个图层用自己的间隔刷新；地图销毁时清理全部定时器。
 */

/**
 * 图层刷新类型常量。修改类型值时只需改这里的字符串，判定与分派逻辑会自动跟随。
 */
export const REFRESH_KIND = Object.freeze({
  L7_RASTER_TILES: 'l7-raster-tiles',
  L7_VECTOR_TILES: 'l7-vector-tiles',
  MAPBOX_RASTER_TILES: 'mapbox-raster-tiles',
  MAPBOX_VECTOR_TILES: 'mapbox-vector-tiles',
  L7_GEOJSON: 'l7-geojson',
  MAPBOX_GEOJSON: 'mapbox-geojson'
});

// 渲染引擎 + source.type -> 刷新类型
const REFRESH_KIND_BY_SOURCE = Object.freeze({
  l7: Object.freeze({
    raster: REFRESH_KIND.L7_RASTER_TILES,
    vector: REFRESH_KIND.L7_VECTOR_TILES,
    geojson: REFRESH_KIND.L7_GEOJSON
  }),
  mapbox: Object.freeze({
    raster: REFRESH_KIND.MAPBOX_RASTER_TILES,
    vector: REFRESH_KIND.MAPBOX_VECTOR_TILES,
    geojson: REFRESH_KIND.MAPBOX_GEOJSON
  })
});

const GEOJSON_REFRESH_KINDS = [REFRESH_KIND.L7_GEOJSON, REFRESH_KIND.MAPBOX_GEOJSON];

export class LayerRefreshManager {
  constructor({ map, layers, sources, options, l7LayerUtil, descriptors }) {
    this.map = map;
    this.layers = layers || [];
    this.sources = sources || {};
    this.options = options || {};
    this.l7LayerUtil = l7LayerUtil;
    // sourceId -> 原始要素 descriptor（上图前保存，上图后 source.data 已被替换为 FeatureCollection）
    this.descriptors = descriptors || {};
    // 每项为 { layerId, sourceId, kind, intervalMs, timer }
    this.entries = [];
    this.destroyed = false;
  }

  /**
   * 收集需要自动刷新的图层，每个图层用自己的 refreshInterval。
   */
  _collectTargets() {
    const targets = [];
    this.layers.forEach((layer) => {
      const intervalMin = layer.metadata && layer.metadata.refreshInterval;
      if (!intervalMin || intervalMin <= 0 || !layer.source) {
        return;
      }
      const sourceId = layer.source;
      const source = this.sources[sourceId];
      if (!source) {
        return;
      }
      const kind = this._getRefreshKind(source, layer);
      if (!kind) {
        return;
      }
      // GeoJSON 要素源必须有上图前保存的原始 descriptor 才能重新请求；内联数据无需刷新
      if (GEOJSON_REFRESH_KINDS.includes(kind) && !this.descriptors[sourceId]) {
        return;
      }
      targets.push({
        layerId: layer.id,
        sourceId,
        kind,
        intervalMs: intervalMin * 60 * 1000
      });
    });
    return targets;
  }

  /**
   * 判断图层的刷新类型：渲染引擎(l7 / mapbox) + source.type(raster / vector / geojson)。
   */
  _getRefreshKind(source, layer) {
    const isL7 = this.l7LayerUtil && typeof this.l7LayerUtil.isL7Layer === 'function'
      && this.l7LayerUtil.isL7Layer(layer);
    const engineKinds = REFRESH_KIND_BY_SOURCE[isL7 ? 'l7' : 'mapbox'];
    return engineKinds && engineKinds[source.type];
  }

  start() {
    this.stop();
    this._collectTargets().forEach((target) => {
      target.timer = setInterval(() => {
        if (!this.destroyed) {
          this._refresh(target);
        }
      }, target.intervalMs);
      this.entries.push(target);
    });
  }

  stop() {
    this.entries.forEach((entry) => clearInterval(entry.timer));
    this.entries = [];
  }

  destroy() {
    this.destroyed = true;
    this.stop();
  }

  _refresh(target) {
    switch (target.kind) {
      case REFRESH_KIND.L7_RASTER_TILES:
      case REFRESH_KIND.L7_VECTOR_TILES:
        this._refreshL7Tiles(target);
        break;
      case REFRESH_KIND.MAPBOX_RASTER_TILES:
        this._repaintMapboxRasterTilesSource(this.map, target.sourceId);
        break;
      case REFRESH_KIND.MAPBOX_VECTOR_TILES:
        this._repaintMapboxVectorTilesSource(this.map, target.sourceId);
        break;
      case REFRESH_KIND.L7_GEOJSON:
        this._refreshL7GeoJSON(target);
        break;
      case REFRESH_KIND.MAPBOX_GEOJSON:
        this._refreshMapboxGeoJSON(target);
        break;
      default:
        break;
    }
  }

  /**
   * 重绘 mapbox 栅格瓦片 source，对齐 MapStudio MapUtil.repaintTilesSources：
   * 清 sourceCache 后 update + triggerRepaint，强制重新请求瓦片。
   */
  _repaintMapboxRasterTilesSource(map, sourceId) {
    const source = map.getSource(sourceId);
    if (!source || source.type !== 'raster') {
      return;
    }
    const sourceCache = map.style && map.style.sourceCaches && map.style.sourceCaches[sourceId];
    if (!sourceCache) {
      return;
    }
    sourceCache.clearTiles();
    sourceCache.update(map.transform);
    map.triggerRepaint();
  }

  /**
   * 重绘 mapbox 矢量瓦片 source：传入新的 tiles 数组调用 setTiles，触发瓦片重载。
   */
  _repaintMapboxVectorTilesSource(map, sourceId) {
    const source = map.getSource(sourceId);
    if (!source || !('tiles' in source) || !Array.isArray(source.tiles)) {
      return;
    }
    source.setTiles([...source.tiles]);
  }

  /**
   * 获取图层对应的 L7 原生图层实例。
   */
  _getL7Layer(target) {
    const mapLayer = this.map.getLayer && this.map.getLayer(target.layerId);
    if (!mapLayer || typeof mapLayer.getL7Layer !== 'function') {
      return undefined;
    }
    return mapLayer.getL7Layer();
  }

  /**
   * L7 瓦片源刷新（栅格 / 矢量）：重新 setData 并 reloadAll。
   */
  _refreshL7Tiles(target) {
    const l7Layer = this._getL7Layer(target);
    if (!l7Layer) {
      return;
    }
    const sourceInfo = this.sources[target.sourceId];
    const tileUrl = sourceInfo && sourceInfo.tiles && sourceInfo.tiles[0];
    if (tileUrl) {
      l7Layer.setData(tileUrl);
    }
    const source = l7Layer.getSource && l7Layer.getSource();
    const tileset = source && source.tileset;
    if (tileset && typeof tileset.reloadAll === 'function') {
      tileset.reloadAll();
    }
  }

  /**
   * L7 GeoJSON 源刷新：复用上图时的请求方法重新取数后 setData。
   */
  async _refreshL7GeoJSON(target) {
    const l7Layer = this._getL7Layer(target);
    if (!l7Layer) {
      return;
    }
    const descriptor = this.descriptors[target.sourceId];
    if (!descriptor || !this.l7LayerUtil.getFeaturesByWebMap) {
      return;
    }
    try {
      const featureCollection = await this.l7LayerUtil.getFeaturesByWebMap(descriptor, this._featureOptions());
      if (featureCollection) {
        l7Layer.setData(featureCollection);
      }
    } catch (error) {
      console.error('refresh l7 layer failed', target.layerId, error);
    }
  }

  /**
   * Mapbox GeoJSON 源刷新：复用上图时的请求方法重新取数后写回 source。
   */
  async _refreshMapboxGeoJSON(target) {
    const descriptor = this.descriptors[target.sourceId];
    if (!descriptor || !this.l7LayerUtil.getFeaturesByWebMap) {
      return;
    }
    try {
      const featureCollection = await this.l7LayerUtil.getFeaturesByWebMap(descriptor, this._featureOptions());
      const source = this.map.getSource(target.sourceId);
      if (source && typeof source.setData === 'function' && featureCollection) {
        source.setData(featureCollection);
      }
    } catch (error) {
      console.error('refresh geojson source failed', target.sourceId, error);
    }
  }

  _featureOptions() {
    return {
      ...this.options,
      iportalServiceProxyUrlPrefix: this.options.server,
      withoutFormatSuffix: true
    };
  }
}
