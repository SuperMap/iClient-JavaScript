/**
 * 图层刷新时重新获取数据源的最新范围（统一转成 4326，可直接作为 mapbox source.bounds / L7 parser.extent）。
 *
 * 来源类型由 projectInfo 的 layers（layerSourceType）提供，不从瓦片 URL 推断：
 * - 结构化数据（Data）、REST 数据服务（DataService）：由 projectInfo.datas 中的数据集信息请求服务端范围；
 * - 服务（WMSService / WMTSService / TileService / VectorTileService）：用瓦片地址（tiles）请求 capabilities / 地图信息；
 * - 其余来源（互联网底图、ZXY 等）：返回 undefined，保留原 bounds，瓦片照常刷新。
 *
 * 任何一步解析失败都返回 undefined，不影响瓦片刷新。
 */
import { FetchRequest } from '../../util/FetchRequest';
import { Util } from '../../commontypes/Util';
import { XMLParser } from 'fast-xml-parser';
import { getProjection, registerProjection, transformCoodinates, getEpsgCodeInfo } from './epsg-define';

// 与 Sources.LayerSourceType 保持一致的取值
export const LAYER_SOURCE_TYPE = Object.freeze({
  TILE: 'TileService',
  WMTS: 'WMTSService',
  WMS: 'WMSService',
  DATA: 'Data',
  GEOJSON: 'Geojson',
  DATA_SERVICE: 'DataService',
  VECTOR_TILE: 'VectorTileService',
  IMAGE_TILE: 'ImageTileService'
});

const BOUNDS_REFRESHABLE_TYPES = [
  LAYER_SOURCE_TYPE.WMS,
  LAYER_SOURCE_TYPE.WMTS,
  LAYER_SOURCE_TYPE.DATA,
  LAYER_SOURCE_TYPE.DATA_SERVICE,
  LAYER_SOURCE_TYPE.TILE,
  LAYER_SOURCE_TYPE.VECTOR_TILE
];

const DATASET_SOURCE_TYPES = [LAYER_SOURCE_TYPE.DATA, LAYER_SOURCE_TYPE.DATA_SERVICE];

/**
 * 该来源是否需要/能够重新获取范围。
 */
export function isBoundsRefreshableSource(layerSourceType) {
  return !!layerSourceType && BOUNDS_REFRESHABLE_TYPES.indexOf(layerSourceType) !== -1;
}

/**
 * url 参数大小写不统一，统一忽略大小写取值。
 */
function getParam(url, name) {
  let value;
  if (!url || !url.searchParams) {
    return value;
  }
  url.searchParams.forEach((paramValue, key) => {
    if (value === undefined && key.toLowerCase() === name.toLowerCase()) {
      value = paramValue;
    }
  });
  return value;
}

function toURL(tileUrl) {
  if (!tileUrl || !/^https?:\/\//i.test(tileUrl)) {
    return undefined;
  }
  try {
    return new URL(tileUrl);
  } catch (error) {
    return undefined;
  }
}

function getTileUrl(source) {
  const tiles = source && (source.tiles || (Array.isArray(source) ? source : undefined));
  const tileUrl = tiles && tiles[0];
  return toURL(typeof tileUrl === 'string' ? tileUrl : undefined);
}

function isValidBounds(bounds) {
  return Array.isArray(bounds) && bounds.length === 4 && bounds.every((value) => Number.isFinite(+value));
}

/**
 * extent / bounds 统一成数组后转 4326：非 4326 时按需注册投影再用 proj4 转换四个角点。
 */
function toBounds(extent, epsgCode) {
  if (!extent) {
    return undefined;
  }
  const bounds = Array.isArray(extent)
    ? extent
    : [extent.left, extent.bottom, extent.right, extent.top].map(Number);
  if (!isValidBounds(bounds)) {
    return undefined;
  }
  const projection = epsgCode ? (String(epsgCode).indexOf('EPSG:') === 0 ? String(epsgCode) : `EPSG:${epsgCode}`) : '';
  // 非 4326 需要异步注册投影，交给 toBoundsAsync；此处仅处理已是经纬度的情况
  return !projection || projection === 'EPSG:4326' || projection === 'EPSG:4490' ? bounds.map(Number) : undefined;
}

/**
 * 异步注册投影 WKT 后再转换（需要请求 iPortal epsgcode 接口时使用）。
 */
async function toBoundsAsync(extent, epsgCode, options = {}) {
  if (!extent) {
    return undefined;
  }
  const bounds = Array.isArray(extent) ? extent : [extent.left, extent.bottom, extent.right, extent.top].map(Number);
  if (!isValidBounds(bounds)) {
    return undefined;
  }
  const projection = epsgCode ? (String(epsgCode).indexOf('EPSG:') === 0 ? String(epsgCode) : `EPSG:${epsgCode}`) : '';
  if (!projection || projection === 'EPSG:4326' || projection === 'EPSG:4490') {
    return bounds.map(Number);
  }
  const { proj4, server } = options;
  if (!proj4) {
    return undefined;
  }
  try {
    if (!getProjection(projection, proj4)) {
      if (!server) {
        return undefined;
      }
      const wkt = await getEpsgCodeInfo(projection, server);
      if (!wkt) {
        return undefined;
      }
      registerProjection(projection, wkt, proj4);
    }
    const leftBottom = transformCoodinates({ coordinates: [bounds[0], bounds[1]], sourceProjection: projection, destProjection: 'EPSG:4326', proj4 });
    const rightTop = transformCoodinates({ coordinates: [bounds[2], bounds[3]], sourceProjection: projection, destProjection: 'EPSG:4326', proj4 });
    return [leftBottom[0], leftBottom[1], rightTop[0], rightTop[1]];
  } catch (error) {
    return undefined;
  }
}

function requestOptions(url, options = {}) {
  const withCredentials = options.webMapService && typeof options.webMapService.handleUrlWithCredentials === 'function'
    ? options.webMapService.handleUrlWithCredentials(url)
    : undefined;
  return {
    withCredentials,
    withoutFormatSuffix: true,
    ...(options.requestOptions || {})
  };
}

async function getJson(url, options) {
  const response = await FetchRequest.get(url, null, requestOptions(url, options));
  return response.json();
}

/**
 * 从 projectInfo.datas 中按 msDatasetId 找到数据集所在数据源。
 */
function findDataset(datas, msDatasetId) {
  if (!msDatasetId || !Array.isArray(datas)) {
    return undefined;
  }
  for (const data of datas) {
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

/**
 * 结构化数据：projectInfo.datas 上 datasetId 即 iPortal 数据 id，请求 structureddata.json 取 extent。
 */
async function getStructureDataBounds(msDatasetId, datas, options) {
  const found = findDataset(datas, msDatasetId);
  if (!found) {
    return undefined;
  }
  const datasetId = found.dataset.datasetId || found.dataset.id;
  if (!datasetId || !options.server) {
    return undefined;
  }
  const url = `${options.server}web/datas/${datasetId}/structureddata.json`;
  const info = await getJson(url, options);
  return toBoundsAsync(info && info.extent, info && info.epsgCode, options);
}

/**
 * REST 数据服务：按 datas 上的 url / dataSourceName / datasetName 请求数据集详情取 bounds。
 */
async function getRestDataBounds(msDatasetId, datas, options) {
  const found = findDataset(datas, msDatasetId);
  if (!found) {
    return undefined;
  }
  const { data, dataset } = found;
  if (!data.url || !dataset.datasetName) {
    return undefined;
  }
  // datas.url 形如 .../rest/data/datasources/name/{数据源名}，数据集详情在 /datasets/name/{数据集名}
  let requestUrl = Util.urlPathAppend(data.url, `/datasets/name/${dataset.datasetName}`);
  const credential = data.withCredential;
  if (credential && credential.key && credential.value) {
    requestUrl = Util.urlAppend(requestUrl, `${credential.key}=${credential.value}`);
  }
  const info = await getJson(requestUrl, options);
  const datasetInfo = info && info.datasetInfo;
  const epsgCode = datasetInfo && datasetInfo.prjCoordSys && datasetInfo.prjCoordSys.epsgCode;
  return toBoundsAsync(datasetInfo && datasetInfo.bounds, epsgCode, options);
}

/**
 * WMS：用瓦片地址构造 GetCapabilities，取对应图层 BoundingBox（4326）。
 */
async function getWmsBounds(url, options) {
  const version = getParam(url, 'version') || '1.1.1';
  const token = getParam(url, 'token');
  const baseUrl = `${url.origin}${url.pathname}`;
  const capabilitiesUrl = Util.urlAppend(baseUrl, `SERVICE=WMS&REQUEST=GetCapabilities&VERSION=${version}${token ? `&token=${token}` : ''}`);
  const response = await FetchRequest.get(capabilitiesUrl, null, requestOptions(capabilitiesUrl, options));
  const text = await response.text();
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', isArray: () => true });
  const capabilities = parser.parse(text);
  const capabilitiesRoot = capabilities.WMT_MS_Capabilities || capabilities.WMS_Capabilities;
  // isArray: () => true 会把根节点也包成数组，取实际Capabilities对象
  const root = capabilitiesRoot && [].concat(capabilitiesRoot)[0];
  if (!root) {
    return undefined;
  }
  const layerNames = (getParam(url, 'layers') || '').split(',').filter(Boolean);
  const capabilityNode = root.Capability && [].concat(root.Capability)[0];
  const allLayers = [].concat(capabilityNode && capabilityNode.Layer || []);
  const findByName = (layers, name) => {
    for (const layer of layers) {
      if (layer && layer.Name && [].concat(layer.Name)[0] === name) {
        return layer;
      }
      const children = layer && layer.Layer;
      if (children) {
        const found = findByName([].concat(children), name);
        if (found) {
          return found;
        }
      }
    }
    return undefined;
  };
  const matched = layerNames.map((name) => findByName(allLayers, name)).find(Boolean) || allLayers[0];
  if (!matched) {
    return undefined;
  }
  const geographic = matched.EX_GeographicBoundingBox && [].concat(matched.EX_GeographicBoundingBox)[0];
  if (geographic) {
    return toBounds([
      +geographic.westBoundLongitude,
      +geographic.southBoundLatitude,
      +geographic.eastBoundLongitude,
      +geographic.northBoundLatitude
    ]);
  }
  const latLon = matched.LatLonBoundingBox && [].concat(matched.LatLonBoundingBox)[0];
  return latLon
    ? toBounds([+latLon['@_minx'], +latLon['@_miny'], +latLon['@_maxx'], +latLon['@_maxy']])
    : undefined;
}

/**
 * WMTS：Capabilities 中按 layer / tilematrixset 取 WGS84BoundingBox。
 */
async function getWmtsBounds(url, options) {
  const token = getParam(url, 'token');
  const baseUrl = `${url.origin}${url.pathname}`;
  const capabilitiesUrl = Util.urlAppend(baseUrl, `SERVICE=WMTS&REQUEST=GetCapabilities&VERSION=1.0.0${token ? `&token=${token}` : ''}`);
  const response = await FetchRequest.get(capabilitiesUrl, null, requestOptions(capabilitiesUrl, options));
  const text = await response.text();
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    isArray: (name) => ['Layer', 'TileMatrixSet'].indexOf(name) !== -1
  });
  const capabilities = parser.parse(text);
  const contents = capabilities.Capabilities && capabilities.Capabilities.Contents;
  if (!contents) {
    return undefined;
  }
  const layerName = getParam(url, 'layer');
  const layer = (contents.Layer || []).find((item) => item['ows:Identifier'] === layerName);
  if (!layer || !layer['ows:WGS84BoundingBox']) {
    return undefined;
  }
  const box = layer['ows:WGS84BoundingBox'];
  const lower = `${box['ows:LowerCorner'] || ''}`.split(' ').map(Number);
  const upper = `${box['ows:UpperCorner'] || ''}`.split(' ').map(Number);
  return toBounds([lower[0], lower[1], upper[0], upper[1]]);
}

/**
 * ZXY 瓦片没有服务端范围接口，保留原 bounds。
 */
function isZxyTileUrl(url) {
  const path = decodeURIComponent(url.pathname);
  return /\{z\}/.test(path) && /\{x\}/.test(path) && /\{y\}/.test(path) && path.indexOf('/rest/') === -1;
}

/**
 * restMap / restjsr：请求地图信息 json 取 bounds / prjCoordSys。
 * 坐标系在 prjCoordSys.epsgCode（数值或字符串），统一经 toBoundsAsync 转到 4326；
 * 读不到时才兼容个别版本顶层 projection 字段，避免把投影坐标（如 3857 米制 bounds）当成经纬度。
 */
async function getMapServiceBounds(url, options) {
  const match = url.pathname.match(/^(.*\/rest\/maps\/[^/]+)\//) ||
    url.pathname.match(/^(.*\/restjsr\/v1\/vectortile\/maps\/[^/]+)\//);
  if (!match) {
    return undefined;
  }
  const jsonUrl = Util.urlAppend(`${url.origin}${match[1]}.json`, getParam(url, 'token') ? `token=${getParam(url, 'token')}` : '');
  const info = await getJson(jsonUrl, options);
  const prjCoordSys = info && info.prjCoordSys;
  const epsgCode = prjCoordSys && (prjCoordSys.epsgCode != null ? prjCoordSys.epsgCode : prjCoordSys.epsg);
  return toBoundsAsync(info && info.bounds, epsgCode != null ? epsgCode : (info && info.projection), options);
}

/**
 * getLayerBounds：统一入口。由调用方传入来源类型、数据集信息、瓦片地址。
 * @param {Object} params
 * @param {Object} params.source - mapbox / L7 的瓦片 source（含 tiles）
 * @param {string} params.layerSourceType - projectInfo.layers 上的 layerSourceType
 * @param {string} params.msDatasetId - 图层对应的数据集 id
 * @param {Array} params.datas - projectInfo 上的 datas
 * @param {Object} params.options - options（server / webMapService / proj4 等）
 * @returns {Promise<Array<number>|undefined>} 4326 范围，取不到时返回 undefined
 */
export async function getLayerBounds({ source, layerSourceType, msDatasetId, datas, options }) {
  if (!isBoundsRefreshableSource(layerSourceType)) {
    return undefined;
  }
  try {
    // DATA / DATA_SERVICE 的范围来自 projectInfo.datas，不依赖瓦片地址；其余来源先解析 tiles
    const needsTileUrl = DATASET_SOURCE_TYPES.indexOf(layerSourceType) === -1;
    const url = needsTileUrl ? getTileUrl(source) : undefined;
    if (needsTileUrl && !url) {
      return undefined;
    }
    switch (layerSourceType) {
      case LAYER_SOURCE_TYPE.DATA:
        return await getStructureDataBounds(msDatasetId, datas, options);
      case LAYER_SOURCE_TYPE.DATA_SERVICE:
        return await getRestDataBounds(msDatasetId, datas, options);
      case LAYER_SOURCE_TYPE.WMS:
        return await getWmsBounds(url, options);
      case LAYER_SOURCE_TYPE.WMTS:
        return await getWmtsBounds(url, options);
      case LAYER_SOURCE_TYPE.TILE:
        return isZxyTileUrl(url) ? undefined : await getMapServiceBounds(url, options);
      case LAYER_SOURCE_TYPE.VECTOR_TILE:
        return await getMapServiceBounds(url, options);
      default:
        return undefined;
    }
  } catch (error) {
    return undefined;
  }
}
