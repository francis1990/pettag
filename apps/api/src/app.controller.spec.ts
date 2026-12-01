import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  it('should return API status', () => {
    expect(appController.getStatus()).toEqual({
      name: 'PetTag API',
      status: 'ok',
      version: '0.1.0',
    });
  });

  it('should return health status', () => {
    expect(appController.getHealth()).toEqual({ status: 'ok' });
  });
});
