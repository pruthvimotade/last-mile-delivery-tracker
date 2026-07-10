import { createBrowserRouter, Navigate } from "react-router-dom";
import { GlobalLayout } from "../layouts/GlobalLayout";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { ProtectedRoute } from "./ProtectedRoute";
import { RoleProtectedRoute } from "./RoleProtectedRoute";
import { NotFound } from "../pages/NotFound";
import { LoginPage } from "../features/auth/pages/LoginPage";
import { RegisterPage } from "../features/auth/pages/RegisterPage";
import { CreateOrderPage } from "../features/orders/pages/CreateOrderPage";
import { TrackingPage } from "../features/tracking/pages/TrackingPage";
import { AgentDashboardPage } from "../features/agent/pages/AgentDashboardPage";
import { AdminDashboardPage } from "../features/admin/pages/AdminDashboardPage";
import { OrderListPage } from "../features/orders/pages/OrderListPage";
import { CustomerDashboardPage } from "../features/dashboard/pages/CustomerDashboardPage";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <GlobalLayout />,
    errorElement: <NotFound />,
    children: [
      {
        path: "login",
        element: <LoginPage />,
      },
      {
        path: "register",
        element: <RegisterPage />,
      },
      {
        path: "unauthorized",
        element: <div className="p-8">Unauthorized Access</div>,
      },
      // Protected routes wrapped in Dashboard Layout
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <DashboardLayout />,
            children: [
              {
                index: true,
                element: <Navigate to="/dashboard" replace />,
              },
              {
                path: "dashboard",
                element: <CustomerDashboardPage />,
              },
              {
                path: "orders/create",
                element: <CreateOrderPage />,
              },
              {
                path: "orders",
                element: <OrderListPage />,
              },
              {
                path: "tracking/:orderId",
                element: <TrackingPage />,
              },
              // Agent routes
              {
                element: <RoleProtectedRoute allowedRoles={["AGENT"]} />,
                children: [
                  {
                    path: "agent",
                    element: <AgentDashboardPage />,
                  },
                ],
              },
              // Admin only routes
              {
                element: <RoleProtectedRoute allowedRoles={["ADMIN"]} />,
                children: [
                  {
                    path: "admin",
                    element: <AdminDashboardPage />,
                  },
                  {
                    path: "agents",
                    element: <div className="p-4">Agent Management</div>,
                  },
                  {
                    path: "settings",
                    element: <div className="p-4">System Settings</div>,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);
