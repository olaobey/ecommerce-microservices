# E-Commerce Microservices Platform

TypeScript, Express, PostgreSQL (Prisma), Redis and Kafka.

| Service | Port | Responsibility |
|---|---|---|
| api-gateway | 3000 | The only public entry point: routing, CORS, rate limits |
| auth-service | 3001 | Accounts, login, email verification, password reset, Google/Facebook sign-in |
| product-service | 3002 | Products, categories, images, stock reservations |
| order-service | 3003 | Orders and their lifecycle |
| payment-service | 3004 | Paystack, Flutterwave, bank transfer, wallets |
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
| `GET /auth/me` | User |
| `GET /auth/users`, `/auth/users/:id`, `/auth/metrics` | Admin |
| `GET /products`, `/products/:id`, `/categories`, `/categories/:id` | Public |
| `POST /products`, `PUT/DELETE /products/:id`, `POST /categories` | Admin |
| `POST /orders`, `GET /orders`, `GET /orders/:id`, `DELETE /orders/:id` (cancel) | User |
| `PUT /orders/:id/status`, `GET /orders/payment-issues` | Admin |
| `POST /payments/initialize`, `GET /payments/verify/:reference` | User |
| `GET /payments/wallet`, `/payments/wallet/transactions` | User |
| `POST /payments/wallet/credit`, `/payments/wallet/debit` | Admin |
| `GET /payments/bank-transfer/pending`, `POST /payments/bank-transfer/confirm`, `/reject` | Admin |
| `POST /payments/webhooks/paystack`, `/webhooks/flutterwave` | Signed by the provider |

**Social sign-in:** after the provider's page, the user returns to `FRONTEND_URL/auth/callback?code=...` (or `?error=...`).
The frontend sends that code to `POST /auth/oauth/exchange` within 60 seconds and receives the token.

## How an order is paid

1. The order service saves the order and reserves stock in the product service.
2. The payment service asks the order service for the total. A client can never choose the price.
3. A signed webhook, or a verification call, confirms the payment. The status change, wallet credit and event are saved in one database transaction, so repeated webhooks have no effect.
4. The event goes from the `outbox_events` table to Kafka. The order becomes `PAID` and a receipt is sent.

- An unpaid order is cancelled after `ORDER_PAYMENT_TTL_MINUTES` and its stock is returned.
- Money that cannot be applied (order already cancelled, paid twice, wrong amount) appears in `GET /orders/payment-issues`. **Refunds are not automatic: check this list.**
- Transactions with status `PROCESSING` were paid with the wrong amount or currency and also need review.

## Operations

- `/health` (alive), `/ready` (database reachable) and `/metrics` (Prometheus) exist on each service but are not proxied. The gateway serves its metrics on port 9100.
- Logs are JSON. `requestId` links the log lines of one request across services and events.
- Messages that keep failing are moved to `<topic>.dlq`. Alert on `payment.success.dlq`: it means a paid order was not updated.
- Set `TRUST_PROXY_HOPS` to the number of proxies in front of the gateway. Otherwise all users share one rate limit, or can fake their IP address.
- The Kafka and Redis in `docker-compose.yaml` are single nodes without authentication. Use managed or clustered ones in production.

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

`utils/` and `middleware/` contain files that are repeated in each service so that services build independently. When you fix one of them, update the others.
