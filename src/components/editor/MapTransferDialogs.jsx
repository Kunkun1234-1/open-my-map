import { useRef, useState } from 'react';
import { Modal } from './EditorControls.jsx';
import { exportCsv, exportGeoJson, exportKml, exportMapCsv } from '../../utils.js';

export function ExportDialog({ map, current, text, onClose }) {
  const [scope, setScope] = useState('map');
  const [format, setFormat] = useState('geojson');
  function submit(event) {
    event.preventDefault();
    const data = scope === 'map' ? map : { name: current.name, layers: [current] };
    if (format === 'geojson') exportGeoJson(data);
    else if (format === 'kml') exportKml(data);
    else if (scope === 'map') exportMapCsv(data);
    else exportCsv(current);
    onClose();
  }
  return <Modal title={text('导出要素', 'Export features')} onClose={onClose}>
    <form className="dialog-form" onSubmit={submit}>
      <label>{text('导出范围', 'Scope')}<select autoFocus value={scope} onChange={event => setScope(event.target.value)}>
        <option value="map">{text('整张地图', 'Entire map')} · {map.name}</option>
        {current && <option value="layer">{text('当前图层', 'Current layer')} · {current.name}</option>}
      </select></label>
      <label>{text('文件格式', 'Format')}<select value={format} onChange={event => setFormat(event.target.value)}>
        <option value="geojson">GeoJSON</option><option value="csv">CSV</option><option value="kml">KML</option>
      </select></label>
      <footer className="dialog-actions"><span/><button className="primary-button">{text('导出', 'Export')}</button></footer>
    </form>
  </Modal>;
}

export function ImportDialog({ preview, current, text, onImport, onClose }) {
  const { groups, counts, skipped } = preview;
  const [target, setTarget] = useState(groups.some(group => group.name) || !current ? 'new' : 'current');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const total = counts.Point + counts.LineString + counts.Polygon;
  const close = () => { if (!pending.current) onClose(); };
  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try { await onImport(target === 'new' ? null : current.id); onClose(); }
    catch (e) { setError(e.message); }
    finally { pending.current = false; setBusy(false); }
  }
  return <Modal title={text('导入预览', 'Import preview')} onClose={close} closeDisabled={busy}>
    <form className="dialog-form" onSubmit={submit}>
      <strong>{preview.fileName}</strong>
      <p>{text(`${counts.Point} 个点 · ${counts.LineString} 条线 · ${counts.Polygon} 个面`,
        `${counts.Point} points · ${counts.LineString} lines · ${counts.Polygon} polygons`)}</p>
      {skipped > 0 && <p role="status">{text(`${skipped} 条记录的坐标无效或几何类型不支持，将跳过。`, `${skipped} records with invalid or unsupported geometry will be skipped.`)}</p>}
      <label>{text('导入到', 'Destination')}<select autoFocus disabled={busy} value={target} onChange={event => setTarget(event.target.value)}>
        <option value="new">{text('按文件分组新建图层', 'Create layers from file groups')}</option>
        {current && <option value="current">{text('追加到当前图层', 'Append to current layer')} · {current.name}</option>}
      </select></label>
      <ul style={{ maxHeight: '30vh', overflow: 'auto', overflowWrap: 'anywhere' }}>{groups.map((group, i) =>
        <li key={i}><strong>{group.name || preview.defaultName}</strong> · {group.features.length} {text('个要素', 'features')}
          {group.features.length > 0 && <div>{group.features.slice(0, 3).map(feature => feature.name).join('、')}{group.features.length > 3 ? '…' : ''}</div>}
          {group.fields.length > 0 && <div>{text('字段', 'Fields')} · {group.fields.join('、')}</div>}</li>)}</ul>
      {total > 2000 && <p role="alert">{text('单次最多导入 2000 个要素', 'Import up to 2,000 features at a time')}</p>}
      {error && <p role="alert">{error}</p>}
      <footer className="dialog-actions"><span/><div><button type="button" disabled={busy} onClick={close}>{text('取消', 'Cancel')}</button>
        <button className="primary-button" disabled={busy || !groups.length || total > 2000}>{text('确认导入', 'Confirm import')}</button></div></footer>
    </form>
  </Modal>;
}
