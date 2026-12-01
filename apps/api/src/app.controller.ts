import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

@ApiTags('system')
@Controller()
export class AppController {
  @Get()
  @ApiOkResponse({ description: 'API disponible' })
  getStatus() {
    return {
      name: 'PetTag API',
      status: 'ok',
      version: '0.1.0',
    };
  }

  @Get('health')
  @ApiOkResponse({ description: 'Comprobación básica de salud' })
  getHealth() {
    return {
      status: 'ok',
    };
  }
}
