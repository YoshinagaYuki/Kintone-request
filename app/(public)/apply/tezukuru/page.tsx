import {canChooseApplicationShipping} from "@/lib/inventory/application-shipping-access";
import { ApplicationPage } from "@/components/apply/application-page";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApplyForm, type ApplyFormType } from "@/components/apply/apply-form";
import type { RentalPlan } from "@/types/request";
import { getMinimumOrderQuantity } from "@/lib/system-settings";
import { DEFAULT_FMT_TEMPLATE, DEFAULT_INPUT_GUIDE, DEFAULT_NOTES, withFallback } from "@/lib/form-defaults";

export const dynamic = "force-dynamic";

export default async function TezukuruApplyPage() {
  const supabase = createAdminClient();

  const [{ data: data }, { data: planData }, { data: itemData }, kits, minimumOrderQuantity] =
    await Promise.all([
      supabase
        .from("form_types")
        .select("id, name, fmt_template, input_guide, notes, parser_config, kintone_app_id")
        .eq("is_active", true)
        .eq("kintone_app_id", 49)
        .order("display_order", { ascending: true }),
      supabase
        .from("rental_plans")
        .select("id, name, description, sort_order, is_active")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("item_name_master")
        .select("id, name, excluded_slots")
        .eq("category", "tezukuru")
        .is("inventory_role", null)
        .is("archived_at", null)
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("item_name_master")
        .select("id,name,rental_product_ids")
        .eq("category", "tezukuru")
        .eq("inventory_role", "rental_kit")
        .eq("is_active", true)
        .is("archived_at", null)
        .order("sort_order"),
      getMinimumOrderQuantity(supabase),
    ]);
  const formTypes: ApplyFormType[] = (data ?? []).map((f) => {
    const allSelectFields =
      (f.parser_config as { select_fields?: ApplyFormType["select_fields"] })?.select_fields ?? [];
    return {
      id: f.id,
      name: f.name,
      fmt_template: withFallback(f.fmt_template, DEFAULT_FMT_TEMPLATE),
      input_guide: withFallback(f.input_guide, DEFAULT_INPUT_GUIDE),
      notes: withFallback(f.notes, DEFAULT_NOTES),
      select_fields: allSelectFields.filter((sf) => sf.label !== "レンタルプラン"),
      has_rental_plan: allSelectFields.some((sf) => sf.label === "レンタルプラン"),
      is_tezukuru: (f.kintone_app_id as number) === 49,
    };
  });
  if (formTypes.length === 0) notFound();

  const rentalPlans = (planData ?? []) as RentalPlan[];

  const productItems = (itemData ?? []).map((r) => ({
    id: r.id,
    name: r.name as string,
    excludedSlots: Array.isArray(r.excluded_slots) ? (r.excluded_slots as number[]) : [],
  }));

  return (
    <ApplicationPage brand="てずくーる">
      <ApplyForm allowShippingChoice={await canChooseApplicationShipping({formTypeId:formTypes[0].id})}
        formTypes={formTypes}
        rentalPlans={rentalPlans}
        productItems={productItems}
        rentalItemsOptions={kits.data ?? []}
        minimumOrderQuantity={minimumOrderQuantity}
      />
    </ApplicationPage>
  );
}
