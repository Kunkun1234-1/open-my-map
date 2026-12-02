export const BASE_MAPS = {
  standard: { name: '标准', englishName: 'Standard', mapStyle: 'amap://styles/normal' },
  satellite: { name: '卫星', englishName: 'Satellite', mapStyle: 'amap://styles/normal' },
  terrain: { name: '浅色', englishName: 'Light', mapStyle: 'amap://styles/light' },
  dark: { name: '幻影黑', englishName: 'Dark', mapStyle: 'amap://styles/dark' },
  fresh: { name: '草色青', englishName: 'Fresh', mapStyle: 'amap://styles/fresh' },
  grey: { name: '雅士灰', englishName: 'Grey', mapStyle: 'amap://styles/grey' },
  graffiti: { name: '涂鸦', englishName: 'Graffiti', mapStyle: 'amap://styles/graffiti' },
  blue: { name: '靛青蓝', englishName: 'Indigo', mapStyle: 'amap://styles/blue' },
  wine: { name: '酱籽', englishName: 'Wine', mapStyle: 'amap://styles/wine' },
};

export const BASE_MAP_KEYS = Object.keys(BASE_MAPS);
export const BASE_MAP_FEATURES = ['bg', 'road', 'building', 'point'];

export function normalizeBaseMapKey(value) {
  return Object.hasOwn(BASE_MAPS, value) ? value : 'standard';
}

export function normalizeBaseMapFeatures(value) {
  return Array.isArray(value) ? BASE_MAP_FEATURES.filter((feature) => value.includes(feature)) : null;
}
