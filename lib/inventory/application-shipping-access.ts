import "server-only";
import { getCurrentAdmin, isActiveAdmin, isMaster } from "@/lib/admin-users";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageCategory } from "./local-access";

/** The /apply URLs are also used by customers. Recheck the actual business on POST. */
export async function canChooseApplicationShipping(target: { category: string } | { formTypeId: string }) {
  const admin = await getCurrentAdmin(await createClient());
  if (!isActiveAdmin(admin)) return false;
  if ("category" in target) return canManageCategory(admin, target.category);
  if (isMaster(admin)) return true;
  const access = await createAdminClient()
    .from("admin_business_access")
    .select("admin_user_id")
    .eq("admin_user_id", admin.id)
    .eq("form_type_id", target.formTypeId)
    .maybeSingle();
  return !access.error && !!access.data;
}
