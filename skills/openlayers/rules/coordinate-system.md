# 坐标系叠加规则（OpenLayers）

## 坐标系要求

OpenLayers 地图的显示投影由 `ol.View` 决定。`ol.supermap.initMap` 会按 iServer 地图信息构造 View；手动创建地图时要明确 View 投影及各数据源坐标。

| 数据 | 处理要求 |
|------|----------|
| 默认 View | 通常为 EPSG:3857；以 `map.getView().getProjection()` 为准 |
| 经纬度 | 使用 `[longitude, latitude]`；用 `ol.proj.fromLonLat()` 转换到目标 View 投影 |
| GeoJSON | 标准坐标为 WGS84 `[longitude, latitude]`；读取时指定实际 `dataProjection` 和地图 `featureProjection` |
| REST Map 栅格瓦片 | 优先使用地图服务信息创建 View/source，确保 tile grid 和投影匹配 |
| WMS / WMTS | 使用服务支持的 CRS；WMTS 的 matrixSet 与 TileGrid 必须匹配 |
| 矢量瓦片 | source 瓦片网格、坐标系和 View 必须兼容 |
| 查询/分析几何 | 坐标、`sourceGeometrySRID` 和服务 CRS 必须一致；距离单位由 CRS 决定 |

## 默认坐标系

- OpenLayers 常用默认投影为 EPSG:3857；实际配置以 View 为准。
- 经纬度和 GeoJSON 坐标采用 `[longitude, latitude]`，但 View center 使用 View 投影下的坐标。
- GeoJSON 的 `dataProjection` 必须对应输入数据；`featureProjection` 必须对应地图 View。

## CRS 构造方式（OpenLayers 特有）

OpenLayers 通过 `ol.View` 的 `projection` 选择显示投影。未知投影必须先依据服务提供的 WKT/EPSG 定义注册；不能猜 EPSG 编号。iServer REST Map 优先使用 `ol.supermap.initMap`，该方法根据地图信息推导 View，并在需要时注册服务投影。

```javascript
var projection = map.getView().getProjection();
var center = ol.proj.fromLonLat([116.39, 39.9], projection);
map.getView().setCenter(center);

var features = new ol.format.GeoJSON().readFeatures(geojson, {
  dataProjection: 'EPSG:4326',
  featureProjection: projection
});
```

`ol.proj.fromLonLat` 未传目标投影时默认转换到 EPSG:3857；View 使用其他投影时要显式传入。

## 叠加规则

1. 栅格瓦片、WMS、WMTS、矢量瓦片应与 View projection 和服务网格兼容。
2. GeoJSON 输入与显示坐标系由 `dataProjection` / `featureProjection` 明确区分。
3. `ol.extent`、geometry、feature 和 View 中心必须使用相同投影后才可叠加或 `fit`。
4. 服务查询几何应按服务要求提供正确 CRS；不要把屏幕像素、经纬度或 EPSG:3857 坐标混用。
5. 缓冲距离和面积单位取决于数据/服务坐标系；经纬度坐标不等同于米制平面坐标。

## 非标准坐标系处理

- 使用 iServer REST Map 时优先让 `ol.supermap.initMap` 按地图 JSON 推导投影和瓦片网格。
- 手动创建地图时，先从服务获取投影定义与 TileMatrixSet，再注册投影并配置 `ol.View`、source 和 TileGrid。
- 不要把 `[116.39, 39.9]` 直接作为默认 EPSG:3857 的 View center，也不要对已是 EPSG:3857 的数据再次按 EPSG:4326 投影。
- 仅替换 WMTS URL、沿用不匹配的 matrixSet/origin/resolutions，会导致空白或错位。

## 与 MapboxGL 的差异

| 项 | MapboxGL | OpenLayers |
|----|----------|-------------|
| View center | 通常以经纬度 `[longitude, latitude]` 配置 | 使用 `ol.View` 投影坐标；经纬度先调用 `ol.proj.fromLonLat` |
| GeoJSON | GeoJSON 使用 WGS84 `[longitude, latitude]` | 输入投影通过 `dataProjection` 声明，显示投影通过 `featureProjection` 声明 |
| 投影与瓦片网格 | 由地图样式/瓦片源约束 | 由 `ol.View`、source projection 和 TileGrid 共同决定 |

> 先查询服务 Capabilities / iServer 地图信息，再确定投影配置。
