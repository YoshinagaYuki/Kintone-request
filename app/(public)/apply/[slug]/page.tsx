import {canChooseApplicationShipping} from "@/lib/inventory/application-shipping-access";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApplicationPage } from "@/components/apply/application-page";
import { AllmightApplyForm } from "@/components/apply/allmight-apply-form";
export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: business } = await params;
  const db = createAdminClient();
  const setting = await db
    .from("inventory_business_settings")
    .select("category")
    .eq("public_slug", business)
    .eq("applications_enabled", true)
    .maybeSingle();
  if (!setting.data) redirect("/apply");
  const [category, items] = await Promise.all([
    db.from("item_categories").select("name").eq("code", setting.data.category).single(),
    db
      .from("item_name_master")
      .select("name")
      .eq("category", setting.data.category)
      .eq("is_active", true)
      .is("archived_at", null)
      .order("sort_order")
      .order("name"),
  ]);
  if (category.error || items.error)
    return <main className="p-8">受付情報を取得できませんでした。時間をおいて再度お試しください。</main>;
  return (
    <ApplicationPage brand={category.data.name}>
      <AllmightApplyForm allowShippingChoice={await canChooseApplicationShipping({category:setting.data.category})}
        formTypeId={setting.data.category}
        productOptions={(items.data ?? []).map((i) => i.name)}
        submission={{ endpoint: "/api/business-applications", business }}
      />
    </ApplicationPage>
  );
}
