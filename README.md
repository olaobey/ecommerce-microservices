# E-Commerce Microservices Platform

A production-ready e-commerce microservices architecture using TypeScript, Express, and Docker.

## Services

- **Auth Service**: Authentication (JWT, OAuth2, RBAC).
- **Product Service**: Product management.
- **Order Service**: Order management.
- **Payment Service**: Payment processing (Paystack).
- **Notification Service**: Email notifications (Gmail SMTP).
- **API Gateway**: Unified entry point.

## Prerequisites

- Docker & Docker Compose
- Node.js 18+ (for local dev)

## Getting Started

1. **Clone & Setup Environment**
   - Provide `.env` variables for OAuth (Google/Facebook), Paystack, and Gmail SMTP in `docker-compose.yaml` (or create a `.env` file at root and reference it).

2. **Start with Docker Compose**
   ```bash
   docker-compose up --build
   ```

3. **Access API**
   - Gateway: http://localhost:3000
   
   **Routes:**
   - Auth: `/api/auth` (Register, Login, OAuth)
   - Products: `/api/products`
   - Orders: `/api/orders`
   - Payments: `/api/payments`
   - Notifications: `/api/notifications`

## Development

Each service is located in `services/`. To run locally:

```bash
cd services/auth-service
npm install
npm run dev
```

## Testing

Run tests in individual service directories:

```bash
cd services/auth-service
npm test
```