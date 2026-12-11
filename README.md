# RentOk LLM Gateway

A TypeScript and Express gateway for Groq GPT-OSS 20B. PostgreSQL stores request quotas and token usage. New keys get 10 requests by default. Estimated cost uses Groq’s reported input and output tokens.

## HTTPS endpoints

[Live demo](https://llm-gateway-15gb.onrender.com/) · [Swagger UI](https://llm-gateway-15gb.onrender.com/docs/)

| Method and path | Purpose | Gateway key |
| --- | --- | --- |
| `GET /` | Demo page for key creation, chat, and spend | |
| `GET /docs/` | Interactive Swagger UI | |
| `GET /openapi.json` | OpenAPI specification | |
| `GET /health` | Database health check | |
| `POST /keys` | Generate a demo key | |
| `POST /v1/chat/completions` | Send a chat request | Bearer token |
| `GET /usage` | Check quota, token usage, and estimated spend | Bearer token |
| `POST /usage/reset` | Reset quota in local development | Bearer token |

## Try it with curl

Use the `rgw_…` key returned by `POST /keys` wherever you see `{token}`. The Groq credential is configured on the server.

### Create a key

Returns `201` with a gateway key and its request budget. The default budget is 10.

```bash
curl -X 'POST' \
  'https://llm-gateway-15gb.onrender.com/keys' \
  -H 'accept: */*' \
  -H 'Content-Type: application/json' \
  -d '{
  "label": "ab"
}'
```

### Send a chat request

```bash
curl -X 'POST' \
  'https://llm-gateway-15gb.onrender.com/v1/chat/completions' \
  -H 'accept: */*' \
  -H 'Authorization: Bearer {token}' \
  -H 'Content-Type: application/json' \
  -d '{
  "messages": [
    {
      "role": "user",
      "content": "Explain a rental deposit in one sentence."
    }
  ]
}'
```

### Read usage and estimated spend

```bash
curl -X 'GET' \
  'https://llm-gateway-15gb.onrender.com/usage' \
  -H 'accept: */*' \
  -H 'Authorization: Bearer {token}'
```

### Check quota enforcement

Create a two-request key with this command. Send the chat request above three times with the new key. After two successful calls, the third returns `429 request_budget_exceeded`. Add `-i` to the chat command to see the HTTP status. A different key still has its own allowance.

```bash
curl -X 'POST' \
  'https://llm-gateway-15gb.onrender.com/keys' \
  -H 'accept: */*' \
  -H 'Content-Type: application/json' \
  -d '{
  "label": "quota-demo",
  "request_budget": 2
}'
```

### Check authentication and deployment

The first command returns `401`. The health check returns `{"status":"ok"}`.

```bash
curl -i -X 'GET' \
  'https://llm-gateway-15gb.onrender.com/usage' \
  -H 'accept: */*'

curl -X 'GET' \
  'https://llm-gateway-15gb.onrender.com/health' \
  -H 'accept: */*'

curl -X 'GET' \
  'https://llm-gateway-15gb.onrender.com/openapi.json' \
  -H 'accept: */*'

curl -X 'GET' \
  'https://llm-gateway-15gb.onrender.com/' \
  -H 'accept: */*' \
  -o /dev/null -w 'HTTP %{http_code}\n'

curl -X 'GET' \
  'https://llm-gateway-15gb.onrender.com/docs/' \
  -H 'accept: */*' \
  -o /dev/null -w 'HTTP %{http_code}\n'
```

### Reset a key locally

Use a local key with `ENABLE_DEV_BUDGET_RESET=true` and the server running outside production. Reset restores the allowance and preserves historical spend.

```bash
curl -X 'POST' \
  'http://localhost:3000/usage/reset' \
  -H 'accept: */*' \
  -H 'Authorization: Bearer {token}'
```

## Run locally

Use Node.js 24+. Copy `.env.example` to `.env.local` and set `DATABASE_URL` and `GROQ_API_KEY`.

```sh
npm ci
npm run build
npm run db:migrate
npm start
```

Open `http://localhost:3000/` to create a key, send a prompt, and view spend. Swagger UI is available at `/docs/`. For local testing, set `ENABLE_DEV_BUDGET_RESET=true` to enable the development-only reset.

For deployment, set `DATABASE_URL`, `GROQ_API_KEY`, and `NODE_ENV=production` in your host’s environment settings. Use `/health` for the health check.

## Tests

Run `npm test` for validation and Groq error handling tests. Run the HTTP integration tests against a local PostgreSQL test database after `npm run build`.

```sh
TEST_DATABASE_URL='postgresql://postgres:postgres@localhost:5432/rentok_test' npm run test:integration
```

The integration suite applies the migrations in a temporary schema and drops it after the run. The database user needs permission to create schemas. Both suites stub Groq and run without a provider key.

[Design decisions](DECISIONS.md) · [AI usage log](AI-LOG.md)
