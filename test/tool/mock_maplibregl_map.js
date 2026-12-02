import * as maplibregl from 'maplibre-gl';
import proj4 from 'proj4';

class VectorTileSource {
  constructor(id, options) {
    this.id = id;
    this.options = options;
  }
  async beforeLoad() {}
}
maplibregl.VectorTileSource = VectorTileSource;

const defaultOptions = {
  doubleClickZoom: true
};

function functor(x) {
  return function () {
    return x;
  };
}

/**
 * 确保 map 实例拥有可写的 overlayLayersManager 属性。
 * maplibre-gl v6 中该属性在 Map.prototype 上是惰性 getter（没有 setter），
 * 直接赋值会抛错，需要先读取以触发 getter 在实例上生成可写属性。
 * @param {Object} map 地图实例
 * @returns {Object} overlayLayersManager
 */
export function ensureOverlayLayersManager(map) {
  if (!map.overlayLayersManager) {
    Object.defineProperty(map, 'overlayLayersManager', {
      value: {},
      writable: true,
      configurable: true,
      enumerable: true
    });
  }
  return map.overlayLayersManager;
}

const Map = function (options) {
  const evented = new maplibregl.Evented();
  this.on = evented.on;
  this.once = evented.once;
  this._update = ()=>{};
  this.fire = evented.fire;
  this.listens = evented.listens;

  this.options = options;
  this._events = {};
  this._sources = {};
  this._collectResourceTiming = !!this.options.collectResourceTiming;
  this.zoom = this.options.zoom || 0;
  this._container = this.options.container || 'map';
  this._layers = {};
  this.maxZoom = 22;
  this._layersList = [];
  this.getContainer = function () {
    return this._container;
  };
  this.bounds = this.options.bounds;

  try {
    this.center = this.options.center
      ? new maplibregl.LngLat(this.options.center.lng, this.options.center.lat)
      : new maplibregl.LngLat(0, 0);
  } catch (e) {
    this.center = this.options.center
      ? new maplibregl.LngLat(this.options.center[0], this.options.center[1])
      : new maplibregl.LngLat(0, 0);
  }
  this.resize = jasmine.createSpy('resize').and.callFake(() => {});
  this.style = {
    ...options.style,
    addGlyphs: jasmine.createSpy('addGlyphs').and.callFake(() => {}),
    addSprite: jasmine.createSpy('addSprite').and.callFake(() => {}),
    _layers: this._layers,
  };
  this.setStyle = function (style, options) {
    if (style.layers) {
      style.layers.forEach(layer => {
        this._layers[layer.id] = layer;
        if (layer.source instanceof Object){
          this.addSource(layer.id, Object.assign({}, layer.source))
          this._layers[layer.id].source = layer.id;
        }
        if (!this._layersList.find(item => item.id === layer.id)) {
          this._layersList.push(layer);
        }
        if (layer.onAdd) {
          layer.onAdd(this);
        }
        if (layer.render) {
          layer.render();
        }
        this.fire('styledata');
        return this;
      })
    }
    this.sources = style.sources;
  };
  if (options.style) {
    this.setStyle(options.style);
  }
  this.transform = {
    zoomScale: function () {},
    angle: 0
  };
  this._controlCorners = {
    'top-left': {
      appendChild: function () {}
    }
  };

  const setters = [
    // Camera options
    'jumpTo',
    'panTo',
    'panBy',
    'setBearing',
    'setPitch',
    'setZoom',
    'fitBounds',
    'resetNorth',
    'snapToNorth',
    // Settings
    'setMaxBounds',
    'setMinZoom',
    // 'setMaxZoom',
    // Layer properties
    'setLayoutProperty',
    'setPaintProperty'
  ];
  const genericSetter = functor(this);
  for (let i = 0; i < setters.length; i++) {
    this[setters[i]] = genericSetter;
  }

  this.setLayoutProperty = function (layerId, attr, value) {
    if (this._layers[layerId]) {
      this._layers[layerId].layout = this._layers[layerId].layout || {};
      this._layers[layerId].layout[attr] = value;
    }
    const matchLayer = this._layersList.find(item => item.id === layerId);
    if (matchLayer) {
      matchLayer.layout = matchLayer.layout || {};
      matchLayer.layout[attr] = value;
      this.fire('styledata');
    }
  };
  this.setLayoutPropertyBySymbolBak = function (layerid) {};

  this.addControl = function (control) {
    control.onAdd(this);
  };

  this.getStyle = function () {
    return {
      version: 8,
      sources: this._sources,
      layers: this._layersList
    };
  };

  this.getContainer = function () {
    const container = {
      parentNode: container,
      appendChild: function () {},
      removeChild: function () {},
      getElementsByClassName: function () {
        return [container];
      },
      addEventListener: function (name, handle) {},
      removeEventListener: function () {},
      classList: {
        add: function () {},
        remove: function () {}
      }
    };

    return container;
  };

  this.getSource = function (name) {
    const sourceInfo = this._sources[name];
    if (sourceInfo && sourceInfo.type === 'video') {
      return {
        play: function () {}
      };
    }
    if (sourceInfo && sourceInfo.type === 'geojson') {
      return {
        ...sourceInfo,
        setData: jasmine.createSpy('setData').and.callFake(() => {}),
        _data: this._sources[name].data,
      };
    }
    return sourceInfo;
  };

  this.loaded = function () {
    return true;
  };

  this.removeControl = function () {
    return this;
  };

  ensureOverlayLayersManager(this);

  this.addSource = function (name, source) {
    if (source && source.drawImageCallback) {
      source.drawImageCallback();
    }
    this._sources[name] = source;
  };
  this.removeSource = function (name) {
    delete this._sources[name];
  };
  this.off = function () {};
  this.addLayer = function (layer, before) {
    this._layers[layer.id] = layer;
    if (layer.source instanceof Object){
      this.addSource(layer.id, Object.assign({}, layer.source))
      this._layers[layer.id].source = layer.id;
    }
    if (!this._layersList.find(item => item.id === layer.id)) {
      this._layersList.push(layer);
    }
    if (layer.onAdd) {
      layer.onAdd(this);
    }
    if (layer.render) {
      layer.render();
    }
    this.fire('styledata');
    return this;
  };

  this.addStyle = jasmine.createSpy('addStyle').and.callFake(function (style, before) {
    if (style.sources) {
      for (const key in style.sources) {
        this.addSource(key, style.sources[key]);
      }
    }
    if (style.layers) {
      style.layers.forEach(layer => {
        if (layer.type !== 'background') {
          this.addLayer(layer);
        }
      });
    }
    return style;
  });

  this.removeLayer = function (layerId) {
    delete this._layers[layerId];
    const matchIndex = this._layersList.findIndex(item => item.id === layerId);
    if (matchIndex > -1) {
      this._layersList.splice(matchIndex, 1);
    }
  };
  this.moveLayer = function (layerId, beforeId) {
    const matchLayerIndex = this._layersList.findIndex(item => item.id === layerId);
    if (matchLayerIndex === -1) {
      return;
    }
    const beforeIndex = this._layersList.findIndex(item => item.id === beforeId);
    const layer = this._layersList[matchLayerIndex];
    if (beforeIndex > -1) {
      const insertIndex = beforeIndex < matchLayerIndex ? beforeIndex : beforeIndex - 1;
      this._layersList.splice(matchLayerIndex, 1);
      this._layersList.splice(insertIndex, 0, layer);
      return;
    }
    this._layersList.splice(matchLayerIndex, 1);
    this._layersList.push(layer);
  };
  this.getFilter = function (layerId) {};
  this.setFilter = function (layerId, filter) {};
  this.getLayer = function (id) {
    return this._layers[id];
  };
  this.getBounds = function () {
    return (
      this.bounds ||
      maplibregl.LngLatBounds.convert([
        [-180, -90],
        [180, 90]
      ])
    );
  };

  this.getZoom = function () {
    return this.zoom;
  };
  this.getBearing = functor(0);
  this.getPitch = functor(0);
  this.getCenter = function () {
    return this.center;
  };
  this.setCenter = function (x) {
    if (x instanceof Array) {
      this.center = new maplibregl.LngLat(x[0], x[1]);
    } else if (x instanceof Object) {
      this.center = new maplibregl.LngLat(x.lng, x.lat);
    }
  };

  this.getMinZoom = function () {
    return 0;
  };
  this.getMaxZoom = function () {
    return this.maxZoom || 22;
  };
   this.setMaxZoom = function (maxZoom) {
    this.maxZoom = maxZoom;
  };
  this.doubleClickZoom = {
    disable: function () {},
    enable: function () {}
  };

  this.boxZoom = {
    disable: function () {},
    enable: function () {}
  };

  this.dragPan = {
    disable: function () {},
    enable: function () {}
  };

  this.scrollZoom = {
    disable: function () {},
    enable: function () {}
  };

  this.dragRotate = {
    disable: function () {},
    enable: function () {}
  };

  this.keyboard = {
    disable: function () {},
    enable: function () {}
  };

  this.touchZoomRotate = {
    disable: function () {},
    enable: function () {}
  };

  this.project = function (latlng) {
    if (latlng) {
      return {
        x: Math.floor(Math.random() * 800),
        y: Math.floor(Math.random() * 600),
      }
    };
    return {
      x: 500,
      y: 300
    };
  };
  this.unproject = function (point) {
    return new maplibregl.LngLat(-73.9876, 40.7661);
  };

  this.queryRenderedFeatures = function (pointOrBox, queryParams) {
    return [];
  };

  this.querySourceFeatures = function (sourceId, queryParams) {
    return [];
  };

  this.remove = function () {
    this._events = [];
    this.sources = [];
  };

  this.zoomIn = function (e) {
    this.zoom++;
    return this.zoom;
  };

  this.zoomOut = function (e) {
    this.zoom--;
    this.fire('wheel');
    this.fire('zoomend', this.zoom);
    return this.zoom;
  };
  this.loadImage = function (src, callback) {
    callback(null, [1, 2, 3]);
  };
  this.addImage = function () {};
  this.hasImage = function () {
    return true;
  };
  this.getPaintProperty = function () {};
  this.getLayoutProperty = function () {};
  this.removeImage = function () {};
  this.getCanvasContainer = () => {
    if (typeof this._container === 'string') {
      return document.getElementById(this._container);
    }
    return this._container;
  };
  this.getCanvas = () => {
    return {
      style: {
        width: 100,
        height: 100
      },
      getBoundingClientRect: function () {
        return {
          width: 100,
          height: 100
        };
      }
    };
  };
  this.getCRS = () => {
    if (!this._crs) {
      if (this.options.crs && typeof this.options.crs !== 'string') {
        this._crs = this.options.crs;
      } else {
        this._crs = CRS.get(this.options.crs || 'EPSG:3857');
      }
    }
    return this._crs;
  };
  this.setCRS = (crs) => {
    this._crs = crs;
  };
  this.flyTo = (options) => {};
  this.setRenderWorldCopies = (epsgCode) => {};
  this.triggerRepaint = () => {};
  setTimeout(() => {
    this.fire('load');
  }, 0);
};

class CRS {
  constructor(epsgCode, WKT, extent) {
    this.epsgCode = epsgCode;
    this.extent = extent;
    if (Array.isArray(WKT)) {
        this.extent = WKT;
        WKT = null;
    }
    if(this.extent[0] === -180 && this.extent[2] === 180 && this.extent[3] === 90) {
        this.extent[1] = Math.max(this.extent[1], -90);
    }
    this.WKT = WKT || CRS.defaultWKTs[epsgCode];
    if (this.WKT) {
      proj4.defs(epsgCode, this.WKT);
    }
    const defs = proj4.defs(epsgCode);
    if (!defs) {
        throw new Error(`${epsgCode} was not defined,make sure the WKT param was not null`);
    }
    this.unit = defs.units || 'degree';
    CRS.set(this);
  }

  getExtent() {
      if (!this._rectifyExtent) {
          const width = this.extent[2] - this.extent[0];
          const height = this.extent[3] - this.extent[1];
          if (width === height) {
              this._rectifyExtent = [this.extent[0], this.extent[1], this.extent[2], this.extent[3]];
          } else {
              const a = Math.max(width, height);
              this._rectifyExtent = [this.extent[0], this.extent[3] - a, this.extent[0] + a, this.extent[3]]
          }
      }
      return this._rectifyExtent;
  }

  getEpsgCode() {
      return this.epsgCode;
  }

  getUnit() {
      return this.unit;
  }

  getWKT() {
      return this.WKT;
  }

  getOrigin() {
      return [this.extent[0], this.extent[3]];
  }

  // L7 渲染（l7-render.mjs）在相机变化时会调用 CRS 的坐标转换方法，
  // 这些方法由 maplibre-gl-enhance 提供，测试环境未引入 enhance，
  // 因此在 mock CRS 上补齐，避免 fromWGS84/toWGS84/toLngLat/getLngLatExtent 调用报错。
  fromWGS84(lnglat) {
      const lng = lnglat && lnglat[0];
      const lat = lnglat && lnglat[1];
      try {
          return proj4('EPSG:4326', this.epsgCode, [lng, lat]);
      } catch (e) {
          return [lng, lat];
      }
  }

  toWGS84(coords) {
      const x = coords && coords[0];
      const y = coords && coords[1];
      try {
          return proj4(this.epsgCode, 'EPSG:4326', [x, y]);
      } catch (e) {
          return [x, y];
      }
  }

  toLngLat(x, y) {
      const wgs = this.toWGS84([x, y]);
      return { lng: wgs[0], lat: wgs[1] };
  }

  // L7 在单位非 degree 时通过 getLngLatExtent() 取经纬度范围，
  // 这里把投影坐标系下的 extent 四角转换回 WGS84。
  getLngLatExtent() {
      const e = this.getExtent() || [];
      const sw = this.toWGS84([e[0], e[1]]);
      const ne = this.toWGS84([e[2], e[3]]);
      return [sw[0], sw[1], ne[0], ne[1]];
  }

  static get(codeSpec) {
    for (const key in CRS) {
        if (CRS.hasOwnProperty(key)) {
            if (CRS[key].getEpsgCode && CRS[key].getEpsgCode() === codeSpec) {
                return CRS[key];
            }
        }
    }
    return null;
  }

  
  static set(crs) {
    const key = crs.getEpsgCode().replace(":", "").toUpperCase();
    keyCache.push(key);
    CRS[key] = crs;
  }
}

CRS.defaultWKTs = {
  'EPSG:4490': 'GEOGCS["China Geodetic Coordinate System 2000",DATUM["China_2000",SPHEROID["CGCS2000",6378137,298.257222101,AUTHORITY["EPSG","1024"]],AUTHORITY["EPSG","1043"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4490"]]',
  'EPSG:4214': 'GEOGCS["Beijing 1954",DATUM["Beijing_1954",SPHEROID["Krassowsky 1940",6378245,298.3],TOWGS84[15.8,-154.4,-82.3,0,0,0,0]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4214"]]',
  'EPSG:4610': 'GEOGCS["Xian 1980",DATUM["Xian_1980",SPHEROID["IAG 1975",6378140,298.257,AUTHORITY["EPSG","7049"]],AUTHORITY["EPSG","6610"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4610"]]'
};
let keyCache = [];
CRS.EPSG3857 = new CRS('EPSG:3857', [-20037508.3427892, -20037508.3427892, 20037508.3427892, 20037508.3427892]);
CRS.EPSG4326 = new CRS('EPSG:4326', [-180, -90, 180, 90]);

function revertCRS() {
  keyCache.forEach((key) => {
    if (['EPSG4490', 'EPSG4214', 'EPSG4610', 'EPSG3857', 'EPSG4326'].indexOf(key) === -1) {
      if (CRS.hasOwnProperty(key)) {
        delete CRS[key];
      }
    }
  });
  keyCache = [];
}

export default Map;
var maplibreglMock = { Map };
export { maplibreglMock, CRS, proj4, revertCRS };
