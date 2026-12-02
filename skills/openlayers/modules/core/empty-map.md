---
name: 'emptyMap'
description: '使用 ol.Map 和 ol.View 创建不含底图的 OpenLayers 地图'
---

# 空白地图创建

## 使用场景

- 没有可用的 `/rest/maps/` 地图服务。
- 直接用 WMS、WMTS、矢量瓦片或 GeoJSON 创建地图。
- 需要手动控制 View 的投影、中心点和缩放级别。

## 模板

```html
<div id="map" style="width:100%;height:100vh"></div>
<script>
  var map = new ol.Map({
    target: 'map',
    layers: [],
    view: new ol.View({
      center: ol.proj.fromLonLat([116.39, 39.9]),
      zoom: 4,
      projection: 'EPSG:3857'
    })
  });
</script>
```

`ol.Map` 负责地图容器和图层集合，`ol.View` 负责中心、缩放和投影。空地图不会自动创建底图。

## 关键要点

- 默认 View 投影为 EPSG:3857；`center: [116.39, 39.9]` 不会自动被解释为经纬度。
- 经纬度转 Web Mercator 使用 `ol.proj.fromLonLat([lng, lat])`；转换回经纬度使用 `ol.proj.toLonLat(coordinate)`。
- `target` 必须引用有效 DOM 元素或元素 id；目标容器要有非零宽高，布局尺寸变化后可调用 `map.updateSize()`。
- `layers: []` 表示不创建底图；图层以 `ol.layer.*` 和 `ol.source.*` 分开构造。
- 创建地图后不能只改一个 CRS 字段替换投影；新投影必须与各 source 的投影和瓦片网格匹配。

```javascript
var point = new ol.Feature({
  geometry: new ol.geom.Point(ol.proj.fromLonLat([116.39, 39.9]))
});
var layer = new ol.layer.Vector({
  source: new ol.source.Vector({ features: [point] }),
  style: new ol.style.Style({
    image: new ol.style.Circle({
      radius: 6,
      fill: new ol.style.Fill({ color: '#ff8800' })
    })
  })
});
map.addLayer(layer);
```

## 叠加其他服务

```javascript
// iServer REST 栅格底图；投影与 View、瓦片网格必须兼容
var tileLayer = new ol.layer.Tile({
  source: new ol.source.TileSuperMapRest({ url: mapUrl })
});
map.addLayer(tileLayer);

// GeoJSON 矢量图层
var features = new ol.format.GeoJSON().readFeatures(geojson, {
  dataProjection: 'EPSG:4326',
  featureProjection: map.getView().getProjection()
});
map.addLayer(new ol.layer.Vector({
  source: new ol.source.Vector({ features: features })
}));
```

需要用 iServer REST Map 推导 View 和底图时，改用 [init-map.md](./init-map.md)。WMS、WMTS 和矢量瓦片的配置分别见 [WMS.md](../mapping/WMS.md)、[WMTS.md](../mapping/WMTS.md) 和 [vector-tile.md](../mapping/vector-tile.md)。

## 常见地图控件

```javascript
map.addControl(new ol.control.ScaleLine());   // 比例尺
map.addControl(new ol.control.ZoomSlider());   // 缩放滑块
map.addControl(new ol.control.FullScreen());  // 全屏
```

## 坐标系说明

> 详见：[coordinate-system.md](../../rules/coordinate-system.md)
