---
name: 'addWMS'
description: '使用 OpenLayers ol.source.TileWMS 加载 OGC WMS 服务'
---

# 添加 WMS 图层

OpenLayers 原生 WMS source 为 `ol.source.TileWMS`，通过 `ol.layer.Tile` 加入地图；iClient OpenLayers 不使用 `WMSLayer` 类。

## 基础用法

```javascript
var wmsUrl = 'https://iserver.supermap.io/iserver/services/map-china/wms111/China';
var wmsLayer = new ol.layer.Tile({
  opacity: 0.7,
  source: new ol.source.TileWMS({
    url: wmsUrl,
    params: {
      LAYERS: 'China',
      FORMAT: 'image/png',
      VERSION: '1.1.1',
      TRANSPARENT: true
    },
    crossOrigin: 'anonymous'
  })
});
map.addLayer(wmsLayer);
```

## 参数

| 参数 | 类型 | 默认值/说明 |
|------|------|-------------|
| `url` | string | WMS GetMap 服务地址 |
| `params.LAYERS` | string | **必填**；必须与 GetCapabilities 中的图层 `Name` 一致 |
| `params.STYLES` | string | 样式名；默认空字符串 |
| `params.FORMAT` | string | 出图 MIME 类型，如 `image/png` |
| `params.VERSION` | string | WMS 版本；OpenLayers 默认 `1.3.0` |
| `params.TRANSPARENT` | boolean | 需要透明叠加时设置为 `true` |
| `projection` | ProjectionLike | source 投影；必须与服务 CRS 和 View 配置相符 |
| `crossOrigin` | string | 需要读取瓦片像素时按服务 CORS 配置设置 |
| `opacity` | number | `ol.layer.Tile` 透明度，范围 0–1 |

`WIDTH`、`HEIGHT`、`BBOX` 和 `CRS`（低于 WMS 1.3.0 时使用 `SRS`）由 `TileWMS` 根据地图请求生成；不要手工拼接。

## 图层名从 GetCapabilities 获取

`LAYERS` 必须使用 GetCapabilities 中 `<Layer><Name>`，不是 `<Title>`；名称大小写应与服务返回值一致。

```javascript
fetch(wmsUrl + '?service=WMS&request=GetCapabilities')
  .then(function (response) {
    if (!response.ok) throw new Error('Capabilities 请求失败：' + response.status);
    return response.text();
  })
  .then(function (xml) {
    var capabilities = new ol.format.WMSCapabilities().read(xml);
    console.log(capabilities.Capability.Layer);
  })
  .catch(function (error) {
    console.error('读取 WMS Capabilities 失败：', error);
  });
```

完整的 Capabilities 解析流程见 [ogc-capabilities.md](../utils/ogc-capabilities.md)。

## WMS 1.3.0 坐标轴顺序

WMS 1.3.0 按 CRS 定义的坐标轴顺序解释请求范围；EPSG:4326 的轴序与 WMS 1.1.1 的 `SRS` 语义不同。使用服务支持的 `VERSION` 和 CRS，不要手动拼接 `BBOX`；出现空白或错位时检查实际 GetMap 请求中的版本、CRS/SRS 和范围。

## 唯一正确写法

```javascript
// 正确：用 TileWMS 构造 source，再由 Tile 图层加入地图
var source = new ol.source.TileWMS({
  url: wmsUrl,
  params: { LAYERS: 'China', FORMAT: 'image/png', TRANSPARENT: true }
});
map.addLayer(new ol.layer.Tile({ source: source }));

// 错误：iClient OpenLayers 没有 WMSLayer 类
new ol.supermap.WMSLayer(wmsUrl, { layers: 'China' });

// 错误：不要手工拼接 BBOX 和瓦片 URL 模板
new ol.source.XYZ({ url: wmsUrl + '?bbox={bbox-epsg-3857}' });
```

## 与 MapboxGL 的差异

| 项 | MapboxGL | OpenLayers |
|----|----------|-------------|
| source | `addSource({ type: 'raster', tiles: [...] })` | `new ol.source.TileWMS({ url, params })` |
| 图层 | `addLayer({ type: 'raster', source })` | `new ol.layer.Tile({ source })` |
| BBOX | 可能需要在模板中配置 | 由 `TileWMS` 按地图请求生成，不要手拼 |
| WMS 参数 | 放在请求 URL 模板 | 放在 `params`，如 `LAYERS`、`VERSION`、`CRS` |

> 坐标系与叠加规则详见：[coordinate-system.md](../../rules/coordinate-system.md)
