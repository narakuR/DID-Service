# DID-Service (Mock Backend)

NestJS backend used to close the loop for DID wallet frontend integration.

This service provides a **virtual** implementation of:
- OID4VCI-like credential issuance
- OID4VP-like verification request + submission

> Current version is mock/demo for integration testing (not production-grade cryptography).

## Run

```bash
npm install
PORT=3010 BASE_URL=https://wallet.naraku.xyz npm run start
```

Health check:

```bash
GET /health
```

---

## 1) Virtual Credential Issuance (OID4VCI-style)

### Create credential offer

`POST /api/oid4vci/credential-offer`

```json
{
  "issuerDid": "did:web:issuer.naraku.xyz",
  "issuerName": "Naraku Issuer",
  "type": "ResidencePermitCredential",
  "subjectDid": "did:key:z6MkhUser1",
  "claims": {
    "fullName": "Alice",
    "permitId": "RP-2026-001",
    "country": "DE"
  }
}
```

Returns `credential_offer`, `offerUri`, `preAuthorizedCode`.

### Exchange pre-authorized code

`POST /api/oid4vci/token`

```json
{
  "pre-authorized_code": "pre_xxx"
}
```

Returns `access_token`.

### Retrieve credential

`POST /api/oid4vci/credential`

Headers:

```http
Authorization: Bearer <access_token>
```

Returns a mock JWT VC (`format=jwt_vc_json`).

---

## 2) Virtual Verification (OID4VP-style)

### Create verification request

`POST /api/verifications/request`

```json
{
  "verifierName": "KYC Demo",
  "requiredType": "ResidencePermitCredential",
  "requiredClaims": ["fullName", "permitId"]
}
```

Returns:
- `requestId`
- `openid4vpUri`
- `requestObject`

### Get request object

`GET /api/verifications/:id/request-object`

### Submit VP token

`POST /api/verifications/:id/submit`

```json
{
  "vp_token": "<jwt-vc-token>"
}
```

Returns validation result (`valid`, `reasons`, `holder`, `issuer`, ...).

### Query verification result

`GET /api/verifications/:id/result`

---

## Notes

- Signature algorithm in this mock is HS256 using `JWT_SECRET`.
- In-memory stores are used for offer/token/verification states.
- Restarting service clears runtime state.

## Environment Variables

- `PORT` (default: `3000`)
- `BASE_URL` (default: `https://wallet.naraku.xyz`)
- `JWT_SECRET` (default: dev secret; set your own)
