import { Link } from "react-router-dom";
import { LoginForm } from "../components/LoginForm";
import { AuthLayout } from "../components/AuthLayout";

export interface LoginPageProps {
  role?: "CUSTOMER" | "AGENT" | "ADMIN";
}

export function LoginPage({ role = "CUSTOMER" }: LoginPageProps) {
  const getRoleTitle = () => {
    switch (role) {
      case "CUSTOMER":
        return "Customer Portal";
      case "AGENT":
        return "Delivery Partner";
      case "ADMIN":
        return "Administration";
    }
  };

  return (
    <AuthLayout 
      title={getRoleTitle()} 
      subtitle="Sign in with your enterprise credentials"
    >
      <LoginForm role={role} />
      
      {role === "CUSTOMER" && (
        <div className="text-center text-sm text-slate-400 mt-4">
          Don't have an account?{" "}
          <Link to="/register" className="text-blue-400 hover:text-blue-300 font-semibold hover:underline">
            Sign up
          </Link>
        </div>
      )}
    </AuthLayout>
  );
}
