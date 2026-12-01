import Link from "next/link";
import { redirect } from "next/navigation";
import GoogleLoginButton from "@/components/GoogleLoginButton";
import { isSupabaseAuth } from "@/lib/auth/mode";
import { LOGIN_ERROR_MESSAGES } from "@/lib/auth/messages";
import { getCurrentUser } from "@/lib/auth/dal";
import { safeNextPath } from "@/lib/auth/policy";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; mode?: string }>;
}) {
  const { next, error, mode } = await searchParams;
  const signup = mode === "signup"; // 회원가입도 같은 Google 로그인 흐름(처음이면 자동으로 일반 회원 가입)
  const nextPath = safeNextPath(next);

  if (!isSupabaseAuth()) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
        <h1 className="text-xl font-bold text-slate-900">로그인</h1>
        <p className="mt-2">로컬 모드에서는 로그인 없이 모든 기능을 사용할 수 있습니다.</p>
        <Link href="/" className="mt-4 inline-block font-medium text-navy-800 hover:underline">
          홈으로
        </Link>
      </div>
    );
  }

  if (await getCurrentUser()) redirect(nextPath);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 rounded-xl border border-slate-200 bg-white p-6">
      <div>
        <h1 className="text-xl font-bold text-navy-950">{signup ? "AI WIKI 회원가입" : "AI WIKI 로그인"}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {signup
            ? "Google 계정으로 처음 로그인하면 별도 승인 없이 일반 회원으로 가입됩니다."
            : "한중 음식문화 연구 관리 시스템은 Google 계정으로만 로그인할 수 있습니다."}
        </p>
      </div>
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {LOGIN_ERROR_MESSAGES[error] ?? LOGIN_ERROR_MESSAGES.oauth}
        </div>
      )}
      <GoogleLoginButton next={nextPath} />
      <p className="text-xs text-slate-500">
        로그인할 때 Google 계정의 이메일과 이름만 확인합니다. Google Drive 권한은 요청하지 않습니다.
      </p>
    </div>
  );
}
