import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const isLocal = process.env.AWS_SAM_LOCAL === 'true' || process.env.DYNAMODB_ENDPOINT !== undefined;

const client = new DynamoDBClient(
  isLocal
    ? { endpoint: process.env.DYNAMODB_ENDPOINT ?? 'http://localhost:8000', region: 'us-east-2' }
    : { region: process.env.AWS_REGION ?? 'us-east-2' }
);

export const ddb = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

export const TABLE = process.env.TABLE_NAME ?? 'POTracker';
