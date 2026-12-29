# E-Commerce Microservices Platform

TypeScript, Express, PostgreSQL (Prisma), Redis and Kafka.

| Service | Port | Responsibility |
|---|---|---|
| api-gateway | 3000 | The only public entry point: routing, CORS, rate limits |
| auth-service | 3001 | Accounts, login, email verification, password reset, Google/Facebook sign-in |
| product-service | 3002 | Products, categories, images, stock reservations |
| order-service | 3003 | Orders and their lifecycle |
| payment-service | 3004 | Paystack, Flutterwave, Interswitch, bank transfer, wallets, refunds |
| email-service | 3005 | Sends email for the other services |

## Run it

```bash
cp .env.example .env     # then set JWT_SECRET and INTERNAL_SERVICE_TOKEN (openssl rand -hex 32)
docker compose up --build
```

The API is at http://localhost:3000. Database migrations run when each service starts.

Nobody can register as an administrator. Create the first one with:

```bash
docker compose exec -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='a-strong-password' auth-service npm run create-admin
```

## Public API

All paths start with `/api`. "User" means `Authorization: Bearer <token>`.

| Route | Access |
|---|---|
| `POST /auth/register`, `/verify-email`, `/resend-verification`, `/login`, `/forgot-password`, `/reset-password` | Public |
| `GET /auth/google`, `GET /auth/facebook`, `POST /auth/oauth/exchange` | Public |
| `POST /auth/refresh`, `/auth/logout` | Refresh token in the body |
| `GET /auth/me`, `POST /auth/logout-all` | User |
| `GET /auth/users`, `/auth/users/:id`, `/auth/metrics` | Admin |
| `GET /products` (`page`, `limit`, `categoryId`, `search`), `/products/:id`, `/categories`, `/categories/:id` | Public |
| `POST /products`, `PUT/DELETE /products/:id`, `POST /categories` | Admin |
| `POST /orders`, `GET /orders`, `GET /orders/:id`, `DELETE /orders/:id` (cancel) | User |
| `PUT /orders/:id/status`, `GET /orders/payment-issues` | Admin |
| `POST /payments/initialize`, `GET /payments/verify/:reference` | User |
| `GET /payments/wallet`, `/payments/wallet/transactions` | User |
| `POST /payments/wallet/credit`, `/payments/wallet/debit` | Admin |
| `GET /payments/refunds`, `POST /payments/refunds`, `/payments/refunds/:id/resolve` | Admin |
| `GET /payments/bank-transfer/pending`, `POST /payments/bank-transfer/confirm`, `/reject` | Admin |
| `POST /payments/webhooks/paystack`, `/webhooks/flutterwave`, `/webhooks/interswitch` | Signed by the provider |

Lists return `pagination` and accept `page` and `limit` (at most 100). Administrators can add `includeInactive=true` to the product list.

**Sessions:** login returns `token` (15 minutes) and `refreshToken` (30 days). Before the token expires, send the refresh token to `POST /auth/refresh` and store **both** new values: each refresh token works once. Replaying an old one ends that login. A password reset ends all of a user's logins immediately.

**Social sign-in:** after the provider's page, the user returns to `FRONTEND_URL/auth/callback?code=...` (or `?error=...`).
The frontend sends that code to `POST /auth/oauth/exchange` within 60 seconds and receives the tokens.

## How an order is paid

1. The order service saves the order and reserves stock in the product service.
2. The payment service asks the order service for the total. A client can never choose the price.
3. A signed webhook, or a verification call, confirms the payment. The status change, wallet credit and event are saved in one database transaction, so repeated webhooks have no effect.
4. The event goes from the `outbox_events` table to Kafka. The order becomes `PAID` and a receipt is sent.

- An unpaid order is cancelled after `ORDER_PAYMENT_TTL_MINUTES` and its stock is returned.
- Money that cannot be applied (order already cancelled, paid twice) appears in `GET /orders/payment-issues`.
- Transactions with status `PROCESSING` were paid with the wrong amount or currency and need a decision.

### Refunds

An administrator approves each refund: `POST /payments/refunds` with `{"reference": "<payment reference>"}`. An order must be cancelled first, unless another payment settled it.

- Paystack and Flutterwave refunds go back to the original payment method, or to the wallet with `"destination": "WALLET"`. All other methods are refunded to the wallet.
- A refund stays `PROCESSING` until the provider finishes it. The service checks every 5 minutes.
- If Flutterwave does not answer a refund request, its outcome is unknown and it is never repeated automatically. Check the Flutterwave dashboard, then use `/payments/refunds/:id/resolve`.

### Interswitch

`/payments/initialize` returns a `checkoutForm`: the frontend submits its `fields` to its `action` as an HTML form. The customer returns to `FRONTEND_URL/payment/verify?reference=...`, where the frontend calls `GET /payments/verify/:reference`. Set the webhook URL to `/api/payments/webhooks/interswitch`. Allow **only NGN** on the merchant account, because Interswitch's status answer does not state the currency. `INTERSWITCH_MODE=live` takes real money.

## Operations

- `/health` (alive), `/ready` (database reachable) and `/metrics` (Prometheus) exist on each service but are not proxied. The gateway serves its metrics on port 9100.
- Logs are JSON. `requestId` links the log lines of one request across services and events.
- Messages that keep failing are moved to `<topic>.<service>.dlq`. Fix the cause, then run `npm run dlq:replay` in that service.
- Metrics, alerts and traces: `docker compose -f docker-compose.yaml -f docker-compose.monitoring.yaml up --build`. Alerts reach nobody until you add Slack or email in `monitoring/alertmanager.yml`. To send traces elsewhere, set `OTEL_EXPORTER_OTLP_ENDPOINT`.
- Set `TRUST_PROXY_HOPS` to the number of proxies in front of the gateway. Otherwise all users share one rate limit, or can fake their IP address.
- The Kafka and Redis in `docker-compose.yaml` are single nodes without authentication. Use managed or clustered ones in production (`KAFKA_SSL`, `KAFKA_SASL_*` and `rediss://` URLs are supported).

## Development

Node.js 22 or later. Start the infrastructure, then a service:

```bash
docker compose up -d auth-db product-db order-db payment-db redis zookeeper kafka
cd services/auth-service
cp .env.example .env     # use the same two secrets in every service
npm install
npx prisma generate && npx prisma migrate deploy
npm run dev
```

Tests need a PostgreSQL server where they can create their own `*_test` databases:

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres npm test
```

`npm ci && npm run lint` in the root folder checks all services.

CI also starts the whole system with Docker and buys something: `tests/e2e/smoke.mjs`.

`utils/` and `middleware/` contain files that are repeated in each service so that services build independently. When you fix one of them, update the others.
