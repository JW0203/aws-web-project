import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { listPOs, createPO, getPO, updatePO, deletePO } from './handlers/po';
import { addLine, updateLine, cancelLine } from './handlers/lines';
import { recordShipment, recordReceipt } from './handlers/events';

const API_KEY = process.env.API_KEY;

function unauthorized() {
  return {
    statusCode: 401,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ message: 'Unauthorized' }),
  };
}

function corsOk() {
  return {
    statusCode: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type,x-api-key',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    },
    body: '',
  };
}

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  const method = event.requestContext.http.method.toUpperCase();
  const rawPath = event.rawPath;

  // Handle CORS preflight
  if (method === 'OPTIONS') return corsOk();

  // Health check — no auth required
  if (method === 'GET' && rawPath === '/health') {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }),
    };
  }

  // API key validation — skip only for local dev when no key is configured
  if (API_KEY && API_KEY !== 'local-dev-key') {
    const providedKey = event.headers?.['x-api-key'] ?? event.headers?.['X-Api-Key'];
    if (providedKey !== API_KEY) return unauthorized();
  }

  // Route dispatcher
  const params = event.pathParameters ?? {};

  // POST /pos/:id/lines/:lineId/shipments
  if (method === 'POST' && params.id && params.lineId && rawPath.endsWith('/shipments')) {
    return recordShipment(event);
  }
  // POST /pos/:id/lines/:lineId/receipts
  if (method === 'POST' && params.id && params.lineId && rawPath.endsWith('/receipts')) {
    return recordReceipt(event);
  }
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
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ message: `No route for ${method} ${rawPath}` }),
  };
};
