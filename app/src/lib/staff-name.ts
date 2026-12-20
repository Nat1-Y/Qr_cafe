// Whose name goes on a ticket, receipt or order card.
//
// The till keeps its own copy of the staff list, and that copy can be behind
// (a waiter added a minute ago, an owner from outside this branch). So a name
// can come from three places: the till's list, the name the server sent with
// the order, or the person signed in. "Unknown" is never an answer: when no
// name is found the result is "" and the caller leaves the line out.

/** A usable name, or "". Older till versions could save the word "Unknown". */
export const cleanStaffName = (value: unknown): string => {
  const name = typeof value === "string" ? value.trim() : "";
  return name.toLowerCase() === "unknown" ? "" : name;
};

export const staffNameFromUser = (user: any): string =>
  cleanStaffName([user?.first_name, user?.last_name].filter(Boolean).join(" ")) ||
  cleanStaffName(user?.full_name) ||
  cleanStaffName(user?.name) ||
  cleanStaffName(user?.username);

/** The id of the person an order belongs to. */
export const orderStaffId = (order: any): string | null => {
  const id = order?.waiter_id || order?.employee_id || order?.created_by_id;
  return id ? String(id) : null;
};

/** Best name for an order's waiter, or "" when nobody knows it. */
export const pickStaffName = (
  order: any,
  listedUser?: any,
  sessionUser?: any,
): string => {
  const listed = staffNameFromUser(listedUser);
  if (listed) return listed;
  const sent = cleanStaffName(order?.employee_name) || cleanStaffName(order?.waiter_name);
  if (sent) return sent;
  const id = orderStaffId(order);
  return id && sessionUser?.id && String(sessionUser.id) === id
    ? staffNameFromUser(sessionUser)
    : "";
};

/**
 * True unless the owner turned this person off. The server sends true/false,
 * the till saves 1/0, so a plain `!== false` lets turned-off people through.
 */
export const isStaffOn = (user: any): boolean =>
  ![false, 0, "0", "false"].includes(user?.is_active);
