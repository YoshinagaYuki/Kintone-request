import {canChooseApplicationShipping} from "@/lib/inventory/application-shipping-access";
import { ApplicationPage } from "@/components/apply/application-page";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { AllmightApplyForm } from "@/components/apply/allmight-apply-form";

export const dynamic = "force-dynamic";

export default async function AllmightApplyPage() {
  const supabase = createAdminClient();

  const [{ data: formType }, { data: itemData }] = await Promise.all([
    supabase.from("form_types").select("id, name, kintone_app_id").eq("kintone_app_id", 10).maybeSingle(),
    supabase
      .from("item_name_master")
      .select("name")
      .is("inventory_role", null)
      .is("archived_at", null)
      .eq("category", "allmight")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
  ]);
  if (!formType) notFound();
  const productOptions = (itemData ?? []).map((r) => r.name as string);

  return (
    <ApplicationPage brand="オールマイト">
      <AllmightApplyForm allowShippingChoice={await canChooseApplicationShipping({formTypeId:formType.id})} formTypeId={formType.id as string} productOptions={productOptions} />
    </ApplicationPage>
  );
}
