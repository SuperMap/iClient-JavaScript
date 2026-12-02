---
name: 'initMap'
description: '使用 ol.supermap.initMap 根据 iServer 地图服务创建 OpenLayers 地图与底图'
---

# initMap - 地图服务初始化地图

## 使用场景

- URL 包含 `/rest/maps/`。
- 希望按 iServer 地图信息推导 View 投影、中心、分辨率和底图瓦片选项。
- 默认创建 `ol.layer.Tile`，其 source 为 iClient `ol.source.TileSuperMapRest`。

## 模板

```html
<div id="map" style="width:100%;height:100vh"></div>
<script>
  var mapUrl = 'https://iserver.supermap.io/iserver/services/map-world/rest/maps/World';

  ol.supermap.initMap(mapUrl, {
    mapOptions: { target: 'map' },
    viewOptions: {},
    layerOptions: {},
    sourceOptions: {}
  }).then(function (result) {
    var map = result.map;
    map.addControl(new ol.control.ScaleLine());
  }).catch(function (error) {
    console.error('地图初始化失败：', error);
  });
</script>
```

## 参数

| 参数 | 类型 | 说明 |
|------|------|------|
| `url` | string | iServer REST 地图服务地址，形如 `.../rest/maps/{mapName}` |
| `options.mapOptions` | Object | 传给 `ol.Map` 的选项；默认 target 为 `map`，可用 `target` 覆盖 |
| `options.viewOptions` | Object | 合并到服务推导的 `ol.View` 选项，例如 `center`、`zoom`、`projection` |
| `options.layerOptions` | Object | 传给底图 `ol.layer.Tile` 的选项 |
| `options.sourceOptions` | Object | 传给 `ol.source.TileSuperMapRest` 的选项 |
| `options.proxy` | string | 服务代理地址 |
| `options.withCredentials` | boolean | 请求是否携带凭据 |
| `options.crossOrigin` | boolean | 是否允许跨域请求 |
| `options.headers` | Object | 请求头 |

**返回值**：Promise，解析为 `{ map, source, layer }`。

## 关键要点

1. `initMap` 是异步函数；在 Promise 完成后使用返回的地图和图层。
2. 默认 target 为 `map`；`mapOptions.target` 可指定其他容器，容器需要有宽高。
3. 视图选项放在 `viewOptions`，地图选项放在 `mapOptions`；不要把 `center` 误放到顶层 options。
4. OpenLayers `View` 中心使用视图投影坐标。若服务投影未知，先使用服务默认 View，再用该 View 的投影转换经纬度。
5. 底图已由 `initMap` 添加；新增叠加层调用 `map.addLayer(layer)`。

```javascript
ol.supermap.initMap(mapUrl).then(function ({ map }) {
  var projection = map.getView().getProjection();
  map.getView().setCenter(ol.proj.fromLonLat([116.39, 39.9], projection));
  map.getView().setZoom(5);
}).catch(function (error) {
  console.error('地图初始化失败：', error);
});
```

## 叠加其他服务

```javascript
ol.supermap.initMap(mapUrl).then(function ({ map, layer }) {
  var overlay = new ol.layer.Tile({
    source: new ol.source.TileSuperMapRest({
      url: overlayMapUrl
    }),
    opacity: 0.6
  });
  map.addLayer(overlay);

  var features = new ol.format.GeoJSON().readFeatures(geojson, {
    dataProjection: 'EPSG:4326',
    featureProjection: map.getView().getProjection()
  });
  var geojsonLayer = new ol.layer.Vector({
    source: new ol.source.Vector({ features: features })
  });
  map.addLayer(geojsonLayer);

  console.log('底图图层：', layer);
}).catch(function (error) {
  console.error('地图初始化失败：', error);
});
```

矢量瓦片请使用 `ol.layer.VectorTile` 与 `ol.source.VectorTileSuperMapRest`；详见 [vector-tile.md](../mapping/vector-tile.md)。所有叠加源必须与地图 View 的投影和瓦片网格匹配。

## TileSuperMapRest 图层参数

以下参数可通过 `sourceOptions` 传给 `ol.source.TileSuperMapRest`。地图信息已知时优先由 `initMap` 推导瓦片网格。

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `url` / `urls` | string / Array\<string\> | — | iServer REST Map 服务地址或地址数组 |
| `tileGrid` | `ol.tilegrid.TileGrid` | 服务信息推导 | 瓦片网格；origin、resolutions 与 View 必须匹配 |
| `format` | string | `'png'` | 瓦片格式，如 `png`、`webp`、`jpg` |
| `transparent` | boolean | `true` | 是否请求透明瓦片 |
| `cacheEnabled` | boolean | `true` | 是否使用服务端缓存 |
| `tileProxy` | string | — | 服务代理地址 |
| `layersID` | string | — | 指定参与切片的地图图层 ID |
| `overflowTiles` | number | `0` | 视口外额外渲染的瓦片圈数 |
| `layerOptions.opacity` | number | `1` | 底图图层透明度，范围 0–1 |

准确的 source 参数以 `TileSuperMapRest` API 记录为准：

```javascript
node scripts/query-api.mjs get TileSuperMapRest
```

## 替代方案：MapService + 手动 ol.Map

需要自行控制地图创建时，先读取地图信息，再用 iClient 帮助函数创建 View 和 source：

```javascript
new ol.supermap.MapService(mapUrl).getMapInfo().then(function (response) {
  var mapInfo = response.result;
  var map = new ol.Map({
    target: 'map',
    view: new ol.View(ol.supermap.viewOptionsFromMapJSON(mapInfo))
  });
  var sourceOptions = ol.source.TileSuperMapRest.optionsFromMapJSON(mapUrl, mapInfo, true);
  var layer = new ol.layer.Tile({
    source: new ol.source.TileSuperMapRest(sourceOptions)
  });
  map.addLayer(layer);
}).catch(function (error) {
  console.error('读取地图信息失败：', error);
});
```

## 坐标系说明

> 详见：[coordinate-system.md](../../rules/coordinate-system.md)
