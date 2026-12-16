"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  cashierLogin,
  cashierLogout,
  getCashierToken,
  getCashierUser,
  saveCashierSections,
  type CashierUser,
} from "@/lib/cashier/auth";

interface CashierAuthContextValue {
  user: CashierUser | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (name: string, password: string) => Promise<CashierUser>;
  logout: () => void;
  /** The server's word on this cashier's sections ([] = all). */
  setSections: (sections: string[]) => void;
}

const CashierAuthContext = createContext<CashierAuthContextValue | null>(null);

export function CashierAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<CashierUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // No sign-in left (it ran out): not signed in, whatever is saved.
    setUser(getCashierToken() ? getCashierUser() : null);
    setLoading(false);
  }, []);

  const login = useCallback(async (name: string, password: string) => {
    const u = await cashierLogin(name, password);
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(() => {
    cashierLogout();
    setUser(null);
  }, []);

  const setSections = useCallback((sections: string[]) => {
    setUser((prev) => {
      if (!prev || (prev.departments ?? []).join(",") === sections.join(",")) return prev;
      return saveCashierSections(sections) ?? { ...prev, departments: sections };
    });
  }, []);

  return (
    <CashierAuthContext.Provider
      value={{ user, loading, isAuthenticated: !!user, login, logout, setSections }}
    >
      {children}
    </CashierAuthContext.Provider>
  );
}

export function useCashierAuth(): CashierAuthContextValue {
  const ctx = useContext(CashierAuthContext);
  if (!ctx) {
    throw new Error("useCashierAuth must be used within a CashierAuthProvider");
  }
  return ctx;
}
