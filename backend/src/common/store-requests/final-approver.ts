// Who gives the final OK on an item request, after the other store has reviewed it.
// Stored per business in system_settings (written to every branch of that business)
// so one business never reads another's choice.
export const ITEM_REQUEST_FINAL_APPROVER_KEY = "item_request_final_approver";

export type ItemRequestFinalApprover = "owner" | "store";

export function parseFinalApprover(raw: string | null | undefined): ItemRequestFinalApprover {
  return raw === "store" ? "store" : "owner";
}
