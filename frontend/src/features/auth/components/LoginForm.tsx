import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useLocation } from "react-router-dom";
import { loginSchema, type LoginFormData } from "../schemas/authSchemas";
import { authApi } from "../api/authApi";
import { useAuth } from "../../../contexts/AuthContext";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Loader2 } from "lucide-react";
import { AxiosError } from "axios";

export function LoginForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const from = location.state?.from?.pathname;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const mutation = useMutation({
    mutationFn: authApi.login,
    onSuccess: (data) => {
      login(data.data.tokens.accessToken, data.data.user);
      
      if (from) {
        navigate(from, { replace: true });
        return;
      }
      
      // Default redirects by role
      switch (data.data.user.role) {
        case "ADMIN":
          navigate("/admin", { replace: true });
          break;
        case "AGENT":
          navigate("/agent", { replace: true });
          break;
        case "DISPATCHER":
          navigate("/dispatcher", { replace: true });
          break;
        case "WAREHOUSE":
          navigate("/warehouse", { replace: true });
          break;
        case "CUSTOMER":
          navigate("/dashboard", { replace: true });
          break;
        default:
          navigate("/dashboard", { replace: true });
      }
    },
    onError: (error: AxiosError<{ message?: string }>) => {
      setErrorMsg(
        error.response?.data?.message || "An error occurred during login."
      );
    },
  });

  const onSubmit = (data: LoginFormData) => {
    setErrorMsg(null);
    mutation.mutate(data);
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {errorMsg && (
        <div className="p-3 text-sm text-destructive-foreground bg-destructive/90 rounded-md">
          {errorMsg}
        </div>
      )}
      
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          placeholder="m@example.com"
          {...register("email")}
        />
        {errors.email && (
          <p className="text-sm text-destructive">{errors.email.message}</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          {...register("password")}
        />
        {errors.password && (
          <p className="text-sm text-destructive">{errors.password.message}</p>
        )}
      </div>

      <Button type="submit" className="w-full" disabled={mutation.isPending}>
        {mutation.isPending ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : null}
        Sign In
      </Button>
    </form>
  );
}
