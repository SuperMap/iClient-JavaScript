---
name: 'addVectorTile'
description: '使用 ol.source.VectorTileSuperMapRest 添加 iServer 矢量瓦片图层'
---

# 添加矢量瓦片图层

OpenLayers 侧使用 `ol.source.VectorTileSuperMapRest` 作为 source，通常配合 `ol.layer.VectorTile`。REST Map 地址、source 投影和瓦片网格必须与 View 匹配。

## 基础用法

```javascript
var url = 'https://iserver.supermap.io/iserver/services/map-china/rest/maps/China';

new ol.supermap.MapService(url).getMapInfo().then(function (response) {
  var mapInfo = response.result;
  var map = new ol.Map({
    target: 'map',
    view: new ol.View(ol.supermap.viewOptionsFromMapJSON(mapInfo))
  });
  var styleHelper = new ol.supermap.VectorTileStyles({ url: url, view: map.getView() });
  var sourceOptions = ol.source.VectorTileSuperMapRest.optionsFromMapJSON(url, mapInfo);
  var layer = new ol.layer.VectorTile({
    source: new ol.source.VectorTileSuperMapRest(sourceOptions),
    style: styleHelper.getFeatureStyle
  });
  map.addLayer(layer);
}).catch(function (error) {
  console.error('矢量瓦片加载失败：', error);
});
```

## 参数

| 参数 | 类型/说明 |
|------|-----------|
| `url` | iServer REST Map 服务地址 |
| `format` | 矢量瓦片格式对象；MVT 使用 `new ol.format.MVT()` |
| `tileGrid` | 瓦片网格；必须与服务和 View 匹配 |
| `style` | Mapbox Style JSON 对象或 URL；与 `source` 配置配合使用 |
| `source` | `style` 中的 source 名称；未指定时使用样式中的第一个 source |
| `baseUrl` | `style` 含相对资源路径时用于解析资源 |
| `withCredentials` / `headers` | 请求凭据与请求头配置 |

参数详情以 `VectorTileSuperMapRest` API 记录及对应 example 为准。

## MVT 格式与 OpenLayers 样式

iClient source 默认使用 GeoJSON 格式；MVT 场景使用 `ol.format.MVT`。服务地图信息可用于推导 source options：

```javascript
var sourceOptions = ol.source.VectorTileSuperMapRest.optionsFromMapJSON(url, mapInfo);
var source = new ol.source.VectorTileSuperMapRest(sourceOptions);
var layer = new ol.layer.VectorTile({
  source: source,
  style: new ol.supermap.VectorTileStyles({ url: url, view: map.getView() }).getFeatureStyle
});
```

若使用 Mapbox Style JSON，按 source 定义传入 `style`、`source` 与 `format`；不要把 Leaflet 的 `VectorTileFormat` 枚举或 CartoCSS 配置传给 OpenLayers。

## 要素点击与高亮

```javascript
map.on('singleclick', function (event) {
  map.forEachFeatureAtPixel(event.pixel, function (feature) {
    console.log(feature.getProperties());
    return true;
  }, { hitTolerance: 5 });
});
```

点击查询使用 OpenLayers 像素命中检测。矢量瓦片渲染 feature 的属性和样式行为取决于格式及 iClient 版本；高亮样式使用 OpenLayers layer/style 或 `VectorTileStyles` 支持的方式。不要调用 Leaflet 的 `setFeatureStyle` 或 MapboxGL 的 `setFeatureState`。

## 客户端样式定制

OpenLayers 的样式通过 `ol.layer.VectorTile` 的 `style` 配置或 iClient `VectorTileStyles` 辅助类处理；不是 Leaflet CartoCSS。样式对象及 source 的准确组合按 examples 和 API 索引确认：

```text
node scripts/query-api.mjs get VectorTileSuperMapRest
node scripts/query-api.mjs get VectorTileStyles
node scripts/query-examples.mjs search "VectorTileStyles"
```

## 与 MapboxGL 的差异

| 项 | MapboxGL | OpenLayers |
|----|----------|-------------|
| 数据来源 | `addSource({ type: 'vector', tiles: [...] })` | `ol.source.VectorTileSuperMapRest` |
| 图层 | `addLayer({ id, source, type })` | `new ol.layer.VectorTile({ source })` |
| 样式 | Mapbox Style JSON 的 `layers[].paint` | OpenLayers layer style 或 iClient `VectorTileStyles` |
| 要素命中 | `queryRenderedFeatures` / feature state | `map.forEachFeatureAtPixel` |

## 坐标系说明

矢量瓦片必须与底图 View 投影、瓦片网格和 resolutions 兼容；`initMap` 场景优先使用服务信息推导配置。

> 详见：[coordinate-system.md](../../rules/coordinate-system.md)
