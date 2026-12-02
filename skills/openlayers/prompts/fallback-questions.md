# 需求澄清问题

只有缺失信息会改变 API、投影或导致示例不可运行时才提问；一次收集真正必要的信息，不重复询问已有输入。

## 加载底图

- 是否使用 iServer REST Map（`.../rest/maps/{mapName}`），还是 WMS / WMTS / 矢量瓦片？
- 如果使用 `ol.supermap.initMap`，页面的地图容器 id 是什么？默认 target 为 `map`，可通过 `mapOptions.target` 覆盖。
- 是否需要覆盖初始中心、缩放或服务默认图层参数？经纬度中心需确认 View 投影。

## 创建空白地图

- 容器 id 与地图容器尺寸是什么？
- 使用哪个投影（默认 EPSG:3857、EPSG:4326 或地方投影）？
- 经纬度中心或投影坐标、缩放级别是什么？
- 需要哪些底图或叠加层？

## 添加 GeoJSON

- 数据来自内联对象、文件、URL 还是服务查询？
- 输入数据的坐标系是什么？是否需要点/线/面样式、弹窗或 fit 到范围？
- 若有查询结果，请确认是 REST Map 的 `recordsets[].features` 还是 REST Data 的 `result.features`。

## WMS / WMTS

- 请提供服务 endpoint 或 GetCapabilities 地址。
- WMS 的 `LAYERS`、版本、格式和 CRS 是什么？
- WMTS 的 layer、matrixSet、style、格式及 TileMatrixSet 是什么？
- 当前地图 View 使用什么投影？服务是否允许跨域请求？

## 查询与分析

- 请求的是 REST Map `/rest/maps/{mapName}` 还是 REST Data `/rest/data`？
- 地图图层名/数据集名、SQL 条件、范围、几何或距离是什么？
- 几何坐标的 CRS 和距离单位是什么？
- 缓冲区是创建几何（`SpatialAnalystService`）还是查询数据（`FeatureService.getFeaturesByBuffer`）？

## 服务地址不完整

- 这是 REST Map、REST Data、空间分析服务、WMS 还是 WMTS？
- REST Map 需要补齐地图名；WMTS/WMS 需要确认 endpoint 与 capabilities；不确定时先查服务能力文档。
