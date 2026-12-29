# Postman Test Payloads

Every request except the webhooks needs `Authorization: Bearer <token>`. Requests 4 to 6 need an administrator's token.

## 1. Initialize Payment

**POST** `{{PAYMENT_SERVICE_URL}}/api/payments/initialize`

```json
{
  "email": "customer@example.com",
  "paymentMethod": "PAYSTACK",
  "purpose": "ORDER_PAYMENT",
  "orderId": "ORDER_UUID"
}
```

The order total is charged. For a wallet top-up, send `"purpose": "TOP_UP"` with an `amount` and no `orderId`.

## 2. Paystack Webhook (Success)

**POST** `{{PAYMENT_SERVICE_URL}}/api/payments/webhooks/paystack`

**Header**: `x-paystack-signature: [HMAC_SHA512_OF_BODY]`

```json
{
  "event": "charge.success",
  "data": {
    "id": 123456,
    "domain": "test",
    "status": "success",
    "reference": "YOUR_TRANSACTION_REFERENCE",
    "amount": 500000,
    "message": null,
    "gateway_response": "Successful",
    "paid_at": "2023-01-01T00:00:00.000Z",
    "created_at": "2023-01-01T00:00:00.000Z",
    "channel": "card",
    "currency": "NGN",
    "ip_address": "1.1.1.1",
    "metadata": {
      "orderId": "order_123",
      "email": "customer@example.com"
    },
    "customer": {
      "id": 123,
      "email": "customer@example.com"
    }
  }
}
```

## 3. Flutterwave Webhook (Success)

**POST** `{{PAYMENT_SERVICE_URL}}/api/payments/webhooks/flutterwave`

**Header**: `verif-hash: {{FLUTTERWAVE_WEBHOOK_HASH}}`

The payment is then confirmed with Flutterwave's API, so an invented reference is not completed.

```json
{
  "event": "charge.completed",
  "data": {
    "id": 403268,
    "tx_ref": "YOUR_TRANSACTION_REFERENCE",
    "flw_ref": "FLW-MOCK-123",
    "device_fingerprint": "12345",
    "amount": 5000,
    "currency": "NGN",
    "charged_amount": 5000,
    "app_fee": 70,
    "merchant_fee": 0,
    "processor_response": "Approved",
    "auth_model": "VBVSECURECODE",
    "ip": "1.1.1.1",
    "narrative": "Payment for order",
    "status": "successful",
    "payment_type": "card",
    "created_at": "2023-01-01T00:00:00.000Z",
    "account_id": 12345,
    "customer": {
      "id": 123,
      "name": "John Doe",
      "email": "customer@example.com"
    }
  }
}
```

## 4. Confirm Bank Transfer (Internal/Admin)

**POST** `{{PAYMENT_SERVICE_URL}}/api/payments/bank-transfer/confirm`

```json
{
  "reference": "YOUR_BANK_REFERENCE"
}
```

## 5. Wallet Credit (Admin)

**POST** `{{PAYMENT_SERVICE_URL}}/api/payments/wallet/credit`

```json
{
  "userId": "USER_UUID",
  "amount": 10000,
  "reference": "TOPUP-123456",
  "description": "Wallet Top-up"
}
```

## 6. Wallet Debit (Admin)

**POST** `{{PAYMENT_SERVICE_URL}}/api/payments/wallet/debit`

```json
{
  "userId": "USER_UUID",
  "amount": 5000,
  "reference": "ORDER-123456",
  "description": "Payment for Order #123"
}
```
