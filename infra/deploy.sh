#!/usr/bin/env bash
# deploy.sh — provision / update all AWS infrastructure for the PO Tracker
# Usage: bash infra/deploy.sh
# Prerequisites: AWS CLI configured with kiro-dev profile, Node.js, zip

set -euo pipefail

PROFILE="kiro-dev"
REGION="us-east-2"
STACK_NAME="po-tracker"
LAMBDA_NAME="po-tracker-api"
TABLE_NAME="POTracker"
API_NAME="po-tracker-api"
ROLE_NAME="po-tracker-lambda-role"
ACCOUNT_ID=$(aws sts get-caller-identity --profile "$PROFILE" --query Account --output text)
LAMBDA_ZIP="backend/dist/lambda.zip"

echo "=== PO Tracker Deployment ==="
echo "Account: $ACCOUNT_ID | Region: $REGION"

# 1. Build backend
echo "--- Building backend ---"
cd backend
npm install --silent
npm run build
cd ..

# 2. Package Lambda zip
echo "--- Packaging Lambda ---"
cd backend/dist
cp -r ../node_modules .
zip -r ../../"$LAMBDA_ZIP" . --quiet
rm -rf node_modules
cd ../..
echo "Lambda zip: $LAMBDA_ZIP ($(du -sh "$LAMBDA_ZIP" | cut -f1))"

# 3. Create DynamoDB table (idempotent)
echo "--- DynamoDB table ---"
if aws dynamodb describe-table --table-name "$TABLE_NAME" --region "$REGION" --profile "$PROFILE" &>/dev/null; then
  echo "Table $TABLE_NAME already exists."
else
  aws dynamodb create-table \
    --table-name "$TABLE_NAME" \
    --attribute-definitions \
      AttributeName=pk,AttributeType=S \
      AttributeName=sk,AttributeType=S \
      AttributeName=gsi1pk,AttributeType=S \
      AttributeName=gsi1sk,AttributeType=S \
      AttributeName=gsi2pk,AttributeType=S \
      AttributeName=gsi2sk,AttributeType=S \
    --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
    --billing-mode PAY_PER_REQUEST \
    --global-secondary-indexes \
      '[{"IndexName":"GSI-Status","KeySchema":[{"AttributeName":"gsi1pk","KeyType":"HASH"},{"AttributeName":"gsi1sk","KeyType":"RANGE"}],"Projection":{"ProjectionType":"ALL"}},
        {"IndexName":"GSI-Vendor","KeySchema":[{"AttributeName":"gsi2pk","KeyType":"HASH"},{"AttributeName":"gsi2sk","KeyType":"RANGE"}],"Projection":{"ProjectionType":"ALL"}}]' \
    --region "$REGION" \
    --profile "$PROFILE"
  echo "Waiting for table to become active…"
  aws dynamodb wait table-exists --table-name "$TABLE_NAME" --region "$REGION" --profile "$PROFILE"
  echo "Table created."
fi

TABLE_ARN=$(aws dynamodb describe-table --table-name "$TABLE_NAME" --region "$REGION" --profile "$PROFILE" --query 'Table.TableArn' --output text)

# 4. Create IAM role (idempotent)
echo "--- IAM Role ---"
TRUST_POLICY='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'

if aws iam get-role --role-name "$ROLE_NAME" --profile "$PROFILE" &>/dev/null; then
  echo "Role $ROLE_NAME already exists."
  ROLE_ARN=$(aws iam get-role --role-name "$ROLE_NAME" --profile "$PROFILE" --query 'Role.Arn' --output text)
else
  ROLE_ARN=$(aws iam create-role \
    --role-name "$ROLE_NAME" \
    --assume-role-policy-document "$TRUST_POLICY" \
    --profile "$PROFILE" \
    --query 'Role.Arn' --output text)
  echo "Role created: $ROLE_ARN"
fi

# Attach policies
aws iam attach-role-policy --role-name "$ROLE_NAME" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole \
  --profile "$PROFILE" 2>/dev/null || true

INLINE_POLICY=$(cat <<EOF
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": [
      "dynamodb:GetItem","dynamodb:PutItem","dynamodb:UpdateItem",
      "dynamodb:DeleteItem","dynamodb:Query","dynamodb:Scan",
      "dynamodb:TransactWriteItems"
    ],
    "Resource": ["$TABLE_ARN","$TABLE_ARN/index/*"]
  }]
}
EOF
)

aws iam put-role-policy --role-name "$ROLE_NAME" \
  --policy-name "po-tracker-dynamo" \
  --policy-document "$INLINE_POLICY" \
  --profile "$PROFILE"
echo "IAM policies attached."

# 5. Create/Update Lambda function
echo "--- Lambda function ---"
# Generate a simple API key
API_KEY=$(openssl rand -hex 16)

if aws lambda get-function --function-name "$LAMBDA_NAME" --region "$REGION" --profile "$PROFILE" &>/dev/null; then
  echo "Updating Lambda code…"
  aws lambda update-function-code \
    --function-name "$LAMBDA_NAME" \
    --zip-file fileb://"$LAMBDA_ZIP" \
    --region "$REGION" --profile "$PROFILE" --no-cli-pager
  sleep 3
  aws lambda update-function-configuration \
    --function-name "$LAMBDA_NAME" \
    --environment "Variables={TABLE_NAME=$TABLE_NAME,AWS_NODEJS_CONNECTION_REUSE_ENABLED=1}" \
    --region "$REGION" --profile "$PROFILE" --no-cli-pager
  echo "Lambda updated."
  # Retrieve existing API key from env if already set
  EXISTING_KEY=$(aws lambda get-function-configuration --function-name "$LAMBDA_NAME" --region "$REGION" --profile "$PROFILE" --query 'Environment.Variables.API_KEY' --output text 2>/dev/null || echo "")
  if [ -n "$EXISTING_KEY" ] && [ "$EXISTING_KEY" != "None" ]; then
    API_KEY="$EXISTING_KEY"
  fi
else
  echo "Waiting 10s for IAM role propagation…"
  sleep 10
  # Detect current Node.js LTS runtime available in Lambda
  NODE_RUNTIME="nodejs22.x"
  LAMBDA_ARN=$(aws lambda create-function \
    --function-name "$LAMBDA_NAME" \
    --runtime "$NODE_RUNTIME" \
    --role "$ROLE_ARN" \
    --handler "index.handler" \
    --zip-file fileb://"$LAMBDA_ZIP" \
    --timeout 30 \
    --memory-size 256 \
    --environment "Variables={TABLE_NAME=$TABLE_NAME,API_KEY=$API_KEY,AWS_NODEJS_CONNECTION_REUSE_ENABLED=1}" \
    --region "$REGION" --profile "$PROFILE" --no-cli-pager \
    --query 'FunctionArn' --output text)
  echo "Lambda created: $LAMBDA_ARN"
fi

LAMBDA_ARN=$(aws lambda get-function --function-name "$LAMBDA_NAME" --region "$REGION" --profile "$PROFILE" --query 'Configuration.FunctionArn' --output text)

# 6. Create API Gateway HTTP API (idempotent)
echo "--- API Gateway ---"
EXISTING_API=$(aws apigatewayv2 get-apis --region "$REGION" --profile "$PROFILE" \
  --query "Items[?Name=='$API_NAME'].ApiId" --output text)

if [ -n "$EXISTING_API" ] && [ "$EXISTING_API" != "None" ]; then
  API_ID="$EXISTING_API"
  echo "API Gateway already exists: $API_ID"
else
  API_ID=$(aws apigatewayv2 create-api \
    --name "$API_NAME" \
    --protocol-type HTTP \
    --cors-configuration AllowOrigins='["*"]',AllowMethods='["GET","POST","PATCH","DELETE","OPTIONS"]',AllowHeaders='["Content-Type","x-api-key"]' \
    --region "$REGION" --profile "$PROFILE" \
    --query 'ApiId' --output text)
  echo "API created: $API_ID"
fi

API_URL="https://${API_ID}.execute-api.${REGION}.amazonaws.com"

# Lambda invoke permission for API Gateway
aws lambda add-permission \
  --function-name "$LAMBDA_NAME" \
  --statement-id "apigw-invoke-$(date +%s)" \
  --action lambda:InvokeFunction \
  --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:${REGION}:${ACCOUNT_ID}:${API_ID}/*/*" \
  --region "$REGION" --profile "$PROFILE" --no-cli-pager 2>/dev/null || true

# Integration
INTEGRATION_ID=$(aws apigatewayv2 get-integrations --api-id "$API_ID" --region "$REGION" --profile "$PROFILE" \
  --query "Items[0].IntegrationId" --output text 2>/dev/null || echo "")

if [ -z "$INTEGRATION_ID" ] || [ "$INTEGRATION_ID" = "None" ]; then
  INTEGRATION_ID=$(aws apigatewayv2 create-integration \
    --api-id "$API_ID" \
    --integration-type AWS_PROXY \
    --integration-uri "$LAMBDA_ARN" \
    --payload-format-version "2.0" \
    --region "$REGION" --profile "$PROFILE" \
    --query 'IntegrationId' --output text)
  echo "Integration created: $INTEGRATION_ID"
fi

# Catch-all route
ROUTE_ID=$(aws apigatewayv2 get-routes --api-id "$API_ID" --region "$REGION" --profile "$PROFILE" \
  --query "Items[?RouteKey=='\$default'].RouteId" --output text 2>/dev/null || echo "")

if [ -z "$ROUTE_ID" ] || [ "$ROUTE_ID" = "None" ]; then
  aws apigatewayv2 create-route \
    --api-id "$API_ID" \
    --route-key "\$default" \
    --target "integrations/$INTEGRATION_ID" \
    --region "$REGION" --profile "$PROFILE" --no-cli-pager
fi

# Deploy / update stage
STAGE_ID=$(aws apigatewayv2 get-stages --api-id "$API_ID" --region "$REGION" --profile "$PROFILE" \
  --query "Items[?StageName=='\$default'].StageName" --output text 2>/dev/null || echo "")

if [ -z "$STAGE_ID" ] || [ "$STAGE_ID" = "None" ]; then
  aws apigatewayv2 create-stage \
    --api-id "$API_ID" \
    --stage-name "\$default" \
    --auto-deploy \
    --region "$REGION" --profile "$PROFILE" --no-cli-pager
  echo "Stage created."
fi

# 7. Write frontend .env.production (never committed)
cat > frontend/.env.production <<ENVEOF
VITE_API_BASE_URL=$API_URL
VITE_API_KEY=$API_KEY
ENVEOF

echo ""
echo "=== Deployment Complete ==="
echo "API URL:   $API_URL"
echo "API Key:   $API_KEY"
echo "Table:     $TABLE_NAME ($REGION)"
echo ""
echo "Frontend .env.production has been written."
echo "Run: cd frontend && npm run build && npm run preview"
echo "Health check: curl -s $API_URL/health"
