import "server-only";
import { isMaster, isActiveAdmin, type AdminUser } from "@/lib/admin-users";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCustomCategory } from "./custom-category";

export async function canManageCategory(admin: AdminUser | null, category: string) {
  if (!isActiveAdmin(admin) || !isCustomCategory(category)) return false;
  const id = admin.id;
  if (isMaster(admin)) return true;
  const allowed = await createAdminClient()
    .from("admin_category_access")
    .select("category")
    .eq("admin_user_id", id)
    .eq("category", category)
    .maybeSingle();
  return !allowed.error && !!allowed.data;
}
