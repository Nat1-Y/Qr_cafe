import { Module } from "@nestjs/common";
import { OrderModule } from "../order/order.module";
import { InventoryModule } from "../inventory/inventory.module";
import { PaymentModule } from "../payment/payment.module";
import { MenuModule } from "../menu/menu.module";
import { BrandingModule } from "../branding/branding.module";
import { CustomerController } from "./customer.controller";
import { QrSettingsController } from "./qr-settings.controller";
import { GuestMenuController } from "./guest-menu.controller";
import { BranchImagesService } from "./branch-images.service";
import { GuestCheckoutService } from "./guest-checkout.service";
import { CheckoutReconciler } from "./checkout-reconciler.service";
import { MockGatewayController } from "./mock-gateway.controller";
import { TransferCheckoutController } from "./transfer-checkout.controller";
import { TransferCheckoutService } from "./transfer-checkout.service";
import { CustomerAccessService } from "./customer-access.service";
import { CustomerSessionService } from "./customer-session.service";
import { CustomerMenuService } from "./customer-menu.service";
import { CustomerOrderService } from "./customer-order.service";
import { CustomerGateway } from "./customer.gateway";
import { RateLimiter } from "./rate-limiter";

// Guest QR self-ordering: the public /api/public/* API and the /customer socket,
// plus the owner's controls for the guest page (settings, logo, guest menu).
@Module({
  imports: [OrderModule, InventoryModule, PaymentModule, MenuModule, BrandingModule],
  controllers: [CustomerController, QrSettingsController, GuestMenuController, MockGatewayController, TransferCheckoutController],
  providers: [
    CustomerAccessService,
    BranchImagesService,
    GuestCheckoutService,
    TransferCheckoutService,
    CheckoutReconciler,
    CustomerSessionService,
    CustomerMenuService,
    CustomerOrderService,
    CustomerGateway,
    // Factory so Nest doesn't try to inject the optional clock argument.
    { provide: RateLimiter, useFactory: () => new RateLimiter() },
  ],
  exports: [CustomerAccessService],
})
export class CustomerModule {}
