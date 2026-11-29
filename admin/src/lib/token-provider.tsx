"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/**
 * Vai trò của tài khoản admin — đúng hình dạng response `GET /api/v1/auth/admin/me`
 * (M06-02 Pha 2, P-02): `/me` trả `roles: [{ id, name }]`, không phải `string[]`.
 * Provider lưu nguyên hình dạng này; AdminShell hiển thị `roles[0].name`.
 */
export interface AdminRoleRef {
  id: string;
  name: string;
}

export interface AdminAccount {
  username: string;
  roles?: AdminRoleRef[];
}

export interface AdminAuthState {
  token: string | null;
  permissions: string[];
  account: AdminAccount | null;
}

export interface AdminAuthContextValue extends AdminAuthState {
  setAuth: (auth: {
    token: string;
    permissions: string[];
    account?: AdminAccount | null;
  }) => void;
  clearAuth: () => void;
  hasPermission: (permission: string) => boolean;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

/**
 * Admin auth state (M03-01 B1, GAP-11 / R02-04): token + permissions live
 * ONLY in React state. No storage, no fetch, no login — M06-01 owns login
 * and calls setAuth after a successful sign-in. Tests inject auth via the
 * `initialAuth` prop; the e2e harness (B2) injects a token obtained from
 * the M02-05 API.
 */
export function AdminAuthProvider({
  children,
  initialAuth,
}: {
  children: ReactNode;
  initialAuth?: Partial<AdminAuthState>;
}) {
  const [state, setState] = useState<AdminAuthState>({
    token: initialAuth?.token ?? null,
    permissions: initialAuth?.permissions ?? [],
    account: initialAuth?.account ?? null,
  });

  const setAuth = useCallback(
    (auth: {
      token: string;
      permissions: string[];
      account?: AdminAccount | null;
    }) => {
      setState({
        token: auth.token,
        permissions: auth.permissions,
        account: auth.account ?? null,
      });
    },
    [],
  );

  const clearAuth = useCallback(() => {
    setState({ token: null, permissions: [], account: null });
  }, []);

  const value = useMemo<AdminAuthContextValue>(
    () => ({
      ...state,
      setAuth,
      clearAuth,
      hasPermission: (permission: string) =>
        state.permissions.includes(permission),
    }),
    [state, setAuth, clearAuth],
  );

  return (
    <AdminAuthContext.Provider value={value}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth(): AdminAuthContextValue {
  const context = useContext(AdminAuthContext);
  if (!context) {
    throw new Error("useAdminAuth must be used inside AdminAuthProvider");
  }
  return context;
}
