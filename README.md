# RentOk LLM Gateway

A TypeScript and Express gateway for Groq GPT-OSS 20B. PostgreSQL stores request quotas and token usage. New keys get 10 requests by default. Estimated cost uses Groq’s reported input and output tokens.

## HTTPS endpoints

Replace `https://your-gateway.example` with the deployed URL.

| Method and path | Purpose | Gateway key |
| --- | --- | --- |
| `GET /` | Browser demo | |
| `GET /health` | Database health check | |
| `POST /keys` | Generate a demo key | |
| `POST /v1/chat/completions` | Send a chat request | Bearer token |
| `GET /usage` | Check quota, token usage, and estimated spend | Bearer token |

## Try it with curl

```sh
BASE_URL=https://your-gateway.example

curl -sS "$BASE_URL/keys" \
  -H 'Content-Type: application/json' \
  -d '{"label":"demo","request_budget":2}'

# Copy the key from the response.
KEY='paste-generated-key-here'

curl -sS -w '\nHTTP %{http_code}\n' "$BASE_URL/v1/chat/completions" \
  -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Explain a rental deposit in one sentence."}],"max_completion_tokens":128}'

curl -sS "$BASE_URL/usage" -H "Authorization: Bearer $KEY"
```

With the two-request key above, repeat the chat call to see `429 request_budget_exceeded` after two completed calls. Omit `request_budget` when creating a key to use the default of 10.

## Run locally

Use Node.js 24+. Copy `.env.example` to `.env.local` and set `DATABASE_URL` and `GROQ_API_KEY`.

```sh
npm ci
npm run build
npm run db:migrate
npm start
```

Open `http://localhost:3000`. For local testing, set `ENABLE_DEV_BUDGET_RESET=true` to enable the development-only reset.

For deployment, set `DATABASE_URL`, `GROQ_API_KEY`, and `NODE_ENV=production` in your host’s environment settings. Use `/health` for the health check.

[Design decisions](DECISIONS.md) · [AI usage log](AI-LOG.md)
