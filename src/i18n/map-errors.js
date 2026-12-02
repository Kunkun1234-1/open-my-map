// The server also serves older clients and returns these validation messages in Chinese.
const english = new Map([
  ['请先登录', 'Please sign in to continue.'],
  ['地图不存在', 'Map not found.'],
  ['无权查看该地图', 'You do not have access to this map.'],
  ['无权查看该地图预览', 'You do not have access to this preview.'],
  ['无权修改该地图', 'You need edit access to change this map.'],
  ['地图已被更新，请基于最新内容继续编辑', 'This map has changed. Continue editing the latest version.'],
  ['路线已被更新，请基于最新版本继续编辑', 'This route has changed. Continue editing the latest version.'],
  ['每张地图至少保留一个图层', 'Keep at least one layer in the map.'],
  ['图层不存在', 'Layer not found.'],
  ['要素不存在', 'Feature not found.'],
  ['附件不存在', 'Attachment not found.'],
  ['历史记录不存在或已过期', 'This edit history entry is missing or has expired.'],
  ['附件已变化，无法恢复该历史记录；当前地图和媒体保持不变', 'Attachments have changed. This edit can no longer be restored.'],
  ['不能更改图层类型', 'The layer type cannot be changed.'],
  ['目标图层必须属于当前地图', 'Choose a layer in this map.'],
  ['路线图层只接受路线规划结果，不能添加普通要素', 'Add this feature to a regular layer. Directions layers contain planned routes.'],
  ['路线图层不支持导入普通要素', 'Choose a regular layer to import features.'],
  ['路线图层不能搬入或搬出普通要素，请通过路线规划编辑', 'Use the directions panel to edit a route layer.'],
  ['透明度应为 0 到 1', 'Opacity must be between 0 and 1.'],
  ['线宽应为 1 到 30', 'Line width must be between 1 and 30.'],
  ['自定义列名称长度应为 1 到 80 个字符', 'Column names must be 1 to 80 characters long.'],
  ['自定义列名称不能重复', 'A column with this name already exists.'],
  ['目标图层自定义列已达到 50 列，无法移动要素', 'This feature cannot be moved because the destination layer already has 50 custom columns.'],
  ['自定义字段值必须为不超过 10000 个字符的字符串', 'Each cell can contain up to 10,000 characters.'],
  ['请选择要上传的图片或视频', 'Select an image or video to upload.'],
  ['文件内容不是受支持的图片或视频格式', 'The file is not a supported image or video format.'],
  ['不支持的几何类型', 'Unsupported geometry type.'],
  ['分享链接无效', 'This share link is invalid.'],
]);

export function mapErrorMessage(path, body, status, lang) {
  const message = body.error;
  if (lang !== 'en') return message || `请求失败 (${status})`;
  if (/^\/api\/(?:maps|features|layers|attachments|shares|public)(?:\/|$)/.test(path)) {
    if (english.has(message)) return english.get(message);
    const reserved = /^“(.+)”是保留列名$/.exec(message);
    if (reserved) return `“${reserved[1]}” is a reserved column name.`;
    const limit = /^每个地点最多保存 (\d+) 个附件$/.exec(message);
    if (limit) return `Each place can have up to ${limit[1]} attachments.`;
  }
  return message || `Request failed (${status})`;
}
