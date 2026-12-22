/**
 * 图层自动刷新管理器。
 * 读取 webmap 图层 metadata.refreshInterval（单位：分钟），为设置了该参数的图层建立定时任务：
 * 按 REFRESH_KIND 定义的六类（L7 / Mapbox × 栅格瓦片 / 矢量瓦片 / GeoJSON）分别刷新：
 * - Mapbox 栅格瓦片：清 sourceCache 后 update + triggerRepaint，强制重新请求瓦片；
 * - Mapbox 矢量瓦片：传入新的 tiles 数组调用 setTiles，触发瓦片重载；
 * - L7 瓦片：source 重新 setData(tileUrl) 并 reloadAll；
 * - GeoJSON：复用上图时的请求方法重新取数后 setData；chart 统计专题图是 L7 MarkerLayer，
 *   不在 map.getLayer 上，改用 L7LayerUtil 缓存的 actionLayer 重建 marker；OD 连线图的 L7 source
 *   用的是 FeatureCollection 的 properties 数组 + od parser，刷新时按上图时的形状转换。
 * 某个图层到点时，找出与其同源的全部图层一起刷新——同源不只看 sourceId（sourceId 上图时随机生成），
 * 还按瓦片地址截出的服务地址 + 子图层（source-layer）、结构化数据 id、RestData datasetUrl 判定。
 * 同一份数据生成的基本样式图层 / 动画点 / 3D 柱状图可能分属 mapbox 与 L7、用不同 source，
 * 因此每个渲染图层自身的数据集身份也参与同源判定，避免只按 source 归组时漏掉基本样式图层。
 * 上图时未保存 descriptor 的 GeoJSON source（如已经是 FeatureCollection）按 projectInfo.datas
 * 还原请求参数，保证这类图层也能和同源 L7 图层一起刷新。
 * 同源且相同间隔只建一个定时器，同一数据源的刷新不并发；mapbox 刷新是 source 级别的（每个 source 只执行一次），
 * L7 每个原生图层各刷一次；bounds 与 GeoJSON 要素每轮同源只请求一次。各刷新方法在同一轮内写入
 * source.bounds / L7 parser.extent。来源类型取 projectInfo 的图层项（layerSourceType），
 * 数据集信息取 projectInfo.datas，服务类用瓦片地址请求。地图销毁时清理全部定时器。
 */
import { getLayerBounds, LAYER_SOURCE_TYPE } from './ServiceBoundsUtil';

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

// L7 OD 连线图（含 3D）对应的 webmap 图层类型：上图时把 FeatureCollection 转成 properties 数组 + od parser
const OD_LAYER_TYPES = ['line-curve', 'line-curve-extrusion'];

/**
 * 从瓦片地址提取服务唯一标识（与 MapStudio LayerRefreshConfig.getTileServiceKey 保持一致）：
 * - restjsr：.../restjsr/v1/vectortile/maps/xxx/tiles/{z}/{x}/{y}.mvt，取 /tiles/ 前
 * - restmap 矢量：.../rest/maps/xxx/tileFeature.mvt?...，取 /tileFeature.mvt 前；
 *   restjsr / restmap 的 tilejson 地址 .../tileFeature/vectorstyles.json?... 取 /tileFeature/ 前
 * - restmap 栅格：.../rest/maps/xxx/tileimage.png?...，取 /tileimage. 前
 * - WMTS RESTful：.../wmts100/{layer}/default/{tileMatrixSet}/...，截掉 /default/ 及图层段取服务 endpoint
 * - WMTS / WMS 等 KVP：取问号 ? 前
 */
export function getTileServiceKey(tileUrl) {
  const url = String(tileUrl || '').trim();
  const markers = ['/tiles/', '/tileFeature.mvt', '/tileFeature/', '/tileimage.'];
  for (const marker of markers) {
    const index = url.indexOf(marker);
    if (index >= 0) {
      return url.slice(0, index).replace(/\/+$/, '');
    }
  }
  const defaultIndex = url.indexOf('/default/');
  if (defaultIndex >= 0) {
    const beforeStyle = url.slice(0, defaultIndex);
    return beforeStyle.slice(0, beforeStyle.lastIndexOf('/')).replace(/\/+$/, '');
  }
  const queryIndex = url.indexOf('?');
  return (queryIndex >= 0 ? url.slice(0, queryIndex) : url).replace(/\/+$/, '');
}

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
    // sourceId -> 来源键（数据 id / datasetUrl / 服务地址），start 时启用缓存
    this.sourceKeysCache = {};
    // 每项为 { layerId, sourceId, kind, intervalMs, timer }
    this.entries = [];
    // 数据源键 -> 正在进行的刷新 Promise，避免同源的多个定时器并发取数
    this.activeRefreshes = new Map();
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
    const projectMapStudio = infoLayer.metadata && infoLayer.metadata.MapStudio;
    return {
      layerSourceType: infoLayer.layerSourceType,
      // 目录节点 / 渲染图层 metadata 上均可能带 msDatasetId，任一处取到即可作为数据集身份
      msDatasetId: infoLayer.msDatasetId || infoLayer.relationMsDatasetId || mapStudio.msDatasetId ||
        (projectMapStudio && projectMapStudio.msDatasetId) || layer.msDatasetId,
      // 服务子图层标识：WMS/WMTS 等在 projectInfo（serviceLayerId）上；矢量瓦片渲染图层带 source-layer（二者通常一致）
      serviceLayerId: infoLayer.serviceLayerId || layer['source-layer']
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

  /** 从 projectInfo.datas 中按 msDatasetId 找到数据集所在数据源 */
  _findDataset(msDatasetId) {
    if (!msDatasetId || !Array.isArray(this.datas)) {
      return undefined;
    }
    for (const data of this.datas) {
      const datasets = data && data.datasets;
      if (!Array.isArray(datasets)) {
        continue;
      }
      const dataset = datasets.find((item) => item && item.msDatasetId === msDatasetId);
      if (dataset) {
        return { data, dataset };
      }
    }
    return undefined;
  }

  /** 结构化数据的 iPortal 数据 id：projectInfo.datas 上 datasetId（兼容 id） */
  _getStructDataId(msDatasetId) {
    const found = this._findDataset(msDatasetId);
    return found ? found.dataset.datasetId || found.dataset.id : undefined;
  }

  /**
   * RestData 数据集地址，按 projectInfo.datas 的 data.url + datasetName 规范化为
   * .../rest/data/datasources/{数据源名}/datasets/{数据集名}，路径中不带 name 段。
   * data.url 可能是数据源地址（.../datasources[/name]/{数据源名}），
   * 也可能已是数据集地址（.../datasources[/name]/{数据源名}/datasets[/name]/{数据集名}）。
   * 与 mvt 瓦片 {datasetUrl}/tileFeature.mvt 截出的地址、descriptor 拼法保持一致。
   */
  _getRestDatasetUrlByDatas(msDatasetId) {
    const found = this._findDataset(msDatasetId);
    if (!found || !found.data.url || !found.dataset.datasetName) {
      return undefined;
    }
    const segments = found.data.url.split('/datasources/');
    if (segments.length < 2) {
      return undefined;
    }
    // 去掉 datasources 后路径中的空段与 name 段，首段即数据源名
    const parts = segments[1].split('/').filter((item) => item && item !== 'name');
    if (!parts.length) {
      return undefined;
    }
    const base = segments[0].replace(/\/+$/, '');
    return `${base}/datasources/${parts[0]}/datasets/${found.dataset.datasetName}`;
  }

  /**
   * 由 rest-data descriptor 拼出数据集地址，与上图取数逻辑一致：
   * {url 去掉 featureResults 段}datasources/{dataSourceName}/datasets/{datasetName}
   */
  _getRestDatasetUrl(descriptor) {
    const { url, dataSourceName, datasetName } = descriptor || {};
    if (!url || !dataSourceName || !datasetName) {
      return undefined;
    }
    return `${url.split('featureResults')[0]}datasources/${dataSourceName}/datasets/${datasetName}`;
  }

  /**
   * 计算一个 mapbox source 的全部来源键，按 projectInfo 的 layerSourceType 区分：
   * - Data（结构化数据）：data:{iPortal 数据 id}；
   * - DataService（RestData）：restdata:{数据集地址}；
   * - 其它地图服务（restmap / restjsr / wmts / wms 等）：service:{瓦片地址截出的服务地址}?layer={子图层}，
   *   子图层取 projectInfo.serviceLayerId / 渲染图层 source-layer；取不到时退化为服务地址
   *   （同一 WMS/WMTS 端点下不同子图层各是一个 source，范围不能互相共享）。
   * 数据集身份取不到时用上图 descriptor 兜底；同一数据的 geojson 与 mvt 渲染键一致，能一起刷新。
   */
  _getSourceKeys(sourceId) {
    if (this.sourceKeysCache && this.sourceKeysCache[sourceId]) {
      return this.sourceKeysCache[sourceId];
    }
    const keys = [];
    const push = (key) => {
      if (key && !keys.includes(key)) {
        keys.push(key);
      }
    };
    const info = this.sourceBoundsInfo[sourceId] || {};
    const descriptor = this._getDescriptor(sourceId);

    if (info.layerSourceType === LAYER_SOURCE_TYPE.DATA) {
      // 数据 id 取不到时不能退化成裸的 data: 键，否则会把所有数据集身份缺失的 source 错分为同源
      const dataId = this._getStructDataId(info.msDatasetId) || (descriptor && descriptor.dataId);
      if (dataId) {
        push(`data:${dataId}`);
      }
    } else if (info.layerSourceType === LAYER_SOURCE_TYPE.DATA_SERVICE) {
      const datasetUrl = this._getRestDatasetUrlByDatas(info.msDatasetId) || this._getRestDatasetUrl(descriptor);
      if (datasetUrl) {
        push(`restdata:${datasetUrl}`);
      }
    }

    // 有数据集身份即可，不再叠加瓦片服务键（瓦片地址也是同一 id / datasetUrl 派生的）
    if (!keys.length) {
      if (descriptor && descriptor.type === 'supermap-structured-data' && descriptor.dataId) {
        push(`data:${descriptor.dataId}`);
      } else if (descriptor && descriptor.type === 'supermap-rest-data') {
        const datasetUrl = this._getRestDatasetUrl(descriptor);
        if (datasetUrl) {
          push(`restdata:${datasetUrl}`);
        }
      }
      const source = this.sources[sourceId];
      const tileUrls = [];
      if (source && Array.isArray(source.tiles)) {
        source.tiles.forEach((item) => {
          if (typeof item === 'string') {
            tileUrls.push(item);
          }
        });
      }
      if (source && typeof source.url === 'string') {
        tileUrls.push(source.url);
      }
      const sourceLayer = info.serviceLayerId;
      tileUrls.forEach((tileUrl) => {
        const address = getTileServiceKey(tileUrl);
        // 服务地址截掉了 query（WMS LAYERS / WMTS layer 参数）和 RESTful 路径中的图层段，用 source-layer 补回子图层身份
        push(sourceLayer ? `service:${address}?layer=${sourceLayer}` : `service:${address}`);
      });
    }

    if (this.sourceKeysCache) {
      this.sourceKeysCache[sourceId] = keys;
    }
    return keys;
  }

  /** 两个 source 是否同源：id 相同，或来源键（数据 id / datasetUrl / 服务地址+子图层）有交集 */
  _isSameSource(sourceId, otherSourceId) {
    if (sourceId === otherSourceId) {
      return true;
    }
    const keys = this._getSourceKeys(sourceId);
    if (!keys.length) {
      return false;
    }
    return keys.some((key) => this._getSourceKeys(otherSourceId).includes(key));
  }

  /**
   * 刷新目标与另一个渲染图层是否同源：除 source 身份外，再按图层自身的数据集身份判定。
   * 一份数据生成的基本样式 / 动画点 / 3D 柱状图可能各自使用不同 source（瓦片与要素、mapbox 与 L7），
   * 仅按 source 归组会漏掉其中一类；按数据集身份可直接把它们关联起来，且与图层顺序无关。
   */
  _isRelatedLayer(target, layer) {
    if (!layer || !layer.source) {
      return false;
    }
    if (this._isSameSource(target.sourceId, layer.source)) {
      return true;
    }
    const targetLayer = this.layers.find((item) => item && item.id === target.layerId) ||
      this.layers.find((item) => item && item.source === target.sourceId);
    if (!targetLayer) {
      return false;
    }
    const keys = this._getLayerDataKeys(targetLayer);
    return keys.length > 0 && keys.some((key) => this._getLayerDataKeys(layer).includes(key));
  }

  /**
   * 按 source 收集来源信息（layerSourceType / msDatasetId / serviceLayerId）。
   * 同一 source 的任一图层携带即可——配了刷新间隔的图层本身可能没有这些信息，
   * 但同 source 的其它图层（含未配间隔的）可能有。逐字段合并而不是「首个图层胜出」，
   * 否则首个图层只有来源类型、缺少数据集 id 时，后一个图层的数据集身份会被丢弃，
   * 同源判定会随图层列表顺序（删除图层后顺序变化）而改变。
   */
  _collectSourceBoundsInfo() {
    this.sourceBoundsInfo = {};
    this.layers.forEach((layer) => {
      const sourceId = layer && layer.source;
      if (!sourceId) {
        return;
      }
      const current = this.sourceBoundsInfo[sourceId] || {};
      const { layerSourceType, msDatasetId, serviceLayerId } = this._getSourceInfo(layer);
      this.sourceBoundsInfo[sourceId] = {
        layerSourceType: current.layerSourceType || layerSourceType,
        msDatasetId: current.msDatasetId || msDatasetId,
        serviceLayerId: current.serviceLayerId || serviceLayerId
      };
    });
  }

  /** 取 source 的来源信息；管理器尚未 start 时也能按图层现算 */
  _getSourceInfoForSource(sourceId) {
    if (this.sourceBoundsInfo[sourceId]) {
      return this.sourceBoundsInfo[sourceId];
    }
    const layer = this.layers.find((item) => item && item.source === sourceId);
    return layer ? this._getSourceInfo(layer) : undefined;
  }

  /** 单个渲染图层自身的数据集身份，跨 source 判定同源时使用 */
  _getLayerDataKeys(layer) {
    if (!layer) {
      return [];
    }
    const info = this._getSourceInfo(layer);
    if (info.layerSourceType === LAYER_SOURCE_TYPE.DATA) {
      const dataId = this._getStructDataId(info.msDatasetId);
      return dataId ? [`data:${dataId}`] : [];
    }
    if (info.layerSourceType === LAYER_SOURCE_TYPE.DATA_SERVICE) {
      const datasetUrl = this._getRestDatasetUrlByDatas(info.msDatasetId);
      return datasetUrl ? [`restdata:${datasetUrl}`] : [];
    }
    return [];
  }

  /**
   * 上图时未保存的 GeoJSON descriptor 还原：mapbox 基本样式图层可能已经是 FeatureCollection，
   * WebMapV3 只保存了 source.data 不是 FeatureCollection 的原始 descriptor；同源 L7 图层带着
   * descriptor 时，仍需要按 projectInfo.datas 为这个图层还原请求参数，否则它会成为唯一不刷新的图层。
   */
  _getDescriptor(sourceId) {
    const saved = this.descriptors && this.descriptors[sourceId];
    if (saved) {
      return saved;
    }
    const info = this._getSourceInfoForSource(sourceId);
    if (!info || !info.msDatasetId) {
      return undefined;
    }
    const found = this._findDataset(info.msDatasetId);
    if (!found) {
      return undefined;
    }
    const { data, dataset } = found;
    if (info.layerSourceType === LAYER_SOURCE_TYPE.DATA) {
      const dataId = dataset.datasetId || dataset.id;
      return dataId ? { type: 'supermap-structured-data', dataId } : undefined;
    }
    if (info.layerSourceType === LAYER_SOURCE_TYPE.DATA_SERVICE) {
      const segments = String(data.url || '').split('/datasources/');
      const dataSourceName = dataset.dataSourceName || (segments[1] || '').split('/').find((item) => item && item !== 'name');
      const datasetName = dataset.datasetName;
      if (!segments[0] || !dataSourceName || !datasetName) {
        return undefined;
      }
      return {
        type: 'supermap-rest-data',
        url: `${segments[0].replace(/\/+$/, '')}/featureResults.geojson?returnContent=true&fromIndex=0&maxFeatures=2147483647`,
        dataSourceName,
        datasetName,
        // projectInfo.datas 的凭证字段是 withCredential；descriptor 侧对应字段名为 credential，
        // 传给 getRestDataGeojsonByWebMap 时用 addCredentialToUrl 拼到 url 上
        credential: data.withCredential
      };
    }
    return undefined;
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
      // GeoJSON 要素源必须能还原上图时的 descriptor 才能重新请求；内联数据无需刷新
      if (GEOJSON_REFRESH_KINDS.includes(kind) && !this._getDescriptor(sourceId)) {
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
    this.sourceKeysCache = {};
    this.activeRefreshes = new Map();
    this._collectSourceBoundsInfo();
    const scheduled = new Set();
    this._collectTargets().forEach((target) => {
      const groupKey = this._getSourceGroupKey(target.sourceId, target.layerId);
      const refreshKey = `${target.intervalMs}|${groupKey}`;
      // 同一数据集/服务下的多个渲染图层配了相同间隔时，共用一个定时器；
      // _refresh 会按同源关系刷新该数据源的全部图层，不需要每个图层各建一个定时器。
      if (scheduled.has(refreshKey)) {
        return;
      }
      scheduled.add(refreshKey);
      target.groupKey = groupKey;
      target.timer = setInterval(() => {
        if (!this.destroyed) {
          this._refreshOnce(target);
        }
      }, target.intervalMs);
      this.entries.push(target);
    });
  }

  stop() {
    this.entries.forEach((entry) => clearInterval(entry.timer));
    this.entries = [];
    this.activeRefreshes = new Map();
  }

  destroy() {
    this.destroyed = true;
    this.stop();
  }

  /**
   * 使用调用方提供的 bounds 更新指定 source，复用自动刷新的分派与重载逻辑。
   * 只刷新该 sourceId 对应的图层，不扩展到其它同源 source，也不请求服务端范围。
   */
  async updateSource(sourceId, bounds) {
    const source = this.sources[sourceId];
    if (this.destroyed || !this.map || !source) {
      return;
    }
    const cycle = { bounds: new Map(), features: new Map(), dispatched: new Set() };
    const layers = this.layers.filter((layer) => layer && layer.source === sourceId);
    // 没有渲染图层时仍允许刷新地图上的原生 source。
    if (!layers.length) {
      layers.push({ source: sourceId });
    }
    await Promise.all(layers.map((layer) => this._dispatchRefresh({
      sourceId,
      layerId: layer.id,
      kind: this._getRefreshKind(source, layer),
      bounds
    }, cycle)));
  }

  /**
   * 同源分组键：与 bounds 缓存一致，优先取数据 id / datasetUrl / 服务+子图层键，
   * 让同一来源的多个 sourceId 共用一个定时器；取不到身份时退化为 sourceId。
   * 同一数据的不同 source 若 source 身份解析失败，仍用图层自身的数据集身份合并定时器。
   */
  _getSourceGroupKey(sourceId, layerId) {
    const sourceKey = (this._getSourceKeys(sourceId) || [])[0];
    if (sourceKey) {
      return sourceKey;
    }
    const layer = this.layers.find((item) => item && item.id === layerId) ||
      this.layers.find((item) => item && item.source === sourceId);
    const dataKey = (this._getLayerDataKeys(layer) || [])[0];
    return dataKey || `source:${sourceId}`;
  }

  /**
   * 同一数据源同时只允许一轮刷新在途，避免多定时器或不同间隔在同一时刻重复取数。
   * 后来到点的定时器直接复用已有的 Promise，不额外发请求。
   */
  _refreshOnce(target) {
    const groupKey = target.groupKey || this._getSourceGroupKey(target.sourceId);
    const active = this.activeRefreshes.get(groupKey);
    if (active) {
      return active;
    }
    const promise = Promise.resolve(this._refresh(target))
      .catch((error) => console.error('refresh layer failed', target.layerId, error))
      .then(() => {
        if (this.activeRefreshes.get(groupKey) === promise) {
          this.activeRefreshes.delete(groupKey);
        }
      });
    this.activeRefreshes.set(groupKey, promise);
    return promise;
  }

  /**
   * 数据集身份键（data: / restdata:）：同一数据集的 geojson / mvt 等不同 source 范围一致，可跨 source 共享。
   */
  _getIdentityKey(sourceId) {
    return (this._getSourceKeys(sourceId) || []).find(
      (key) => key.indexOf('data:') === 0 || key.indexOf('restdata:') === 0
    );
  }

  /**
   * 一轮内按来源键取 bounds 并缓存：同源（同一数据集，或同一服务的同一子图层）的不同 source
   * 只请求一次。服务键带 source-layer 后缀，同一 WMS/WMTS 端点下不同子图层不会互相共享。
   */
  _getBoundsForSource(sourceId, cycle) {
    const cacheKey = (this._getSourceKeys(sourceId) || [])[0] || `source:${sourceId}`;
    let promise = cycle.bounds.get(cacheKey);
    if (!promise) {
      promise = Promise.resolve(this._getRefreshBounds(sourceId));
      cycle.bounds.set(cacheKey, promise);
    }
    return promise;
  }

  /**
   * 刷新入口：找出与 target 同源（sourceId 相同，或瓦片地址 / 数据 id / datasetUrl 相同）的全部图层，
   * 逐个按其渲染引擎与 source.type 刷新。bounds 与要素一轮内同源只请求一次；
   * mapbox 每个 source 只刷一次，L7 按原生图层各刷一次。
   */
  async _refresh(target) {
    const cycle = { bounds: new Map(), features: new Map(), dispatched: new Set() };
    try {
      const relatedLayers = this.layers.filter((layer) => this._isRelatedLayer(target, layer));
      if (!relatedLayers.length) {
        // 图层列表里找不到同源图层时（理论上不会；也兼容直接调用 _refresh 的场景）
        target.bounds = await this._getBoundsForSource(target.sourceId, cycle);
        this._dispatchRefresh(target, cycle);
        return;
      }
      for (const layer of relatedLayers) {
        const sourceId = layer.source;
        const kind = this._getRefreshKind(this.sources[sourceId], layer);
        if (!kind) {
          continue;
        }
        const bounds = await this._getBoundsForSource(sourceId, cycle);
        this._dispatchRefresh({ sourceId, layerId: layer.id, kind, bounds }, cycle);
      }
    } catch (error) {
      console.error('refresh layer failed', target.layerId, error);
    }
  }

  /**
   * 按刷新类型执行一次刷新，并在一轮内去重：
   * mapbox 任务按 sourceId 只执行一次（同源的不同 source 各自刷一次）；L7 任务按原生图层 id 只执行一次。
   */
  _dispatchRefresh(target, cycle) {
    const markOnce = (key) => {
      if (cycle.dispatched.has(key)) {
        return false;
      }
      cycle.dispatched.add(key);
      return true;
    };
    switch (target.kind) {
      case REFRESH_KIND.L7_RASTER_TILES:
      case REFRESH_KIND.L7_VECTOR_TILES:
        if (markOnce(`l7-tiles:${target.layerId}`)) {
          return this._refreshL7Tiles(target);
        }
        break;
      case REFRESH_KIND.MAPBOX_RASTER_TILES:
        if (markOnce(`${REFRESH_KIND.MAPBOX_RASTER_TILES}:${target.sourceId}`)) {
          return this._repaintMapboxRasterTilesSource(this.map, target);
        }
        break;
      case REFRESH_KIND.MAPBOX_VECTOR_TILES:
        if (markOnce(`${REFRESH_KIND.MAPBOX_VECTOR_TILES}:${target.sourceId}`)) {
          return this._repaintMapboxVectorTilesSource(this.map, target);
        }
        break;
      case REFRESH_KIND.L7_GEOJSON:
        if (markOnce(`l7-geojson:${target.layerId}`)) {
          return this._refreshL7GeoJSON(target, cycle);
        }
        break;
      case REFRESH_KIND.MAPBOX_GEOJSON:
        if (markOnce(`${REFRESH_KIND.MAPBOX_GEOJSON}:${target.sourceId}`)) {
          return this._refreshMapboxGeoJSON(target, cycle);
        }
        break;
      default:
        break;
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
   * 重绘 mapbox 矢量瓦片 source。
   * 同一份数据生成的动画点 / 3D 柱状图是 L7 图层，基本样式是 mapbox 原生图层，三者共用同一个 source。
   * 关键：WebMap/增强版 mapbox 下 map.getSource(id) 可能返回不带 tiles / setTiles 的普通对象，真正的
   * VectorTileSource 在 style.sourceCaches[id]._source 上；旧逻辑只检查 map.getSource 的 tiles，
   * 导致基本样式图层的刷新被静默跳过，只有 L7 图层在更新。这里优先取 sourceCache 里的真实 source，
   * 显式 setTiles 让瓦片重新请求，再清 sourceCache、update + triggerRepaint 保证基本样式图层一并重绘。
   */
  _repaintMapboxVectorTilesSource(map, target) {
    const sourceCache = map.style && map.style.sourceCaches && map.style.sourceCaches[target.sourceId];
    const cachedSource = sourceCache && sourceCache._source;
    const publicSource = map.getSource && map.getSource(target.sourceId);
    // 优先用 sourceCache 中的真实 VectorTileSource：publicSource 可能只是不带 setTiles 的普通对象
    const source = cachedSource && typeof cachedSource.setTiles === 'function' ? cachedSource : publicSource;
    const sourceConfig = this.sources[target.sourceId];
    const tileUrls = source && Array.isArray(source.tiles) && source.tiles.length
      ? source.tiles
      : sourceConfig && Array.isArray(sourceConfig.tiles) ? sourceConfig.tiles : undefined;
    if (!source || !tileUrls || !tileUrls.length) {
      console.warn('refresh vector source skipped: no tile urls', target.sourceId);
      return;
    }
    this._applyMapboxSourceBounds(source, target.bounds);
    if (typeof source.setTiles === 'function') {
      // setTiles 内部会清 sourceCache 并重新请求瓦片
      source.setTiles([...tileUrls]);
    }
    if (sourceCache && typeof sourceCache.clearTiles === 'function') {
      sourceCache.clearTiles();
    }
    if (sourceCache && typeof sourceCache.update === 'function') {
      sourceCache.update(map.transform);
    }
    if (typeof map.triggerRepaint === 'function') {
      map.triggerRepaint();
    }
  }

  /**
   * 获取图层对应的 @antv/L7 原生图层实例。
   * mapboxgl.Map.getLayer 对 L7 叠加图层返回 L7LayerBase.getLayer() 组装的信息对象，原生实例在 l7layer 字段；
   * 少数场景直接返回带 getL7Layer 的包装层，两种都要兼容，否则 L7 瓦片不 reload、GeoJSON 不会重新请求 features。
   */
  _getL7Layer(target) {
    const mapLayer = this.map.getLayer && this.map.getLayer(target.layerId);
    if (!mapLayer) {
      return undefined;
    }
    if (typeof mapLayer.getL7Layer === 'function') {
      return mapLayer.getL7Layer();
    }
    return mapLayer.l7layer || undefined;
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
    const source = l7Layer.getSource && l7Layer.getSource();
    const tileUrl = (sourceInfo && sourceInfo.tiles && sourceInfo.tiles[0]) ||
      (source && typeof source.data === 'string' ? source.data : undefined);
    if (tileUrl) {
      if (target.bounds && source && source.parser) {
        l7Layer.setData(tileUrl, { parser: { ...source.parser, extent: target.bounds } });
      } else {
        l7Layer.setData(tileUrl);
      }
    }
    // setData 可能重建 L7 source/tileset，reload 必须取最新的实例，否则瓦片请求不会发出
    const nextSource = l7Layer.getSource && l7Layer.getSource();
    const tileset = (nextSource && nextSource.tileset) || (source && source.tileset);
    if (tileset && typeof tileset.reloadAll === 'function') {
      tileset.reloadAll();
    }
  }

  /**
   * 同一轮内同一数据集的 GeoJSON 要素只请求一次：同源的不同 source 条目、mapbox 与多个 L7 图层
   * 共用同一个 Promise（优先按数据 id / datasetUrl 缓存）。
   * 请求走 WebMapV3 上图时相同的出口 l7LayerUtil.getFeaturesByWebMap，
   * 结构化数据复用 getStructuredDataGeojsonByWebMap（items.json），RestData 复用 getRestDataGeojsonByWebMap（featureResults）。
   * 不传 cycle（单个 handler 被直接调用）时行为与原来一致，每次都重新请求。
   */
  _fetchFeatures(sourceId, descriptor, cycle) {
    const dataDescriptor = descriptor || this._getDescriptor(sourceId);
    const cacheKey = this._getIdentityKey(sourceId) || `geojson:${sourceId}`;
    let promise = cycle && cycle.features.get(cacheKey);
    if (!promise) {
      promise = Promise.resolve(this.l7LayerUtil.getFeaturesByWebMap(dataDescriptor, this._featureOptions()));
      if (cycle) {
        cycle.features.set(cacheKey, promise);
      }
    }
    return promise;
  }

  /**
   * 是否为 L7 OD 连线图：优先按 webmap 图层类型判定，也兼容从原生 source 的 od parser（x1/y1）判定。
   */
  _isODLayer(layerId, source) {
    const webmapLayer = this.layers.find((item) => item && item.id === layerId);
    if (webmapLayer && OD_LAYER_TYPES.includes(webmapLayer.type)) {
      return true;
    }
    const parser = source && source.parser;
    return !!(parser && parser.x1 && parser.y1);
  }

  /**
   * OD 图层上图时 L7 LineLayer 的数据是 FeatureCollection 的 properties 数组，
   * 刷新时保持同样的形状；其它 GeoJSON 图层仍直接使用 FeatureCollection。
   */
  _getL7GeoJSONData(featureCollection, isOD) {
    if (!isOD || !featureCollection || !Array.isArray(featureCollection.features)) {
      return featureCollection;
    }
    return featureCollection.features.map((feature) => feature && feature.properties);
  }

  /**
   * L7 GeoJSON 源刷新：复用上图时的请求方法重新取数后 setData。
   * chart 统计专题图走 L7 MarkerLayer，map.getLayer 取不到实例，改由 L7LayerUtil 重建 marker。
   * OD 连线图按上图时的形状写入 properties 数组，并保留 od parser 与聚合 transforms。
   */
  async _refreshL7GeoJSON(target, cycle) {
    const l7Layer = this._getL7Layer(target);
    // chart(bar/line/pie) 不通过 map.addLayer 上图，原生图层缓存在 L7LayerUtil 的 sceneChartLayers 中
    const chartLayer = !l7Layer && this.l7LayerUtil && this.l7LayerUtil.getSceneChartLayer &&
      this.l7LayerUtil.getSceneChartLayer(target.layerId);
    if (!l7Layer && !chartLayer) {
      return;
    }
    const descriptor = this._getDescriptor(target.sourceId);
    if (!descriptor || !this.l7LayerUtil || !this.l7LayerUtil.getFeaturesByWebMap) {
      return;
    }
    try {
      const featureCollection = await this._fetchFeatures(target.sourceId, descriptor, cycle);
      if (featureCollection) {
        if (l7Layer) {
          const source = l7Layer.getSource && l7Layer.getSource();
          const isOD = this._isODLayer(target.layerId, source);
          const data = this._getL7GeoJSONData(featureCollection, isOD);
          if (isOD) {
            // 上图时是 l7Layer.source(properties, { parser, transforms })，刷新保持同样的 source 配置
            const sourceOptions = {};
            if (source && source.parser) {
              sourceOptions.parser = source.parser;
            }
            if (source && source.transforms) {
              sourceOptions.transforms = source.transforms;
            }
            l7Layer.setData(data, sourceOptions);
          } else if (target.bounds && source && source.parser) {
            l7Layer.setData(data, { parser: { ...source.parser, extent: target.bounds } });
          } else {
            l7Layer.setData(data);
          }
        } else if (this.l7LayerUtil.refreshChartMarkerLayer) {
          await this.l7LayerUtil.refreshChartMarkerLayer({
            map: this.map,
            layerId: target.layerId,
            data: featureCollection
          });
        }
      }
    } catch (error) {
      console.error('refresh l7 layer failed', target.layerId, error);
    }
  }

  /**
   * Mapbox GeoJSON 源刷新：复用上图时的请求方法重新取数后写回 source。
   */
  async _refreshMapboxGeoJSON(target, cycle) {
    const descriptor = this._getDescriptor(target.sourceId);
    if (!descriptor || !this.l7LayerUtil || !this.l7LayerUtil.getFeaturesByWebMap) {
      return;
    }
    try {
      const featureCollection = await this._fetchFeatures(target.sourceId, descriptor, cycle);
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
