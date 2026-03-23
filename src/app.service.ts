import { Injectable, NotFoundException, UnauthorizedException, BadRequestException, Logger } from '@nestjs/common';
import { createHmac, randomBytes, randomUUID } from 'crypto';

type AnyObj = Record<string, any>;

interface IssueCredentialInput {
  issuerDid: string;
  issuerName: string;
  type: string;
  subjectDid: string;
  claims: AnyObj;
  expiresInDays?: number;
}

interface VerificationRequestInput {
  verifierName: string;
  requiredType?: string;
  requiredClaims?: string[];
}

@Injectable()
export class AppService {
  private readonly logger = new Logger(AppService.name);
  private readonly jwtSecret = process.env.JWT_SECRET || 'did-service-dev-secret';
  private readonly baseUrl = process.env.BASE_URL || 'https://wallet.naraku.xyz';

  private readonly preAuthCodeStore = new Map<string, IssueCredentialInput>();
  private readonly accessTokenStore = new Map<string, IssueCredentialInput>();
  private readonly verificationStore = new Map<string, any>();

  getHello(): string {
    return 'Hello wallet.naraku.xyz 👋';
  }

  // ---------------- OID4VCI (virtual) ----------------
  createCredentialOffer(payload: IssueCredentialInput) {
    this.validateIssuePayload(payload);
    const preAuthorizedCode = this.randToken('pre');
    this.preAuthCodeStore.set(preAuthorizedCode, payload);
    this.logger.log(`OID4VCI offer created type=${payload.type} preCode=${preAuthorizedCode.slice(0, 12)}...`);

    const offer = {
      credential_issuer: `${this.baseUrl}/api/oid4vci`,
      credential_configuration_ids: [payload.type],
      grants: {
        'urn:ietf:params:oauth:grant-type:pre-authorized_code': {
          'pre-authorized_code': preAuthorizedCode,
        },
      },
    };

    const offerEncoded = encodeURIComponent(JSON.stringify(offer));
    const offerUri = `openid-credential-offer://?credential_offer=${offerEncoded}`;

    return { offer, offerUri, preAuthorizedCode };
  }

  exchangePreAuthCode(preAuthorizedCode?: string) {
    if (!preAuthorizedCode || !this.preAuthCodeStore.has(preAuthorizedCode)) {
      throw new UnauthorizedException('invalid pre-authorized_code');
    }

    const payload = this.preAuthCodeStore.get(preAuthorizedCode)!;
    this.preAuthCodeStore.delete(preAuthorizedCode);

    const accessToken = this.randToken('at');
    this.accessTokenStore.set(accessToken, payload);
    this.logger.log(`OID4VCI token issued type=${payload.type} access=${accessToken.slice(0, 10)}...`);

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      c_nonce: this.randToken('nonce'),
      c_nonce_expires_in: 600,
    };
  }

  issueCredential(accessToken: string) {
    const payload = this.accessTokenStore.get(accessToken);
    if (!payload) throw new UnauthorizedException('invalid access token');

    const credentialJwt = this.createCredentialJwt(payload);
    this.logger.log(`OID4VCI credential issued type=${payload.type} sub=${payload.subjectDid}`);

    return {
      format: 'jwt_vc_json',
      credential: credentialJwt,
      c_nonce: this.randToken('nonce'),
      c_nonce_expires_in: 600,
    };
  }

  // ---------------- Verification (virtual OID4VP-like) ----------------
  createVerificationRequest(input: VerificationRequestInput) {
    const id = randomUUID();
    const request = {
      id,
      verifierName: input.verifierName || 'Unknown verifier',
      requiredType: input.requiredType,
      requiredClaims: input.requiredClaims || [],
      status: 'pending',
      createdAt: new Date().toISOString(),
      result: null,
    };

    this.verificationStore.set(id, request);
    this.logger.log(`OID4VP request created id=${id} type=${input.requiredType ?? 'any'}`);

    const requestObject = {
      client_id: `${this.baseUrl}/api/verifications/${id}`,
      response_type: 'vp_token',
      response_mode: 'direct_post',
      response_uri: `${this.baseUrl}/api/verifications/${id}/submit`,
      nonce: this.randToken('nonce'),
      dcql_query: {
        credentials: [
          {
            id: 'cred_1',
            ...(input.requiredType ? { format: 'jwt_vc_json', meta: { type: input.requiredType } } : {}),
            claims: (input.requiredClaims || []).map((c) => ({ path: [c] })),
          },
        ],
      },
    };

    return {
      requestId: id,
      openid4vpUri: `openid4vp://?request_uri=${encodeURIComponent(`${this.baseUrl}/api/verifications/${id}/request-object`)}`,
      requestObject,
    };
  }

  getVerificationRequestObject(id: string) {
    const req = this.verificationStore.get(id);
    if (!req) throw new NotFoundException('verification request not found');

    return {
      client_id: `${this.baseUrl}/api/verifications/${id}`,
      response_type: 'vp_token',
      response_mode: 'direct_post',
      response_uri: `${this.baseUrl}/api/verifications/${id}/submit`,
      nonce: this.randToken('nonce'),
      dcql_query: {
        credentials: [
          {
            id: 'cred_1',
            ...(req.requiredType ? { format: 'jwt_vc_json', meta: { type: req.requiredType } } : {}),
            claims: (req.requiredClaims || []).map((c: string) => ({ path: [c] })),
          },
        ],
      },
    };
  }

  submitVerification(id: string, vpToken?: string) {
    const req = this.verificationStore.get(id);
    if (!req) throw new NotFoundException('verification request not found');
    if (!vpToken) throw new BadRequestException('vp_token is required');

    const decoded = this.verifyJwt(vpToken);

    let valid = true;
    const reasons: string[] = [];

    if (req.requiredType && !this.payloadHasType(decoded, req.requiredType)) {
      valid = false;
      reasons.push(`required type not found: ${req.requiredType}`);
    }

    for (const claim of req.requiredClaims || []) {
      if (decoded.vc?.credentialSubject?.[claim] === undefined) {
        valid = false;
        reasons.push(`missing claim: ${claim}`);
      }
    }

    req.status = 'completed';
    req.result = {
      valid,
      reasons,
      holder: decoded.sub,
      issuer: decoded.iss,
      type: decoded.vc?.type,
      checkedAt: new Date().toISOString(),
    };

    this.verificationStore.set(id, req);
    this.logger.log(`OID4VP result id=${id} valid=${valid} reasons=${reasons.length}`);
    return req.result;
  }

  getVerificationResult(id: string) {
    const req = this.verificationStore.get(id);
    if (!req) throw new NotFoundException('verification request not found');
    return {
      id: req.id,
      status: req.status,
      result: req.result,
    };
  }

  // ---------------- Utils ----------------
  private validateIssuePayload(payload: IssueCredentialInput) {
    const required = ['issuerDid', 'issuerName', 'type', 'subjectDid', 'claims'] as const;
    for (const k of required) {
      if ((payload as any)[k] === undefined || (payload as any)[k] === null) {
        throw new BadRequestException(`${k} is required`);
      }
    }
  }

  private createCredentialJwt(payload: IssueCredentialInput): string {
    const now = Math.floor(Date.now() / 1000);
    const exp = now + ((payload.expiresInDays || 365) * 24 * 3600);

    const body = {
      iss: payload.issuerDid,
      sub: payload.subjectDid,
      iat: now,
      nbf: now,
      exp,
      jti: `urn:uuid:${randomUUID()}`,
      vc: {
        '@context': ['https://www.w3.org/2018/credentials/v1'],
        type: ['VerifiableCredential', payload.type],
        issuer: {
          id: payload.issuerDid,
          name: payload.issuerName,
        },
        issuanceDate: new Date(now * 1000).toISOString(),
        expirationDate: new Date(exp * 1000).toISOString(),
        credentialSubject: {
          id: payload.subjectDid,
          ...payload.claims,
        },
      },
    };

    return this.signJwtHs256(body);
  }

  private payloadHasType(payload: AnyObj, type: string): boolean {
    const arr = payload?.vc?.type;
    if (Array.isArray(arr)) return arr.includes(type);
    return false;
  }

  private signJwtHs256(payload: AnyObj): string {
    const header = { alg: 'HS256', typ: 'JWT' };
    const h = this.base64url(JSON.stringify(header));
    const p = this.base64url(JSON.stringify(payload));
    const sig = createHmac('sha256', this.jwtSecret).update(`${h}.${p}`).digest('base64url');
    return `${h}.${p}.${sig}`;
  }

  private verifyJwt(token: string): AnyObj {
    const parts = token.split('.');
    if (parts.length !== 3) throw new BadRequestException('invalid jwt');
    const [h, p, s] = parts;
    const expected = createHmac('sha256', this.jwtSecret).update(`${h}.${p}`).digest('base64url');
    if (s !== expected) throw new UnauthorizedException('invalid signature');

    const payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as AnyObj;
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && now > payload.exp) throw new UnauthorizedException('credential expired');
    return payload;
  }

  private base64url(v: string): string {
    return Buffer.from(v, 'utf8').toString('base64url');
  }

  private randToken(prefix: string): string {
    return `${prefix}_${randomBytes(16).toString('hex')}`;
  }
}
