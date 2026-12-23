import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { getApiErrorDetail } from '@/lib/apiError';
import { useAuthStore } from '@/store/authStore';
import Spinner from '@/components/ui/Spinner';
import type { TokenResponse } from '@/types';

const inputClass =
  'w-full px-3.5 py-3 pr-11 border border-[#EFECE6] bg-white text-sm text-[#1A1A1A] focus:outline-none focus:border-[#C6A15E] transition-colors';

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="block">
      <span className="block text-[11px] font-bold tracking-[0.16em] uppercase text-[#767676] mb-1.5">{label}</span>
      <span className="relative block">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          className={inputClass}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#767676] hover:text-[#1A1A1A]"
          aria-label={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
    </label>
  );
}

export default function ChangePasswordPage() {
  const { user, isUserLoading, openAuthModal, setTokens, fetchUser } = useAuthStore();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (isUserLoading) return <Spinner className="py-32" />;

  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-24 text-center">
        <p className="text-[15px] text-[#767676] mb-5">Log in to change your password.</p>
        <button
          onClick={openAuthModal}
          className="px-8 py-3 bg-[#1A1A1A] text-[#F9F8F6] text-[12px] font-bold tracking-[0.16em] uppercase hover:bg-[#2B2421] transition-colors"
        >
          Log in
        </button>
      </div>
    );
  }

  const hasPassword = user.has_password !== false;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (hasPassword && !current) {
      toast.error('Enter your current password');
      return;
    }
    if (next.length < 8) {
      toast.error('New password must be at least 8 characters');
      return;
    }
    if (next !== confirm) {
      toast.error("The new passwords don't match");
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await api.post<TokenResponse>('/auth/change-password', {
        current_password: hasPassword ? current : null,
        new_password: next,
      });
      setTokens(data);
      await fetchUser();
      setCurrent('');
      setNext('');
      setConfirm('');
      toast.success(hasPassword ? 'Password changed' : 'Password set. You can now log in with your email.');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not change your password'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="mb-8">
        <p className="text-[10px] font-bold tracking-[0.28em] uppercase text-[#C6A15E] mb-1">Account</p>
        <h1
          className="text-3xl sm:text-4xl text-[#1A1A1A] leading-none"
          style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontWeight: 500, letterSpacing: '0.02em' }}
        >
          {hasPassword ? 'Change Password' : 'Set a Password'}
        </h1>
        {!hasPassword && (
          <p className="mt-3 text-sm text-[#767676]">
            You signed in with Google or as a guest, so your account has no password yet. Set one to also log in with
            your email.
          </p>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-5 sm:p-6 border border-[#EFECE6] bg-[#F9F8F6]">
        {hasPassword && (
          <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
        )}
        <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" />
        <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        <p className="text-[12px] text-[#767676]">At least 8 characters. Other devices will be logged out.</p>
        <button
          type="submit"
          disabled={submitting}
          className="w-full flex items-center justify-center gap-2 py-3 bg-[#1A1A1A] text-[#F9F8F6] text-[12px] font-bold tracking-[0.16em] uppercase hover:bg-[#2B2421] transition-colors disabled:opacity-60"
        >
          <KeyRound size={14} />
          {submitting ? 'Saving…' : hasPassword ? 'Change password' : 'Set password'}
        </button>
      </form>

      <Link to="/orders" className="inline-block mt-6 text-[12px] text-[#767676] hover:text-[#1A1A1A] underline">
        Back to my orders
      </Link>
    </div>
  );
}
