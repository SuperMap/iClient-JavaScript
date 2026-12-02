/**
 * 图层自动刷新管理器。
 * 读取 webmap 图层 metadata.refreshInterval（单位：分钟），为设置了该参数的图层建立定时任务：
 * 按 REFRESH_KIND 定义的六类（L7 / Mapbox × 栅格瓦片 / 矢量瓦片 / GeoJSON）分别刷新：
 * - Mapbox 栅格瓦片：清 sourceCache 后 update + triggerRepaint，强制重新请求瓦片；
 * - Mapbox 矢量瓦片：传入新的 tiles 数组调用 setTiles，触发瓦片重载；
 * - L7 瓦片：source 重新 setData(tileUrl) 并 reloadAll；
 * - GeoJSON：复用上图时的请求方法重新取数后 setData。
 * 刷新时由 _refresh 统一从服务端取一次最新范围挂到 target.bounds，各刷新方法在同一轮内
 * 写入 source.bounds / L7 parser.extent。来源类型取 projectInfo 的图层项（layerSourceType），
 * 数据集信息取 projectInfo.datas，服务类用瓦片地址请求。
 * 每个图层用自己的间隔刷新；地图销毁时清理全部定时器。
 */
import { getLayerBounds } from './ServiceBoundsUtil';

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
  constructor({ map, layers, sources, options, l7LayerUtil, descriptors, projectInfo, baseProjection, webMapService } = {}) {
    this.map = map;
    this.layers = layers || [];
    this.sources = sources || {};
    this.options = options || {};
    this.l7LayerUtil = l7LayerUtil;
    this.webMapService = webMapService;
    this.baseProjection = baseProjection;
    // projectInfo 提供来源类型与数据集信息，避免从瓦片 URL 猜类型
    const info = projectInfo || {};
    // 图层项可能在 projectInfo.layers，也可能在 projectInfo.catalogs 的 layer 节点上
    this.projectInfoLayers = info.layers || [];
    this.projectInfoCatalogs = info.catalogs || [];
    this.datas = info.datas || [];
    // sourceId -> 来源信息（layerSourceType / msDatasetId），供刷新时取最新 bounds
    this.sourceBoundsInfo = {};
    // sourceId -> 原始要素 descriptor（上图前保存，上图后 source.data 已被替换为 FeatureCollection）
    this.descriptors = descriptors || {};
    // 每项为 { layerId, sourceId, kind, intervalMs, timer }
    this.entries = [];
    this.destroyed = false;
  }

  /**
   * 从 projectInfo 的图层项找到来源类型与数据集 id。
   * projectInfo.layers 或 projectInfo.catalogs 的 layer 节点均可能携带 layerSourceType / msDatasetId；
   * catalog 节点用 layersContent 关联 webmap 渲染图层。上图时 id 可能带时间戳后缀，按前缀匹配原始 id。
   */
  _getSourceInfo(layer) {
    const layerId = layer.id;
    const prefix = `${layerId}_`;
    const isMatchId = (id) => id === layerId || (typeof id === 'string' && id.indexOf(prefix) === 0);
    const metadata = layer.metadata || {};
    const mapStudio = metadata.MapStudio || {};

    let infoLayer = this.projectInfoLayers.find((item) => item && isMatchId(item.id));
    if (!infoLayer) {
      infoLayer = this._findCatalogLayer(this.projectInfoCatalogs, isMatchId);
    }
    infoLayer = infoLayer || {};
    return {
      layerSourceType: infoLayer.layerSourceType,
      msDatasetId: infoLayer.msDatasetId || infoLayer.relationMsDatasetId || mapStudio.msDatasetId
    };
  }

  /** 递归查找 layersContent 命中渲染图层 id 的 projectInfo catalog layer */
  _findCatalogLayer(catalogs, isMatchId) {
    for (const item of catalogs) {
      if (!item) {
        continue;
      }
      const content = item.layersContent || item.parts || [];
      if (content.some((id) => isMatchId(id))) {
        return item;
      }
      if (item.children) {
        const found = this._findCatalogLayer(item.children, isMatchId);
        if (found) {
          return found;
        }
      }
    }
    return undefined;
  }

  /** 供 ServiceBoundsUtil 使用的请求配置 */
  _boundsOptions() {
    return {
      ...this.options,
      server: this.options.server,
      proj4: this.options.proj4,
      baseProjection: this.baseProjection,
      webMapService: this.webMapService
    };
  }

  /**
   * 统一获取图层刷新范围：由 ServiceBoundsUtil 按来源类型分派到数据集范围或服务范围。
   * 取不到时返回 undefined，调用方保留原 bounds，不影响瓦片/要素刷新。
   */
  async _getRefreshBounds(sourceId) {
    const info = this.sourceBoundsInfo[sourceId];
    if (!info || !info.layerSourceType) {
      return undefined;
    }
    try {
      return await getLayerBounds({
        source: this.sources[sourceId],
        layerSourceType: info.layerSourceType,
        msDatasetId: info.msDatasetId,
        datas: this.datas,
        options: this._boundsOptions()
      });
    } catch (error) {
      console.error('refresh source bounds failed', sourceId, error);
      return undefined;
    }
  }

  /**
   * 把最新范围写入 mapbox source（含 _options 与 tileBounds）。mapbox-gl 的瓦片裁剪读的是固化的 tileBounds，
   * 只改 bounds 不重建 tileBounds 时新范围不会生效。
   */
  _applyMapboxSourceBounds(source, bounds) {
    if (!bounds || !source) {
      return;
    }
    source.bounds = bounds;
    if (source._options) {
      source._options.bounds = bounds;
    }
    if (source.tileBounds && source.tileBounds.constructor) {
      source.tileBounds = new source.tileBounds.constructor(bounds, source.minzoom, source.maxzoom);
    } else if (source.type === 'raster' && typeof source.load === 'function') {
      // raster 无 tileBounds，靠 load 用新的 _options.bounds 重建
      source.load();
    }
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
      const { layerSourceType, msDatasetId } = this._getSourceInfo(layer);
      this.sourceBoundsInfo[sourceId] = { layerSourceType, msDatasetId };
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

  /**
   * 刷新入口：先统一取一次服务端最新范围挂到 target.bounds，
   * 各刷新方法用同一个 target 一次性完成瓦片/要素与范围的更新。
   */
  async _refresh(target) {
    target.bounds = await this._getRefreshBounds(target.sourceId);
    try {
      switch (target.kind) {
        case REFRESH_KIND.L7_RASTER_TILES:
        case REFRESH_KIND.L7_VECTOR_TILES:
          this._refreshL7Tiles(target);
          break;
        case REFRESH_KIND.MAPBOX_RASTER_TILES:
          this._repaintMapboxRasterTilesSource(this.map, target);
          break;
        case REFRESH_KIND.MAPBOX_VECTOR_TILES:
          this._repaintMapboxVectorTilesSource(this.map, target);
          break;
        case REFRESH_KIND.L7_GEOJSON:
          await this._refreshL7GeoJSON(target);
          break;
        case REFRESH_KIND.MAPBOX_GEOJSON:
          await this._refreshMapboxGeoJSON(target);
          break;
        default:
          break;
      }
    } catch (error) {
      console.error('refresh layer failed', target.layerId, error);
    }
  }

  /**
   * 重绘 mapbox 栅格瓦片 source，对齐 MapStudio MapUtil.repaintTilesSources：
   * 同一轮内先写入 target.bounds，再清 sourceCache 后 update + triggerRepaint，强制重新请求瓦片。
   */
  _repaintMapboxRasterTilesSource(map, target) {
    const source = map.getSource(target.sourceId);
    if (!source || source.type !== 'raster') {
      return;
    }
    this._applyMapboxSourceBounds(source, target.bounds);
    const sourceCache = map.style && map.style.sourceCaches && map.style.sourceCaches[target.sourceId];
    if (!sourceCache) {
      return;
    }
    sourceCache.clearTiles();
    sourceCache.update(map.transform);
    map.triggerRepaint();
  }

  /**
   * 重绘 mapbox 矢量瓦片 source：同一轮内写入 target.bounds 并传入新的 tiles 数组调用 setTiles，触发瓦片重载。
   */
  _repaintMapboxVectorTilesSource(map, target) {
    const source = map.getSource(target.sourceId);
    if (!source || !('tiles' in source) || !Array.isArray(source.tiles)) {
      return;
    }
    this._applyMapboxSourceBounds(source, target.bounds);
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
   * L7 瓦片源刷新（栅格 / 矢量）：同一轮内带上 target.bounds 作为 parser.extent 重新 setData 并 reloadAll。
   */
  _refreshL7Tiles(target) {
    const l7Layer = this._getL7Layer(target);
    if (!l7Layer) {
      return;
    }
    const sourceInfo = this.sources[target.sourceId];
    const tileUrl = sourceInfo && sourceInfo.tiles && sourceInfo.tiles[0];
    const source = l7Layer.getSource && l7Layer.getSource();
    if (tileUrl) {
      if (target.bounds && source && source.parser) {
        l7Layer.setData(tileUrl, { parser: { ...source.parser, extent: target.bounds } });
      } else {
        l7Layer.setData(tileUrl);
      }
    }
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
        const source = l7Layer.getSource && l7Layer.getSource();
        if (target.bounds && source && source.parser) {
          l7Layer.setData(featureCollection, { parser: { ...source.parser, extent: target.bounds } });
        } else {
          l7Layer.setData(featureCollection);
        }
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
        this._applyMapboxSourceBounds(source, target.bounds);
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
