#!/usr/bin/env node
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';

async function post(path, body, headers = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`POST ${path} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function get(path) {
  const res = await fetch(`${BASE_URL}${path}`);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

function parseOfferUri(offerUri) {
  const normalized = offerUri.replace('openid-credential-offer://', 'https://dummy.local');
  const url = new URL(normalized);
  const inline = url.searchParams.get('credential_offer');
  if (!inline) throw new Error('credential_offer missing in offer URI');
  return JSON.parse(decodeURIComponent(inline));
}

(async () => {
  console.log(`Using BASE_URL=${BASE_URL}`);

  const health = await get('/health');
  console.log('health:', health.ok ? 'ok' : health);

  const offerResp = await post('/api/oid4vci/credential-offer', {
    issuerDid: 'did:web:issuer.demo.local',
    issuerName: 'Demo Issuer',
    type: 'ResidencePermitCredential',
    subjectDid: 'did:key:z6MkhLoopUser',
    claims: { fullName: 'Alice', permitId: 'RP-2026-001', country: 'DE' },
  });

  const offer = parseOfferUri(offerResp.offerUri);
  const preCode = offer.grants['urn:ietf:params:oauth:grant-type:pre-authorized_code']['pre-authorized_code'];

  const tokenResp = await post('/api/oid4vci/token', {
    grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code',
    'pre-authorized_code': preCode,
  });

  const credentialResp = await post('/api/oid4vci/credential', {
    credential_configuration_id: 'ResidencePermitCredential',
  }, { Authorization: `Bearer ${tokenResp.access_token}` });

  const verification = await post('/api/verifications/request', {
    verifierName: 'KYC Demo Verifier',
    requiredType: 'ResidencePermitCredential',
    requiredClaims: ['fullName', 'permitId'],
  });

  const submitResult = await post(`/api/verifications/${verification.requestId}/submit`, {
    vp_token: credentialResp.credential,
  });

  const result = await get(`/api/verifications/${verification.requestId}/result`);
  console.log('verification submit result:', submitResult);
  console.log('verification query result:', result);

  if (!result.result?.valid) {
    throw new Error(`E2E loop failed: ${JSON.stringify(result.result)}`);
  }

  console.log('\n✅ Acceptance loop passed.');
})();
