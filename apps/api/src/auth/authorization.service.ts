import { Injectable } from '@nestjs/common';
import { can, type Permission, type Principal } from '@vgtrade/permissions';
import type { ResourceScope } from '@vgtrade/types';
import { Forbidden } from '../common/errors.js';

/**
 * Backend authorization (SEC02). Services must call `assert` with the scope of the STORED
 * resource – never with ids taken from the request body.
 */
@Injectable()
export class AuthorizationService {
  can(principal: Principal, permission: Permission, scope: ResourceScope): boolean {
    return can(principal, permission, scope);
  }

  assert(principal: Principal, permission: Permission, scope: ResourceScope): void {
    if (!can(principal, permission, scope)) {
      throw Forbidden(`Missing permission ${permission}`);
    }
  }
}
