---
name: 'addWMTS'
description: '使用 OpenLayers WMTS capabilities 构造 WMTS source'
---

# 添加 WMTS 图层

OpenLayers 使用 `ol.source.WMTS`，并通过 `ol.layer.Tile` 显示。优先从 GetCapabilities 解析 source options，避免手工猜测矩阵标识、原点和 resolutions。

## 基础用法

```javascript
fetch(capabilitiesUrl)
  .then(function (response) {
    if (!response.ok) throw new Error('WMTS Capabilities 请求失败：' + response.status);
    return response.text();
  })
  .then(function (xml) {
    var capabilities = new ol.format.WMTSCapabilities().read(xml);
    var options = ol.source.WMTS.optionsFromCapabilities(capabilities, {
      layer: 'China',
      matrixSet: 'GoogleMapsCompatible_China',
      style: 'default'
    });
    if (!options) throw new Error('Capabilities 中找不到指定 layer/matrixSet');
    map.addLayer(new ol.layer.Tile({
      source: new ol.source.WMTS(options),
      opacity: 0.7
    }));
  })
  .catch(function (error) {
    console.error('WMTS 初始化失败：', error);
  });
```

## 参数

| 参数 | 类型/说明 |
|------|-----------|
| `url` / `urls` | WMTS GetTile 地址或地址数组 |
| `layer` | Capabilities 中的图层 Identifier |
| `matrixSet` | 图层链接的 TileMatrixSet Identifier |
| `style` | 图层样式 Identifier |
| `format` | 服务提供的瓦片 MIME 类型 |
| `requestEncoding` | `KVP` 或 `REST`，以服务 Capabilities 为准 |
| `projection` | 与 TileMatrixSet 的 SupportedCRS 匹配 |
| `tileGrid` | WMTS 瓦片网格，包含 resolutions、origin、矩阵标识 |
| `dimensions` | 服务声明的额外维度参数 |

优先将 GetCapabilities 解析结果交给 `ol.source.WMTS.optionsFromCapabilities`，不要手填缺少依据的矩阵参数。

## KVP 与 REST

WMTS 支持 KVP 与 RESTful 请求编码。使用 Capabilities 中声明的 GetTile 操作与资源模板；`optionsFromCapabilities` 会依据服务文档生成 source options。不要把 Leaflet `WMTSLayer` 的 URL 规则或 MapboxGL 瓦片模板直接用于 OpenLayers。

```javascript
var options = ol.source.WMTS.optionsFromCapabilities(capabilities, {
  layer: layerIdentifier,
  matrixSet: matrixSetIdentifier,
  requestEncoding: 'KVP'
});
if (!options) throw new Error('Capabilities 中没有匹配的 WMTS 配置');
var source = new ol.source.WMTS(options);
```

## matrixIds：非标准矩阵标识

iServer 的 TileMatrix Identifier 可能不是连续数字。不要假定它等于 OpenLayers zoom；通过 Capabilities 生成 `tileGrid` 和矩阵标识：

```javascript
var options = ol.source.WMTS.optionsFromCapabilities(capabilities, {
  layer: 'China',
  matrixSet: 'CUSTOM_China'
});
if (!options || !options.tileGrid) {
  throw new Error('Capabilities 中缺少所需的 WMTS TileMatrixSet');
}
var source = new ol.source.WMTS(options);
```

若必须手动创建 `ol.tilegrid.WMTS`，其 `matrixIds`、origin、resolutions、tileSize 必须逐项来自对应 TileMatrixSet。

## 手动创建地图时的 CRS 配置

WMTS 的 TileGrid 和 View 投影必须与服务的 `SupportedCRS` 匹配。手动配置时同时提供兼容的 View projection 和 `ol.tilegrid.WMTS`；不要仅替换 endpoint 或投影字符串。优先由 `optionsFromCapabilities` 生成 source options，再据此设置 View。

## 常见错误

- 使用 `<Title>` 代替图层 `Identifier`，或选错 `TileMatrixSetLink`。
- 把 Leaflet 的 zoom 级别直接当作 WMTS `matrixId`。
- 手写不匹配的 `origin`、`resolutions`、`tileSize` 或 `SupportedCRS`。
- 服务端不允许跨域时直接在浏览器请求；应报告 CORS 问题并使用受控代理。

> 坐标系与 TileGrid 匹配规则详见：[coordinate-system.md](../../rules/coordinate-system.md)
