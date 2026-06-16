const GEO_LAT_MIN = -85.05112878;
const GEO_LAT_MAX = 85.05112878;
const GEO_LON_MIN = -180.0;
const GEO_LON_MAX = 180.0;
const GEO_STEP_MAX = 26;
const MERCATOR_MAX = 1 << GEO_STEP_MAX;

function geoEncode(lon, lat) {
  if (
    lon < GEO_LON_MIN ||
    lon > GEO_LON_MAX ||
    lat < GEO_LAT_MIN ||
    lat > GEO_LAT_MAX
  ) {
    throw new Error("invalid longitude,latitude pair");
  }
  const x = Math.floor(
    ((lon - GEO_LON_MIN) / (GEO_LON_MAX - GEO_LON_MIN)) * MERCATOR_MAX,
  );
  const y = Math.floor(
    ((lat - GEO_LAT_MIN) / (GEO_LAT_MAX - GEO_LAT_MIN)) * MERCATOR_MAX,
  );
  let result = 0n;
  for (let i = 0; i < GEO_STEP_MAX; i++) {
    result |= (BigInt(x >> i) & 1n) << BigInt(2 * i + 1); // longitude -> odd bits
    result |= (BigInt(y >> i) & 1n) << BigInt(2 * i); // latitude -> even bits
  }
  return result;
}

function geoDecode(score) {
  let x = 0,
    y = 0;
  const bits = BigInt(score);
  for (let i = 0; i < GEO_STEP_MAX; i++) {
    x |= Number((bits >> BigInt(2 * i + 1)) & 1n) << i;
    y |= Number((bits >> BigInt(2 * i)) & 1n) << i;
  }
  const lon =
    ((x + 0.5) / MERCATOR_MAX) * (GEO_LON_MAX - GEO_LON_MIN) + GEO_LON_MIN;
  const lat =
    ((y + 0.5) / MERCATOR_MAX) * (GEO_LAT_MAX - GEO_LAT_MIN) + GEO_LAT_MIN;
  return [lon, lat];
}

function geoDistance(lon1, lat1, lon2, lat2) {
  const R = 6372797.560856;
  const toRad = Math.PI / 180.0;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

module.exports = {
  GEO_LAT_MIN,
  GEO_LAT_MAX,
  GEO_LON_MIN,
  GEO_LON_MAX,
  geoEncode,
  geoDecode,
  geoDistance,
};
