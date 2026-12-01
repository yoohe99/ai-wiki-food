import Link from "next/link";
import { ADMIN_ONLY_MESSAGE } from "@/lib/auth/messages";

export default function ForbiddenPage() {
  return (
    <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
      <h1 className="text-xl font-bold text-slate-900">접근 권한이 없습니다</h1>
      <p className="mt-2">{ADMIN_ONLY_MESSAGE}</p>
      <p className="mt-1 text-slate-500">
        논문 작성과 AI 기능은 개인 저장 공간과 AI 사용량 관리가 준비되면 일반 사용자도 쓸 수 있게 됩니다.
      </p>
      <Link href="/" className="mt-4 inline-block font-medium text-navy-800 hover:underline">
        홈으로
      </Link>
    </div>
  );
}
