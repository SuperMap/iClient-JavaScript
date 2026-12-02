---
name: 'addGeoJSON'
description: '使用 ol.format.GeoJSON、ol.source.Vector 和 ol.layer.Vector 加载 GeoJSON'
---

# 添加 GeoJSON 图层

OpenLayers 将格式解析、矢量数据源和图层分开：`ol.format.GeoJSON` 读取 features，`ol.source.Vector` 保存 features，`ol.layer.Vector` 加入地图。

## 内联 GeoJSON 数据

### 点

```javascript
var geojson = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [116.39, 39.9] },
    properties: { name: '北京' }
  }]
};
var projection = map.getView().getProjection();
var features = new ol.format.GeoJSON().readFeatures(geojson, {
  dataProjection: 'EPSG:4326',
  featureProjection: projection
});
var pointLayer = new ol.layer.Vector({
  source: new ol.source.Vector({ features: features }),
  style: new ol.style.Style({
    image: new ol.style.Circle({
      radius: 6,
      fill: new ol.style.Fill({ color: '#ff8800' }),
      stroke: new ol.style.Stroke({ color: '#ffffff', width: 1 })
    })
  })
});
map.addLayer(pointLayer);
```

### 线

```javascript
var projection = map.getView().getProjection();
var lineFeature = new ol.Feature({
  geometry: new ol.geom.LineString([
    ol.proj.fromLonLat([116.19, 39.88], projection),
    ol.proj.fromLonLat([116.21, 39.89], projection)
  ])
});
var lineLayer = new ol.layer.Vector({
  source: new ol.source.Vector({ features: [lineFeature] }),
  style: new ol.style.Style({
    stroke: new ol.style.Stroke({ color: '#00aa00', width: 3 })
  })
});
map.addLayer(lineLayer);
```

### 面

```javascript
var projection = map.getView().getProjection();
var polygonFeature = new ol.Feature({
  geometry: new ol.geom.Polygon([[
    ol.proj.fromLonLat([116.3, 39.8], projection),
    ol.proj.fromLonLat([116.5, 39.8], projection),
    ol.proj.fromLonLat([116.5, 40.0], projection),
    ol.proj.fromLonLat([116.3, 39.8], projection)
  ]])
});
var polygonLayer = new ol.layer.Vector({
  source: new ol.source.Vector({ features: [polygonFeature] }),
  style: new ol.style.Style({
    stroke: new ol.style.Stroke({ color: '#000000', width: 1 }),
    fill: new ol.style.Fill({ color: 'rgba(0, 0, 255, 0.25)' })
  })
});
map.addLayer(polygonLayer);
```

GeoJSON 坐标按标准为 `[longitude, latitude]`。读取 GeoJSON 时，`dataProjection` 是输入坐标系，`featureProjection` 是地图 View 的坐标系；不要假定所有输入数据都是 EPSG:4326。

## 统一 style 函数（混合几何类型）

```javascript
function style(feature) {
  var geometryType = feature.getGeometry().getType();
  if (geometryType === 'Point' || geometryType === 'MultiPoint') {
    return new ol.style.Style({
      image: new ol.style.Circle({
        radius: 6,
        fill: new ol.style.Fill({ color: '#ff0000' }),
        stroke: new ol.style.Stroke({ color: '#ffffff', width: 1 })
      })
    });
  }
  if (geometryType === 'LineString' || geometryType === 'MultiLineString') {
    return new ol.style.Style({
      stroke: new ol.style.Stroke({ color: '#00aa00', width: 3 })
    });
  }
  return new ol.style.Style({
    stroke: new ol.style.Stroke({ color: '#000000', width: 1 }),
    fill: new ol.style.Fill({ color: 'rgba(0, 0, 255, 0.25)' })
  });
}

var features = new ol.format.GeoJSON().readFeatures(geojson, {
  dataProjection: 'EPSG:4326',
  featureProjection: map.getView().getProjection()
});
var geoLayer = new ol.layer.Vector({
  source: new ol.source.Vector({ features: features }),
  style: style
});
map.addLayer(geoLayer);
map.getView().fit(geoLayer.getSource().getExtent(), {
  padding: [24, 24, 24, 24],
  maxZoom: 12
});
```

## 服务查询结果直接渲染

```javascript
new ol.supermap.QueryService(mapUrl)
  .queryBySQL(new ol.supermap.QueryBySQLParameters({
    queryParams: {
      name: 'Countries@World',
      attributeFilter: 'SMID < 10'
    }
  }))
  .then(function (response) {
    var features = new ol.format.GeoJSON().readFeatures(response.result.recordsets[0].features);
    map.addLayer(new ol.layer.Vector({
      source: new ol.source.Vector({ features: features })
    }));
  })
  .catch(function (error) {
    console.error('地图查询失败：', error);
  });
```

地图查询结果通常位于 `result.recordsets[].features`，数据服务 `FeatureService` 结果位于 `result.features`。官方 OpenLayers 示例直接读取查询结果；若服务结果 CRS 与 View 不同，按实际 CRS 设置 GeoJSON 格式的 `dataProjection` / `featureProjection`。

## GeoJSON 文件选择器

### HTML

```html
<div id="file-bar">
  <label>选择 GeoJSON：<input type="file" id="geojson-input" accept=".geojson,.json"></label>
</div>
```

### JavaScript

```javascript
var geojsonSource = new ol.source.Vector();
var geojsonLayer = new ol.layer.Vector({ source: geojsonSource, style: style });
map.addLayer(geojsonLayer);

document.getElementById('geojson-input').addEventListener('change', function (event) {
  var file = event.target.files[0];
  if (!file) return;

  var reader = new FileReader();
  reader.onload = function (loadEvent) {
    try {
      var data = JSON.parse(loadEvent.target.result);
      var features = new ol.format.GeoJSON().readFeatures(data, {
        dataProjection: 'EPSG:4326',
        featureProjection: map.getView().getProjection()
      });
      geojsonSource.clear();
      geojsonSource.addFeatures(features);
      var extent = geojsonSource.getExtent();
      if (!ol.extent.isEmpty(extent)) {
        map.getView().fit(extent, { padding: [24, 24, 24, 24], maxZoom: 12 });
      }
    } catch (error) {
      console.error('GeoJSON 读取失败：', error);
    }
  };
  reader.onerror = function (error) {
    console.error('GeoJSON 文件读取失败：', error);
  };
  reader.readAsText(file);
});
```

如果文件不是 WGS84 GeoJSON，需将 `dataProjection` 改为文件真实 CRS；不要只改地图 View。

## 关键要点

- 更新数据可调用 `vectorSource.clear()` 后 `addFeatures(features)`；替换整个数据集也可替换 source。
- `map.addLayer(layer)` 添加图层，`map.removeLayer(layer)` 移除图层；OpenLayers 没有 Leaflet 的 `.addTo(map)`。
- `ol.style.Style`、`Fill`、`Stroke`、`Circle` 定义样式；点符号放在 `image`，线和面样式分别使用 `stroke`、`fill`。
- `extent` 必须与 View 使用同一投影；缩放可用 `map.getView().fit(extent, options)`。

## 坐标系说明

**GeoJSON 规范坐标为 WGS84（EPSG:4326）的 `[longitude, latitude]`。** OpenLayers 不会仅凭坐标值判断输入 CRS；读取时明确设置 `dataProjection` 和 `featureProjection`。

> 坐标转换规则见：[coordinate-system.md](../../rules/coordinate-system.md)
