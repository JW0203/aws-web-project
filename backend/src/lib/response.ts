// Older local records may still contain customer PO numbers, supplier identities, and index attributes.
const privateFields = new Set([
  'partNumber', 'partDescription', 'uom', 'orderedQty', 'cancelledQty', 'shipQty', 'recvQty',
  'shippedQty', 'receivedQty', 'effectiveOrderedQty', 'remainingToShip', 'remainingToReceive',
  'customerDueDate', 'previousStatus', 'receiptManaged', 'customerPoNumber', 'vendor', 'vendorId', 'vendorName', 'gsi2pk', 'gsi2sk']);

export function ok(body: unknown, statusCode = 200) {
  return {
    statusCode,
    headers: cors(),
    body: JSON.stringify(body, (key, value) => privateFields.has(key) ? undefined : value),
  };
}

export function created(body: unknown) {
  return ok(body, 201);
}

export function noContent() {
  return { statusCode: 204, headers: cors(), body: '' };
}

export function badRequest(message: string) {
  return error(400, message);
}

export function conflict(message: string) {
  return error(409, message);
}

export function notFound(message = 'Not found') {
  return error(404, message);
}

export function unprocessable(message: string) {
  return error(422, message);
}

export function serverError(message = 'Internal server error') {
  return error(500, message);
}

function error(statusCode: number, message: string) {
  return {
    statusCode,
    headers: cors(),
    body: JSON.stringify({ message }),
  };
}

function cors() {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,x-api-key',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
  };
}
