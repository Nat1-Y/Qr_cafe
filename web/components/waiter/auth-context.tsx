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
  getWaiterToken,
  getWaiterUser,
  keepWaiterSignedIn,
  setWaiterUser,
  waiterLogin,
  waiterLogout,
  type WaiterUser,
} from "@/lib/waiter/auth";
import { keepDeviceEnrollment } from "@/lib/waiter/device";
// Loaded at start so Chrome's one "you can install this" event is never missed.
import "@/lib/install-app";

interface WaiterAuthContextValue {
  user: WaiterUser | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (name: string, pin: string) => Promise<WaiterUser>;
  logout: () => void;
  updateUser: (user: WaiterUser) => void;
}

const WaiterAuthContext = createContext<WaiterAuthContextValue | null>(null);

export function WaiterAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<WaiterUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    keepDeviceEnrollment();
    keepWaiterSignedIn();
    // No sign-in left (it ran out): not signed in, whatever is saved.
    setUser(getWaiterToken() ? getWaiterUser() : null);
    setLoading(false);
  }, []);

  const login = useCallback(async (name: string, pin: string) => {
    const u = await waiterLogin(name, pin);
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(() => {
    waiterLogout();
    setUser(null);
  }, []);

  const updateUser = useCallback((next: WaiterUser) => {
    setWaiterUser(next);
    setUser(next);
  }, []);

  return (
    <WaiterAuthContext.Provider
      value={{ user, loading, isAuthenticated: !!user, login, logout, updateUser }}
    >
      {children}
    </WaiterAuthContext.Provider>
  );
}

export function useWaiterAuth(): WaiterAuthContextValue {
  const ctx = useContext(WaiterAuthContext);
  if (!ctx) {
    throw new Error("useWaiterAuth must be used within a WaiterAuthProvider");
  }
  return ctx;
}
