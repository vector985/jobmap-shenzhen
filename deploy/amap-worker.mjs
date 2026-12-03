const siteOrigin = 'https://vector985.github.io';
const prefix = '/_AMapService';

export default {
  async fetch(request, env) {
    const source = new URL(request.url);
    const path = source.pathname.slice(prefix.length);
    if (!source.pathname.startsWith(prefix + '/') || !/^\/v[1-5]\/[a-z0-9/_-]+$/i.test(path)) {
      return new Response(null, { status: 404 });
    }

    const origin = request.headers.get('Origin');
    const referer = request.headers.get('Referer');
    const allowed = origin === siteOrigin ||
      (!origin && URL.canParse(referer || '') && new URL(referer).origin === siteOrigin);
    if (!allowed) return new Response(null, { status: 403 });

    const headers = new Headers({
      'Access-Control-Allow-Origin': siteOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'GET') return new Response(null, { status: 405, headers });
    if (!env.AMAP_SECURITY_CODE || !env.AMAP_WEB_KEY) return new Response(null, { status: 503, headers });
    if (source.searchParams.get('key') !== env.AMAP_WEB_KEY) return new Response(null, { status: 403, headers });

    const host = path.startsWith('/v4/map/styles') ? 'https://webapi.amap.com' : 'https://restapi.amap.com';
    const upstream = new URL(path, host);
    upstream.search = source.search;
    upstream.searchParams.set('jscode', env.AMAP_SECURITY_CODE);

    try {
      const response = await fetch(upstream, {
        headers: { Referer: siteOrigin + '/', Origin: siteOrigin },
        redirect: 'manual',
      });
      if (response.status >= 300 && response.status < 400) return new Response(null, { status: 502, headers });
      const contentType = response.headers.get('Content-Type');
      if (contentType) headers.set('Content-Type', contentType);
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return new Response(null, { status: 502, headers });
    }
  },
};
