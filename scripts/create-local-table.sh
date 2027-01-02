#!/usr/bin/env bash
# Create POTracker table in DynamoDB Local
# Usage: bash scripts/create-local-table.sh

set -euo pipefail
case "${DYNAMODB_ENDPOINT:-http://127.0.0.1:8000}" in
  http://127.0.0.1:8000|http://localhost:8000) ;;
  *) echo "Only DynamoDB Local on port 8000 is allowed." >&2; exit 1 ;;
esac
ENDPOINT=http://127.0.0.1:8000
unset AWS_PROFILE AWS_DEFAULT_PROFILE AWS_SESSION_TOKEN
export AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local AWS_EC2_METADATA_DISABLED=true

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
  --key-schema \
    AttributeName=pk,KeyType=HASH \
    AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST \
  --global-secondary-indexes \
    '[
      {"IndexName":"GSI-Status",
       "KeySchema":[{"AttributeName":"gsi1pk","KeyType":"HASH"},{"AttributeName":"gsi1sk","KeyType":"RANGE"}],
       "Projection":{"ProjectionType":"ALL"}}
    ]' \
  --no-cli-pager

echo "Done."
