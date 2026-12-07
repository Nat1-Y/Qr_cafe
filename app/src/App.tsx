import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import LoadingSpinner from './components/common/LoadingSpinner';
import SyncProgressBar from './components/SyncProgressBar';
import CleanupApprovalWatcher from './components/CleanupApprovalWatcher';
import UpdateManager from './components/UpdateManager';
import { isDeviceEnrolled, loadDeviceEnrollment } from '@/shared/utils/deviceToken';
import EnrollmentPage from './pages/EnrollmentPage';
import { refreshTenantBrand } from '@/lib/tenant-brand';
import { useWindowIcon } from '@/lib/brand-icon';

// Import migrated pages
import LoginPage from './pages/LoginPage';
import DashboardLayout from './components/layout/DashboardLayout';
import AdminDashboard from './pages/Dashboards/AdminDashboard/index';
import CashierDashboard from './pages/Dashboards/CashierDashboard';

// Import cashier pages
import CashierEmployees from './pages/cashier/CashierEmployees';
import CashierCustomerOrders from './pages/cashier/CashierCustomerOrders';
import CashierSelectWaiterForOrder from './pages/cashier/CashierSelectWaiterForOrder';
import CashierCreateOrderAsWaiter from './pages/cashier/CashierCreateOrderAsWaiter';
import PrinterSettings from './pages/cashier/PrinterSettings';
import CashierReceipt from './pages/cashier/CashierReceipt';
import CashierItemsSoldToday from './pages/cashier/CashierItemsSoldToday';

// Import admin management pages
import TableManagement from './pages/TableManagement/index';
import EmployeeManagement from './pages/EmployeeManagement/index';
import UserManagement from './pages/UserManagement/index';
import MenuManagement from './pages/MenuManagement/index';
import BulkMenuImport from './pages/MenuManagement/bulk-import/index';
import Profile from './pages/Profile/index';
import PaymentManagement from './pages/PaymentManagement/index';
import OrderManagement from './pages/OrderManagement/index';
import InventoryManagement from './pages/InventoryManagement/index';
import StockTransferManagement from './pages/StockTransferManagement/index';
import StockLocationManagement from './pages/StockLocationManagement/index';
import StoreOverview from './pages/Store/index';
import StoreManage from './pages/Store/Manage';
import ItemHistory from './pages/InventoryManagement/ItemHistory';
import PackContents from './pages/InventoryManagement/PackContents';
import ExpenseManagement from './pages/ExpenseManagement/index';
import Reports from './pages/Reports/index';
import PaymentsItems from './pages/PaymentsItems/index';
import DataManagement from './pages/DataManagement/index';
import PaymentMethodManagement from './pages/PaymentMethodManagement';
import RoleManagement from './pages/RoleManagement';
import OrganizationManagement from './pages/OrganizationManagement/index';
import OrganizationDetail from './pages/OrganizationManagement/OrganizationDetail';
import CreateOrgOrder from './pages/OrganizationManagement/CreateOrgOrder';
import PlaceOrgOrder from './pages/OrganizationManagement/PlaceOrgOrder';
import CashierOrganizationOrders from './pages/OrganizationManagement/CashierOrganizationOrders';
import AppUpdateSettings from './pages/Settings/AppUpdateSettings';



// Protected Route Component
interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: string[];
}
const ProtectedRoute = ({ children, allowedRoles = [] }: ProtectedRouteProps) => {
  const { isAuthenticated, user, loading } = useAuth();

  if (loading) {
    return <LoadingSpinner />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles.length > 0 && user?.role && !allowedRoles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

// Dashboard Router Component
const DashboardRouter = () => {
  const { user } = useAuth();

  const getDashboardComponent = () => {
    switch (user?.role) {
      case 'admin':
        return <AdminDashboard />;
      case 'cashier':
        return <CashierDashboard />;
      default:
        return <div className="p-6 text-center">This account can't use this app. Ask your manager.</div>;
    }
  };

  return (
    <DashboardLayout>
      <Routes>
        {/* Dashboard Home */}
        <Route index element={getDashboardComponent()} />

        <Route path="profile" element={<ProtectedRoute allowedRoles={['admin']}><Profile /></ProtectedRoute>} />

        <Route path="orders" element={<ProtectedRoute allowedRoles={['admin', 'cashier']}><OrderManagement /></ProtectedRoute>} />
        <Route path="users" element={<ProtectedRoute allowedRoles={['admin']}><UserManagement /></ProtectedRoute>} />
        <Route path="employees" element={<ProtectedRoute allowedRoles={['admin']}><EmployeeManagement /></ProtectedRoute>} />
        <Route path="menu" element={<ProtectedRoute allowedRoles={['admin']}><MenuManagement /></ProtectedRoute>} />
        <Route path="menu/bulk-import" element={<ProtectedRoute allowedRoles={['admin']}><BulkMenuImport /></ProtectedRoute>} />
        <Route path="inventory" element={<ProtectedRoute allowedRoles={['admin']}><InventoryManagement /></ProtectedRoute>} />
        <Route path="inventory/locations" element={<ProtectedRoute allowedRoles={['admin']}><StockLocationManagement /></ProtectedRoute>} />
        <Route path="inventory/transfers" element={<ProtectedRoute allowedRoles={['admin']}><StockTransferManagement /></ProtectedRoute>} />
        <Route path="inventory/history" element={<ProtectedRoute allowedRoles={['admin']}><ItemHistory /></ProtectedRoute>} />
        <Route path="inventory/links" element={<ProtectedRoute allowedRoles={['admin']}><PackContents /></ProtectedRoute>} />
        <Route path="store" element={<ProtectedRoute allowedRoles={['admin']}><StoreOverview /></ProtectedRoute>} />
        <Route path="store/manage" element={<ProtectedRoute allowedRoles={['admin']}><StoreManage /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute allowedRoles={['admin']}><Reports /></ProtectedRoute>} />
        <Route path="expenses" element={<ProtectedRoute allowedRoles={['admin']}><ExpenseManagement /></ProtectedRoute>} />
        <Route path="payments-items" element={<ProtectedRoute allowedRoles={['admin']}><PaymentsItems /></ProtectedRoute>} />
        <Route path="tables" element={<ProtectedRoute allowedRoles={['admin']}><TableManagement /></ProtectedRoute>} />
        <Route path="payments" element={<ProtectedRoute allowedRoles={['admin', 'cashier']}><PaymentManagement /></ProtectedRoute>} />
        <Route path="cashier/employees" element={<ProtectedRoute allowedRoles={['cashier']}><CashierEmployees /></ProtectedRoute>} />
        <Route path="cashier/customer-orders" element={<ProtectedRoute allowedRoles={['cashier']}><CashierCustomerOrders /></ProtectedRoute>} />
        <Route path="cashier/select-waiter" element={<ProtectedRoute allowedRoles={['cashier']}><CashierSelectWaiterForOrder /></ProtectedRoute>} />
        <Route path="cashier/create-order" element={<ProtectedRoute allowedRoles={['cashier']}><CashierCreateOrderAsWaiter /></ProtectedRoute>} />
        <Route path="cashier/printer-settings" element={<ProtectedRoute allowedRoles={['cashier']}><PrinterSettings /></ProtectedRoute>} />
        <Route path="cashier/receipt" element={<ProtectedRoute allowedRoles={['cashier']}><CashierReceipt /></ProtectedRoute>} />
        <Route path="cashier/items-sold" element={<ProtectedRoute allowedRoles={['cashier']}><CashierItemsSoldToday /></ProtectedRoute>} />

        {/* Organizations — the ledger/detail/admin screens stay admin-only.
            Placing an order is separate: open to waiters at the
            route level, gated for real by the owner's per-employee
            allow-list inside PlaceOrgOrder/CreateOrgOrder themselves (see
            settings.getLocalOrganizationOrderAllowedUsers). */}
        <Route path="organizations" element={<ProtectedRoute allowedRoles={['admin']}><OrganizationManagement /></ProtectedRoute>} />
        {/* Waiter's page for company orders. Cashiers no longer see company
            orders in the till app (removed 2026-12-06). "New order" inside
            it is gated by the allow-list, same as place-order below. */}
        <Route path="organizations/orders" element={<ProtectedRoute allowedRoles={['admin', 'cafe_waiter']}><CashierOrganizationOrders /></ProtectedRoute>} />
        <Route path="organizations/place-order" element={<ProtectedRoute allowedRoles={['admin', 'cafe_waiter']}><PlaceOrgOrder /></ProtectedRoute>} />
        <Route path="organizations/:id/create-order" element={<ProtectedRoute allowedRoles={['admin', 'cafe_waiter']}><CreateOrgOrder /></ProtectedRoute>} />
        <Route path="organizations/:id" element={<ProtectedRoute allowedRoles={['admin']}><OrganizationDetail /></ProtectedRoute>} />

        {/* New: Settings — Admin only */}
        <Route path="settings/payment-methods" element={<ProtectedRoute allowedRoles={['admin']}><PaymentMethodManagement /></ProtectedRoute>} />
        <Route path="settings/roles" element={<ProtectedRoute allowedRoles={['admin']}><RoleManagement /></ProtectedRoute>} />
        <Route path="settings/data-management" element={<ProtectedRoute allowedRoles={['admin']}><DataManagement /></ProtectedRoute>} />
        <Route path="settings/printer-settings" element={<ProtectedRoute allowedRoles={['admin']}><PrinterSettings /></ProtectedRoute>} />
        <Route path="settings/updates" element={<ProtectedRoute allowedRoles={['admin', 'cashier']}><AppUpdateSettings /></ProtectedRoute>} />

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </DashboardLayout>
  );
};

// Main App Component
const AppContent = () => {
  const { isAuthenticated, user, loading } = useAuth();

  if (loading) {
    return <LoadingSpinner />;
  }

  const getRedirectPath = () => {
    if (!isAuthenticated) return "/login";
    return "/dashboard";
  };

  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to={getRedirectPath()} replace /> : <LoginPage />} />
      <Route path="/dashboard/*" element={<ProtectedRoute allowedRoles={['admin', 'cashier']}><DashboardRouter /></ProtectedRoute>} />
      <Route path="/" element={<Navigate to={getRedirectPath()} replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

// First-run gate: until this device redeems an enrollment code for a device
// token, it can't be pinned to a branch — so block the rest of the app (which
// makes branch-scoped API/sync calls) behind the enrollment screen. The token
// lives in SQLite, so we hydrate it once before deciding what to show.
const EnrollmentGate = ({ children }: { children: React.ReactNode }) => {
  const [ready, setReady] = React.useState<boolean>(false);
  const [enrolled, setEnrolled] = React.useState<boolean>(false);

  React.useEffect(() => {
    let active = true;
    loadDeviceEnrollment().finally(() => {
      if (!active) return;
      setEnrolled(isDeviceEnrolled());
      setReady(true);
      // Whose till this is: the business's logo and name, or NYT's before set-up.
      void refreshTenantBrand();
    });
    return () => {
      active = false;
    };
  }, []);

  if (!ready) {
    return <LoadingSpinner />;
  }

  if (!enrolled) {
    return <EnrollmentPage
        onEnrolled={() => {
          setEnrolled(true);
          void refreshTenantBrand();
        }}
      />;
  }

  return <>{children}</>;
};

function App() {
  // Taskbar / window icon: NYT, or the business's logo once the till is set up.
  useWindowIcon();
  return (
    <EnrollmentGate>
      <AuthProvider>
        <div className="App">
          <SyncProgressBar />
          <CleanupApprovalWatcher />
          <UpdateManager />
          <AppContent />
        </div>
      </AuthProvider>
    </EnrollmentGate>
  );
}

export default App;
