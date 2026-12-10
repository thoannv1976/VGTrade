import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PRINCIPAL_LOADER, TOKEN_VERIFIER } from './auth.types.js';
import { AuthorizationService } from './authorization.service.js';
import { FirebaseAuthGuard } from './firebase-auth.guard.js';
import { FirebaseTokenVerifier } from './firebase-token-verifier.js';
import { FirestorePrincipalLoader } from './firestore-principal-loader.js';

@Global()
@Module({
  providers: [
    { provide: TOKEN_VERIFIER, useClass: FirebaseTokenVerifier },
    { provide: PRINCIPAL_LOADER, useClass: FirestorePrincipalLoader },
    { provide: APP_GUARD, useClass: FirebaseAuthGuard },
    AuthorizationService,
  ],
  exports: [AuthorizationService],
})
export class AuthModule {}
