import { Module } from "@nestjs/common";
import { WaiterWalletController } from "./waiter-wallet.controller";
import { WaiterWalletService } from "./waiter-wallet.service";

@Module({
  controllers: [WaiterWalletController],
  providers: [WaiterWalletService],
})
export class WaiterWalletModule {}
