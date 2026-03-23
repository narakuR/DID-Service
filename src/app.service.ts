import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello(): string {
    return 'Hello wallet.naraku.xyz 👋';
  }
}
