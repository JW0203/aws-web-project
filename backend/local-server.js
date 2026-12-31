/**
 * local-server.js
 * Minimal HTTP wrapper that runs the compiled ApiLambda handler locally.
 * No extra dependencies — pure Node.js built-ins.
 *
 * Usage:
 *   TABLE_NAME=POTracker \
 *   DYNAMODB_ENDPOINT=http://localhost:8000 AWS_REGION=us-east-2 \
 *   AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local \
 *   node backend/local-server.js
 */

const http = require('http');
if (!['http://localhost:8000', 'http://127.0.0.1:8000'].includes(process.env.DYNAMODB_ENDPOINT)) {
  throw new Error('Local server requires DynamoDB Local on port 8000.');
}
// The local adapter alone holds this per-process credential.
const localKey = require('node:crypto').randomBytes(32).toString('hex');
process.env.API_KEY = localKey;
const { handler } = require('./dist/index');

const PORT = Number(process.env.PO_LOCAL_PORT ?? 3001);

// Extract path parameters from the actual URL path
// Supports: /pos, /pos/:id, /pos/:id/lines, /pos/:id/lines/:lineId,
//           /pos/:id/lines/:lineId/shipments, /pos/:id/lines/:lineId/receipts
function extractPathParameters(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  // parts[0] should be 'pos'
  if (parts[0] !== 'pos') return undefined;
  const p = {};
  if (parts[1]) p.id = parts[1];
  if (parts[3]) p.lineId = parts[3];
  return Object.keys(p).length ? p : undefined;
}

function parseQueryString(search) {
  if (!search) return undefined;
  const params = {};
  for (const [k, v] of new URLSearchParams(search).entries()) {
    params[k] = v;
  }
  return Object.keys(params).length ? params : undefined;
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const uiPort = PORT === 13001 ? 15173 : 5173;
  const hosts = ['localhost', '127.0.0.1'];
  if (!hosts.some(host => req.headers.host === host + ':' + PORT) ||
      (origin !== undefined && !hosts.some(host => origin === 'http://' + host + ':' + uiPort))) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', async () => {
    const url = new URL(req.url, `http://localhost:${PORT}`);

    // Build a minimal API Gateway v2 proxy event
    const event = {
      version: '2.0',
      requestContext: {
        http: {
          method: req.method.toUpperCase(),
          path: url.pathname,
        },
      },
      rawPath: url.pathname,
      rawQueryString: url.search.slice(1),
      queryStringParameters: parseQueryString(url.search),
      headers: { 'x-api-key': localKey },
      pathParameters: extractPathParameters(url.pathname),
      body: body || undefined,
      isBase64Encoded: false,
    };

    try {
      const result = await handler(event);
      const headers = result.headers || {};
      res.writeHead(result.statusCode || 200, {
        'Content-Type': 'application/json',
        'X-PO-Schema': 'po-number-only',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        ...headers,
      });
      res.end(result.body || '');
    } catch (err) {
      console.error('Handler error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Internal server error' }));
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Backend running on http://localhost:${PORT}`);
  console.log(`DynamoDB endpoint: ${process.env.DYNAMODB_ENDPOINT}`);
  console.log(`Table: ${process.env.TABLE_NAME}`);
});
