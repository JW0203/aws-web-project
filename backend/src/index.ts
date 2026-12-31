import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { listPOs, createPO, getPO, updatePO, deletePO } from './handlers/po';
import { addLine, updateLine, cancelLine } from './handlers/lines';

const API_KEY = process.env.API_KEY?.trim();

function unauthorized() {
  return {
    statusCode: 401,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Unauthorized' }),
  };
}

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  const method = event.requestContext.http.method.toUpperCase();
  const rawPath = event.rawPath;

  // Handle CORS preflight
  if (method === 'OPTIONS') return { statusCode: 204, body: '' };

  // Health check — no auth required
  if (method === 'GET' && rawPath === '/health') {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'ok', numberedLines: true, timestamp: new Date().toISOString() }),
    };
  }

  // Deny all data requests unless a server-side key has been configured.
  const providedKey = event.headers?.['x-api-key'] ?? event.headers?.['X-Api-Key'];
  if (!API_KEY || API_KEY === 'local-dev-key' || providedKey !== API_KEY) return unauthorized();

  // Route dispatcher
  const params = event.pathParameters ?? {};

  // PATCH /pos/:id/lines/:lineId
  if (method === 'PATCH' && params.id && params.lineId) {
    return updateLine(event);
  }
  // DELETE /pos/:id/lines/:lineId
  if (method === 'DELETE' && params.id && params.lineId) {
    return cancelLine(event);
  }
  // POST /pos/:id/lines
  if (method === 'POST' && params.id && rawPath.endsWith('/lines')) {
    return addLine(event);
  }
  // GET /pos/:id
  if (method === 'GET' && params.id) {
    return getPO(event);
  }
  // PATCH /pos/:id
  if (method === 'PATCH' && params.id) {
    return updatePO(event);
  }
  // DELETE /pos/:id
  if (method === 'DELETE' && params.id) {
    return deletePO(event);
  }
  // GET /pos
  if (method === 'GET' && rawPath === '/pos') {
    return listPOs(event);
  }
  // POST /pos
  if (method === 'POST' && rawPath === '/pos') {
    return createPO(event);
  }

  return {
    statusCode: 404,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: `No route for ${method} ${rawPath}` }),
  };
};
