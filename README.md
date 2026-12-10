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

### Check the deployment

```sh
BASE_URL=https://llm-gateway-15gb.onrender.com

curl -fsS "$BASE_URL/health"                              # {"status":"ok"}
curl -fsS -o /dev/null -w '%{http_code}\n' "$BASE_URL/"   # 200
curl -fsS -o /dev/null -w '%{http_code}\n' "$BASE_URL/docs/" # 200
curl -fsS "$BASE_URL/openapi.json"
```

### Create two keys

Both calls return `201`. Key A gets two requests. Key B uses the default of ten.

```sh
curl -fsS "$BASE_URL/keys" \
  -H 'Content-Type: application/json' \
  -d '{"label":"demo-a","request_budget":2}'

curl -fsS "$BASE_URL/keys" \
  -H 'Content-Type: application/json' \
  -d '{"label":"demo-b"}'

# Paste each response's key value here.
KEY_A='paste-key-a-here'
KEY_B='paste-key-b-here'
```

### Send a prompt and exhaust a quota

With fresh keys and Groq available, the status codes are `200`, `200`, `429`, then `200`. The third call returns `request_budget_exceeded` before contacting Groq. The fourth shows that Key B has a separate quota.

```sh
for KEY in "$KEY_A" "$KEY_A" "$KEY_A" "$KEY_B"; do
  curl -sS -w '\nHTTP %{http_code}\n' "$BASE_URL/v1/chat/completions" \
    -H "Authorization: Bearer $KEY" \
    -H 'Content-Type: application/json' \
    -d '{"messages":[{"role":"user","content":"Explain a rental deposit in one sentence."}]}'
done
```

### Read usage and check authentication

Key A should show zero requests left. Each response includes the key’s token totals and lifetime estimated spend.

```sh
curl -fsS "$BASE_URL/usage" -H "Authorization: Bearer $KEY_A"
curl -fsS "$BASE_URL/usage" -H "Authorization: Bearer $KEY_B"
curl -sS -w '\nHTTP %{http_code}\n' "$BASE_URL/usage" # 401 without a key
```

### Reset a key for another local test

Create the key on your local server first. Then enable `ENABLE_DEV_BUDGET_RESET=true` and run the reset over loopback while outside production. This restores the allowance and preserves historical spend.

```sh
LOCAL_KEY='paste-local-key-here'
curl -fsS -X POST http://localhost:3000/usage/reset \
  -H "Authorization: Bearer $LOCAL_KEY"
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

[Design decisions](DECISIONS.md) · [AI usage log](AI-LOG.md)
