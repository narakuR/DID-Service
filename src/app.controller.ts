import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('/health')
  health() {
    return { ok: true, service: 'did-service', time: new Date().toISOString() };
  }

  // ---------------- OID4VCI virtual endpoints ----------------

  @Post('/api/oid4vci/credential-offer')
  credentialOffer(@Body() body: any) {
    return this.appService.createCredentialOffer(body);
  }

  @Post('/api/oid4vci/token')
  token(@Body() body: any) {
    return this.appService.exchangePreAuthCode(body?.['pre-authorized_code']);
  }

  @Post('/api/oid4vci/credential')
  credential(@Req() req: any) {
    const auth = String(req.headers?.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    return this.appService.issueCredential(token);
  }

  // ---------------- OID4VP-like virtual endpoints ----------------

  @Post('/api/verifications/request')
  createVerificationRequest(@Body() body: any) {
    return this.appService.createVerificationRequest(body);
  }

  @Get('/api/verifications/:id/request-object')
  getVerificationRequestObject(@Param('id') id: string) {
    return this.appService.getVerificationRequestObject(id);
  }

  @Post('/api/verifications/:id/submit')
  submitVerification(@Param('id') id: string, @Body() body: any) {
    return this.appService.submitVerification(id, body?.vp_token);
  }

  @Get('/api/verifications/:id/result')
  getVerificationResult(@Param('id') id: string) {
    return this.appService.getVerificationResult(id);
  }
}
