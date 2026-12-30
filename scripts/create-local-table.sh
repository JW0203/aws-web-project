#!/usr/bin/env bash
# Create POTracker table in DynamoDB Local
# Usage: bash scripts/create-local-table.sh

ENDPOINT="${DYNAMODB_ENDPOINT:-http://localhost:8000}"

echo "Creating POTracker table at $ENDPOINT…"

aws dynamodb create-table \
  --endpoint-url "$ENDPOINT" \
  --region us-east-2 \
  --table-name POTracker \
  --attribute-definitions \
    AttributeName=pk,AttributeType=S \
    AttributeName=sk,AttributeType=S \
    AttributeName=gsi1pk,AttributeType=S \
    AttributeName=gsi1sk,AttributeType=S \
    AttributeName=gsi2pk,AttributeType=S \
    AttributeName=gsi2sk,AttributeType=S \
  --key-schema \
    AttributeName=pk,KeyType=HASH \
    AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST \
  --global-secondary-indexes \
    '[
      {"IndexName":"GSI-Status",
       "KeySchema":[{"AttributeName":"gsi1pk","KeyType":"HASH"},{"AttributeName":"gsi1sk","KeyType":"RANGE"}],
       "Projection":{"ProjectionType":"ALL"}},
      {"IndexName":"GSI-Vendor",
       "KeySchema":[{"AttributeName":"gsi2pk","KeyType":"HASH"},{"AttributeName":"gsi2sk","KeyType":"RANGE"}],
       "Projection":{"ProjectionType":"ALL"}}
    ]' \
  --no-cli-pager 2>&1 || echo "Table may already exist — continuing."

echo "Done."
