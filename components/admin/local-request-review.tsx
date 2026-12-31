"use client";
import { useRouter } from "next/navigation";
import { LocalConfirmationForm } from "./local-confirmation-form";
import type { LocalBooking } from "@/lib/inventory/custom-category";
type Data = {
  booking: LocalBooking;
  brand?: string;
  category: string;
  items: { id: string; name: string }[];
  staff: { id: string; name: string }[];
};

export function LocalRequestReview({
  requestKey,
  edit,
  data,
}: {
  requestKey: string;
  edit: boolean;
  data: Data;
}) {
  const router = useRouter();
  const goBack = () => router.push(`/admin/requests/${requestKey}`);
  return (
    <LocalConfirmationForm
      bookingKey={`${data.booking.revision ? "local" : "application"}:${data.booking.id}`}
      editRequest={edit}
      backToRequest
      applicationData={data}
      onBack={goBack}
      onCompleteNavigate={
        edit
          ? () => {
              router.replace(`/admin/requests/${requestKey}`);
              router.refresh();
            }
          : undefined
      }
    />
  );
}
