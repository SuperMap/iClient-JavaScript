/* Copyright© 2000 - 2026 SuperMap Software Co.Ltd. All rights reserved.
 * This program are made available under the terms of the Apache License, Version 2.0
 * which accompanies this distribution and is available at http://www.apache.org/licenses/LICENSE-2.0.html.*/
import { SecurityManager } from '@supermapgis/iclient-common/security/SecurityManager';
import { Unit } from '@supermapgis/iclient-common/REST';
import { Util as CommonUtil } from '@supermapgis/iclient-common/commontypes/Util';
import { ServerGeometry } from '@supermapgis/iclient-common/iServer/ServerGeometry';
import { Util } from '../core/Util';
import TileImage from 'ol/source/TileImage';
import TileRange from 'ol/TileRange';
import Geometry from 'ol/geom/Geometry';
import * as olSize from 'ol/size';
import * as olTilegrid from 'ol/tilegrid';
import TileGrid from 'ol/tilegrid/TileGrid';

function getOverflowTileCount(overflowTiles) {
  return Math.max(0, Math.floor(Number(overflowTiles) || 0));
}

function wrapTileGridWithOverflow(tileGrid, overflowTiles) {
  const overflowTileCount = getOverflowTileCount(overflowTiles);
  if (!tileGrid || !overflowTileCount) {
    return tileGrid;
  }

  const wrappedTileGrid = Object.create(tileGrid);
  wrappedTileGrid.overflowTiles = overflowTileCount;
  wrappedTileGrid.getTileRangeForExtentAndZ = function (extent, z, tempTileRange) {
    const tileRange = tileGrid.getTileRangeForExtentAndZ(extent, z, tempTileRange);
    if (!tileRange) {
      return tileRange;
    }
    tileRange.minX -= overflowTileCount;
    tileRange.maxX += overflowTileCount;
    tileRange.minY -= overflowTileCount;
    tileRange.maxY += overflowTileCount;
    return tileRange;
  };
  wrappedTileGrid.getFullTileRange = function (z) {
    const tileRange = tileGrid.getFullTileRange ? tileGrid.getFullTileRange(z) : null;
    if (!tileRange) {
      return tileRange;
    }
    return new TileRange(
      tileRange.minX - overflowTileCount,
      tileRange.maxX + overflowTileCount,
      tileRange.minY - overflowTileCount,
      tileRange.maxY + overflowTileCount
    );
  };
  return wrappedTileGrid;
}

/**
 * @class TileSuperMapRest
 * @browsernamespace ol.source
 * @category iServer Map Tile
 * @modulecategory Mapping
 * @classdesc 以地图瓦片的方式展示 SuperMap iServer 的 REST 地图服务的地图。它通过调用 TileImage 接口获取地图瓦片。
 * @param {Object} options - 参数。
 * @param {string} options.url - 服务地址，例如: http://{ip}:{port}/iserver/services/map-world/rest/maps/World。
 * @param {Array.<string>} options.urls - 服务地址数组，例如: http://{ip}:{port}/iserver/services/map-world/rest/maps/World。
 * @param {ol.tilegrid.TileGrid} [options.tileGrid] - 瓦片网格对象。当不指定时，会通过 options.extent 或投影范围生成。
 * @param {boolean} [options.redirect = false] - 是否重定向。
 * @param {boolean} [options.transparent = true] - 瓦片是否透明。
 * @param {boolean} [options.cacheEnabled = true] - 是否使用服务端的缓存。
 * @param {Object} [options.prjCoordSys] - 请求的地图的坐标参考系统。当此参数设置的坐标系统不同于地图的原有坐标系统时，系统会进行动态投影，并返回动态投影后的地图瓦片。例如：{"epsgCode":3857}。
 * @param {string} [options.layersID] - 获取进行切片的地图图层 ID，即指定进行地图切片的图层，可以是临时图层集，也可以是当前地图中图层的组合。
 * @param {boolean} [options.clipRegionEnabled = false] - 是否只地图只显示该区域覆盖的部分。true 表示地图只显示该区域覆盖的部分。
 * @param {ol.geom.Geometry} [options.clipRegion] - 地图显示裁剪的区域。是一个面对象，当 clipRegionEnabled = true 时有效，即地图只显示该区域覆盖的部分。
 * @param {boolean} [options.overlapDisplayed = false] - 地图对象在同一范围内时，是否重叠显示。如果为 true，则同一范围内的对象会直接压盖；如果为 false 则通过 overlapDisplayedOptions 控制对象不压盖显示。
 * @param {OverlapDisplayedOptions} [options.overlapDisplayedOptions] - 避免地图对象压盖显示的过滤选项，当 overlapDisplayed 为 false 时有效，用来增强对地图对象压盖时的处理。
 * @param {string} [options.tileversion] - 切片版本名称，_cache 为 true 时有效。
 * @param {string} [options.tileProxy] - 服务代理地址。
 * @param {string} [options.format = 'png'] - 瓦片表述类型，支持 "png" 、"webp"、"bmp" 、"jpg"、"gif" 等图片类型。
 * @param {(NDVIParameter|HillshadeParameter)} [options.rasterfunction] - 栅格分析参数。
 * @param {Object.<string, string>} [options.displayFilters] - 图层的显示过滤条件，用于限制图层中可显示的要素。
 * 参数结构：
 * {
 * "&lt;layerName1&gt;": "{displayFilter}",
 * "&lt;layerName2&gt;": "{displayFilter}"
 * }
 * 其中，
 * &lt;layerName&gt; 为地图中某图层名称，可从 layer 资源响应体参数 name 中获取；
 * {displayFilter} 为属性过滤条件，仅对数据中存在的属性生效。
 * 当前仅支持对工作空间数据源发布的地图进行属性过滤，支持对多图层同时过滤。
 * @param {ChartSettingS57|ChartSettingS100} [options.chartSetting] - 海图显示参数设置类，用于管理海图显示环境，包括海图的显示模式、显示类型名称、颜色模式、安全水深线等各种显示风格。
 * @param {number} [options.overflowTiles = 0] - 在当前视口范围外额外渲染的瓦片圈数。为 1 时上下左右各多请求一圈瓦片，可用于缓解符号在图层范围边缘被裁切的问题。
 * @extends {ol.source.TileImage}
 * @usage
 */
export class TileSuperMapRest extends TileImage {
    constructor(options) {
      options = options || {};
      options.attributions =
        options.attributions || 'Map Data <span>© SuperMap iServer</span> with <span>© SuperMap iClient</span>';

      options.format = options.format ? options.format : 'png';
      const tileGrid = wrapTileGridWithOverflow(options.tileGrid, options.overflowTiles);

      super({
        attributions: options.attributions,
        cacheSize: options.cacheSize,
        crossOrigin: options.crossOrigin,
        logo: Util.getOlVersion() === '4' ? options.logo : null,
        opaque: options.opaque,
        projection: options.projection,
        reprojectionErrorThreshold: options.reprojectionErrorThreshold,
        state: options.state,
        tileClass: options.tileClass,
        tileGrid: tileGrid,
        tileLoadFunction: options.tileLoadFunction,
        tilePixelRatio: options.tilePixelRatio,
        tileUrlFunction: options.tileUrlFunction || tileUrlFunction,
        wrapX: options.wrapX !== undefined ? options.wrapX : false,
        cacheEnabled: options.cacheEnabled,
        layersID: options.layersID
      });
      if (options.tileProxy) {
        this.tileProxy = options.tileProxy;
      }
      options.tileGrid = tileGrid;
      this.options = options;
      //当前切片在切片集中的index
      this.tileSetsIndex = -1;
      this.tempIndex = -1;
      this._paramsVersion = 0;
      this.dpi = this.options.dpi || 96;
      if (options.url) {
        this._urls = expandUrl(options.url);
        if (this._urls.length === 1) {
          this._tileImageUrl = CommonUtil.urlPathAppend(this._urls[0], 'tileImage.' + options.format);
        }
      } else {
        this._urls = options.urls;
      }
      var me = this;

      /**
       * @function TileSuperMapRest.prototype.getAllRequestParams
       * @description 获取全部请求参数。
       */
      function getAllRequestParams(layerUrlPrefix) {
        var me = this,
          params = {};

        params['redirect'] = options.redirect !== undefined ? options.redirect : false;
        //切片是否透明
        params['transparent'] = options.transparent !== undefined ? options.transparent : true;
        params['cacheEnabled'] = !(options.cacheEnabled === false);
        //存储一个cacheEnabled参数
        me.cacheEnabled = params['cacheEnabled'];
        params['_cache'] = params['cacheEnabled'];

        //设置切片原点
        if (this.origin) {
          params['origin'] = JSON.stringify({
            x: this.origin[0],
            y: this.origin[1]
          });
        }

        if (options.prjCoordSys) {
          params['prjCoordSys'] = JSON.stringify(options.prjCoordSys);
        }

        if (options.layersID) {
          params['layersID'] = options.layersID.toString();
        }

        if (options.clipRegion instanceof Geometry) {
          options.clipRegionEnabled = true;
          options.clipRegion = Util.toSuperMapGeometry(options.clipRegion);
          options.clipRegion = CommonUtil.toJSON(ServerGeometry.fromGeometry(options.clipRegion));
          params['clipRegionEnabled'] = options.clipRegionEnabled;
          params['clipRegion'] = JSON.stringify(options.clipRegion);
        }

        if (!options.overlapDisplayed) {
          params['overlapDisplayed'] = false;
          if (options.overlapDisplayedOptions) {
            params['overlapDisplayedOptions'] = me.overlapDisplayedOptions.toString();
          }
        } else {
          params['overlapDisplayed'] = true;
        }

        if (params.cacheEnabled && options.tileversion) {
          params['tileversion'] = options.tileversion.toString();
        }
        if (options.rasterfunction) {
          params['rasterfunction'] = JSON.stringify(options.rasterfunction);
        }
        if (options.displayFilters) {
          params['displayFilters'] = JSON.stringify(options.displayFilters);
        }
        if (options.chartSetting) {
          params['chartSetting'] = JSON.stringify(options.chartSetting);
        }
        const credential = SecurityManager.getCredential(layerUrlPrefix);
        if (credential) {
          params[credential.name] = credential.value;
        }
        return params;
      }

      /**
       * @function TileSuperMapRest.prototype.getFullRequestUrl
       * @description 获取完整的请求地址。
       */
      function getFullRequestUrl(tileCoord) {
        //非urls的情况，尽可能复用url，减少拼接字符串
        if (this._tileImageUrl) {
          if (this._paramsChanged) {
            this._tileImageWithParamsUrl = createLayerUrl.call(this, this._tileImageUrl);
            this._paramsChanged = false;
          }
          return this._tileImageWithParamsUrl || createLayerUrl.call(this, this._tileImageUrl);
        }

        const layerUrlPrefix = CommonUtil.urlPathAppend(
          random(tileCoord, this._urls),
          `tileImage.${this.options.format}`
        );
        if (this._paramsChanged) {
          this._paramsChanged = false;
        }
        return createLayerUrl.call(this, layerUrlPrefix);
      }

      /**
       * @function TileSuperMapRest.prototype.createLayerUrl
       * @description 获取新建图层地址。
       */
      function createLayerUrl(layerUrlPrefix) {
        this.requestParams = this.requestParams || getAllRequestParams.call(this, layerUrlPrefix);
        return CommonUtil.urlAppend(layerUrlPrefix, CommonUtil.getParameterString(this.requestParams));
      }
      /**
       * Copyright 2005-present, OpenLayers Contributors
       */
      function expandUrl(url) {
        const urls = [];
        let match = /\{([a-z])-([a-z])\}/.exec(url);
        if (match) {
          // char range
          const startCharCode = match[1].charCodeAt(0);
          const stopCharCode = match[2].charCodeAt(0);
          let charCode;
          for (charCode = startCharCode; charCode <= stopCharCode; ++charCode) {
            urls.push(url.replace(match[0], String.fromCharCode(charCode)));
          }
          return urls;
        }
        match = /\{(\d+)-(\d+)\}/.exec(url);
        if (match) {
          // number range
          const stop = parseInt(match[2], 10);
          for (let i = parseInt(match[1], 10); i <= stop; i++) {
            urls.push(url.replace(match[0], i.toString()));
          }
          return urls;
        }
        urls.push(url);
        return urls;
      }
      function random(tileCoord, urls) {
        const a = (tileCoord[1] << tileCoord[0]) + tileCoord[2];
        const b = urls.length;
        const r = a % b;
        return urls[r * b < 0 ? r + b : r];
      }

      function tileUrlFunction(tileCoord, pixelRatio, projection) {
        if (!me.tileGrid) {
          if (options.extent) {
            me.tileGrid = wrapTileGridWithOverflow(TileSuperMapRest.createTileGrid(options.extent), options.overflowTiles);
            if (me.resolutions) {
              me.tileGrid.resolutions = me.resolutions;
            }
          } else {
            if (projection.getCode() === 'EPSG:3857') {
              me.tileGrid = wrapTileGridWithOverflow(
                TileSuperMapRest.createTileGrid([
                  -20037508.3427892, -20037508.3427892, 20037508.3427892, 20037508.3427892
                ]),
                options.overflowTiles
              );
              me.extent = [-20037508.3427892, -20037508.3427892, 20037508.3427892, 20037508.3427892];
            }
            if (projection.getCode() === 'EPSG:4326') {
              me.tileGrid = wrapTileGridWithOverflow(
                TileSuperMapRest.createTileGrid([-180, -90, 180, 90]),
                options.overflowTiles
              );
              me.extent = [-180, -90, 180, 90];
            }
          }
        }
        me.origin = me.tileGrid.getOrigin(0);
        var z = tileCoord[0];
        var x = tileCoord[1];
        var y = ['4', '5'].indexOf(Util.getOlVersion()) > -1 ? -tileCoord[2] - 1 : tileCoord[2];
        var resolution = me.tileGrid.getResolution(z);
        var dpi = me.dpi || 96;
        var unit = projection.getUnits() || Unit.DEGREE;
        var scale = Util.resolutionToScale(resolution, dpi, unit);
        var tileSize = olSize.toSize(me.tileGrid.getTileSize(z, me.tmpSize));
        var layerUrl = getFullRequestUrl.call(me, tileCoord);
        var url =
          layerUrl +
          encodeURI('&x=' + x + '&y=' + y + '&width=' + tileSize[0] + '&height=' + tileSize[1] + '&scale=' + scale);
        //支持代理
        if (me.tileProxy) {
          url = me.tileProxy + encodeURIComponent(url);
        }
        if (!me.cacheEnabled) {
          url += '&_t=' + new Date().getTime();
        }
        return url;
      }
    }

    /**
     * @function TileSuperMapRest.prototype.setTileSetsInfo
     * @description 设置瓦片集信息。
     * @param {Object} tileSets - 瓦片集合。
     */
    setTileSetsInfo(tileSets) {
        this.tileSets = tileSets;
        if (Util.isArray(this.tileSets)) {
            this.tileSets = tileSets[0];
        }
        if (!this.tileSets) {
            return;
        }
        this.dispatchEvent({
            type: 'tilesetsinfoloaded',
            value: {
                tileVersions: this.tileSets.tileVersions
            }
        });
        this.changeTilesVersion();
    }

    /**
     * @function TileSuperMapRest.prototype.lastTilesVersion
     * @description 请求上一个版本切片，并重新绘制。
     */
    lastTilesVersion() {
        this.tempIndex = this.tileSetsIndex - 1;
        this.changeTilesVersion();
    }

    /**
     * @function TileSuperMapRest.prototype.nextTilesVersion
     * @description 请求下一个版本切片，并重新绘制。
     */
    nextTilesVersion() {
        this.tempIndex = this.tileSetsIndex + 1;
        this.changeTilesVersion();
    }

    /**
     * @function TileSuperMapRest.prototype.changeTilesVersion
     * @description 切换到某一版本的切片，并重绘。通过 this.tempIndex 保存需要切换的版本索引。
     */
    changeTilesVersion() {
        var me = this;
        //切片版本集信息是否存在
        if (me.tileSets == null) {
            return;
        }
        if (me.tempIndex === me.tileSetsIndex || this.tempIndex < 0) {
            return;
        }
        //检测index是否可用
        var tileVersions = me.tileSets.tileVersions;
        if (tileVersions && me.tempIndex < tileVersions.length && me.tempIndex >= 0) {
            var name = tileVersions[me.tempIndex].name;
            var result = me.mergeTileVersionParam(name);
            if (result) {
                me.tileSetsIndex = me.tempIndex;
                me.dispatchEvent({
                    type: 'tileversionschanged',
                    value: {
                        tileVersion: tileVersions[me.tempIndex]
                    }
                });
            }
        }
    }

    /**
     * @function TileSuperMapRest.prototype.updateCurrentTileSetsIndex
     * @description 更新当前切片集索引，目前主要提供给控件使用。
     * @param {number} index - 索引号。
     */
    updateCurrentTileSetsIndex(index) {
        this.tempIndex = index;
    }

    /**
     * @function TileSuperMapRest.prototype.mergeTileVersionParam
     * @description 更改 URL 请求参数中的切片版本号，并重绘。
     * @param {Object} version - 版本信息。
     * @returns {boolean} 是否成功。
     */
    mergeTileVersionParam(version) {
        if (version) {
            this.requestParams['tileversion'] = version;
            this._paramsChanged = true;
            this.refresh();
            return true;
        }
        return false;
    }

    /**
     * @function TileSuperMapRest.optionsFromMapJSON
     * @description 从 MapJSON 中获取参数对象。
     * @param {string} url - 服务地址。
     * @param {Object} mapJSONObj - 地图 JSON 对象。
     */
    static optionsFromMapJSON(url, mapJSONObj) {
        var options = {
        };
        if (mapJSONObj.tileFormat) {
          options.format = mapJSONObj.tileFormat;
        }
        if (mapJSONObj.origin) {
          options.origin = mapJSONObj.origin;
        }
        options.url = url;
        options.crossOrigin = 'anonymous';
        var extent = [mapJSONObj.bounds.left, mapJSONObj.bounds.bottom, mapJSONObj.bounds.right, mapJSONObj.bounds.top];
        const { visibleScales, bounds, dpi, coordUnit } = mapJSONObj;
        var resolutions = Util.scalesToResolutions(visibleScales, bounds, dpi, coordUnit);
        options.tileGrid = new TileGrid({
            extent: extent,
            resolutions: resolutions,
            tileSize: mapJSONObj.tileSize || 256
        });
        return options;
    }

    /**
     * @function TileSuperMapRest.createTileGrid
     * @description 创建切片网格。
     * @param {number} extent - 长度。
     * @param {number} maxZoom - 最大的放大级别。
     * @param {number} minZoom - 最小的放大级别。
     * @param {number} tileSize - 瓦片的尺寸。
     * @param {number} origin - 原点。
     * */
    static createTileGrid(extent, maxZoom, minZoom, tileSize, origin) {
        var tilegrid = olTilegrid.createXYZ({
            extent: extent,
            maxZoom: maxZoom,
            minZoom: minZoom,
            tileSize: tileSize
        });
        return new TileGrid({
            extent: extent,
            minZoom: minZoom,
            origin: origin,
            resolutions: tilegrid.getResolutions(),
            tileSize: tilegrid.getTileSize()
        });
    }

    /**
     * @function  TileSuperMapRest.updateParams
     * @description 更新参数。
     * @param {Object} params - 参数对象。
     * @version 11.2.0
     */
    updateParams(params) {
      Object.assign(this.options, params);
      if (this.requestParams) {
        Object.assign(this.requestParams, params);
      }
      this._paramsChanged = true;
      this.setKey(String(++this._paramsVersion));
      this.refresh();
    }
}
