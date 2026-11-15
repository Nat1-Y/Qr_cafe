"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useMemo } from "react";

import type { DateRange } from "@/components/date-filter-bar";

export const useWaiterStats = (orders: any[], statsRange: DateRange) => {
  const normalizeStatus = (s: any) =>
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z]/g, "")
      .trim();

  // Whole local days: from 00:00 on the first day to 23:59 on the last.
  const getDateRange = (range: DateRange) => {
    const from = range.from ? new Date(`${range.from}T00:00:00`) : null;
    const to = range.to ? new Date(`${range.to}T23:59:59.999`) : null;
    return { from, to };
  };

  return useMemo(() => {
    const { from, to } = getDateRange(statsRange);
    const ordersArray = Array.isArray(orders) ? orders : [];

    const rangeOrders =
      from && to
        ? ordersArray.filter((o: any) => {
            const d = new Date(o.created_at);
            if (Number.isNaN(d.getTime())) return false;
            return d >= from! && d <= to!;
          })
        : ordersArray;

    const served = rangeOrders.filter((o: any) => {
      const st = normalizeStatus(o.status);
      const pst = normalizeStatus(o.payment_status);
      return ["completed", "paid"].includes(st) || pst === "paid";
    });

    const revenue = served.reduce(
      (sum: number, o: any) => sum + (parseFloat(o.total_amount) || 0),
      0,
    );

    const pendingBalance = rangeOrders
      .filter((o: any) => {
        const st = normalizeStatus(o.status);
        const pst = normalizeStatus(o.payment_status);
        const isCanceled =
          st === "deleted" || st === "cancelled" || st === "canceled";
        const isPaid = pst === "paid" || st === "paid" || st === "completed";
        return !isCanceled && !isPaid;
      })
      .reduce(
        (sum: number, o: any) => sum + (parseFloat(o.total_amount) || 0),
        0,
      );

    return {
      rangeOrders,
      stats: {
        ordersCreated: rangeOrders.length,
        ordersServed: served.length,
        totalRevenue: revenue,
        pendingBalance,
      },
    };
  }, [orders, statsRange]);
};
