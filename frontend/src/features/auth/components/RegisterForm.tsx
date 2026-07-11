import { useState } from "react";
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

export function RegisterForm() {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [registered, setRegistered] = useState(false);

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
    onSuccess: () => {
      setRegistered(true);
    },
    onError: (error: AxiosError<{ message?: string }>) => {
      setErrorMsg(
        error.response?.data?.message || "An error occurred during registration."
      );
    },
  });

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
      <div className="space-y-6 text-center p-6 bg-emerald-950/20 border border-emerald-500/20 rounded-2xl animate-fade-in flex flex-col items-center">
        <div className="bg-emerald-500/10 p-3.5 rounded-full text-emerald-400">
          <MailCheck className="w-10 h-10" />
        </div>
        <div className="space-y-2">
          <h3 className="text-xl font-bold text-emerald-400">Verify Your Email</h3>
          <p className="text-sm text-slate-300 leading-relaxed">
            We have sent a verification link to your email address. Please click the link to activate your account before logging in.
          </p>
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

      {/* Forced CUSTOMER role */}
      <input type="hidden" value="CUSTOMER" {...register("role")} />
      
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
