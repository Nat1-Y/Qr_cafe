import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class OrderItemDto {
  @ApiPropertyOptional()
  menu_item_id?: number;

  @ApiPropertyOptional()
  quantity?: number;

  @ApiPropertyOptional()
  unit_price?: number;

  @ApiPropertyOptional()
  subtotal?: number;

  @ApiPropertyOptional()
  item_type?: string;

  @ApiPropertyOptional()
  main_category?: string;

  @ApiPropertyOptional()
  note?: string;
}

export class OrderRequestDto {
  @ApiPropertyOptional()
  employee_id?: number;

  @ApiPropertyOptional()
  customer_id?: string;

  @ApiPropertyOptional()
  table_number?: number;

  @ApiPropertyOptional()
  type?: string;

  @ApiPropertyOptional({
    description:
      "No longer used: deliveries were removed. Older tills may still send it; the order is then saved as a takeaway.",
  })
  delivery_method_id?: string;

  @ApiPropertyOptional({
    description:
      "Explicit Take Away choice — no table by design. Exempts the order from the force_table_selection setting even without table_number set.",
  })
  is_takeaway?: boolean;

  @ApiPropertyOptional({ type: () => [OrderItemDto] })
  items?: OrderItemDto[];

  @ApiPropertyOptional()
  total_amount?: number;

  @ApiPropertyOptional()
  notes?: string;

  @ApiPropertyOptional()
  organization_id?: number;

  @ApiPropertyOptional({
    description:
      "Name of the specific person at the organization this order is for. Display-only — stored in meta, doesn't affect billing.",
  })
  org_customer_name?: string;

  @ApiPropertyOptional({
    description:
      "Phone number for the org_customer_name contact. Display-only — stored in meta.",
  })
  org_customer_phone?: string;

  @ApiPropertyOptional({
    description:
      "Free-text notes about the org_customer_name contact (department, delivery instructions, etc). Display-only — stored in meta.",
  })
  org_customer_notes?: string;

  @ApiPropertyOptional()
  is_price_override?: boolean;
}

export class OrderStatusUpdateDto {
  @ApiProperty()
  status!: string;

  @ApiPropertyOptional()
  updated_by?: number;

  @ApiPropertyOptional()
  completed_by?: number;
}

export class OrderItemsUpdateDto {
  @ApiProperty({ type: () => [OrderItemDto] })
  items!: OrderItemDto[];

  @ApiPropertyOptional()
  updated_by?: number;

  // Client-generated idempotency key for an "add items" call — lets a retried
  // request (e.g. after a dropped response during an offline-to-online replay)
  // be recognized as the same action instead of being applied twice.
  @ApiPropertyOptional()
  addition_id?: string;

  // The till already printed these for the kitchen (no internet), so the order
  // tablets don't show them as new.
  @ApiPropertyOptional()
  on_paper?: boolean;
}

export class OrderDto {
  @ApiProperty()
  id!: number;

  @ApiPropertyOptional()
  customer_id?: string;

  @ApiPropertyOptional()
  employee_id?: number;

  @ApiPropertyOptional()
  table_number?: number;

  @ApiPropertyOptional()
  type?: string;

  @ApiPropertyOptional()
  status?: string;

  @ApiPropertyOptional()
  total_amount?: number;

  @ApiPropertyOptional()
  notes?: string;

  @ApiPropertyOptional()
  employee_name?: string;

  @ApiPropertyOptional({ type: () => [OrderItemDto] })
  items?: OrderItemDto[];
}

export class OrderDataDto {
  @ApiProperty({ type: () => OrderDto })
  order!: OrderDto;
}

export class OrdersDataDto {
  @ApiProperty({ type: () => [OrderDto] })
  orders!: OrderDto[];

  @ApiProperty()
  count!: number;
}

export class OrderResponseDto {
  @ApiProperty()
  status!: string;

  @ApiPropertyOptional()
  message?: string;

  @ApiProperty({ type: () => OrderDataDto })
  data!: OrderDataDto;
}

export class OrderItemCollectionDto {
  @ApiProperty({ type: () => [OrderDto] })
  orders!: OrderDto[];

  @ApiProperty()
  count!: number;
}

export class OrdersResponseDto {
  @ApiProperty()
  status!: string;

  @ApiProperty({ type: () => OrderItemCollectionDto })
  data!: OrderItemCollectionDto;
}

export class OrderStatusHistoryItemDto {
  @ApiPropertyOptional()
  id?: number;

  @ApiPropertyOptional()
  order_id?: number;

  @ApiPropertyOptional()
  status?: string;

  @ApiPropertyOptional()
  changed_by?: number;

  @ApiPropertyOptional()
  changed_at?: string;

  @ApiPropertyOptional()
  changed_by_name?: string;
}

export class OrderStatusHistoryDataDto {
  @ApiProperty({ type: () => [OrderStatusHistoryItemDto] })
  statusHistory!: OrderStatusHistoryItemDto[];
}

export class OrderStatusHistoryResponseDto {
  @ApiProperty()
  status!: string;

  @ApiProperty({ type: () => OrderStatusHistoryDataDto })
  data!: OrderStatusHistoryDataDto;
}

export class OrderItemAdditionDto {
  @ApiPropertyOptional()
  id?: string;

  @ApiPropertyOptional()
  order_id?: string;

  @ApiPropertyOptional({ type: () => [OrderItemDto] })
  items?: OrderItemDto[];

  @ApiPropertyOptional()
  added_by?: string;

  @ApiPropertyOptional()
  added_by_name?: string;

  @ApiPropertyOptional()
  added_at?: string;
}

export class OrderItemAdditionsDataDto {
  @ApiProperty({ type: () => [OrderItemAdditionDto] })
  itemAdditions!: OrderItemAdditionDto[];
}

export class OrderItemAdditionsResponseDto {
  @ApiProperty()
  status!: string;

  @ApiProperty({ type: () => OrderItemAdditionsDataDto })
  data!: OrderItemAdditionsDataDto;
}

export class BulkSyncOrderDto extends OrderRequestDto {
  @ApiPropertyOptional({
    description:
      "Per-branch serial the offline POS already printed on tickets. Honored permanently: a web order holding the same serial is renumbered instead.",
  })
  order_number?: number;
}

export class BulkSyncPaymentDto {
  @ApiProperty()
  amount!: number;

  @ApiProperty()
  payment_method!: string;

  @ApiPropertyOptional()
  status?: string;

  @ApiPropertyOptional()
  processed_by?: number;

  @ApiPropertyOptional()
  paid_at?: string;
}

export class BulkSyncRequestDto {
  @ApiProperty({ type: () => [BulkSyncOrderDto] })
  orders!: BulkSyncOrderDto[];

  @ApiProperty({ type: () => [BulkSyncPaymentDto] })
  payments!: BulkSyncPaymentDto[];
}

export class BulkSyncResponseDto {
  @ApiProperty()
  status!: string;

  @ApiProperty()
  message!: string;

  @ApiProperty()
  data!: any;
}
