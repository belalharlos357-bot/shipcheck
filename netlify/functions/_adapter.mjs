// Netlify Functions 适配层：把 Web Request 转成 api/*.js 期望的 Node req/res 形状
export function wrapHandler(handler) {
  return async (request) => {
    const headers = {};
    request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });

    let body;
    if (request.method === 'POST') {
      const text = await request.text();
      if (text) {
        try { body = JSON.parse(text); } catch { body = {}; }
      } else {
        body = {};
      }
    }

    const req = {
      method: request.method,
      url: request.url,
      headers,
      body,
      socket: { remoteAddress: headers['x-nf-client-connection-ip'] || 'anon' }
    };

    const resHeaders = {};
    const res = {
      statusCode: 200,
      setHeader(name, value) { resHeaders[name] = value; },
      _body: '',
      end(chunk) { if (chunk) this._body += chunk; }
    };

    await handler(req, res);
    return new Response(res._body || null, { status: res.statusCode, headers: resHeaders });
  };
}
