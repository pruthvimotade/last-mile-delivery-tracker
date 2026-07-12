import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import {
  registerSchema,
  type RegisterFormData,
} from "../schemas/authSchemas";
import { authApi } from "../api/authApi";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Loader2, MailCheck } from "lucide-react";
import { AxiosError } from "axios";
import { useToast } from "../../../contexts/ToastContext";

export function RegisterForm() {
  const { success, error } = useToast();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [registered, setRegistered] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [registeredRole, setRegisteredRole] = useState("CUSTOMER");
  const [otpCode, setOtpCode] = useState("");
  const [countdown, setCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: { role: "CUSTOMER", name: "", email: "", password: "", confirmPassword: "", phone: "" },
  });

  const mutation = useMutation({
    mutationFn: authApi.register,
    onSuccess: (_, variables) => {
      setRegisteredEmail(variables.email);
      setRegisteredRole(variables.role);
      setRegistered(true);
      setCountdown(60);
      setCanResend(false);
      success("Registration successful! Verification code sent to email.");
    },
    onError: (err: AxiosError<{ message?: string }>) => {
      setErrorMsg(
        err.response?.data?.message || "An error occurred during registration."
      );
    },
  });

  const verifyMutation = useMutation({
    mutationFn: () => authApi.verifyOtp({ email: registeredEmail, otp: otpCode }),
    onSuccess: () => {
      success("Email verified successfully! You can now log in.");
      setTimeout(() => {
        window.location.href = `/login/${registeredRole.toLowerCase()}`;
      }, 1500);
    },
    onError: (err: AxiosError<{ message?: string }>) => {
      error(err.response?.data?.message || "Invalid or expired verification code.");
    }
  });

  const resendMutation = useMutation({
    mutationFn: () => authApi.resendOtp(registeredEmail),
    onSuccess: () => {
      success("Verification code resent to your email.");
      setCountdown(60);
      setCanResend(false);
    },
    onError: (err: AxiosError<{ message?: string }>) => {
      error(err.response?.data?.message || "Failed to resend code.");
    }
  });

  useEffect(() => {
    if (!registered || countdown <= 0) {
      if (countdown <= 0) setCanResend(true);
      return;
    }
    const timer = setTimeout(() => {
      setCountdown(prev => prev - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [registered, countdown]);

  const onSubmit = (data: RegisterFormData) => {
    setErrorMsg(null);
    const { confirmPassword, ...payload } = data;
    void confirmPassword;
    mutation.mutate({
      ...payload,
      phone: data.phone === "" ? undefined : data.phone,
    });
  };

  if (registered) {
    return (
      <div className="space-y-6 p-6 bg-slate-900/60 backdrop-blur-xl border border-white/10 rounded-2xl animate-fade-in flex flex-col items-center">
        <div className="bg-blue-500/10 p-3.5 rounded-full text-blue-400">
          <MailCheck className="w-10 h-10 animate-pulse" />
        </div>
        <div className="space-y-2 text-center">
          <h3 className="text-xl font-bold text-white">Enter Verification Code</h3>
          <p className="text-sm text-slate-400 max-w-xs leading-relaxed">
            We have sent a 6-digit code to <span className="font-semibold text-slate-200">{registeredEmail}</span>.
          </p>
        </div>

        <div className="w-full space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="otp" className="text-slate-300 font-medium text-xs">
              Verification Code
            </Label>
            <Input
              id="otp"
              type="text"
              placeholder="123456"
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
              className="bg-white/[0.02] border-white/10 text-white text-center text-2xl font-bold tracking-[0.5em] placeholder-slate-600 rounded-xl focus-visible:ring-1 focus-visible:ring-blue-500 focus-visible:border-blue-500 h-12"
            />
          </div>

          <Button
            onClick={() => verifyMutation.mutate()}
            className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold h-11 rounded-xl transition-all duration-300 shadow-lg shadow-blue-500/20"
            disabled={verifyMutation.isPending || otpCode.length !== 6}
          >
            {verifyMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Verify & Activate
          </Button>

          <div className="text-center text-xs">
            {canResend ? (
              <button
                onClick={() => resendMutation.mutate()}
                className="text-blue-400 hover:text-blue-300 font-semibold hover:underline"
                disabled={resendMutation.isPending}
              >
                {resendMutation.isPending ? "Resending..." : "Resend code"}
              </button>
            ) : (
              <span className="text-slate-500">Resend code in {countdown}s</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {errorMsg && (
        <div className="p-3 text-xs font-semibold text-red-200 bg-red-950/40 border border-red-500/20 rounded-xl">
          {errorMsg}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="role" className="text-slate-300 font-medium text-xs">
          Register As
        </Label>
        <select
          id="role"
          className="w-full bg-white/[0.02] border border-white/10 text-white placeholder-slate-500 rounded-xl focus:ring-1 focus:ring-blue-500 focus:border-blue-500 h-10 px-3"
          {...register("role")}
        >
          <option value="CUSTOMER" className="bg-slate-900 text-white">Customer</option>
          <option value="AGENT" className="bg-slate-900 text-white">Delivery Agent</option>
        </select>
        {errors.role && (
          <p className="text-xs text-red-400 font-medium">{errors.role.message}</p>
        )}
      </div>
      
      <div className="space-y-1.5">
        <Label htmlFor="name" className="text-slate-300 font-medium text-xs">
          Full Name
        </Label>
        <Input
          id="name"
          placeholder="John Doe"
          autoComplete="name"
          className="bg-white/[0.02] border-white/10 text-white placeholder-slate-500 rounded-xl focus-visible:ring-1 focus-visible:ring-blue-500 focus-visible:border-blue-500 h-10"
          {...register("name")}
        />
        {errors.name && (
          <p className="text-xs text-red-400 font-medium">{errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="email" className="text-slate-300 font-medium text-xs">
          Email Address
        </Label>
        <Input
          id="email"
          type="email"
          placeholder="john@example.com"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          className="bg-white/[0.02] border-white/10 text-white placeholder-slate-500 rounded-xl focus-visible:ring-1 focus-visible:ring-blue-500 focus-visible:border-blue-500 h-10"
          {...register("email")}
        />
        {errors.email && (
          <p className="text-xs text-red-400 font-medium">{errors.email.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="password" className="text-slate-300 font-medium text-xs">
          Password
        </Label>
        <Input
          id="password"
          type="password"
          placeholder="••••••••••••"
          autoComplete="new-password"
          className="bg-white/[0.02] border-white/10 text-white placeholder-slate-500 rounded-xl focus-visible:ring-1 focus-visible:ring-blue-500 focus-visible:border-blue-500 h-10"
          {...register("password")}
        />
        {errors.password && (
          <p className="text-xs text-red-400 font-medium">{errors.password.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="confirmPassword" className="text-slate-300 font-medium text-xs">
          Confirm Password
        </Label>
        <Input
          id="confirmPassword"
          type="password"
          placeholder="••••••••••••"
          autoComplete="new-password"
          className="bg-white/[0.02] border-white/10 text-white placeholder-slate-500 rounded-xl focus-visible:ring-1 focus-visible:ring-blue-500 focus-visible:border-blue-500 h-10"
          {...register("confirmPassword")}
        />
        {errors.confirmPassword && (
          <p className="text-xs text-red-400 font-medium">{errors.confirmPassword.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="phone" className="text-slate-300 font-medium text-xs">
          Phone Number (Optional)
        </Label>
        <Input
          id="phone"
          type="tel"
          placeholder="+919876543210"
          autoComplete="tel"
          className="bg-white/[0.02] border-white/10 text-white placeholder-slate-500 rounded-xl focus-visible:ring-1 focus-visible:ring-blue-500 focus-visible:border-blue-500 h-10"
          {...register("phone")}
        />
        {errors.phone && (
          <p className="text-xs text-red-400 font-medium">{errors.phone.message}</p>
        )}
      </div>

      <Button 
        type="submit" 
        className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold h-11 rounded-xl transition-all duration-300 shadow-lg shadow-blue-500/20 mt-2" 
        disabled={mutation.isPending}
      >
        {mutation.isPending ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : null}
        Create Account
      </Button>
    </form>
  );
}
