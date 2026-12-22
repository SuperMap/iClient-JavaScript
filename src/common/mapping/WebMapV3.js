/* Copyright© 2000 - 2021 SuperMap Software Co.Ltd. All rights reserved.
 * This program are made available under the terms of the Apache License, Version 2.0
 * which accompanies this distribution and is available at http://www.apache.org/licenses/LICENSE-2.0.html.*/
import { FetchRequest } from '../util/FetchRequest';
import { getLayerCatalogRenderLayers, getLayerInfosFromCatalogs, getMainLayerFromCatalog, isSameRasterLayer, mergeFeatures, transformUrl, flipImageVertically, isMapVersionGreaterThan } from './utils/util';
import { SourceListModelV3 } from './utils/SourceListModelV3';
import { LayerRefreshManager } from './utils/LayerRefreshManager';
import cloneDeep from 'lodash.clonedeep';

const LEGEND_RENDER_TYPE = {
  TEXT: 'TEXT',
  POINT: 'POINT',
  LINE: 'LINE',
  FILL: 'FILL',
  FILLEXTRUSION: 'FILLEXTRUSION',
  ANIMATEPOINT: 'ANIMATEPOINT',
  ANIMATELINE: 'ANIMATELINE',
  RADARPOINT: 'RADARPOINT',
  BUILTINSYMBOL: 'BUILTINSYMBOL'
};

const LEGEND_SHAPE_TYPE = {
  TEXT: 'TEXT',
  POINT: 'POINT',
  LINE: 'LINE',
  RECTANGLE: 'RECTANGLE',
  ANIMATEPOINT: 'ANIMATEPOINT',
  ANIMATELINE: 'ANIMATELINE',
  RADARPOINT: 'RADARPOINT',
  HEXAGON: 'HEXAGON',
  TRIANGLE: 'TRIANGLE',
  LINEGRADIENT: 'LINEGRADIENT'
};

const LEGEND_CSS_STATE_KEY = {
  fontSize: 'size',
  backgroundColor: 'color'
};

// 轮廓相关的图例样式属性：这些属性被数据驱动时，面的图例仍然需要单独展示
const LEGEND_OUTLINE_KEYS = ['outlineColor', 'outlineWidth', 'outlineOpacity', 'outlineSymbolsContent'];

const LEGEND_CSS_DEFAULT = {
  [LEGEND_RENDER_TYPE.TEXT]: {
    textSize: '16px',
    textColor: '#FFFFFF',
    textOpacity: 1,
    textHaloColor: '#242424',
    textHaloBlur: 1,
    textHaloWidth: 1,
    textFont: 'Microsoft YaHei'
  },
  [LEGEND_RENDER_TYPE.POINT]: {
    fontSize: '8px',
    color: '#FFFFFF',
    opacity: 1
  },
  [LEGEND_RENDER_TYPE.BUILTINSYMBOL]: {
    fontSize: '12px',
    color: '#FFFFFF',
    opacity: 1
  },
  [LEGEND_RENDER_TYPE.LINE]: {
    width: 20,
    height: 8,
    backgroundColor: '#FFFFFF',
    opacity: 1
  },
  [LEGEND_RENDER_TYPE.FILL]: {
    width: '20px',
    height: '20px',
    opacity: 1,
    backgroundColor: '#FFFFFF',
    marginLeft: '1px',
    outlineStyle: 'none',
    outlineColor: '#FFFFFF',
    outlineWidth: '0.5px',
    outlineOpacity: 1
  },
  [LEGEND_RENDER_TYPE.FILLEXTRUSION]: {
    width: '20px',
    height: '20px',
    opacity: 1,
    backgroundColor: '#FFFFFF'
  },
  [LEGEND_RENDER_TYPE.ANIMATEPOINT]: {
    size: 30, // UI 上显示直径
    color: '#EE4D5A',
    opacity: 0.9,
    speed: 1,
    rings: 3
  },
  [LEGEND_RENDER_TYPE.ANIMATELINE]: {
    width: 20,
    height: 8,
    backgroundColor: '#FFFFFF',
    opacity: 1
  },
  [LEGEND_RENDER_TYPE.RADARPOINT]: {
    size: 60, // UI 上显示直径
    color: '#EE4D5A',
    opacity: 0.9,
    speed: 3
  }
};
const LegendTextDataDrivenStyleKey = [
  'textSize',
  'textColor',
  'textOpacity',
  'textHaloColor'
];

const LEGEND_STYLE_KEYS = {
  [LEGEND_RENDER_TYPE.TEXT]: [...LegendTextDataDrivenStyleKey, 'symbolsContent', 'textField', 'textFont', 'textHaloBlur', 'textHaloWidth'],
  [LEGEND_RENDER_TYPE.POINT]: ['symbolsContent', 'size', 'color', 'opacity'],
  [LEGEND_RENDER_TYPE.BUILTINSYMBOL]: ['symbolsContent', 'size', 'color', 'opacity'],
  [LEGEND_RENDER_TYPE.LINE]: ['width', 'color', 'opacity', 'lineDasharray', 'symbolsContent'],
  [LEGEND_RENDER_TYPE.FILL]: ['color', 'opacity', 'antialias', 'outline', 'outlineColor', 'outlineWidth', 'outlineOpacity', 'outlineSymbolsContent', 'symbolsContent'],
  [LEGEND_RENDER_TYPE.FILLEXTRUSION]: ['color', 'opacity', 'symbolsContent'],
  [LEGEND_RENDER_TYPE.ANIMATEPOINT]: ['color', 'opacity', 'size', 'speed', 'rings'],
  [LEGEND_RENDER_TYPE.ANIMATELINE]: ['color', 'opacity', 'width', 'textureBlend', 'symbolsContent', 'iconStep'],
  [LEGEND_RENDER_TYPE.RADARPOINT]: ['color', 'opacity', 'size', 'speed']
};

const LEGEND_SYMBOL_DEFAULT = {
  [LEGEND_RENDER_TYPE.POINT]: 'circle',
  [LEGEND_RENDER_TYPE.BUILTINSYMBOL]: 'circle',
  [LEGEND_RENDER_TYPE.FILL]: 'polygon-0',
  [LEGEND_RENDER_TYPE.FILLEXTRUSION]: 'polygon-0'
};

const LegendType = {
  LINEAR: 'LINEAR',
  UNIQUE: 'UNIQUE',
  RANGE: 'RANGE',
  CUSTOM: 'CUSTOM'
};

const SymbolType = {
  line: 'line',
  point: 'point',
  polygon: 'polygon'
};

const MAP_LAYER_TYPE_2_SYMBOL_TYPE = {
  circle: 'point',
  line: 'line',
  symbol: 'point',
  // 聚合点图层渲染为 symbol，符号是图标而不是颜色
  'point-cluster': 'point',
  pointCluster: 'point',
  point: 'point',
  'point-3d': 'point',
  column: 'point',
  fill: 'polygon',
  'fill-extrusion': 'polygon',
  heatmap: 'point',
  // background: 'background',//无此符号类型
  // L7
  radar: 'point',
  'point-extrusion': 'point',
  'heatmap-extrusion': 'point',
  'line-extrusion': 'line',
  'line-curve': 'line',
  'line-curve-extrusion': 'line'
};

const LEGEND_LINE_WIDTH = 100;
const LEGEND_LINE_IMAGE_HEIGHT = 10;
const LEGEND_LINE_DEFAULT_WIDTH = 2;
const LINE_WIDTH_KEY = 'line-width';

export const LEGEND_STYLE_TYPES = {
  IMAGE: 'image',
  STYLE: 'style'
};

export { isMapVersionGreaterThan, flipImageVertically };

/**
 * 按地图版本创建 Sprite 加载处理函数，供 WebMap 和外部 WebApp 共用。
 * @param {string} mapVersion 地图版本号。
 * @returns {Function|undefined} 旧版地图返回线符号处理函数，新版地图不需要额外处理。
 */
export function createSpriteLoadHandler(mapVersion) {
  // 3.3.7 及以前的地图线符号需要垂直翻转；新版本由地图数据自身保证方向。
  if (isMapVersionGreaterThan(mapVersion, '3.3.7')) {
    return;
  }
  return (id, imageData, width, height) => {
    // 翻转所有 line- 开头的图案
    if (id && id.startsWith('line-')) {
      return flipImageVertically(imageData, width, height);
    }

    return null;
  };
}

export function createWebMapV3Extending(SuperClass, { MapManager, mapRepo, crsManager, l7LayerUtil, webMapService }) {
  return class WebMapV3 extends SuperClass {
    constructor(mapId, options, mapOptions = {}) {
    super();
    this.mapId = mapId;
    this.options = options;
    this.mapOptions = mapOptions;
    this._mapResourceInfo = {};
    this._relatedInfo = options.relatedInfo || {};
    this._sprite = '';
    this._spriteDatas = {};
    this._appendLayers = false;
    this._baseProjection = '';
    this._layerRefreshManager = null;
  }

  initializeMap(mapInfo, map) {
    this._mapInfo = mapInfo;
    this._baseProjection = this._registerMapCRS(mapInfo);
    if (map) {
      this.map = map;
      if (!crsManager.isSameProjection(this.map, this._baseProjection)) {
        this.fire('projectionnotmatch');
        return;
      }
      this._appendLayers = true;
       // 处理图层管理添加 sprite
       const sprite = this._mapInfo.sprite;
       if (sprite) {
         this._sprite = sprite;
         this.map.addStyle({
          sprite
         });
       }
      if (this.map.addLocalIdeographFontFamily) {
        const fontFamilys = this._getLabelFontFamily(mapInfo);
        this.map.addLocalIdeographFontFamily(fontFamilys);
      }
      this._initLayers();
      return;
    }
    this._createMap();
  }

  cleanLayers(layers) {
    super.cleanLayers(layers);
    const l7MarkerLayers = l7LayerUtil.getL7MarkerLayers();
    for (const layerId in l7MarkerLayers) {
      l7LayerUtil.removeL7MarkerLayer(layerId, this.map.$l7scene);
    }
  }

  clean(removeMap = true) {
    if (this._layerRefreshManager) {
      this._layerRefreshManager.destroy();
      this._layerRefreshManager = null;
    }
    if (this.map) {
      if (this._sourceListModel) {
        this._sourceListModel.destroy();
        this._sourceListModel = null;
      }
      if (removeMap) {
        const scene = this.map.$l7scene;
        scene && scene.removeAllLayer();
        this.map.remove();
      }
      this.map = null;
      this._legendList = [];
      this._mapResourceInfo = {};
      this._sprite = '';
      this._spriteDatas = {};
      this.mapOptions = {};
      this.options = {};
    }
  }

  async copyLayer(id, layerInfo = {}) {
    const matchLayer = this._mapInfo.layers.find(layer => layer.id === id);
    if (!matchLayer || this._getLayerOnMap(layerInfo.id)) {
      return;
    }
    const copyLayerId = layerInfo.id || `${matchLayer.id}_copy`;
    const copyLayer = { ...matchLayer, ...layerInfo, id: copyLayerId };
    if (l7LayerUtil.isL7Layer(copyLayer)) {
      const layers = [copyLayer];
      const params = this._getAddL7LayersParams(layers, this._mapInfo.sources, layers);
      await l7LayerUtil.addL7Layers(params);
    } else {
      if (typeof copyLayer.source === 'object') {
        this.map.addSource(copyLayer.id, copyLayer.source);
        copyLayer.source = copyLayer.id;
      }
      this.map.addLayer(copyLayer);
    }
    return copyLayer;
  }

  updateOverlayLayer(layerInfo, features, mergeByField) {
    if (layerInfo.renderSource.type === 'geojson') {
      const sourceId = layerInfo.renderSource.id;
      features = mergeFeatures({ sourceId, features, mergeByField, map: this.map });
      const featureCollection = {
        type: 'FeatureCollection',
        features
      };
      this.map.getSource(sourceId).setData(featureCollection);
    }
  }

  updateSource(sourceId, bounds) {
    return this._layerRefreshManager && this._layerRefreshManager.updateSource(sourceId, bounds);
  }

  /**
   * @private
   * @function WebMapV3.prototype._createMap
   * @description 创建地图。
   */
  _createMap() {
    let {
      name = '',
      center = new mapRepo.LngLat(0, 0),
      zoom = 0,
      bearing = 0,
      pitch = 0,
      minzoom,
      maxzoom,
      sprite = ''
    } = this._mapInfo;
    center = this.mapOptions.center || center;
    zoom = this.mapOptions.zoom || zoom;
    bearing = this.mapOptions.bearing || bearing;
    pitch = this.mapOptions.pitch || pitch;
    const fontFamilys = this._getLabelFontFamily();
    // 初始化 map
    const mapOptions = {
      ...this.mapOptions,
      // 统一线图案方向，避免 Mapbox GL 默认方向与 WebMap 符号方向约定不一致；旧版资源翻转由 _getSpriteLoad 按地图版本处理。
      linePatternOrientation: 'west-to-east',
      onSpriteLoad: this._getSpriteLoad(),
      transformRequest: this._getTransformRequest(),
      container: this.options.target,
      crs: this._baseProjection,
      center,
      zoom,
      style: {
        sprite,
        name,
        version: 8,
        sources: {},
        layers: []
      },
      minZoom: minzoom,
      maxZoom: maxzoom,
      bearing,
      pitch,
      localIdeographFontFamily: fontFamilys || ''
    };
    this.map = new MapManager(mapOptions);
    this._sprite = sprite;
    this.fire('mapinitialized', { map: this.map });
    this.map.on('load', () => {
      this._initLayers();
    });
  }

  _getSpriteLoad() {
    return createSpriteLoadHandler(this._mapInfo && this._mapInfo.version);
  }

  _getTransformRequest() {
    if (this.mapOptions.transformRequest) {
      return this.mapOptions.transformRequest;
    }
    return (url, resourceType) => {
      const withCredentials = this.options.iportalServiceProxyUrlPrefix && url.indexOf(this.options.iportalServiceProxyUrlPrefix) >= 0 ? 'include' : undefined;
      if (resourceType === 'Tile' || resourceType === 'Image') {
        return {
          url: url,
          credentials: withCredentials,
          ...(this.options.tileTransformRequest && this.options.tileTransformRequest(url))
        };
      }
      return { url, credentials: withCredentials};
    }
  }

  _registerMapCRS(mapInfo) {
    const { crs } = mapInfo;
    let epsgCode = crs;
    if (typeof crs === 'object') {
      crsManager.registerCRS(crs);
      epsgCode = crs.name;
    }
    return epsgCode;
  }
  _getFieldCaption(msDatasetId) {
    const { datas = [] } = this._mapResourceInfo;
    let fieldCaptions = null;
    datas.forEach(data => {
      if (data.datasets) {
        const index = data.datasets.findIndex(dataset => dataset.msDatasetId === msDatasetId);
        if (index !== -1) {
          fieldCaptions = data.datasets[index].fieldsCaptions;
        }
      }
    });
    return fieldCaptions;
  }
  _getPopupInfoContent(data, msDatasetId) {
    const popupInfo = cloneDeep(data);
    const fieldCaptions = this._getFieldCaption(msDatasetId);
    if (fieldCaptions) {
      popupInfo.elements = popupInfo.elements ? popupInfo.elements.map(item => {
        if (item.type === 'FIELD') {
          item.fieldCaption = fieldCaptions[item.fieldName] || item.fieldName;
        }
        return item;
      }) : [];
    }
    return popupInfo;
  }
  _getPopupInfoByCatalog(catalog, res = []) {
    const { catalogType, children } = catalog;
    if(catalogType === 'group' && children) {
      children.forEach(child => {
        this._getPopupInfoByCatalog(child, res);
      })
    }
    if (catalogType === 'layer') {
      const { popupInfo, msDatasetId, title, layersContent } = catalog;
      if (popupInfo) {
        const popupInfoVal = this._getPopupInfoContent(popupInfo, msDatasetId);
        if (popupInfoVal) {
          res.push({...popupInfoVal, layerId: layersContent, title});
        }
      }
    }
  }
  _getPopupInfos(_mapResourceInfo = this._mapResourceInfo) {
    const { catalogs = [] } = _mapResourceInfo;
    const res = [];
    catalogs.forEach((item) => {
      this._getPopupInfoByCatalog(item, res);
    })
    return res;
  }

  _getLegendInfoByCatalog(catalog, res = []) {
    const { catalogType, children, showLegend, title, id } = catalog;
    if (catalogType === 'group' && children) {
      children.forEach(child => {
        this._getLegendInfoByCatalog(child, res);
      });
    }
    if (catalogType === 'layer') {
      res.push({
        showLegend: showLegend === true,
        id: id,
        title: title
      });
    }
  }

  _getLegendInfos(_mapResourceInfo = this._mapResourceInfo) {
    const { catalogs = [] } = _mapResourceInfo;
    const res = [];
    catalogs.forEach((item) => {
      this._getLegendInfoByCatalog(item, res);
    });
    return res;
  }

  /**
   * @private
   * @function WebMapV3.prototype._initLayers
   * @description emit 图层加载成功事件。
   */
  async _initLayers() {
    await this._getSpriteDatas();
    if (Object.prototype.toString.call(this.mapId) === '[object Object]') {
      this.mapParams = {
        title: this._mapInfo.name,
        description: this._relatedInfo.description
      };
      if (this._relatedInfo.projectInfo) {
        this._mapResourceInfo = JSON.parse(this._relatedInfo.projectInfo);
        this._changeMapInfoFilter();
      }
      this._createMapRelatedInfo();
      this._addLayersToMap();
      return;
    }
    this._getMapRelatedInfo()
      .then((relatedInfo) => {
        this.mapParams = {
          title: this._mapInfo.name,
          description: relatedInfo.description
        };
        this._mapResourceInfo = JSON.parse(relatedInfo.projectInfo);
        this._changeMapInfoFilter();
        this._createMapRelatedInfo();
        this._addLayersToMap();
      })
      .catch((error) => {
        this.fire('mapcreatefailed', { error: error });
        console.error(error);
      });
  }
  /**
   * @private
   * @function WebMapV3.prototype._changeMapInfoFilter
   * @description 更新地图图层的过滤器， 将filter的内容 ['==', 'Ctype', '']转换为['==', ['get', 'Ctype'], 'label']
   */
 _changeMapInfoFilter() {
    if (mapRepo && mapRepo.convertFilter) {
      const { layers = [] } = this._mapInfo;
      layers.forEach((layer) => {
        if (layer.filter) {
          layer.filter = mapRepo.convertFilter(layer.filter);
        }
      });
      this._mapInfo = {
        ...this._mapInfo,
        layers
      };
    }
  }

  /**
   * @private
   * @function WebMapV3.prototype._createMapRelatedInfo
   * @description 创建地图相关资源。
   */
  _createMapRelatedInfo() {
    const { glyphs } = this._mapInfo;
    for (let key in glyphs) {
      this.map.style.addGlyphs(key, glyphs[key]);
    }
  }

  /**
   * @private
   * @function WebMapV3.prototype._getMapRelatedInfo
   * @description 获取地图关联信息的 JSON 信息。
   */
  _getMapRelatedInfo() {
    const mapResourceUrl = transformUrl(
      Object.assign({ url: `${this.options.server}web/maps/${this.mapId}` }, this.options)
    );
    return FetchRequest.get(mapResourceUrl, null, { withCredentials: webMapService.handleUrlWithCredentials(mapResourceUrl) }).then((response) =>
      response.json()
    );
  }

  /**
   * @private
   * @function WebMapV3.prototype._addLayersToMap
   * @description emit 图层加载成功事件。
   */
  async _addLayersToMap() {
    try {
      const { sources, layers, layerCatalog, catalogs } = this._setUniqueId(this._mapInfo, this._mapResourceInfo);
      Object.assign(this._mapInfo, {
        sources,
        layers,
        metadata: Object.assign(this._mapInfo.metadata, { layerCatalog })
      });
      Object.assign(this._mapResourceInfo, { catalogs });
      // 上图前保存原始要素 descriptor，供自动刷新时复用上图请求方法重新取数
      const refreshDescriptors = {};
      Object.keys(sources).forEach((sourceId) => {
        const source = sources[sourceId];
        if (source && source.type === 'geojson' && source.data && source.data.type && source.data.type !== 'FeatureCollection') {
          refreshDescriptors[sourceId] = source.data;
        }
      });
      const mapboxglLayers = layers.filter((layer) => !l7LayerUtil.isL7Layer(layer));
      const mapboxSourceIds = mapboxglLayers.map((layer) => layer.source);
      for(const sourceId of mapboxSourceIds) {
        const source = sources[sourceId]; 
        if(source && source.type === 'geojson' && source.data && source.data.type === 'supermap-rest-data') {
          source.data = await l7LayerUtil.getRestDataGeojsonByWebMap(source.data, {iportalServiceProxyUrlPrefix: this.options.server, withoutFormatSuffix: true});
        }
      }
      mapboxglLayers.forEach((layer) => {
        if (layer.metadata && layer.metadata.reused) {
          return;
        }
        layer.source && !this.map.getSource(layer.source) && this.map.addSource(layer.source, sources[layer.source]);
        // L7才会用到此属性
        if (layer.type === 'symbol' && layer.layout['text-z-offset'] === 0) {
          delete layer.layout['text-z-offset'];
        }
        this.map.addLayer(layer);
      });
      const l7Layers = layers.filter((layer) => l7LayerUtil.isL7Layer(layer));
      if (l7Layers.length > 0) {
        const params = this._getAddL7LayersParams(layers, sources, l7Layers);
        await l7LayerUtil.addL7Layers(params);
      }
      this._createLegendInfo();
      // 图层上图完成后，按 metadata.refreshInterval 启动自动刷新
      if (this._layerRefreshManager) {
        this._layerRefreshManager.destroy();
      }
      this._layerRefreshManager = new LayerRefreshManager({
        map: this.map,
        layers,
        sources,
        options: this.options,
        l7LayerUtil,
        descriptors: refreshDescriptors,
        // 刷新时重新取 bounds 需要 projectInfo 的来源类型与数据集信息
        projectInfo: this._mapResourceInfo,
        baseProjection: this._baseProjection,
        webMapService
      });
      this._layerRefreshManager.start();
      this._sendMapToUser();
    } catch (error) {
      this.fire('mapcreatefailed', { error, map: this.map });
      console.error(error);
    }
  }

  _getAddL7LayersParams(layers, sources, l7Layers) {
    return {
      map: this.map,
      webMapInfo: { ...this._mapInfo, layers, sources },
      l7Layers,
      spriteDatas: this._spriteDatas,
      options: {
        ...this.options,
        emitterEvent: this.fire.bind(this),
        transformRequest: this._getTransformRequest()
      }
    }
  }

  /**
   * @private
   * @function WebMapV3.prototype._setUniqueId
   * @description 返回唯一 id 的 sources 和 layers。
   * @param {Object} mapInfo - map 信息。
   */
  _setUniqueId(style, projectInfo) {
    const unspportedLayers = this._handleUnSupportedLayers(style);
    const layersToMap = JSON.parse(JSON.stringify(style.layers)).filter((layer) => {
      return !unspportedLayers.includes(layer.id);
    });
    const nextSources = {};
    const sourcesIdChangedMap = {};
    const layerIdToChange = [];
    const timestamp = `_${+new Date()}`;
    for (const sourceId in style.sources) {
      let nextSourceId = sourceId;
      if (this.map.getSource(sourceId)) {
        nextSourceId = sourceId + timestamp;
      }
      sourcesIdChangedMap[nextSourceId] = sourceId;
      nextSources[nextSourceId] = style.sources[sourceId];
      for (const layer of layersToMap) {
        if (layer.source === sourceId) {
          layer.source = nextSourceId;
        }
      }
    }
    for (const layer of layersToMap) {
      const originId = layer.id;
      const existLayer = this._getLayerOnMap(layer.id);
      if (existLayer) {
        if (
          this.options.checkSameLayer &&
          isSameRasterLayer(nextSources[layer.source], this.map.getSource(existLayer.source))
        ) {
          layer.metadata = layer.metadata || {};
          layer.metadata.reused = true;
          layer.source = sourcesIdChangedMap[layer.source];
        } else {
          const layerId = layer.id + timestamp;
          layer.id = layerId;
        }
      }
      layerIdToChange.push({ originId: originId, renderId: layer.id, id: originId });
    }
    const layerCatalogFromMapJson = JSON.parse(JSON.stringify(style.metadata.layerCatalog), 'parts');
    this._updateLayerCatalogsId({
      loopData: JSON.parse(JSON.stringify(layerCatalogFromMapJson)),
      catalogs: layerCatalogFromMapJson,
      layerIdMapList: layerIdToChange,
      unspportedLayers
    });
    const catalogsFromProjectInfo = JSON.parse(JSON.stringify(projectInfo.catalogs || []));
    this._updateLayerCatalogsId({
      loopData: JSON.parse(JSON.stringify(catalogsFromProjectInfo)),
      catalogs: catalogsFromProjectInfo,
      layerIdMapList: layerIdToChange,
      catalogTypeField: 'catalogType',
      layerIdsField: 'layersContent',
      unspportedLayers
    });
    return {
      sources: nextSources,
      layers: layersToMap,
      layerCatalog: layerCatalogFromMapJson,
      catalogs: catalogsFromProjectInfo
    };
  }

  _getLayerOnMap(layerId) {
    const overlayLayer = this.map.overlayLayersManager[layerId];
    if (overlayLayer) {
      return overlayLayer;
    }
    const l7MarkerLayers = l7LayerUtil.getL7MarkerLayers();
    const l7MarkerLayer = l7MarkerLayers[layerId];
    if (l7MarkerLayer) {
      return l7MarkerLayer;
    }
    return this.map.getLayer(layerId);
  }

  _findLayerCatalog(items, id) {
    for (const item of items) {
      if (item.id === id) {
        return item;
      }
      if (item.children) {
        const found = this._findLayerCatalog(item.children, id);
        if (found) {
          return found;
        }
      }
    }
    return null; 
  }

  _deleteLayerCatalog(catalogs, id) {
    for (let index = 0; index < catalogs.length; index++) {
      const catalog = catalogs[index];
      if (catalog.id === id) {
        catalogs.splice(index, 1);
        break;
      }
      if (catalog.children) {
        this._deleteLayerCatalog(catalog.children, id);
      }
    }
  }

  _updateLayerCatalogsId({
    loopData,
    catalogs,
    layerIdMapList,
    catalogTypeField = 'type',
    layerIdsField = 'parts',
    unspportedLayers
  }) {
    loopData.forEach((loopItem) => {
      const { id, children } = loopItem;
      if (loopItem[catalogTypeField] === 'group') {
        this._updateLayerCatalogsId({
          loopData: children,
          catalogs,
          layerIdMapList,
          catalogTypeField,
          layerIdsField,
          unspportedLayers
        });
        return;
      }
      const renderLayers = getLayerCatalogRenderLayers(loopItem[layerIdsField], id, layerIdMapList);
      const matchLayer = layerIdMapList.find((item) => item.originId === renderLayers[0]);
      if (matchLayer) {
        const catalog = this._findLayerCatalog(catalogs, id);
        catalog.id = matchLayer.renderId;
        catalog.reused = matchLayer.reused;
        if (catalog[layerIdsField]) {
          catalog[layerIdsField] = this._renameLayerIdsContent(catalog[layerIdsField], layerIdMapList);
        }
        return;
      }
      if (unspportedLayers.includes(id) || renderLayers.some((layerId) => unspportedLayers.includes(layerId))) {
        this._deleteLayerCatalog(catalogs, id);
      }
    });
  }

  /**
   * @private
   * @function WebMapV3.prototype._sendMapToUser
   * @description emit 图层加载成功事件。
   */
  _sendMapToUser() {
    this._sourceListModel = new SourceListModelV3({
      map: this.map,
      appendLayers: this._appendLayers,
      mapInfo: this._mapInfo,
      mapResourceInfo: this._mapResourceInfo,
      legendList: this._legendList,
      l7LayerUtil
    });
    this._sourceListModel.on({
      layerupdatechanged: (params) => {
        this.fire('layerupdatechanged', params);
      }
    });
    this.fire('mapcreatesucceeded', { map: this.map, mapparams: this.mapParams, layers: this.getSelfAppreciableLayers() });
  }

  _renameLayerIdsContent(layerIds, layerIdRenameMapList) {
    if (!layerIds) {
      return layerIds;
    }
    return layerIds.map((id) => {
      const matchItem = layerIdRenameMapList.find((item) => item.originId === id);
      return matchItem.renderId;
    });
  }

  _parseRendererStyleData(renderer) {
    // 根据 map 的工程信息返回结果看，聚合图层的 renderer 是对象 其他图层是数组
    if (renderer instanceof Array) {
      return renderer;
    }
    return [renderer];
  }

  /**
   * @private
   * @function WebMapV3.prototype._getLabelFontFamily
   * @description 获取图层字体类型。
   */
  _getLabelFontFamily(mapInfo = this._mapInfo) {
    const fonts = ['sans-serif'];
    const layers = mapInfo.layers;
    if (layers && layers.length > 0) {
      layers.forEach((layer) => {
        const textFont = (layer.layout && layer.layout['text-font']) || [];
        fonts.push(...textFont);
      });
    }
    const fontFamilys = fonts.join(',');
    return fontFamilys;
  }

  /**
   * @private
   * @function WebMapV3.prototype._getSpriteDatas
   * @description 获取雪碧图信息。
   */
  _getSpriteDatas() {
    const sprite = this._sprite;
    if (!sprite) {
      return;
    }

    const spriteUrls = [];
    if (typeof sprite === 'string') {
      spriteUrls.push(sprite);
    } else if (typeof sprite === 'object') {
      Object.keys(sprite).forEach((sourceId) => {
        spriteUrls.push(sprite[sourceId]);
      });
    }

    return Promise.all(spriteUrls.map((url) => this._getSpriteData(url))).then((allResults) => {
      allResults.forEach((result) => {
        this._spriteDatas = {...this._spriteDatas, ...result};
      });
      return;
    });
  }

  _getSpriteData(sprite) {
    const url = sprite.replace(/.+(web\/maps\/.+)/, `${this.options.server}$1`);
    return FetchRequest.get(url, null, { withCredentials: webMapService.handleUrlWithCredentials(url) })
      .then((response) => {
        return response.json();
      });
  }

  _createLegendInfo() {
    const { catalogs = [] } = this._mapResourceInfo;
    const originLayers = getLayerInfosFromCatalogs(catalogs, 'catalogType');
    for (const layer of originLayers) {
      const { renderer, label } = layer.visualization || {};
      if (!renderer) {
        continue;
      }
      const layerFromMapInfo = getMainLayerFromCatalog(layer.layersContent, layer.id, this._mapInfo.layers);
      let themeField;
      const sourceInfo = this._mapInfo.sources[layerFromMapInfo.source];
      if ('clusterField' in sourceInfo) {
        themeField = sourceInfo.clusterField;
      }
      const nextLayer = Object.assign({}, layerFromMapInfo, { title: layer.title, themeField });
      // 图例附加的标签样式不能写回工程中的 renderer。
      const styleSettings = [...this._parseRendererStyleData(renderer)];
      // 线面文本标签
      if (label) {
        styleSettings.push({...label, type: 'text'});
        // 数据驱动符号使用 values/defaultValue，不存在普通符号的 value。
        const { symbolsContent } = label;
        if (symbolsContent && symbolsContent.type !== 'custom' &&
            (symbolsContent.type !== 'simple' || (symbolsContent.value && symbolsContent.value.symbolId))) {
          styleSettings.push({...label, type: 'symbol'});
        }
      }
      // 点文本标签
      if (styleSettings[0].textField && styleSettings[0].textField.value) {
        styleSettings.push({
          ...styleSettings[0],
          type: 'text'
        });
      }
      const layerLegends = styleSettings.reduce((legends, styleSetting) => {
        const legendItems = this._createLayerLegendList(nextLayer, styleSetting);
        legendItems && legends.push(...legendItems);
        return legends;
      }, []);
      this._legendList.push(...layerLegends);
    }
  }

  _getAliasKey(renderType, key) {
    if (renderType === 'isoline3D' && key === 'dashArray') {
      return 'lineDasharray';
    }
    return key;
  }

  _transStyleKeys(renderType, keys) {
    return keys.map((key) => this._getAliasKey(renderType, key));
  }

  _transStyleSetting(renderType, styleSetting) {
    for (const key in styleSetting) {
      const aliasKey = this._getAliasKey(renderType, key);
      if (aliasKey !== key) {
        styleSetting[aliasKey] = styleSetting[key];
      }
    }
  }

  _normalizeColumnStyleSetting(styleSetting) {
    if (!styleSetting || styleSetting.type !== 'column') {
      return styleSetting;
    }
    const normalizedStyleSetting = { ...styleSetting };
    const symbolIds = {
      cylinder: 'circle',
      triangleColumn: 'triangle',
      squareColumn: 'rectangle',
      hexagonColumn: 'hexagon'
    };
    const toSymbol = (value) => ({ symbolId: value ? symbolIds[value] || 'circle' : 'circle' });
    const shape = styleSetting.shape;
    if (shape && shape.type === 'simple') {
      normalizedStyleSetting.symbolsContent = {
        ...shape,
        value: toSymbol(shape.value)
      };
    } else if (shape && ['unique', 'range'].includes(shape.type)) {
      normalizedStyleSetting.symbolsContent = {
        ...shape,
        defaultValue: toSymbol(shape.defaultValue),
        values: Array.isArray(shape.values)
          ? shape.values.map((item) => ({ ...item, value: toSymbol(item.value) }))
          : []
      };
    }

    const sourceColor = styleSetting.sourceColor && styleSetting.sourceColor.value;
    const targetColor = styleSetting.targetColor && styleSetting.targetColor.value;
    if (sourceColor && targetColor) {
      normalizedStyleSetting.color = {
        type: 'unique',
        field: '',
        defaultCustomFields: [],
        values: [
          { key: 'sourceColor', value: sourceColor },
          { key: 'targetColor', value: targetColor }
        ],
        defaultValue: sourceColor,
        interpolateInfo: { type: 'linear' },
        ribbon: [sourceColor, targetColor]
      };
    }
    return normalizedStyleSetting;
  }

  _getLegendSimpleStyle(styleSetting, keys) {
    const simpleStyle = {};
    if (keys) {
      const simpleKeys = keys.filter((k) => styleSetting[k] && styleSetting[k].type === 'simple');
      simpleKeys.forEach((k) => {
        const isOutlineKey = LEGEND_OUTLINE_KEYS.includes(k);
        const hasOutline =
          styleSetting &&
          (
            (styleSetting.outline && styleSetting.outline.value === true) ||
            (styleSetting.antialias && styleSetting.antialias.value === true)
          );
        if (isOutlineKey && !hasOutline) {
          return;
        }
        simpleStyle[k] = (styleSetting[k] || {}).value;
      });
    }
    return simpleStyle;
  }

  _getLegendRenderType(renderType) {
    switch (renderType) {
      case 'text':
        return LEGEND_RENDER_TYPE.TEXT;
      // 聚合点图层（矢量和图片符号都可能）按点图例处理
      case 'circle':
      case 'symbol':
      case 'column':
      case 'point':
      case 'point-cluster':
      case 'pointCluster':
      case 'point-3d':
        return LEGEND_RENDER_TYPE.POINT;
      case 'heatGrid':
      case 'heatHexagon':
      case 'heat3DGrid':
      case 'heat3DHexagon':
        return LEGEND_RENDER_TYPE.BUILTINSYMBOL;
      case 'line':
      case 'isoline3D':
        return LEGEND_RENDER_TYPE.LINE;
      case 'fill':
        return LEGEND_RENDER_TYPE.FILL;
      case 'fillExtrusion':
        return LEGEND_RENDER_TYPE.FILLEXTRUSION;
      case 'animatePoint':
        return LEGEND_RENDER_TYPE.ANIMATEPOINT;
      case 'line3D':
      case 'animateLine':
        return LEGEND_RENDER_TYPE.ANIMATELINE;
      case 'radarPoint':
        return LEGEND_RENDER_TYPE.RADARPOINT;
    }
  }

  _getLegendShape(renderType, styleSetting) {
    switch (renderType) {
      case 'text':
        return LEGEND_SHAPE_TYPE.TEXT;
      // 聚合点图层（矢量和图片符号都可能）按点图例处理
      case 'circle':
      case 'symbol':
      case 'point':
      case 'point-cluster':
      case 'pointCluster':
      case 'point-3d':
        return LEGEND_SHAPE_TYPE.POINT;
      case 'column': {
        const symbolIds = {
          cylinder: LEGEND_SHAPE_TYPE.POINT,
          triangleColumn: LEGEND_SHAPE_TYPE.TRIANGLE,
          squareColumn: LEGEND_SHAPE_TYPE.RECTANGLE,
          hexagonColumn: LEGEND_SHAPE_TYPE.HEXAGON
        };
        const columnShape = (styleSetting.shape || {}).value;
        return symbolIds[columnShape] || LEGEND_SHAPE_TYPE.POINT;
      }
      case 'heatHexagon':
      case 'heat3DHexagon':
        return LEGEND_SHAPE_TYPE.HEXAGON;
      case 'line':
      case 'isoline3D':
        return LEGEND_SHAPE_TYPE.LINE;
      case 'fill':
      case 'heatGrid':
      case 'heat3DGrid':
      case 'fillExtrusion':
        return LEGEND_SHAPE_TYPE.RECTANGLE;
      case 'animatePoint':
        return LEGEND_SHAPE_TYPE.ANIMATEPOINT;
      case 'animateLine':
      case 'line3D':
        return LEGEND_SHAPE_TYPE.ANIMATELINE;
      case 'radarPoint':
        return LEGEND_SHAPE_TYPE.RADARPOINT;
      case 'heat':
      case 'heat3D':
        return LEGEND_SHAPE_TYPE.LINEGRADIENT;
    }
  }

  /**
   * 1) 无数据驱动时；
   * 2) 只有一个颜色数据驱动，且性线数据驱动时；
   * 3) 只有轮廓相关属性被数据驱动时（面 + 轮廓色/轮廓符号专题图）
   * 以上三种情况图例中需要单独的显示符号项，否则「面」的图例会缺失
   * 是否显示图例单项
   */
  _isShowLegendSingleItem(dataKeys, isLinearColor) {
    const isOnlyOutlineDriven = dataKeys.length > 0 && dataKeys.every((key) => LEGEND_OUTLINE_KEYS.includes(key));
    return (
      dataKeys.length === 0 ||
      (dataKeys.length === 1 && dataKeys[0] === 'color' && isLinearColor) ||
      isOnlyOutlineDriven
    );
  }

  _isWebsymbolById(id){
    const a = ['line-', 'polygon-', 'point-'];
    return a.some((el) => id && id.startsWith(el));
  }

  /**
   * 获取icon-image 的sdf状态
   * 目前webSymbol为false， 基本符号为true， 雪碧图从json中获取sdf的状态
   */
  _getSymbolSDFStatus(id, spriteJson) {
    if (this._isWebsymbolById(id)) {
      return false;
    }
    if (this._getIconById(id)) {
      return true;
    }
    return spriteJson[id] && spriteJson[id].sdf || false;
  }

  _isAllPicturePoint(symbolsContent, spriteJson) {
      if (symbolsContent.type === 'simple') {
        return !this._getSymbolSDFStatus(symbolsContent.value.symbolId, spriteJson);
      } else {
          return [...symbolsContent.values, { value: symbolsContent.defaultValue }]
              .filter((v) => v.value.symbolId)
              .every((v) => {
                  return !this._getSymbolSDFStatus(v.value.symbolId, spriteJson);
              });
      }
  }

  _isAllPictureSymbolSaved(symbolType, symbolsContent, spriteJson) {
    if (!symbolsContent || symbolsContent.type === 'custom') {
      // 自定义表达式无法静态判断是否全部为图片符号。
      return false;
    }
    if (symbolType === 'point') {
      return this._isAllPicturePoint(symbolsContent, spriteJson);
    }
    const currentType = symbolsContent.type;
    if (currentType === 'simple') {
      return !!this._getImageIdFromValue(symbolsContent.value.style, SymbolType[symbolType]).length;
    }
    const styles = symbolsContent.values.map((v) => v.value).concat(symbolsContent.defaultValue);
    return styles.every((v) => {
      return !!this._getImageIdFromValue(v.style, SymbolType[symbolType]).length;
    });
  }

  _getDataDrivenStyleKeys(legendType, keys, styleSetting) {
    const DataDrivenStyleKeyObj = {
        [LEGEND_RENDER_TYPE.TEXT]: LegendTextDataDrivenStyleKey
    };
    const porpertyKeys = DataDrivenStyleKeyObj[legendType] || keys;
    const dataKeys = porpertyKeys.filter(
        (k) => styleSetting[k] && styleSetting[k].type !== 'simple'
    );
    return dataKeys;
  }

  _createLayerLegendList(layer, styleSetting) {
    styleSetting = this._normalizeColumnStyleSetting(styleSetting);
    const layerId = layer.id;
    const layerTitle = layer.title;
    const textFieldName = styleSetting.type === 'text' && styleSetting.textField && styleSetting.textField.value.replace(/^\{|\}$/g, '');
    const commonStyleOptions = {
      themeField: layer.themeField || styleSetting.field,
      layerId,
      layerTitle
    };
    const renderType = styleSetting.type || layer.type;
    // renderer 的 type 可能比地图图层类型更细（如聚合点 point-cluster），
    // 未匹配到时回退到图层类型，避免整层图例被丢弃
    const legendRenderType = this._getLegendRenderType(renderType) || this._getLegendRenderType(layer.type);
    const shape = this._getLegendShape(renderType, styleSetting) || this._getLegendShape(layer.type, styleSetting);
    if (['heat', 'heat3D'].includes(renderType)) {
      const colorKeyMap = {
        heat: 'heatmap-color',
        heat3D: 'heatmap-extrusion-color'
      };
      const colors = this._heatColorToGradient((layer.paint || {})[colorKeyMap[renderType]]);
      return [
        {
          ...commonStyleOptions,
          styleGroup: [
            {
              style: {
                type: LEGEND_STYLE_TYPES.STYLE,
                shape,
                colors
              }
            }
          ]
        }
      ];
    }
    const styleKeys = LEGEND_STYLE_KEYS[legendRenderType];
    if (!styleKeys) {
      return;
    }
    const keys = this._transStyleKeys(renderType, styleKeys);
    this._transStyleSetting(renderType, styleSetting);
    const simpleStyle = this._getLegendSimpleStyle(styleSetting, keys);
    let dataKeys = this._getDataDrivenStyleKeys(legendRenderType, keys, styleSetting);
    // 3D线,动画线
    if (legendRenderType === LEGEND_RENDER_TYPE.ANIMATELINE) {
      // isReplaceLineColor: 3D线,动画线:使用符号替换线颜色，图例中将不再显示线颜色
      const isReplaceLineColor = styleSetting.textureBlend.value === 'replace';
      const hasTexture = !!(styleSetting.symbolsContent.value && styleSetting.symbolsContent.value.symbolId);
      // 与 MS 一致：颜色由数据驱动图例表达，符号项的纹理背景保持透明。
      if (hasTexture && dataKeys.includes('color')) {
        simpleStyle.color = 'transparent';
      }
      if (isReplaceLineColor && hasTexture) {
        dataKeys = dataKeys.filter((key) => key !== 'color')
      }
    } else {
      // 其他
      // isAllPic: 如果符号为图片，图例中将不再显示颜色
      // 线面标签中的图标按点符号处理；文本不参与图片符号判断。
      // 柱体形状是内置矢量符号，不依赖雪碧图，也不能屏蔽颜色专题图例。
      const symbolTypes = MAP_LAYER_TYPE_2_SYMBOL_TYPE[renderType];
      const isAllPic = renderType !== 'column' && legendRenderType !== LEGEND_RENDER_TYPE.TEXT &&
        this._isAllPictureSymbolSaved(symbolTypes, styleSetting.symbolsContent, this._spriteDatas);
      if(isAllPic) {
        dataKeys = dataKeys.filter((key) => key !== 'color')
      }
    }
    // 颜色由数据驱动图例表达，线面符号及其它属性分组使用中性色，避免回退到符号内置颜色。
    if ([LEGEND_RENDER_TYPE.LINE, LEGEND_RENDER_TYPE.FILL, LEGEND_RENDER_TYPE.FILLEXTRUSION].includes(legendRenderType) && dataKeys.includes('color')) {
      simpleStyle.color = LEGEND_CSS_DEFAULT[legendRenderType].backgroundColor;
    }
    // 宽度独立驱动时，在生成每个图例项时按其实际符号类型选择默认宽度。
    const lineWidthDriven = legendRenderType === LEGEND_RENDER_TYPE.LINE && dataKeys.includes('width');
    const simpleResData = this._parseLegendtyle({ legendRenderType, customValue: simpleStyle, lineWidthDriven });
    const isLinearColor = styleSetting.color && styleSetting.color.interpolateInfo && styleSetting.color.interpolateInfo.type === 'linear';
    // 与 MS 一致：文本标签始终保留「T + 字段」，数据驱动属性另外分组展示。
    const isShowSingleItem = legendRenderType === LEGEND_RENDER_TYPE.TEXT || this._isShowLegendSingleItem(dataKeys, isLinearColor);
    const resultList = [];
    if (isShowSingleItem) {
      resultList.push({
        ...commonStyleOptions,
        styleGroup: [
          {
            fieldValue: textFieldName || layerTitle || layerId,
            style: {
              ...simpleResData,
              shape
            }
          }
        ]
      });
    }
    return resultList.concat(
      dataKeys.map((styleField) => {
        const subStyleSetting = styleSetting[styleField];
        const defaultSetting = this._getSettingStyle(styleField, subStyleSetting.defaultValue, simpleStyle);
        let styleGroup = [];
        const custom = this._getSettingCustom(subStyleSetting);
        const interpolateInfo = this._getSettingInterpolateInfo(subStyleSetting);
        const params = {
          renderType,
          legendRenderType,
          lineWidthDriven,
          styleField,
          subStyleSetting,
          simpleStyle,
          defaultSetting,
          custom,
          interpolateInfo,
          shape
        };
        switch (this._getLegendStyleType({ styleField, currentType: subStyleSetting.type, custom, interpolateInfo })) {
          case LegendType.LINEAR:
            styleGroup = this._parseLinearStyle(params);
            break;
          case LegendType.RANGE:
            styleGroup = this._parseRangeStyle(params);
            break;
          case LegendType.UNIQUE:
            styleGroup = this._parseUniqueStyle(params);
            break;
        }
        const settingField = subStyleSetting.field;
        const legendItem = {
          ...commonStyleOptions,
          // field 可能是字符串（如线性 size 专题图）也可能是数组，字符串时不能取首字符
          themeField: (Array.isArray(settingField) ? settingField[0] : settingField) || commonStyleOptions.themeField,
          styleField: styleField,
          styleGroup
        };
        return legendItem;
      })
    );
  }

  _heatColorToGradient(colors = []) {
    const colorList = [];
    colors.forEach((color, index) => {
      if (index > 5 && index % 2 === 0) {
        colorList.push({
          value: color,
          key: index === 6 ? 0 : colors[index - 1]
        });
      }
    });
    return colorList;
  }

  _getSettingCustom(setting) {
    const { value, values } = setting;
    return this._isLinear(setting) ? value : values;
  }

  _getSettingInterpolateInfo(setting) {
    const { interpolateInfo = {} } = setting;
    return this._isLinear(setting) ? { type: 'linear' } : interpolateInfo;
  }

  _isLinear(subStyleSetting) {
    return subStyleSetting.type === 'linear';
  }

  _getLegendStyleType({ styleField, currentType, custom, interpolateInfo }) {
    if (['unique', 'linear'].includes(currentType)) {
      if (this._isColorAttr(styleField) && interpolateInfo.type === 'linear' && custom.length > 1) {
        return LegendType.LINEAR;
      }
      return LegendType.UNIQUE;
    }
    if(currentType === 'custom') {
      return LegendType.CUSTOM;
    }
    return LegendType.RANGE;
  }

  _isColorAttr(key) {
    return ['color', 'textColor', 'outlineColor', 'textHaloColor'].includes(key);
  }

  _parseLinearStyle({ shape, custom }) {
    const styleGroup = [
      {
        styleField: null,
        style: {
          type: LEGEND_STYLE_TYPES.STYLE,
          shape,
          colors: custom
        }
      }
    ];
    return styleGroup;
  }

  _getLegendItemShape(renderType, styleField, itemStyle, shape) {
    if (renderType !== 'column' || styleField !== 'symbolsContent') {
      return shape;
    }
    // 形状数据驱动使用每一项（含默认项）的符号，不能复用整层的默认形状。
    const symbolShapes = {
      circle: LEGEND_SHAPE_TYPE.POINT,
      triangle: LEGEND_SHAPE_TYPE.TRIANGLE,
      rectangle: LEGEND_SHAPE_TYPE.RECTANGLE,
      hexagon: LEGEND_SHAPE_TYPE.HEXAGON
    };
    return symbolShapes[(itemStyle.symbolsContent || {}).symbolId] || shape;
  }

  _parseUniqueStyle({ renderType, legendRenderType, lineWidthDriven, styleField, simpleStyle, defaultSetting, custom, interpolateInfo, shape }) {
    const styleGroup = custom.map((c) => {
      const itemStyle = this._getSettingStyle(styleField, c.value, simpleStyle);
      const resData = this._parseLegendtyle({ legendRenderType, customValue: itemStyle, lineWidthDriven, styleField });
      return {
        fieldValue: c.key,
        style: {
          ...resData,
          shape: this._getLegendItemShape(renderType, styleField, itemStyle, shape)
        }
      };
    });
    if (!interpolateInfo.type || interpolateInfo.type === 'custom') {
      const resData = this._parseLegendtyle({ legendRenderType, customValue: defaultSetting, lineWidthDriven, styleField });
      styleGroup.push({
        fieldValue: null,
        style: {
          ...resData,
          shape: this._getLegendItemShape(renderType, styleField, defaultSetting, shape)
        }
      });
    }
    return styleGroup;
  }

  _parseRangeStyle({ renderType, legendRenderType, lineWidthDriven, styleField, simpleStyle, defaultSetting, custom, shape }) {
    const styleGroup = custom.map((c) => {
      const itemStyle = this._getSettingStyle(styleField, c.value, simpleStyle);
      const resData = this._parseLegendtyle({ legendRenderType, customValue: itemStyle, lineWidthDriven, styleField });
      return {
        start: c.start,
        end: c.end,
        style: {
          ...resData,
          shape: this._getLegendItemShape(renderType, styleField, itemStyle, shape)
        }
      };
    });
    const resData = this._parseLegendtyle({ legendRenderType, customValue: defaultSetting, lineWidthDriven, styleField });
    styleGroup.push({
      start: null,
      end: null,
      style: {
        ...resData,
        shape: this._getLegendItemShape(renderType, styleField, defaultSetting, shape)
      }
    });
    return styleGroup;
  }

  _getSettingStyle(styleField, value, simpleStyle) {
    const itemStyle = Object.assign({}, simpleStyle);
    itemStyle[styleField] = value;
    return itemStyle;
  }

  _parseLegendtyle({ legendRenderType, customValue, lineWidthDriven = false, styleField }) {
    const cssStyle = { ...LEGEND_CSS_DEFAULT[legendRenderType] };
    // 线不使用cssStyle，所以不需要重新赋值
    Object.keys(cssStyle).forEach((k) => {
      const updateValue = customValue[LEGEND_CSS_STATE_KEY[k] || k];
      // 除了面其他参数都是必要参数
      if (![LEGEND_RENDER_TYPE.FILL, LEGEND_RENDER_TYPE.FILLEXTRUSION].includes(legendRenderType) && !updateValue) {
        return;
      }
      cssStyle[k] = updateValue;
    });
    let { symbolId = LEGEND_SYMBOL_DEFAULT[legendRenderType], style } = customValue.symbolsContent || {};
    switch (legendRenderType) {
      case LEGEND_RENDER_TYPE.TEXT: {
        return {
          type: LEGEND_STYLE_TYPES.STYLE,
          icon: 'supermapol-icons-text-layer',
          ...cssStyle
        }
      }
      case LEGEND_RENDER_TYPE.POINT: {
        const icon = this._getIconById(symbolId);
        const iconType = icon ? 'BASE' : 'SERVICE';
        if (iconType === 'BASE') {
          return {
            type: LEGEND_STYLE_TYPES.STYLE,
            ...cssStyle
          };
        }
        // 雪碧图未加载完成或符号不在雪碧图中时退化为矢量圆点，
        // 否则样式为空对象，图例项会整块空白
        return this._getSpriteStyle(symbolId, cssStyle) || {
          type: LEGEND_STYLE_TYPES.STYLE,
          ...cssStyle
        };
      }
      case LEGEND_RENDER_TYPE.BUILTINSYMBOL: {
        return {
          type: LEGEND_STYLE_TYPES.STYLE,
          ...cssStyle
        };
      }
      case LEGEND_RENDER_TYPE.ANIMATEPOINT:
      case LEGEND_RENDER_TYPE.RADARPOINT: {
        return {
          type: LEGEND_STYLE_TYPES.STYLE,
          ...cssStyle
        };
      }
      case LEGEND_RENDER_TYPE.LINE:
      case LEGEND_RENDER_TYPE.ANIMATELINE: {
        style = style || [];
        const defaultStyle = { ...LEGEND_CSS_DEFAULT['LINE'] };
        const symbolStyles = style instanceof Array ? style : [style];
        const hasImageLine = symbolStyles.some((v) => !!this._getImageIdByLegendType(v, legendRenderType));
        // 非宽度分组按当前项的符号类型回退：图片 10、矢量 2；宽度分组保留驱动值。
        if (lineWidthDriven && styleField !== 'width') {
          customValue = {
            ...customValue,
            width: hasImageLine ? LEGEND_LINE_IMAGE_HEIGHT : LEGEND_LINE_DEFAULT_WIDTH
          };
        }
        const nextCustomValue = Object.assign({}, customValue);
        delete nextCustomValue.symbolsContent;
        const commonInfo = {
          type: LEGEND_STYLE_TYPES.STYLE,
          ...nextCustomValue,
          width: LEGEND_LINE_WIDTH
        };
        // 图片线符号都是单图层(动画线符号的symbol也只有一个)
        const imageLineSymbol = symbolStyles[0];
        if (hasImageLine) {
          const imageId = this._getImageIdByLegendType(imageLineSymbol, legendRenderType);
          // 普通图片线宽度独立驱动时使用当前项的宽度，其余场景统一高度 10；动画线保持原逻辑。
          const imageHeight = legendRenderType === LEGEND_RENDER_TYPE.LINE
            ? (lineWidthDriven ? customValue.width ?? LEGEND_LINE_IMAGE_HEIGHT : LEGEND_LINE_IMAGE_HEIGHT)
            : cssStyle.width;
          const styleOptions = { ...cssStyle, ...nextCustomValue, height: imageHeight, width: LEGEND_LINE_WIDTH };
          if (legendRenderType === LEGEND_RENDER_TYPE.ANIMATELINE && nextCustomValue.textureBlend === 'replace') {
            styleOptions.backgroundColor = 'transparent';
          }
          return this._getSpriteStyle(imageId, styleOptions);
        }
        if (!customValue.symbolsContent || (legendRenderType === LEGEND_RENDER_TYPE.ANIMATELINE && !hasImageLine)) {
          return {
            ...commonInfo,
            height: customValue.width || defaultStyle.height,
            lineWidth: customValue.width || defaultStyle.width,
            color: customValue.color || defaultStyle.backgroundColor
          };
        }
        if (customValue.symbolsContent) {
          const oldWidth = this._getLineWidth(symbolStyles);
          const lineStyles = symbolStyles.map((l) =>
            this._transformLineStyle({ oldWidth, symbol: l, defaultStyle, customValue })
          );
          return {
            ...commonInfo,
            lineStyles
          };
        }
        return;
      }
      case LEGEND_RENDER_TYPE.FILL:
      case LEGEND_RENDER_TYPE.FILLEXTRUSION: {
        const backgroundColor = cssStyle.backgroundColor;
        const paint = (style || {}).paint || {};
        const color = paint['fill-color'];
        const defaultStyle = { ...LEGEND_CSS_DEFAULT['FILL'] };
        if (!backgroundColor) {
          Object.assign(cssStyle, { backgroundColor: color });
        }
        // 缺少的必要参数使用默认值
        Object.keys(cssStyle).forEach((key) => {
          if (['backgroundColor', 'width', 'height', 'opacity'].includes(key) && !cssStyle[key]) {
            cssStyle[key] = defaultStyle[key];
          }
        });
        Object.assign(cssStyle, { outlineStyle: (customValue.antialias || customValue.outline) ? 'solid' : 'none'});
        // 轮廓线符号与轮廓线宽平级，交由图例组件渲染
        if (customValue.outlineSymbolsContent) {
          cssStyle.outlineSymbolsContent = customValue.outlineSymbolsContent;
          // 轮廓图片符号（line-pattern 连续纹理 / icon-image 图标点）的雪碧图信息，
          // 按图片 id 附带在样式上，供图例组件直接裁剪轮廓图块
          const outlineSprites = {};
          [].concat(customValue.outlineSymbolsContent.style || []).forEach((outlineSymbol) => {
            const outlinePaint = (outlineSymbol && outlineSymbol.paint) || {};
            const outlineLayout = (outlineSymbol && outlineSymbol.layout) || {};
            const outlineImageId = outlinePaint['line-pattern'] || outlineLayout['icon-image'];
            if (outlineImageId && this._spriteDatas[outlineImageId]) {
              outlineSprites[outlineImageId] = this._spriteDatas[outlineImageId];
            }
          });
          if (Object.keys(outlineSprites).length) {
            cssStyle.outlineSprites = outlineSprites;
          }
        }
        if (this._spriteDatas[symbolId]) {
          return this._getSpriteStyle(symbolId, { ...cssStyle, backgroundColor: 'transparent' });
        }
        // 纯色面填充 + 图片轮廓符号：样式仍走矢量渲染，附上雪碧图地址供图例组件加载并裁剪轮廓图块
        const legendStyle = {
          type: LEGEND_STYLE_TYPES.STYLE,
          ...cssStyle
        };
        if (customValue.outlineSymbolsContent && typeof this._sprite === 'string') {
          legendStyle.url = `${this._sprite}.png`;
        }
        return legendStyle;
      }
    }
  }

  _getIconById(id, type = 'svg') {
    if (type === 'image') {
      return undefined;
    }
    const BaseIcons = [{ id: 'circle', name: 'circle' }];
    return BaseIcons.find((icon) => icon.id === id);
  }

  _getImageIdFromValue(style, type){
    const imageKeys = {
        symbol: 'icon-image',
        line: 'line-pattern',
        fill: 'fill-pattern',
        'fill-extrusion': 'fill-pattern'
    };
    const styles = Array.isArray(style) ? style : [style];
    const imageKey = imageKeys[type];
    if (type === 'symbol') {
        const imageIds = styles.map((item) => item.layout && item.layout[imageKey]);
        return imageIds.filter((id) => id);
    }
    // 'line' 'fill'  'fill-extrusion'
    const imageIds = styles.map((item) => item.paint && item.paint[imageKey]);
    return imageIds.filter((id) => id);
}

  _getImageIdByLegendType(symbol, legendType) {
    const symbolTypes = {
      ANIMATELINE: SymbolType.point,
      LINE: SymbolType.line
    };
    const symbolType = symbolTypes[legendType];
    const paint = symbol.paint || {};
    if (symbolType === SymbolType.line) {
      return paint['line-pattern'];
    }
    if (symbolType === SymbolType.polygon) {
      return paint['fill-pattern'];
    }
    const layout = symbol.layout || {};
    return layout['icon-image'];
  }

  _getSpriteStyle(symbolId, cssStyle) {
    if (!this._spriteDatas[symbolId]) {
      return;
    }
    const sprite = this._spriteDatas[symbolId];
    if (!sprite.width || !sprite.height) {
      return;
    }
    return {
      type: LEGEND_STYLE_TYPES.IMAGE,
      sprite,
      ...cssStyle,
      url: typeof this._sprite === 'string' ? `${this._sprite}.png` : ''
    };
  }

  _transformLineStyle({ oldWidth, symbol, defaultStyle, customValue }) {
    const { paint = {} } = symbol;
    const width = customValue.width ?? customValue.height;
    const lineOpacity = paint['line-opacity'];
    let newSymbol;
    if (width !== undefined) {
      newSymbol = this._updateSingleStyleByWidth(oldWidth, width, symbol);
    }
    const nextPaint = (newSymbol || {}).paint || paint;
    return {
      lineWidth: nextPaint[LINE_WIDTH_KEY] ?? defaultStyle.height,
      // 0 是合法的线不透明度，用 ?? 而不是 ||，避免透明线被回退成不透明
      opacity:
        customValue.opacity != null
          ? customValue.opacity
          : lineOpacity != null ? lineOpacity : defaultStyle.opacity,
      color: customValue.color || paint['line-color'] || defaultStyle.backgroundColor,
      lineDash: nextPaint['line-dasharray'] || [],
      lineOffset: nextPaint['line-offset'] || 0
    };
  }

  _updateSingleStyleByWidth(oldWidth, newWidth, style) {
    if (oldWidth === newWidth) {
      return style;
    }

    let newPaint = {};
    const paint = (style || {}).paint || {};
    if (oldWidth === 0) {
      // 从0变成数值
      newPaint = Object.assign({}, paint, {
        'line-width': Number(newWidth.toFixed(2))
      });
      return {
        paint: newPaint
      };
    }
    const percent = newWidth / oldWidth;
    const width = paint['line-width'],
      offset = paint['line-offset'] || 0,
      dasharray = paint['line-dasharray'] || [];
    const newDasharray = this._updateDash(dasharray, percent);

    newPaint = Object.assign({}, paint, {
      'line-width': Number((width * percent).toFixed(2)),
      'line-offset': Number((offset * percent).toFixed(2)),
      'line-dasharray': newDasharray && newDasharray.map((v) => Number(v.toFixed(2)))
    });
    return {
      paint: newPaint
    };
  }

  // 根据比例，更新line-dash
  _updateDash(oldDash, percent) {
    if (!oldDash || oldDash.length === 0) {
      return;
    }
    const result = oldDash.map((v) => {
      return v / percent;
    });
    return result;
  }

  /**
   * 获取线宽
   * 多线返回整体线宽，单线返回线宽
   */
  _getLineWidth(symbolStyle) {
    if (symbolStyle instanceof Array) {
      return this._getWholeWidth(symbolStyle);
    }
    return (symbolStyle.paint || {})[LINE_WIDTH_KEY] || 0;
  }

  /**
   * 计算多线符号的整体线宽
   * 整体线宽
   */
  _getWholeWidth(styles) {
    let topBoundary;
    let bottomBoundary;
    styles.forEach((el) => {
      const paint = (el || {}).paint || {};
      const width = paint['line-width'];
      const offset = paint['line-offset'] || 0;
      const top = offset + width / 2;
      const bottom = offset - width / 2;
      (top > topBoundary || topBoundary === undefined) && (topBoundary = top);
      (bottom < bottomBoundary || bottomBoundary === undefined) && (bottomBoundary = bottom);
    });
    return Number((topBoundary - bottomBoundary).toFixed(2));
  }

  _handleUnSupportedLayers(mapInfo) {
    const filterLayerIds = [];
    const unSupportedMsg = 'layer are not supported yet';
    const { interaction } = mapInfo;
    if (interaction && interaction.drill) {
      this.fire('layercreatefailed', { error: `drill ${unSupportedMsg}`, map: this.map, error_code: 'DRILL_LAYERS_NOT_SUPPORTED' });
      interaction.drill.forEach((drillItem) => {
        const drillLayerIds = drillItem.layerIds || drillItem.layers.reduce((ids, item) => ids.concat(item.layerIds), []);
        filterLayerIds.push(...drillLayerIds);
      });
    }
    return filterLayerIds;
  }
  } 
}
