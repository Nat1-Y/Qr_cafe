import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TenantMiddleware } from "./common/tenant/tenant.middleware";
import { HealthModule } from "./modules/health/health.module";
import { AuthModule } from "./modules/auth/auth.module";
import { UsersModule } from "./modules/users/users.module";
import { MenuModule } from "./modules/menu/menu.module";
import { OrderModule } from "./modules/order/order.module";
import { PaymentModule } from "./modules/payment/payment.module";
import { InventoryModule } from "./modules/inventory/inventory.module";
import { StockLocationsModule } from "./modules/stock-locations/stock-locations.module";
import { SettingsModule } from "./modules/settings/settings.module";
import { RolesModule } from "./modules/roles/roles.module";
import { RecipesModule } from "./modules/recipes/recipes.module";
import { SyncModule } from "./modules/sync/sync.module";
import { TablesModule } from "./modules/tables/tables.module";
import { OrganizationModule } from "./modules/organization/organization.module";
import { DevicesModule } from "./modules/devices/devices.module";
import { BranchesModule } from "./modules/branches/branches.module";
import { PlatformModule } from "./modules/platform/platform.module";
import { ExpensesModule } from "./modules/expenses/expenses.module";
import { DebtsModule } from "./modules/debts/debts.module";
import { ReceiptChecksModule } from "./modules/receipt-checks/receipt-checks.module";
import { HousekeepingModule } from "./modules/housekeeping/housekeeping.module";
import { ProcurementModule } from "./modules/procurement/procurement.module";
import { WaiterWalletModule } from "./modules/waiter-wallet/waiter-wallet.module";
import { CashInModule } from "./modules/cash-in/cash-in.module";
import { ScreensModule } from "./modules/screens/screens.module";
import { StaffPenaltiesModule } from "./modules/staff-penalties/staff-penalties.module";
import { RolePermissionsModule } from "./modules/role-permissions/role-permissions.module";
import { DataCleanupModule } from "./modules/data-cleanup/data-cleanup.module";
import { CustomerModule } from "./modules/customer/customer.module";
import { BrandingModule } from "./modules/branding/branding.module";
import { TelegramModule } from "./modules/telegram/telegram.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { StoreRequestsModule } from "./modules/store-requests/store-requests.module";
import { DbModule } from "./db/db.module";
import { AppController } from "./app.controller";
import { jwtSecret } from "./common/config/secrets";

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({ secret: jwtSecret(), signOptions: { expiresIn: "8h" } }),
    }),
    DbModule,
    HealthModule,
    UsersModule,
    AuthModule,
    MenuModule,
    OrderModule,
    PaymentModule,
    InventoryModule,
    StockLocationsModule,
    SettingsModule,
    RolesModule,
    RecipesModule,
    SyncModule,
    TablesModule,
    OrganizationModule,
    DevicesModule,
    BranchesModule,
    PlatformModule,
    ExpensesModule,
    DebtsModule,
    ReceiptChecksModule,
    HousekeepingModule,
    ProcurementModule,
    WaiterWalletModule,
    CashInModule,
    ScreensModule,
    StaffPenaltiesModule,
    RolePermissionsModule,
    DataCleanupModule,
    CustomerModule,
    BrandingModule,
    TelegramModule,
    NotificationsModule,
    StoreRequestsModule,
  ],
  controllers: [AppController],
  providers: [],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes("{*splat}");
  }
}
