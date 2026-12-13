import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module.js';
import { APP_ENV, type AppEnv } from './config/env.js';
import { FirebaseModule } from './firebase/firebase.module.js';
import { AdminController } from './modules/admin/admin.controller.js';
import { AdminService } from './modules/admin/admin.service.js';
import { JobsController } from './modules/jobs/jobs.controller.js';
import { MaintenanceService } from './modules/jobs/maintenance.service.js';
import { PlatformController } from './modules/admin/platform.controller.js';
import { PlatformService } from './modules/admin/platform.service.js';
import { DashboardService } from './modules/analytics/dashboard.service.js';
import { CrmController } from './modules/crm/crm.controller.js';
import { CrmService } from './modules/crm/crm.service.js';
import { AdsService } from './modules/marketing/ads.service.js';
import { MarketingController } from './modules/marketing/marketing.controller.js';
import { VouchersService } from './modules/marketing/vouchers.service.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { B2bController, ChatController } from './modules/b2b/b2b.controller.js';
import { ChatService } from './modules/b2b/chat.service.js';
import { NotificationsService } from './modules/b2b/notifications.service.js';
import { QuotationsService } from './modules/b2b/quotations.service.js';
import { RfqsService } from './modules/b2b/rfqs.service.js';
import { AiBuyersService } from './modules/ai/ai-buyers.service.js';
import { AiController } from './modules/ai/ai.controller.js';
import { AiService } from './modules/ai/ai.service.js';
import { AssistantService } from './modules/ai/assistant.service.js';
import { AssignmentsService } from './modules/edu/assignments.service.js';
import { EduAccess } from './modules/edu/edu-access.js';
import { EduController } from './modules/edu/edu.controller.js';
import { GradingService } from './modules/edu/grading.service.js';
import { SimulationService } from './modules/edu/simulation.service.js';
import { CartService } from './modules/commerce/cart.service.js';
import { CartController, OrdersController } from './modules/commerce/commerce.controller.js';
import { OrdersService } from './modules/commerce/orders.service.js';
import { PaymentsService } from './modules/commerce/payments.service.js';
import { CatalogController } from './modules/catalog/catalog.controller.js';
import { CatalogService } from './modules/catalog/catalog.service.js';
import { InventoryController } from './modules/inventory/inventory.controller.js';
import { InventoryService } from './modules/inventory/inventory.service.js';
import { ProductsCsvService } from './modules/products/products-csv.service.js';
import { ProductsController } from './modules/products/products.controller.js';
import { ProductsService } from './modules/products/products.service.js';
import {
  CompaniesController,
  StorefrontController,
  TeamsController,
} from './modules/companies/companies.controller.js';
import { CompaniesService } from './modules/companies/companies.service.js';
import { CompanyAccess } from './modules/companies/company-access.js';
import { StoresService } from './modules/companies/stores.service.js';
import { TeamsService } from './modules/companies/teams.service.js';
import { HealthController } from './modules/health/health.controller.js';
import { ImportsController } from './modules/imports/imports.controller.js';
import { ImportsService } from './modules/imports/imports.service.js';
import { FxService } from './modules/marketplace/fx.service.js';
import { MarketplaceController } from './modules/marketplace/marketplace.controller.js';
import { MarketplaceService } from './modules/marketplace/marketplace.service.js';
import { MeController } from './modules/me/me.controller.js';
import { MembershipsController } from './modules/memberships/memberships.controller.js';
import { MembershipsService } from './modules/memberships/memberships.service.js';
import { TenancyController } from './modules/tenancy/tenancy.controller.js';
import { TenancyService } from './modules/tenancy/tenancy.service.js';
import { UsersController } from './modules/users/users.controller.js';
import { UsersService } from './modules/users/users.service.js';

@Module({})
export class AppModule {
  static register(env: AppEnv): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        // SEC09: per-IP rate limit; stricter limits on expensive routes via @Throttle.
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: env.RATE_LIMIT_PER_MINUTE }],
        }),
        FirebaseModule,
        AuditModule,
        AuthModule,
      ],
      controllers: [
        HealthController,
        MeController,
        UsersController,
        TenancyController,
        MembershipsController,
        ImportsController,
        AdminController,
        TeamsController,
        CompaniesController,
        StorefrontController,
        CatalogController,
        ProductsController,
        InventoryController,
        MarketplaceController,
        CartController,
        OrdersController,
        B2bController,
        ChatController,
        EduController,
        AiController,
        MarketingController,
        CrmController,
        PlatformController,
        JobsController,
      ],
      providers: [
        { provide: APP_ENV, useValue: env },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        UsersService,
        NotificationsService,
        RfqsService,
        QuotationsService,
        ChatService,
        EduAccess,
        SimulationService,
        AssignmentsService,
        GradingService,
        AiService,
        AssistantService,
        AiBuyersService,
        VouchersService,
        AdsService,
        CrmService,
        DashboardService,
        PlatformService,
        MaintenanceService,
        TenancyService,
        MembershipsService,
        ImportsService,
        AdminService,
        CompanyAccess,
        TeamsService,
        CompaniesService,
        StoresService,
        CatalogService,
        ProductsService,
        ProductsCsvService,
        InventoryService,
        FxService,
        MarketplaceService,
        CartService,
        PaymentsService,
        OrdersService,
      ],
      exports: [APP_ENV],
    };
  }
}
