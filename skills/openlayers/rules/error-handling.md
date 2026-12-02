# SuperMap iClient for OpenLayers 错误处理指南

## 常见错误

### 错误 1：使用旧版 / Leaflet / MapboxGL 命名空间

**错误代码**：
```javascript
var map = new SuperMap.Map('map');                      // 错误：旧版 API
var service = new L.supermap.QueryService(url);         // 错误：Leaflet 命名空间
```

**正确代码**：
```javascript
var map = new ol.Map({ target: 'map', view: new ol.View({ center: [0, 0], zoom: 2 }) });
var service = new ol.supermap.QueryService(url);
```

OpenLayers 原生类位于 `ol.*`；iClient 扩展位于 `ol.supermap.*` 或 `ol.source.*`。

---

### 错误 2：target 与 DOM 容器不匹配

`ol.Map` 的 `target` 必须引用实际存在的 DOM 元素或元素 id。`ol.supermap.initMap` 默认 target 为 `map`，可用 `mapOptions.target` 覆盖。

**错误代码**：
```html
<div id="container" style="height:100%"></div>
<script>
  ol.supermap.initMap(url, { mapOptions: { target: 'map' } }); // 错误：没有 id="map"
</script>
```

**正确代码**：
```html
<div id="container" style="width:100%;height:100vh"></div>
<script>
  ol.supermap.initMap(url, { mapOptions: { target: 'container' } });
</script>
```

---

### 错误 3：容器高度为 0 或尺寸变化后未更新

```html
<div id="map"></div> <!-- 错误：没有实际高度 -->
```

容器必须有非零宽高。布局尺寸变化后调用 `map.updateSize()`。

---

### 错误 4：initMap 尚未完成就使用 map

`ol.supermap.initMap` 返回 Promise；必须在完成后使用其 `{ map, source, layer }` 结果，并处理错误。

```javascript
ol.supermap.initMap(mapUrl, { mapOptions: { target: 'map' } })
  .then(function ({ map }) {
    map.addLayer(overlayLayer);
  })
  .catch(function (error) {
    console.error('地图服务初始化失败：', error);
  });
```

不要在 Promise 完成前访问地图结果，也不要用空地图或成功形状的默认值掩盖服务失败。

---

### 错误 5：混淆 source 与 layer

OpenLayers 的 source 需要交给对应 layer；`map.addLayer` 接受图层，不接受 MapboxGL 的 source/layer JSON。

```javascript
// 错误：不是 OpenLayers 的图层构造方式
map.addLayer({ id: 'overlay', type: 'raster', source: 'overlay' });

// 正确
var layer = new ol.layer.Tile({
  source: new ol.source.TileWMS({ url: wmsUrl, params: { LAYERS: 'China' } })
});
map.addLayer(layer);
```

---

### 错误 6：经纬度直接作为默认 View center

OpenLayers 坐标数组为 `[x, y]`；经纬度一般写作 `[longitude, latitude]`，但默认 EPSG:3857 View 的 center 需要投影坐标。

```javascript
// 错误：把经纬度直接放入 Web Mercator View
new ol.View({ center: [116.39, 39.9], zoom: 5 });

// 正确：转换到目标 View 投影
var projection = map.getView().getProjection();
map.getView().setCenter(ol.proj.fromLonLat([116.39, 39.9], projection));
```

GeoJSON 的标准坐标仍是 `[longitude, latitude]`；读取时明确设置 `dataProjection` / `featureProjection`。

---

### 错误 7：WMS / WMTS 使用错误的 source 或手拼瓦片 URL

```javascript
// 错误：iClient OpenLayers 没有 WMSLayer 类
new ol.supermap.WMSLayer(wmsUrl, { layers: 'China' });

// 正确：WMS source 与 Tile layer 分开创建
new ol.layer.Tile({
  source: new ol.source.TileWMS({ url: wmsUrl, params: { LAYERS: 'China' } })
});
```

WMTS 使用 `ol.source.WMTS`，优先从 GetCapabilities 取得 source options；不要把 Leaflet 的 WMTS API 或手拼 `{bbox-epsg-3857}` 模板搬过来。

---

### 错误 8：View 投影与底图 source / TileGrid 不匹配

View、栅格/矢量瓦片 source、WMTS matrixSet 和 TileGrid 必须使用兼容的投影、origin 与 resolutions。只替换 URL 或 `projection` 字段不能修复网格不匹配。

使用 iServer REST Map 时优先通过 `ol.supermap.initMap` 推导 View 和底图；WMTS 优先使用 `ol.source.WMTS.optionsFromCapabilities`。

---

### 错误 9：混淆 QueryService 与 FeatureService

| 服务 | URL | 查询对象 | 结果路径 |
|------|-----|----------|----------|
| `QueryService` | `/rest/maps/{mapName}` | 地图图层 | `result.recordsets[].features` |
| `FeatureService` | `/rest/data` | 数据集 | `result.features` |

不要将地图图层名 `queryParams.name`、数据集名 `datasetNames`、两种服务的参数类或结果路径混用。

---

### 错误 10：空间分析参数传入错误几何类型

OpenLayers 参数使用 `ol.geom.Geometry`；不要直接传 Leaflet 图层对象。需要 GeoJSON 时，先用 `ol.format.GeoJSON` 读取并按 CRS 转换。

```javascript
var geometry = new ol.geom.LineString([
  [2823.94, -4690],
  [3448.94, -4690.301]
]);
var params = new ol.supermap.GeometryBufferAnalystParameters({
  sourceGeometry: geometry,
  bufferSetting: new ol.supermap.BufferSetting({
    endType: ol.supermap.BufferEndType.ROUND,
    leftDistance: new ol.supermap.BufferDistance({ value: 250 }),
    rightDistance: new ol.supermap.BufferDistance({ value: 250 })
  })
});
```

坐标必须使用服务要求的 CRS；距离单位由 CRS 决定。

## 警告分类

### 分类 1：URL 格式错误

**警告 1.1：缺少 `/rest/maps/` 路径**

`/iserver/services/{service}` 或其服务根路径不是完整 REST Map 地址。REST Map 应为：

```text
https://iserver.supermap.io/iserver/services/map-world/rest/maps/World
```

检测到服务路径中有 `/iserver/services/`、但没有 `/rest/maps/` 时，先确认这是 REST Map 而不是 WMS/WMTS endpoint。

**警告 1.2：缺少 `/rest/data` 路径**

```text
https://iserver.supermap.io/iserver/services/data-world/rest/data
```

`FeatureService` 需要完整 `/rest/data` 地址；数据服务根路径不是可直接查询的 endpoint。

**警告 1.3：WMTS / WMS 路径混淆**

```text
WMTS: https://iserver.supermap.io/iserver/services/map-china/wmts100
WMS:  https://iserver.supermap.io/iserver/services/map-china/wms111/China
```

具体 endpoint 和版本以服务 Capabilities 为准；不要将 `/rest/maps/{mapName}` 当作 OGC endpoint。

## 严格约束

### CDN 约束

- OpenLayers 核心固定为 **10.5.0**。
- 使用当前 skill 的 OpenLayers CDN 地址；不要使用 `include-ol.js` 或 Leaflet CDN。
- 样式放在 `<head>`；脚本顺序为 OpenLayers 核心先于 iClient。

```html
<link rel="stylesheet" href="https://iclient.supermap.io/web/libs/openlayers/10.5.0/ol.min.css">
<link rel="stylesheet" href="https://iclient.supermap.io/dist/ol/iclient-ol.min.css">
<script src="https://iclient.supermap.io/web/libs/openlayers/10.5.0/ol.min.js"></script>
<script src="https://iclient.supermap.io/dist/ol/iclient-ol-es6.min.js"></script>
```

### 命名空间约束

- OpenLayers 原生对象使用 `ol.*`；iClient 扩展使用 `ol.supermap.*` 或 `ol.source.*`。
- 禁止使用 Leaflet `L.*`、MapboxGL `addSource` / `addLayer` 对象或旧式 `SuperMap.*`。
- WMS 使用 `ol.source.TileWMS`，WMTS 使用 `ol.source.WMTS`；REST 栅格瓦片使用 `ol.source.TileSuperMapRest`。

### 初始化约束

- 对 `/rest/maps/` 服务，优先使用 `ol.supermap.initMap(url, { mapOptions, viewOptions, layerOptions, sourceOptions })`。
- 默认 target 为 `map`，需要时通过 `mapOptions.target` 指定容器。
- `initMap` 完成后再操作 `{ map, source, layer }`；错误需显式处理。
- 手动创建地图时必须提供有效 `target`、`view` 和有尺寸的容器；图层需以 OpenLayers layer 添加到地图。

## 校验规则（优先级: SQLite FTS5 API 索引 + url-patterns.json + modules）

### 校验优先级

| 校验内容 | 数据来源 | 说明 |
|---------|---------|-----|
| 类名/方法名 | SQLite FTS5 API 检索 CLI | 按类名、成员名查询，不猜测 iClient API |
| 参数名 | SQLite FTS5 API 检索 CLI | 核对参数类与方法定义 |
| URL 路径格式 | `rules/url-patterns.json` | 区分 REST Map、REST Data、空间分析、WMS 和 WMTS |
| 投影、矩阵和参数值 | Capabilities、`modules/*.md` | 以服务声明和模块示例为准 |

### 1. 类名/方法名校验

```text
node scripts/query-api.mjs get <类名>
node scripts/query-api.mjs get <类名> --member <成员名>
```

| 错误写法 | 正确写法 | 说明 |
|---------|---------|-----|
| `L.supermap.QueryService` | `ol.supermap.QueryService` | 命名空间 |
| `ol.supermap.WMSLayer` | `ol.source.TileWMS` + `ol.layer.Tile` | OpenLayers WMS 构造方式 |
| `ol.supermap.TiledVectorLayer` | `ol.source.VectorTileSuperMapRest` + `ol.layer.VectorTile` | source 与 layer 分离 |
| `getFeatureByBuffer` | `getFeaturesByBuffer` | 方法名复数 |
| `bufferAnalyst()` | `bufferAnalysis()` | 方法名 |

### 2. URL 路径校验

```text
REST Map:       .../rest/maps/{mapName}
REST Data:       .../rest/data
Spatial Analyst: .../restjsr/spatialanalyst
WMS:             .../wms111/{mapName}
WMTS:            .../wmts100
```

不完整或服务类型不明时，按 [fallback-questions.md](../prompts/fallback-questions.md) 澄清。

### 3. 参数值校验

- `queryParams.name`、`datasetNames` 应来自服务图层/数据集信息。
- WMS `LAYERS`、版本、格式和 CRS 依据 GetCapabilities。
- WMTS `layer`、`matrixSet`、`style`、`matrixIds`、origin 和 resolutions 依据 TileMatrixSet。
- GeoJSON 的 `dataProjection`、View 的 `featureProjection`、空间分析输入 CRS 和距离单位必须明确。

### 4. 补全规则

- 服务地址不完整：补齐对应 REST 或 OGC endpoint。
- 几何 CRS 或距离单位未知：先询问，不将经纬度单位推断为米。
- WMTS matrixSet 或 WMS layer 未知：先读取 Capabilities。
- 查询服务类型不明：确认用户要查询 REST Map 图层还是 REST Data 数据集。

### 5. 规则推断

- 先查本文件、`url-patterns.json` 和适用的通用 module；服务 API 以 API SQLite 索引与 OpenLayers examples SQLite 为准。
- Leaflet 与 MapboxGL 的代码只能作为需求背景，不能机械替换为 OpenLayers。
- 无法由代码、API 记录或服务文档验证时，明确标注待确认项，不补造默认值。
