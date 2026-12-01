import { NextResponse } from "next/server";
import { getApiDenial } from "@/lib/auth/dal";
import { isPerUserDriveReady } from "@/lib/googleDrive/env";
import { DRIVE_IMPORT_BUCKET } from "@/lib/googleDrive/importFiles";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Drive에서 가져온 파일 열기: 1분짜리 서명 URL로 보낸다.
// 가져오기 기록과 Storage 모두 RLS로 본인(또는 관리자)만 읽을 수 있으므로, 남의 기록 id로는 열리지 않는다.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await getApiDenial("personal");
  if (denied) return denied;
  const { id } = await params;
  if (!isPerUserDriveReady() || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ message: "파일을 찾을 수 없습니다." }, { status: 404 });
  }
  const db = await createSupabaseServerClient();
  const { data } = await db
    .from("drive_imports")
    .select("storage_path, file_name")
    .eq("id", id)
    .eq("status", "done")
    .maybeSingle();
  if (!data?.storage_path) return NextResponse.json({ message: "파일을 찾을 수 없습니다." }, { status: 404 });
  const signed = await db.storage.from(DRIVE_IMPORT_BUCKET).createSignedUrl(data.storage_path as string, 60);
  if (signed.error || !signed.data?.signedUrl) {
    return NextResponse.json({ message: "파일을 열지 못했습니다." }, { status: 404 });
  }
  return NextResponse.redirect(signed.data.signedUrl);
}
